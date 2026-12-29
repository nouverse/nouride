/**
 * A credential file is not committed or pushed by an agent's command (0.7.17).
 *
 * Before a command that runs `git add`, `git commit` or `git push` starts, what it would put into a commit or send is
 * read from git itself — what `add` would stage, what a `commit -a` takes, what is staged, and the commits a push would
 * send that no remote has — and a credential file among them (`credentialKind`: the files `read` hides values in, and
 * not a template such as `.env.example`) refuses the command, naming the file and the way that works.
 *
 * A check in the daemon rather than a hook in the repository: nothing is written into anybody's git setup, and it holds
 * at every approval level. What it does not see is git run inside a script the command starts; nor does it read what
 * other files say — a key pasted into source is the egress guard's and the reviewer's to catch, not a path's.
 */

import { runCommand } from "@nouride/runtime";
import { commandSegments, commandsRun, innermost, looseSegments } from "@nouride/policy";
import { credentialKind, pathFrom } from "@/modules/tools/credential-files.ts";
import { LONGEST_PATH } from "@/modules/tools/drives.ts";

/** Runs git in a directory and says what it printed, or nothing when it could not — not a repository, no git. */
type GitRunner = (args: string[], cwd: string) => Promise<string | null>;

/**
 * Git's own, with the environment a command would have: nothing of the daemon's beyond what git needs to run.
 *
 * A directory that does not exist yet is nothing known, not an error: the check runs before the command, and
 * `git worktree add … && cd <it> && git commit` or `cd "$(mktemp -d)"` makes its directory first. Spawning git there
 * threw, and the whole command failed with "Something went wrong" (2026-10-23).
 */
const runGit: GitRunner = async (args, cwd) => {
  try {
    const result = await runCommand(["git", ...args], { cwd, timeoutMs: 5_000, maxOutputBytes: 1024 * 1024, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "/" } });
    return result.exitCode === 0 ? result.stdout : null;
  } catch {
    return null;
  }
};

/** Options git reads before its command, and whether each takes the next word. */
const GLOBAL_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);

/**
 * One git invocation in a command: the directory it works in, its subcommand and that subcommand's words — and how many
 * lines the command added to a `.gitignore` before it, since the check runs before anything does: `echo .env >>
 * .gitignore && git add -A` is the fix, not the leak.
 */
interface GitCall {
  dir: string;
  command: string;
  args: readonly string[];
  ignored: number;
}

/** Those of a command: in its parts, where the file a stream goes to is still said, and as a shell reads it, behind a word of its own (`if git push`) or in a line in that line. */
function gitCalls(argv: readonly string[], cwd: string, ignored: string[]): GitCall[] {
  const parts = (commandSegments(argv) ?? looseSegments(argv)).map((segment) => innermost(segment).run);
  const said = callsIn(parts, cwd, ignored);
  const asked = (call: GitCall) => [call.dir, call.command, ...call.args].join("\u0000");
  const known = new Set(said.map(asked));
  // The parts alone say what goes to a `.gitignore`: of that, only what stands before the first add they do not show is no leak.
  const hidden = parts.findIndex((words) => !isGit(words) && namesAnAdd(words.join(" ")));
  const before = hidden < 0 ? ignored.length : parts.slice(0, hidden).flatMap(ignoring).length;
  return [...said, ...callsIn(commandsRun(argv), cwd, []).filter((call) => !known.has(asked(call))).map((call) => ({ ...call, ignored: before }))];
}

const isGit = (words: readonly string[]) => words[0]?.replace(/^.*\//, "") === "git";

function namesAnAdd(text: string): boolean {
  const git = text.indexOf("git");
  return git >= 0 && text.includes("add", git);
}

/** The lines a part of a command adds to a `.gitignore`. */
function ignoring(words: readonly string[]): string[] {
  if (!words.some((word) => /(^|\/)\.gitignore$/.test(word))) return [];
  return words.slice(1).flatMap((word) => word.split(/\\n|\n/)).filter((word) => word && !/^(>>?|-\w+|tee)$/.test(word) && !/\.gitignore$/.test(word));
}

/** Where a word leads from a folder, or that folder where no path could. */
function folderFrom(here: string, word: string): string {
  const to = pathFrom(here, word, process.env.HOME);
  return to.length <= LONGEST_PATH ? to : here;
}

/** And of its parts one by one. What they add to a `.gitignore` is put to `ignored`. */
function callsIn(segments: readonly (readonly string[])[], cwd: string, ignored: string[]): GitCall[] {
  const calls: GitCall[] = [];
  // Where each runs: `cd app && git add -A` is app's repository, as a shell would have it.
  let here = cwd;
  for (const segment of segments) {
    if ((segment[0] === "cd" || segment[0] === "pushd") && segment[1] && segment[1] !== "-") here = folderFrom(here, segment[1]);
    for (const line of ignoring(segment)) ignored.push(line);
    if (!isGit(segment)) continue;
    let dir = here;
    let at = 1;
    while (at < segment.length && segment[at]!.startsWith("-")) {
      const word = segment[at]!;
      if (word === "-C" && segment[at + 1]) dir = folderFrom(dir, segment[at + 1]!);
      at += GLOBAL_WITH_VALUE.has(word) ? 2 : 1;
    }
    if (segment[at]) calls.push({ dir, command: segment[at]!, args: segment.slice(at + 1), ignored: ignored.length });
  }
  return calls;
}

const isCredential = (path: string) => {
  const kind = credentialKind(path);
  return kind === "env" || kind === "credential";
};

/** A path git names, whether it is in the repository already, and from which line of the command's own `.gitignore` on it is ignored. */
interface Named {
  path: string;
  tracked: boolean;
  ignored?: number;
}

/** The paths of a list of names, as `git diff` and `git log` print one. */
const listed = (output: string): Named[] => output.split(/[\0\n]/).filter(Boolean).map((path) => ({ path, tracked: true }));

/** `git status -z`'s paths, with the two of a rename: what is new or changed, tracked or not, minus what is ignored. */
function statusPaths(output: string): Named[] {
  const entries = output.split("\0").filter(Boolean);
  const paths: Named[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    paths.push({ path: entry.slice(3), tracked: !entry.startsWith("??") });
    // A rename's old name follows as an entry of its own.
    if (entry[0] === "R" || entry[0] === "C") i += 1;
  }
  return paths;
}

/** Why this command may not run — the credential file it would commit or send — or null. */
export async function gitGuard(argv: readonly string[], cwd: string, run: GitRunner = runGit): Promise<string | null> {
  const ignored: string[] = [];
  const calls = gitCalls(argv, cwd, ignored);
  const ignoredSince = coverage(ignored);
  // Nothing of the command has run yet, so git says the same each time: it is asked a thing once, however often the line has it.
  const known = new Map<string, readonly Named[]>();
  const credentials = async (dir: string, args: string[], read: (output: string) => Named[]): Promise<readonly Named[]> => {
    const question = [dir, ...args].join("\0");
    const files = known.get(question) ?? read((await run(args, dir)) ?? "").filter((file) => isCredential(file.path)).map((file) => ({ ...file, ignored: ignoredSince(file.path) })).sort((a, b) => (a.path < b.path ? -1 : 1));
    known.set(question, files);
    return files;
  };
  for (const call of calls) {
    if (call.command === "add") {
      // Its words are paths: one that names a credential file is refused before git is asked anything.
      const words = call.args.filter((arg) => !arg.startsWith("-"));
      const named = words.find((word) => isCredential(word));
      if (named) return refusal(named, "`git add` would stage it");
      const updateOnly = call.args.some((arg) => arg === "-u" || arg === "--update");
      const broad = updateOnly || words.some((word) => [".", ":/", "*"].includes(word)) || call.args.some((arg) => arg === "-A" || arg === "--all");
      const files = await credentials(call.dir, ["status", "--porcelain=v1", "-z", "--untracked-files=all"], statusPaths);
      const taken = (file: Named) => file.tracked || (!updateOnly && file.ignored! >= call.ignored);
      const found = broad ? files.find(taken) : words.map((word) => covered(files, word, taken)).find(Boolean);
      if (found) return refusal(found.path, "`git add` would stage it");
    }

    if (call.command === "commit") {
      // Not its words: a message saying "ignore .env" is not a path.
      const everything = call.args.some((arg) => arg === "--all" || /^-(?=[a-zA-Z]+$)[^a]*a/.test(arg));
      const staged = await credentials(call.dir, ["diff", "--cached", "--name-only", "-z"], listed);
      const changed = everything ? await credentials(call.dir, ["status", "--porcelain=v1", "-z"], (output) => statusPaths(output).filter((file) => file.tracked)) : [];
      const found = staged[0] ?? changed[0];
      if (found) return refusal(found.path, "`git commit` would commit it");
    }

    if (call.command === "push") {
      // What a push sends that is not on any remote yet — commits made a moment ago, by this command or an earlier one.
      const [found] = await credentials(call.dir, ["log", "--name-only", "--format=", "-z", "HEAD", "--not", "--remotes"], listed);
      if (found) return pushRefusal(found.path);
    }
  }
  return null;
}

/** Which of the lines the command adds to a `.gitignore` is the first to cover a path, if one does: a bare name anywhere, a path as written. */
function coverage(lines: readonly string[]): (path: string) => number {
  const first = new Map(lines.map((line, at) => [line.replace(/^\/+|(?<!\/)\/+$/g, ""), at] as const).reverse());
  return (path) => {
    const names = path.split("/");
    let end = -1;
    const folders = names.map((name) => path.slice(0, (end += name.length + 1)));
    return Math.min(...[...names, ...folders].map((name) => first.get(name) ?? Infinity));
  };
}

/** The first of these, in the order of their paths, that a word given to `git add` covers: that file, or one in that folder. */
function covered(files: readonly Named[], word: string, taken: (file: Named) => boolean): Named | undefined {
  const folder = `${word.replace(/(?<!\/)\/+$/, "")}/`;
  for (const from of [word, folder]) {
    let first = 0;
    for (let end = files.length; first < end; ) {
      const middle = (first + end) >> 1;
      if (files[middle]!.path < from) first = middle + 1;
      else end = middle;
    }
    for (let at = first; files[at]?.path === word || files[at]?.path.startsWith(folder); at++) if (taken(files[at]!)) return files[at];
  }
  return undefined;
}

function refusal(path: string, how: string): string {
  return (
    `${how}: \`${path}\` holds credentials, and a commit keeps them in the repository's history for good. ` +
    `Add it to .gitignore before the add (\`echo '${path}' >> .gitignore && git add -A\`), or stage the files you mean by name. If it truly belongs in the repository, the person commits it themselves`
  );
}

function pushRefusal(path: string): string {
  return (
    `the commits this push would send include \`${path}\`, which holds credentials: once pushed, it is in the remote's history. ` +
    `Take it out of those commits first (\`git rm --cached '${path}'\`, add it to .gitignore, and amend or squash the commit that added it), or ask the person`
  );
}
