/**
 * `scripts/test-parts.ts`, `bun run test:parts <parts>`: the suite as several ordinary runs side by side on one
 * machine, each on its share of the files. Run here over a stand-in suite: a folder whose `test` script is one part,
 * which waits until every part has started (so parts run one after another never end), prints its lines and exits as
 * the test told it to.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../../../scripts/test-parts.ts");
const SCRIPTS = (JSON.parse(readFileSync(join(import.meta.dir, "../../../../package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;

/** One part of the stand-in suite: what it was asked, a wait for the others, three lines a moment apart, its exit. */
const PART = `
import { existsSync, readdirSync, writeFileSync } from "node:fs";
const here = import.meta.dir;
const [part, parts] = (process.argv.find((arg) => arg.startsWith("--shard=")) ?? "--shard=0/0").slice(8).split("/").map(Number);
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
writeFileSync(here + "/asked-" + part, process.argv.slice(2).join(" "));
while (readdirSync(here).filter((name) => name.startsWith("asked-")).length < parts) pause(10);
for (let line = 1; line <= 3; line++) {
  console.log("part " + part + " line " + line);
  pause(15);
}
if (existsSync(here + "/red-" + part)) {
  console.error("part " + part + " has a red test");
  process.exit(1);
}
`;

let suite: string;
beforeEach(() => {
  suite = mkdtempSync(join(tmpdir(), "nr-test-parts-suite-"));
  writeFileSync(join(suite, "package.json"), JSON.stringify({ name: "a-stand-in-suite", scripts: { test: "bun part.ts" } }));
  writeFileSync(join(suite, "part.ts"), PART);
});
afterEach(() => rmSync(suite, { recursive: true, force: true }));

const run = (...args: string[]) => spawnSync(process.execPath, ["run", SCRIPT, ...args], { cwd: suite, encoding: "utf8", timeout: 20_000 });
/** The lines the parts themselves printed, in the order the script printed them. */
const partLines = (out: string) => out.split("\n").filter((line) => /^part \d+ (line \d+|has a red test)$/.test(line));

describe("the suite in parts, side by side on one machine", () => {
  test("is `bun run test:parts`, and each part is `bun run test` on its share of the files", () => {
    expect(SCRIPTS["test:parts"]).toBe("bun run scripts/test-parts.ts");
    const ran = run("3");
    expect(ran.status).toBe(0);
    const asked = readdirSync(suite).filter((name) => name.startsWith("asked-")).sort();
    expect(asked).toEqual(["asked-1", "asked-2", "asked-3"]);
    expect(asked.map((name) => readFileSync(join(suite, name), "utf8"))).toEqual(["--shard=1/3", "--shard=2/3", "--shard=3/3"]);
  });

  test("every part runs at once, and each one's output is printed whole: no part's lines among another's", () => {
    // Each part waits for all three to have started: run one after another, the first would never end.
    const ran = run("3");
    expect({ status: ran.status, signal: ran.signal }).toEqual({ status: 0, signal: null });
    const lines = partLines(ran.stdout);
    expect(lines).toHaveLength(9);
    for (let at = 0; at < 9; at += 3) {
      const part = lines[at]!.split(" ")[1];
      expect(lines.slice(at, at + 3)).toEqual([1, 2, 3].map((line) => `part ${part} line ${line}`));
    }
    expect(ran.stdout).toContain("the suite: every part passed");
    expect(ran.stdout.match(/── part \d of 3: passed in \d+ s ──/g)).toHaveLength(3);
  });

  test("a part with a red test fails the whole, says which, and the others are still run to their end and printed", () => {
    writeFileSync(join(suite, "red-2"), "");
    const ran = run("3");
    expect(ran.status).toBe(1);
    expect(partLines(ran.stdout)).toHaveLength(10);
    expect(ran.stdout).toContain("── part 2 of 3: FAILED in ");
    expect(ran.stdout).toContain("part 2 has a red test");
    expect(ran.stdout).toContain("the suite: 1 of 3 parts FAILED (part 2)");
    expect(ran.stdout.match(/── part [13] of 3: passed in /g)).toHaveLength(2);
  });

  test("a number that is not one is a misuse: nothing is run", () => {
    for (const args of [[], ["many"], ["1"], ["2.5"], ["99"]]) {
      const ran = run(...args);
      expect({ args, status: ran.status }).toEqual({ args, status: 2 });
      expect(ran.stderr).toContain("usage: bun run test:parts <parts>");
    }
    expect(readdirSync(suite).filter((name) => name.startsWith("asked-"))).toEqual([]);
  });
});
