/**
 * `glob`, `grep`, and the read-before-overwrite guard.
 *
 * The discovery gap was observed, not assumed. Asked to look at what was in its workspace, an agent
 * with `read` and nothing else answered that it had no way to enumerate paths. It was right — `read`
 * needs a path and nothing could produce one.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { basename, join } from "node:path";
import { chmodSync, existsSync, symlinkSync, writeFileSync } from "node:fs";
import { ensureDir, removePath } from "@nouride/runtime";
import type { ToolContext } from "@nouride/shared";
import { globTool, grepTool } from "@/modules/tools/builtins/search.ts";
import { writeTool, createReadTool } from "@/modules/tools/builtins/files.ts";
import { tempDir } from "../helpers.ts";

const readTool = createReadTool();

let root: string;
let outside: string;

beforeEach(() => {
  root = tempDir("search");
  outside = tempDir("outside");

  ensureDir(join(root, "src", "lib"));
  ensureDir(join(root, "docs"));
  writeFileSync(join(root, "README.md"), "# Project\nTODO: write docs\n");
  writeFileSync(join(root, "src", "index.ts"), "export const answer = 42;\n// TODO: refactor\n");
  writeFileSync(join(root, "src", "lib", "util.ts"), "export function helper() {}\n");
  writeFileSync(join(root, "docs", "guide.md"), "Read the guide.\nTODO: expand\n");
  writeFileSync(join(outside, "secret.md"), "TODO: this must never be found\n");
});

afterEach(() => {
  removePath(root);
  removePath(outside);
});

function ctx(agentId = "nouva"): ToolContext {
  return {
    agentId,
    sessionId: "s",
    chatId: "c",
    gateway: "web",
    gatewayId: "web:dashboard",
    senderId: "dev",
    workspaceDir: root,
    agentDir: root,
    workspaceRoots: [root],
    signal: new AbortController().signal,
  } as ToolContext;
}

describe("glob", () => {
  test("finds files by extension across subdirectories", async () => {
    const result = await globTool.execute({ pattern: "**/*.ts" }, ctx());
    expect(result.isError).toBe(false);
    expect(result.content).toContain("index.ts");
    expect(result.content).toContain("util.ts");
    expect(result.content).not.toContain("README.md");
  });

  test("returns absolute paths, so read accepts them directly", async () => {
    // The point of the tool: its output has to be usable as `read`'s input without the model
    // reconstructing a path from a relative fragment.
    const result = await globTool.execute({ pattern: "README.md" }, ctx());
    const path = (result.content.split("\n")[1] ?? "").trim();
    expect(path.startsWith(root)).toBe(true);
    expect((await readTool.execute({ path }, ctx())).isError).toBe(false);
  });

  test("a pattern matching nothing says where it looked", async () => {
    // The usual cause is a pattern anchored at the wrong level, and naming the roots turns a dead end
    // into a next step.
    const result = await globTool.execute({ pattern: "**/*.rs" }, ctx());
    expect(result.isError).toBe(false);
    expect(result.content).toContain("No files matched");
    expect(result.content).toContain(root);
  });

  test("cannot be aimed outside the workspace", async () => {
    const result = await globTool.execute({ pattern: "*.md", path: outside }, ctx());
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/outside the directories you may use/);
  });

  test("a traversal in path is refused after resolution, not before", async () => {
    // `resolveWithin` resolves first and compares afterwards, so `../` cannot be spelled around.
    const result = await globTool.execute({ pattern: "*", path: join(root, "..", "..") }, ctx());
    expect(result.isError).toBe(true);
  });

  test("a pattern that climbs out of the folder is refused, and says to name the folder", async () => {
    // The matcher follows a `..`: the names in every folder beside the agent's were listed, another agent's among them.
    const beside = basename(outside);
    for (const pattern of [`../${beside}/**/*`, "../**/*.md", `src/../../${beside}/*`, `\\.\\./${beside}/*`]) {
      const result = await globTool.execute({ pattern }, ctx());
      expect([pattern, result.isError, result.content.includes("climbs out of it: pass the folder as `path`"), result.content.includes("secret.md")]).toEqual([pattern, true, true, false]);
    }
    expect((await grepTool.execute({ pattern: "TODO", glob: `../${beside}/*` }, ctx())).content).toContain("climbs out of it: pass the folder as `path`");
  });

  test("a pattern from the disk's root is searched from the folder it begins with, where the agent may use that one", async () => {
    const found = await globTool.execute({ pattern: `${root}/src/**/*.ts` }, ctx());
    expect(String(found.content).split("\n").slice(1).sort()).toEqual([join(root, "src", "index.ts"), join(root, "src", "lib", "util.ts")]);
    expect((await globTool.execute({ pattern: `${root}/README.md` }, ctx())).content).toContain("1 file(s)");
    expect((await grepTool.execute({ pattern: "refactor", glob: `${root}/src/*.ts` }, ctx())).content).toContain("index.ts:2: // TODO: refactor");
    for (const pattern of [`${outside}/**/*`, `${outside}/secret.md`, "/*"]) {
      const result = await globTool.execute({ pattern }, ctx());
      expect([pattern, result.isError, result.content.includes("outside the directories you may use"), result.content.includes("secret.md: ")]).toEqual([pattern, true, true, false]);
    }
  });

  test("a link named in the pattern leads only to a folder the agent may use", async () => {
    symlinkSync(outside, join(root, "door"));
    expect((await globTool.execute({ pattern: "door/**/*" }, ctx())).content).toContain("No files matched");
    expect((await globTool.execute({ pattern: "door/**/*" }, { ...ctx(), workspaceRoots: [root, outside] })).content).toContain(join(root, "door", "secret.md"));
  });

  test("a file given as the folder to search is said as one", async () => {
    const result = await globTool.execute({ pattern: "*", path: "README.md" }, ctx());
    expect([result.isError, result.content]).toEqual([true, "`README.md` is a file: `path` is the folder to search."]);
  });

  test("an empty pattern is refused", async () => {
    expect((await globTool.execute({ pattern: "  " }, ctx())).isError).toBe(true);
  });
});

describe("grep", () => {
  test("finds a string with file and line number", async () => {
    const result = await grepTool.execute({ pattern: "TODO" }, ctx());
    expect(result.isError).toBe(false);
    // File and line are the useful part — enough to go straight to `read` with an offset.
    expect(result.content).toMatch(/README\.md:2/);
    expect(result.content).toMatch(/index\.ts:2/);
  });

  test("is case-insensitive by default and exact when asked", async () => {
    expect((await grepTool.execute({ pattern: "todo" }, ctx())).content).toMatch(/TODO/);
    const exact = await grepTool.execute({ pattern: "todo", case_sensitive: true }, ctx());
    expect(exact.content).toContain("No matches");
  });

  test("a glob narrows which files are searched", async () => {
    const result = await grepTool.execute({ pattern: "TODO", glob: "**/*.md" }, ctx());
    expect(result.content).toContain("README.md");
    expect(result.content).not.toContain("index.ts");
  });

  test("never reaches outside the workspace", async () => {
    // The file in `outside` contains the same pattern, so a leak here would show up as a match.
    const result = await grepTool.execute({ pattern: "must never be found" }, ctx());
    expect(result.content).toContain("No matches");
  });

  test("never through a link out of the folder, to a file or to a folder", async () => {
    // A person's folder given to an agent can hold a link to anywhere its owner reads.
    ensureDir(join(outside, "deep"));
    writeFileSync(join(outside, "deep", "more.md"), "TODO: this must never be found either\n");
    symlinkSync(join(outside, "secret.md"), join(root, "docs", "linked.md"));
    symlinkSync(join(outside, "deep"), join(root, "docs", "linked-folder"));
    const found = await grepTool.execute({ pattern: "must never be found" }, ctx());
    expect(found.content).toContain("No matches");
    const listed = await globTool.execute({ pattern: "**/*.md" }, ctx());
    expect(listed.content).not.toContain("linked");
    await expect(readTool.execute({ path: join(root, "docs", "linked.md") }, ctx())).rejects.toThrow("path escapes workspace");
  });

  test("an invalid regex is a result, not a throw", async () => {
    // The model wrote the pattern and can fix it; the engine's own message says what is wrong.
    const result = await grepTool.execute({ pattern: "[unclosed" }, ctx());
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/not a valid regular expression/);
  });

  test("skips a file too large to be source", async () => {
    // A match at byte 900,000 of a minified bundle is not what anyone asked for, and reading it costs
    // the whole file.
    writeFileSync(join(root, "bundle.js"), `${"x".repeat(600 * 1024)}\nTODO in a bundle\n`);
    const result = await grepTool.execute({ pattern: "TODO in a bundle" }, ctx());
    expect(result.content).toContain("No matches");
  });

  test("a binary file does not break the search", async () => {
    writeFileSync(join(root, "blob.bin"), Buffer.from([0, 1, 2, 255, 254]));
    const result = await grepTool.execute({ pattern: "TODO" }, ctx());
    expect(result.isError).toBe(false);
    expect(result.content).toMatch(/README\.md/);
  });

  test("clips a very long matching line instead of dropping it", async () => {
    writeFileSync(join(root, "long.md"), `TODO ${"y".repeat(5000)}\n`);
    const result = await grepTool.execute({ pattern: "TODO", glob: "long.md" }, ctx());
    expect(result.content).toContain("long.md:1");
    expect(result.content.length).toBeLessThan(1000);
  });

  test("of a line too long to show, shows the part that matched, and marks where it is cut", async () => {
    // An answer kept whole is often one line of data: its first characters are the same whatever was looked for.
    const data = `  {"rows":[${Array.from({ length: 4000 }, (_, n) => `{"id":${n},"name":"row ${n}"}`).join(",")}]}`;
    writeFileSync(join(root, "answer.json"), data);
    const shown = async (pattern: string, more: Record<string, unknown> = {}) => {
      const { content } = await grepTool.execute({ pattern, path: "answer.json", ...more }, ctx());
      return String(content).split("\n").at(-1)!;
    };

    const middle = await shown('"id":2718,');
    expect(middle).toMatch(/^answer\.json:1: ….{200}…$/);
    expect(middle).toContain('{"id":2717,"name":"row 2717"},{"id":2718,"name":"row 2718"},{"id":2719,');
    // One with too many ways through it to ask the engine is found at the same place.
    expect(await shown("(\\w+\\W+)+2718,")).toContain('{"id":2718,"name":"row 2718"},{"id":2719,');
    expect(await shown('^\\s*.."rows')).toBe(`answer.json:1: ${data.trim().slice(0, 200)}…`);
    expect(await shown('"row 3999"')).toBe(`answer.json:1: …${data.slice(-200)}`);
    expect(await shown('"id":2718,', { context: 1 })).toMatch(/^ {2}> 1 \| ….{200}…$/);

    // What it is indented by is not shown, and does not count.
    writeFileSync(join(root, "deep.txt"), `${" ".repeat(300)}${"x".repeat(50)}needle${"y".repeat(400)}`);
    const deep = await grepTool.execute({ pattern: "needle", path: "deep.txt" }, ctx());
    expect(String(deep.content).split("\n").at(-1)).toBe(`deep.txt:1: ${"x".repeat(50)}needle${"y".repeat(144)}…`);
  });
});

describe("write refuses to overwrite a file nobody read", () => {
  /**
   * `edit` needs no equivalent guard: a wrong `old_string` simply does not match and nothing happens.
   * `write` replaces the whole file, so an agent working from a half-remembered version can obliterate
   * one in a single call, and the only record is the audit log. Claude Code enforces the same rule.
   */
  test("creating a new file is allowed", async () => {
    const result = await writeTool.execute({ path: "new.md", content: "hello" }, ctx());
    expect(result.isError).toBe(false);
  });

  test("overwriting an unread file is refused, and says what to do", async () => {
    const result = await writeTool.execute({ path: "README.md", content: "wiped" }, ctx());
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/have not read it/);
    expect(result.content).toMatch(/[Uu]se edit/);
    // And the file is untouched.
    expect((await readTool.execute({ path: "README.md" }, ctx())).content).toContain("# Project");
  });

  test("overwriting is allowed once it has been read", async () => {
    const agent = ctx();
    await readTool.execute({ path: "README.md" }, agent);
    expect((await writeTool.execute({ path: "README.md", content: "replaced" }, agent)).isError).toBe(
      false,
    );
  });

  test("a partial read counts", async () => {
    // An agent that has seen part of a file knows it is replacing something, which is the judgement
    // this guard protects.
    const agent = ctx();
    await readTool.execute({ path: "README.md", offset: 1, limit: 1 }, agent);
    expect((await writeTool.execute({ path: "README.md", content: "x" }, agent)).isError).toBe(false);
  });

  test("one agent reading does not entitle another to overwrite", async () => {
    // Two agents can share a workspace root, and what one agent has seen says nothing about the
    // other's context.
    await readTool.execute({ path: "README.md" }, ctx("nouva"));
    const result = await writeTool.execute({ path: "README.md", content: "x" }, ctx("nox"));
    expect(result.isError).toBe(true);
  });

  test("a file this agent just wrote can be written again", async () => {
    const agent = ctx();
    await writeTool.execute({ path: "fresh.md", content: "one" }, agent);
    expect((await writeTool.execute({ path: "fresh.md", content: "two" }, agent)).isError).toBe(false);
  });
});

describe("a workspace root that does not exist", () => {
  /**
   * Found live, and it took both search tools down at once: the per-conversation attachment root is a
   * workspace root from the first turn, but nothing creates the directory until a file is actually
   * stored. `Bun.Glob.scan` threw ENOENT on it and the agent told the user to run `grep` themselves.
   *
   * A directory that is not there has no matches. That is the answer, not a failure — and it also
   * covers a root deleted while a turn is running.
   */
  function ctxWithGhostRoot(): ToolContext {
    return { ...ctx(), workspaceRoots: [root, join(root, "never-created")] } as ToolContext;
  }

  test("glob still returns matches from the roots that do exist", async () => {
    const result = await globTool.execute({ pattern: "**/*.ts" }, ctxWithGhostRoot());
    expect(result.isError).toBe(false);
    expect(result.content).toContain("index.ts");
  });

  test("grep still searches the roots that do exist", async () => {
    const result = await grepTool.execute({ pattern: "TODO" }, ctxWithGhostRoot());
    expect(result.isError).toBe(false);
    expect(result.content).toMatch(/README\.md/);
  });

  test("an empty `path` is none: every folder is searched, not the first alone", async () => {
    const beside = tempDir("search-beside");
    writeFileSync(join(beside, "beside.md"), "TODO: here too\n");
    try {
      const two = { ...ctx(), workspaceRoots: [root, beside] } as ToolContext;
      for (const path of ["", " "]) {
        for (const [name, found] of [["glob", await globTool.execute({ pattern: "**/*.md", path }, two)], ["grep", await grepTool.execute({ pattern: "TODO", path }, two)]] as const) {
          expect({ path, name, both: found.content.includes("beside.md") && found.content.includes("guide.md") }).toEqual({ path, name, both: true });
        }
      }
    } finally {
      removePath(beside);
    }
  });

  test("a missing root alone yields no matches rather than an error", async () => {
    const only = { ...ctx(), workspaceRoots: [join(root, "never-created")] } as ToolContext;
    const result = await globTool.execute({ pattern: "**/*" }, only);
    expect(result.isError).toBe(false);
    expect(result.content).toContain("No files matched");
  });
});

/**
 * Several patterns in one call.
 *
 * The reason is the measured one — a median of 1.00 tool calls per model round trip, and every round
 * trip re-sends the whole conversation — plus something `read`'s `paths` does not buy: the files are
 * read **once** for every pattern. Three symbols across a tree used to be three full passes.
 */
describe("grep with several patterns", () => {
  test("finds all of them in one pass, labelled by which matched", async () => {
    writeFileSync(join(root, "a.ts"), "const alpha = 1;\nconst beta = 2;\n");
    writeFileSync(join(root, "b.ts"), "const gamma = 3;\n");

    const result = await grepTool.execute({ patterns: ["alpha", "gamma"] }, ctx());

    expect(result.isError).toBe(false);
    // The label is what makes a combined result readable: without it the model cannot tell which of
    // its questions a line answers.
    expect(result.content).toContain("[alpha] a.ts:1");
    expect(result.content).toContain("[gamma] b.ts:1");
    expect(result.metadata).toMatchObject({ matches: 2 });
  });

  test("says which patterns found nothing", async () => {
    // The information a model would otherwise spend a round trip discovering. With one list of
    // matches, "my pattern is wrong" and "my pattern has no matches" look identical.
    writeFileSync(join(root, "a.ts"), "const alpha = 1;\n");

    const result = await grepTool.execute({ patterns: ["alpha", "nowhere", "absent"] }, ctx());

    expect(result.content).toContain("no matches at all for");
    expect(result.content).toContain("`nowhere`");
    expect(result.content).toContain("`absent`");
    expect(result.metadata).toMatchObject({ withoutMatches: ["nowhere", "absent"] });
  });

  test("a line matching two patterns is reported once", async () => {
    // The match budget is shared, and a duplicate spends it on nothing.
    writeFileSync(join(root, "a.ts"), "const alphabet = 1;\n");

    const result = await grepTool.execute({ patterns: ["alpha", "bet"] }, ctx());
    expect(result.metadata).toMatchObject({ matches: 1 });
  });

  test("one invalid pattern is named, not blamed on the batch", async () => {
    const result = await grepTool.execute({ patterns: ["fine", "([unclosed"] }, ctx());

    expect(result.isError).toBe(true);
    expect(result.content).toContain("([unclosed");
  });

  test("more patterns than the cap is refused with the number", async () => {
    const result = await grepTool.execute({ patterns: ["a", "b", "c", "d", "e", "f"] }, ctx());
    expect(result.isError).toBe(true);
    expect(result.content).toContain("the limit is 5");
  });

  test("neither pattern nor patterns", async () => {
    const result = await grepTool.execute({}, ctx());
    expect(result.isError).toBe(true);
    expect(result.content).toContain("`patterns` for several");
  });

  test("a single pattern still reads exactly as it did, with no label", async () => {
    writeFileSync(join(root, "a.ts"), "const alpha = 1;\n");

    const result = await grepTool.execute({ pattern: "alpha" }, ctx());
    expect(result.content).toContain("a.ts:1");
    expect(result.content).not.toContain("[alpha]");
  });
});

/**
 * A file named by its path. `path` was a directory to search under and nothing else: given a file, the listing under
 * it was empty and the answer was "No matches ... in 0 file(s)", which reads as a search that found nothing. A model
 * told that a command's long output is kept in a file, and to narrow it with `grep`, was answered so for the file the
 * marker named, and ran the command again to see its output (the prompt bench, on a model that follows the harness).
 */
describe("grep on a file named by its path", () => {
  test("searches that file, with its line numbers, and no other", async () => {
    const result = await grepTool.execute({ pattern: "TODO", path: join(root, "src", "index.ts") }, ctx());
    expect(result.isError).toBe(false);
    expect(result.content.split("\n").at(-1)).toBe("index.ts:2: // TODO: refactor");
    expect(result.content).not.toContain("README.md");
    expect(result.content).not.toContain("guide.md");
  });

  test("a relative path to a file is the same file, and a glob beside it narrows nothing away", async () => {
    const result = await grepTool.execute({ pattern: "todo", path: "docs/guide.md", glob: "**/*.ts", context: 1 }, ctx());
    expect(result.isError).toBe(false);
    expect(result.content).toContain("guide.md:2:");
    expect(result.content).toContain("> 2 | TODO: expand");
  });

  test("a file too large to be source is still searched when it is the one asked for: a command's kept output is large", async () => {
    // Over the limit a walk skips files at, as a kept output of several thousand lines is.
    const kept = join(root, "kept-output.txt");
    writeFileSync(kept, `${"line: nothing here, a row of filler to make this output long enough to matter\n".repeat(9_000)}line 9001: marker: quokka77\n`);
    const result = await grepTool.execute({ pattern: "marker:", path: kept }, ctx());
    expect(result.isError).toBe(false);
    expect(result.content.split("\n").at(-1)).toBe("kept-output.txt:9001: line 9001: marker: quokka77");
    // Met on a walk, the same file is passed over as before, and the answer says how many files it read.
    const walked = await grepTool.execute({ pattern: "marker:" }, ctx());
    expect(walked.content).toStartWith("No matches for `marker:` in 4 file(s)");
  });

  test("nothing found in it is said of the file, as one file read", async () => {
    const result = await grepTool.execute({ pattern: "nowhere-in-it", path: "README.md" }, ctx());
    expect(result).toMatchObject({ isError: false, content: `No matches for \`nowhere-in-it\` in 1 file(s) under ${join(root, "README.md")}.` });
  });

  test("a path that is not there is said as that, never as a search that found nothing", async () => {
    const result = await grepTool.execute({ pattern: "TODO", path: "src/gone.ts" }, ctx());
    expect(result.isError).toBe(true);
    expect(result.content).toBe(`\`src/gone.ts\` does not exist under ${root}: nothing was searched.`);
  });
});

describe("what a search did not look at is said", () => {
  const grep = async (pattern: string) => String((await grepTool.execute({ pattern }, ctx())).content);

  test("files past the first 2,000 of a walk, with matches and without", async () => {
    for (let i = 0; i < 2001; i += 1) writeFileSync(join(root, "docs", `n${i}.txt`), "x\n");
    expect(await grep("must never be found")).toContain("the first 2000 files only");
    expect(await grep("^x$")).toContain("the first 2000 files only");
  });

  test("files too large to be read on a walk", async () => {
    writeFileSync(join(root, "bundle.js"), `needle\n${"x".repeat(600 * 1024)}`);
    expect(await grep("needle")).toContain("passed over 1 file(s) larger than 512KB");
    expect(await grep("TODO")).toContain("passed over 1 file(s)");
  });

  // Root reads any folder, so there is none closed to it.
  test.skipIf(process.getuid?.() === 0)("a folder that may not be read, by its name: what stands beside it is found all the same", async () => {
    // A database's folder a container made: every search of the project it stood in came back empty.
    const closed = ["pgdata", "src/closed", "docs/closed", "docs/shut"].map((folder) => join(root, folder));
    for (const folder of closed.slice(0, 1)) ensureDir(folder);
    chmodSync(closed[0]!, 0o000);
    try {
      expect(await grep("refactor")).toBe(`1 match(es) for \`refactor\` in 4 file(s):\nsrc/index.ts:2: // TODO: refactor\n[\`${closed[0]}\` may not be read: what is in it is missing here]`);
      const found = String((await globTool.execute({ pattern: "**/*.ts" }, ctx())).content).split("\n");
      expect([found[0], ...found.slice(1, -1).sort(), found.at(-1)]).toEqual(["2 file(s) matching `**/*.ts`:", join(root, "src", "index.ts"), join(root, "src", "lib", "util.ts"), `[\`${closed[0]}\` may not be read: what is in it is missing here]`]);
      for (const folder of closed.slice(1)) {
        ensureDir(folder);
        chmodSync(folder, 0o000);
      }
      expect(await grep("never there")).toMatch(/\[`[^`]+`, `[^`]+`, `[^`]+` and 1 more may not be read: what is in them is missing here\]$/);
    } finally {
      for (const folder of closed) if (existsSync(folder)) chmodSync(folder, 0o700);
    }
  });
});
