/**
 * `glob` and `grep` — finding things, as opposed to reading a path someone already knew.
 *
 * The gap was observed rather than assumed. Asked to look at what was in its workspace, an agent with
 * `read` and nothing else answered: *"Tool yang tersedia hanya `read` — tidak ada `ls`, `find`, atau
 * sejenisnya, jadi saya tidak bisa menelusuri semua path secara otomatis."* It was right. `read` needs
 * a path, and nothing could produce one.
 *
 * `exec` is not the answer for this. `find` is deliberately absent from the default exec allowlist
 * (`-delete` and `-exec` make it an arbitrary-mutation tool), so under `mode = "allowlist"` the agent
 * is genuinely stuck — and even under `full`, discovery would spend an approval prompt on something
 * that is only ever a read.
 *
 * Both tools are **read-only and need no approval**, and both are bounded in three directions: the
 * number of results, the bytes scanned per file, and the workspace roots they may look inside.
 * Unbounded output here does not error — it silently fills the context window, which is worse.
 */

import { basename, closeBeneath, dirname, globFiles, join, leavesFolder, openBeneath, readBeneath, relative, resolveWithin, statFile, turnsFor, type GlobFound } from "@nouride/runtime";
import { createLogger, type Tool, type ToolContext, type ToolResult } from "@nouride/shared";
import { expandAgentHome, rootsFor } from "@/modules/tools/builtins/files.ts";
import { linePattern } from "@/modules/tools/builtins/line-pattern.ts";
import { credentialKind, maskCredentials } from "@/modules/tools/credential-files.ts";
import { hostReadRoots } from "@/modules/toolchain/facts.ts";

const log = createLogger("tools.search");

/** Enough to be useful in a prompt, small enough that a wrong pattern is a nuisance not a disaster. */
const MAX_GLOB_RESULTS = 200;
/** Beyond this, ask for the file. */
const MAX_GREP_CONTEXT = 10;

const MAX_GREP_MATCHES = 100;

/**
 * Patterns one `grep` may look for at once.
 *
 * A ceiling because the match budget is shared: twenty patterns against a hundred matches gives each
 * of them five, which is not a search result. Five covers what a person actually asks for — a symbol
 * and its two aliases, three error strings — and keeps every pattern's answer legible.
 */
const MAX_GREP_PATTERNS = 5;
/** Files bigger than this are skipped by `grep`: they are minified bundles or data, not source. */
const MAX_GREP_FILE_BYTES = 512 * 1024;
/**
 * The most a file is read for when it is the one `path` names. Not the walk's limit: a file met on a walk and too
 * large to be source is passed over, but one asked for by its path is what the person or the harness pointed at, and
 * a command's kept output (`spill.ts`) is large by what it is. Past this it is said, with the way that does read it.
 */
const MAX_NAMED_FILE_BYTES = 32 * 1024 * 1024;
/** Cap on files opened in one `grep`, so a broad pattern cannot turn into a filesystem scan. */
const MAX_GREP_FILES = 2000;
/** Lines looked at before it is asked whether anything else is waiting, which costs more than looking at one. */
const LINES_A_TURN = 500;
/** Shown of one line: the file and the line's number are the useful part, and a long one would crowd out the others. */
const LINE_SHOWN = 200;
/** Of that, what stands before the match: enough to read what it is part of. */
const BEFORE_MATCH = 60;
/** Folders named of those a search could not look into. */
const CLOSED_NAMED = 3;

/** A line as it is shown. Of a long one, the part around `at`: a page of data in one line has its match far from its start. */
function shown(line: string, at = 0): string {
  if (line.length <= LINE_SHOWN) return line;
  const from = Math.max(0, Math.min(at - BEFORE_MATCH, line.length - LINE_SHOWN));
  const to = from + LINE_SHOWN;
  return `${from > 0 ? "…" : ""}${line.slice(from, to)}${to < line.length ? "…" : ""}`;
}

/** The folders a walk could not look into, by name, as both tools say it: a few, and how many more. */
function closedTo(folders: readonly string[]): string[] {
  if (folders.length === 0) return [];
  const named = folders.slice(0, CLOSED_NAMED).map((folder) => `\`${folder}\``).join(", ");
  const more = folders.length > CLOSED_NAMED ? ` and ${folders.length - CLOSED_NAMED} more` : "";
  return [`[${named}${more} may not be read: what is in ${folders.length === 1 ? "it" : "them"} is missing here]`];
}

/** What `grep` did not look at, one line each. Without them "No matches" reads as "it is not there". */
function notSearched(walkCut: boolean, unread: readonly string[], large: number): string[] {
  return [
    ...(walkCut ? [`[looked at the first ${MAX_GREP_FILES} files only: narrow with \`path\` or \`glob\` to search the rest]`] : []),
    ...(large > 0 ? [`[passed over ${large} file(s) larger than ${MAX_GREP_FILE_BYTES / 1024}KB: name one as \`path\` to search it]`] : []),
    ...closedTo(unread),
  ];
}

function fail(message: string): ToolResult {
  return { content: message, isError: true };
}

/**
 * Roots the agent may look in, widest first.
 *
 * `workspaceRoots` already carries the agent's own directory plus anything declared, plus this turn's
 * attachment directory. Searching all of them is right: "the file I sent you" and "the file in the
 * project" are both things a person means without saying which root it is in.
 */
function rootsOf(ctx: ToolContext): string[] {
  // Read-mode: discovery follows what `read` can open, or `glob` returns paths the very next call
  // refuses. That mismatch is the shape of bug this codebase has hit twice — a tool naming a file the
  // sandbox will not hand over.
  return rootsFor(ctx, "read");
}

/** Absolute path back to something short enough to read in a chat, and rooted so `read` accepts it. */
function displayPath(root: string, match: string): string {
  return join(root, match);
}

export const globTool: Tool = {
  requiresApproval: false,
  // Read-only, and the whole point of it is being asked several things at once.
  parallelSafe: true,
  definition: {
    name: "glob",
    description:
      "Find files by name pattern across your workspace. Supports * and ** (e.g. '**/*.ts', 'docs/*.md'). Returns paths you can pass to read.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern, e.g. '**/*.md'" },
        path: {
          type: "string",
          description: "Directory to search under. Defaults to all of your workspace.",
        },
      },
      required: ["pattern"],
    },
  },

  async execute(args, ctx) {
    if (typeof args.pattern !== "string" || !args.pattern.trim()) {
      return fail("`pattern` must be a non-empty glob, e.g. '**/*.ts'.");
    }

    // A pattern is not a path, so it never goes through `resolveWithin` — but `path` does, and so does the folder a
    // pattern from the disk's root begins with.
    const place = placeOf("pattern", args.pattern, args.path, ctx);
    if ("error" in place) return fail(place.error);
    const { pattern } = place;
    const roots = searchRoots(place.path, ctx);
    if ("error" in roots) return fail(roots.error);
    if (place.path !== undefined && statFile(roots.paths[0]!)?.isDirectory === false) return fail(`\`${String(place.path)}\` is a file: \`path\` is the folder to search.`);

    const found: string[] = [];
    let truncated = false;
    const unread: string[] = [];
    // A link named in the pattern is followed by the matcher, to anywhere: what stands behind one is listed only where
    // it is a folder the agent may use too.
    const may = rootsOf(ctx);
    const usable = (root: string, matches: readonly string[]) => matches.map((match) => displayPath(root, match)).filter((at) => may.some((folder) => within(folder, at)));

    for (const root of roots.paths) {
      const remaining = MAX_GLOB_RESULTS - found.length;
      if (remaining <= 0) {
        truncated = true;
        break;
      }
      const result = await globFiles(pattern, root, remaining);
      found.push(...usable(root, result.paths));
      if (result.truncated) truncated = true;
      unread.push(...usable(root, result.unread ?? []));
    }
    const missed = closedTo(unread);

    if (found.length === 0) {
      // Naming where it looked turns a dead end into a next step: the usual cause is a pattern
      // anchored at the wrong level, and the agent can see that from the roots.
      return {
        content: [`No files matched \`${args.pattern}\`. Searched: ${roots.paths.join(", ")}.`, ...missed].join("\n"),
        isError: false,
      };
    }

    log.debug("glob", { pattern: args.pattern, matches: found.length });
    return {
      content: [
        `${found.length}${truncated ? "+" : ""} file(s) matching \`${args.pattern}\`:`,
        ...found,
        ...(truncated ? [`[stopped at ${MAX_GLOB_RESULTS}: narrow the pattern to see the rest]`] : []),
        ...missed,
      ].join("\n"),
      isError: false,
      metadata: { count: found.length, truncated },
    };
  },
};

export const grepTool: Tool = {
  requiresApproval: false,
  // Read-only, and the whole point of it is being asked several things at once.
  parallelSafe: true,
  definition: {
    name: "grep",
    description:
      "Search file contents across your workspace. Returns matching lines with their file and line " +
      "number. Pass `patterns` to look for several things in ONE call: the files are read once for " +
      "all of them, so it is cheaper than one call per pattern in both time and round trips. Set " +
      "`context` to see surrounding lines: a match in a log or a stack trace usually means nothing on " +
      "its own. Pass `glob` to narrow which files are searched.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Text or regular expression to find" },
        patterns: {
          type: "array",
          items: { type: "string" },
          description: `Several patterns, searched in one pass (up to ${MAX_GREP_PATTERNS}). Prefer this whenever you are looking for more than one thing.`,
        },
        glob: {
          type: "string",
          description: "Only search files matching this glob, e.g. '**/*.ts'. Defaults to all files.",
        },
        path: { type: "string", description: "Directory to search under, or one file to search. Defaults to your workspace." },
        case_sensitive: { type: "boolean", description: "Defaults to false" },
        context: {
          type: "integer",
          description:
            "Lines of surrounding context to include with each match, like grep -C. Defaults to 0.",
        },
      },
    },
  },

  async execute(args, ctx) {
    /**
     * One pattern or several, compiled once.
     *
     * `patterns` exists for the reason `read`'s `paths` does — the measured median was 1.00 tool calls
     * per model round trip, and each round trip re-sends the whole conversation — but it buys something
     * `read` does not: the files are read **once** for every pattern instead of once per call. Three
     * symbols across a repository used to be three full passes over the tree.
     */
    const wanted = Array.isArray(args.patterns)
      ? (args.patterns as unknown[]).filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
      : typeof args.pattern === "string" && args.pattern.trim()
        ? [args.pattern]
        : [];

    if (wanted.length === 0) return fail("Pass `pattern` for one thing to find, or `patterns` for several.");
    if (wanted.length > MAX_GREP_PATTERNS) {
      return fail(`${wanted.length} patterns, and the limit is ${MAX_GREP_PATTERNS} per call.`);
    }

    const patterns: { source: string; find: ReturnType<typeof linePattern> }[] = [];
    for (const source of wanted) {
      try {
        patterns.push({ source, find: linePattern(source, args.case_sensitive !== true) });
      } catch (err) {
        // Returned as a result, not thrown: the model wrote the pattern and can fix it, and the error
        // from the engine says exactly what is wrong with it. Named, because with several patterns
        // "one of them is invalid" is not enough to fix it.
        return fail(err instanceof SyntaxError ? `\`${source}\` is not a valid regular expression: ${String(err)}` : `\`${source}\` cannot be searched for: ${(err as Error).message}.`);
      }
    }

    const place = placeOf("glob", typeof args.glob === "string" && args.glob.trim() ? args.glob : "**/*", args.path, ctx);
    if ("error" in place) return fail(place.error);
    const { pattern: filePattern, path } = place;
    const roots = searchRoots(path, ctx);
    if ("error" in roots) return fail(roots.error);
    // Capped rather than refused: a model that asks for 500 lines of context wants the file, and
    // handing it back through a match list is the expensive way to read one.
    const context =
      typeof args.context === "number" && Number.isFinite(args.context)
        ? Math.min(MAX_GREP_CONTEXT, Math.max(0, Math.trunc(args.context)))
        : 0;
    const matches: string[] = [];
    /** Which patterns hit something, so the ones that did not can be said out loud. */
    const found = new Set<string>();
    let filesScanned = 0;
    let truncated = false;
    let walkCut = false;
    const unread: string[] = [];
    let large = 0;
    /** Everything else's turn, between files and within a long one: a search is work without a pause otherwise. */
    const turn = turnsFor();

    /**
     * A file named by its path is searched itself. `path` was a directory to search under and nothing else: given a
     * file, the listing under it was empty and the answer was "No matches in 0 file(s)", a search that reads as
     * having found nothing. And one that is not there is said as that, for the same reason.
     */
    const named = path === undefined ? undefined : namedFile(roots.paths[0]!, String(path), ctx);
    if (named && "error" in named) return fail(named.error);

    for (const root of named ? [named.dir] : roots.paths) {
      const walk: GlobFound = named ? { paths: [named.name], truncated: false } : await globFiles(filePattern, root, MAX_GREP_FILES);
      const { paths } = walk;
      if (walk.truncated) walkCut = true;
      unread.push(...(walk.unread ?? []).map((folder) => displayPath(root, folder)));

      for (const relativePath of paths) {
        if (matches.length >= MAX_GREP_MATCHES) {
          truncated = true;
          break;
        }

        const absolute = join(root, relativePath);
        // Never through a link out of the folder: the glob lists none, and this holds if it ever did. A person's
        // folder given to an agent can hold one to anywhere its owner reads.
        if (!named && !within(root, absolute)) continue;
        // Opened once and read through what was opened, beneath the folders it may read: a link swapped in after the
        // walk listed it is never followed. Gone, moved, unreadable or binary: simply not a match.
        let text: string;
        try {
          const opened = openBeneath(rootsOf(ctx), absolute);
          if (typeof opened === "string") continue;
          try {
            // Skipped rather than truncated: a match at byte 900,000 of a minified bundle is not something anyone asked
            // for, and reading it costs the whole file. Not the file `path` names: that one was asked for.
            if (opened.isDirectory) continue;
            if (opened.size > (named ? MAX_NAMED_FILE_BYTES : MAX_GREP_FILE_BYTES)) {
              large += 1;
              continue;
            }
            // Searched as `read` would show them, decided on the file as opened: Nouride's own secrets not at all,
            // other credential files with their values hidden, so a pattern cannot find a secret guessed a
            // character at a time.
            const kind = credentialKind(opened.at);
            if (kind === "own") continue;
            text = new TextDecoder().decode(readBeneath(opened));
            if (kind) text = maskCredentials(opened.at, text).text;
          } finally {
            closeBeneath(opened);
          }
        } catch {
          continue;
        }
        filesScanned += 1;

        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (i % LINES_A_TURN === 0) await turn();
          if (ctx.signal.aborted) return fail("Stopped before the search was over.");
          if (matches.length >= MAX_GREP_MATCHES) {
            truncated = true;
            break;
          }
          const line = lines[i] ?? "";
          // The first pattern that matches labels the line. A line matching two of them is one line,
          // and reporting it twice would spend the shared match budget on a duplicate.
          let hit: { source: string; at: number } | undefined;
          for (const { source, find } of patterns) {
            const place = find(line, turn);
            const at = typeof place === "number" ? place : await place;
            if (at >= 0) {
              hit = { source, at };
              break;
            }
          }
          if (!hit) continue;
          found.add(hit.source);

          const where = relative(root, absolute);
          const label = patterns.length > 1 ? `[${hit.source}] ` : "";
          if (context === 0) {
            const indent = line.length - line.trimStart().length;
            matches.push(`${label}${where}:${i + 1}: ${shown(line.trim(), hit.at - indent)}`);
            continue;
          }

          // A match in a log or a stack trace is rarely the interesting line — the interesting one is
          // just above or below it. Rendered as a block with the match marked, so the model can tell
          // which line it actually asked about.
          const from = Math.max(0, i - context);
          const to = Math.min(lines.length - 1, i + context);
          const block: string[] = [`${label}${where}:${i + 1}:`];
          for (let n = from; n <= to; n += 1) {
            const mark = n === i ? ">" : " ";
            block.push(`  ${mark} ${n + 1} | ${shown(lines[n] ?? "", n === i ? hit.at : 0)}`);
          }
          matches.push(block.join("\n"));
        }
      }
    }

    const quoted = wanted.map((source) => `\`${source}\``).join(", ");

    const skipped = notSearched(walkCut, unread, large);
    if (matches.length === 0) {
      return {
        content: [`No matches for ${quoted} in ${filesScanned} file(s) under ${roots.paths.join(", ")}.`, ...skipped].join("\n"),
        isError: false,
      };
    }

    /**
     * Which patterns found nothing.
     *
     * The information a model would otherwise spend a whole round trip discovering: with five patterns
     * and one list of matches, "my third pattern is wrong" and "my third pattern has no matches" look
     * identical, and both invite a retry.
     */
    const missing = wanted.filter((source) => !found.has(source));

    log.debug("grep", { patterns: wanted.length, matches: matches.length, files: filesScanned });
    return {
      content: [
        `${matches.length}${truncated ? "+" : ""} match(es) for ${quoted} in ${filesScanned} file(s):`,
        ...matches,
        ...(missing.length > 0
          ? [`[no matches at all for: ${missing.map((source) => `\`${source}\``).join(", ")}]`]
          : []),
        ...(truncated
          ? [`[stopped at ${MAX_GREP_MATCHES} matches: narrow the pattern or pass a glob]`]
          : []),
        ...skipped,
      ].join("\n"),
      isError: false,
      metadata: {
        matches: matches.length,
        filesScanned,
        truncated,
        ...(missing.length > 0 ? { withoutMatches: missing } : {}),
      },
    };
  },
};

/**
 * The file `path` names, where it names one and not a directory: its folder and its name, as the walk hands a file
 * on. Undefined for a directory, which is walked. An error for a path that is not there, and for a file past what is
 * read for a search, with the way that does read it.
 */
function namedFile(resolved: string, requested: string, ctx: ToolContext): { dir: string; name: string } | { error: string } | undefined {
  const stat = statFile(resolved);
  if (!stat) return { error: `\`${requested}\` does not exist under ${rootsOf(ctx).find((root) => resolved.startsWith(root)) ?? rootsOf(ctx).join(", ")}: nothing was searched.` };
  if (stat.isDirectory) return undefined;
  if (stat.size > MAX_NAMED_FILE_BYTES) {
    return { error: `\`${requested}\` is ${Math.round(stat.size / (1024 * 1024))}MB, more than \`grep\` reads for a search. Search it with a command: \`grep -n '<pattern>' ${resolved}\`.` };
  }
  return { dir: dirname(resolved), name: basename(resolved) };
}

/**
 * Where a pattern is searched, and what is left of it to match there. One from the disk's root, or the agent's home,
 * begins with the folder to search, which is held to the folders `path` is. One that climbs out with `..` is refused:
 * the matcher followed it, and an agent was given the names in folders it may not open, another agent's among them.
 */
function placeOf(param: string, given: string, folder: unknown, ctx: ToolContext): { pattern: string; path: unknown } | { error: string } {
  const pattern = expandAgentHome(ctx, given);
  // An empty `path` names no folder: read as one, it was the first folder alone.
  const path = typeof folder === "string" && folder.trim() === "" ? undefined : folder;
  if (!leavesFolder(pattern)) return { pattern, path };
  const parts = pattern.split("/");
  if (parts.some((part) => leavesFolder(part))) return { error: `\`${param}\` is matched below the folder it is searched in, and \`${given}\` climbs out of it: pass the folder as \`path\`.` };
  const from = parts.findIndex((part, at) => at === parts.length - 1 || /[*?[\]{}!\\]/.test(part));
  return { pattern: parts.slice(from).join("/"), path: parts.slice(0, from).join("/") || "/" };
}

/**
 * Which directories this call searches.
 *
 * One shape for both branches — an earlier version returned a bare array when no `path` was given and
 * an object when one was, which typechecked at neither call site.
 */
function searchRoots(
  requested: unknown,
  ctx: ToolContext,
): { paths: string[] } | { error: string } {
  // HOME and the install's own program directories are opened by path only: a search with no path
  // would otherwise crawl gigabytes of tool caches and node_modules looking for a project file.
  if (requested === undefined) {
    const byPathOnly = hostReadRoots();
    return { paths: rootsOf(ctx).filter((root) => !byPathOnly.includes(root)) };
  }
  return resolveRequested(requested, ctx);
}

/**
 * A requested directory, checked against every root.
 *
 * Same rule as `exec`'s cwd: resolved first and compared afterwards, so `../` and absolute spellings
 * normalize before the check and cannot be walked around by spelling the path differently.
 */
export function resolveRequested(
  requested: unknown,
  ctx: ToolContext,
): { paths: string[] } | { error: string } {
  if (typeof requested !== "string") return { error: "`path` must be a string." };
  // `~/` as `read` takes it — HOME is a root by path for an agent with a shell (`hostReadRoots`).
  const path = expandAgentHome(ctx, requested);

  for (const root of rootsOf(ctx)) {
    try {
      return { paths: [resolveWithin(root, path)] };
    } catch {
      // Not under this root — try the next.
    }
  }
  return {
    error: `\`${requested}\` is outside the directories you may use: ${rootsOf(ctx).join(", ")}.`,
  };
}

/** Whether `path`, links followed, is inside `root`. */
function within(root: string, path: string): boolean {
  try {
    resolveWithin(root, path);
    return true;
  } catch {
    return false;
  }
}
