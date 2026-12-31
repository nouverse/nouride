/**
 * How long a test may take. Bun's default of five seconds was the only limit, and most of CI's reds were timing: a test
 * that took three seconds on an idle runner went past five on a busy one. The suite runs with thirty (0.8.17), and the
 * tests the review of 2026-11-03 measured at three seconds or more on CI have a timeout of their own, so they keep it
 * when their file is run by hand.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const SCRIPTS = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
const WORKFLOWS = join(ROOT, ".github/workflows");
/** Each is bun's own command behind the script that names a run's failed tests (scripts/test-run.ts). */
const RUN = "bun run scripts/test-run.ts ";

describe("the suite", () => {
  test("gives each test thirty seconds", () => {
    expect(SCRIPTS.test).toStartWith(`${RUN}bun test --isolate --only-failures --timeout=30000 `);
  });

  // Eighteen of the dashboard's test files set a DOM's globals and never take them back. One process ran every
  // file, and the files after them were spared by their order alone: a later file happened to clear what an
  // earlier one left. Run in parts, a part ended its dashboard files on one that leaves `getComputedStyle` behind,
  // and a test of a script that asks the page for it failed on a stand-in node. A fresh global scope for each file
  // (`--isolate`) is what makes a part's result its files' own, whichever files are beside them.
  test("gives each file a global scope of its own: what one file leaves behind, the next never meets", () => {
    for (const script of [SCRIPTS.test, SCRIPTS["test:contracts"]]) expect(script).toStartWith(`${RUN}bun test --isolate `);
    // The Pro half too, which `scripts/pro-half.ts` hands its files to.
    expect(SCRIPTS["test:pro"]).toBe(`bun run scripts/pro-half.ts ${RUN}bun test --isolate --only-failures --timeout=30000`);
    // And the tests that read the site, from `scripts/site-half.ts`.
    expect(SCRIPTS["test:site"]).toBe(`bun run scripts/site-half.ts ${RUN}bun test --isolate --only-failures --timeout=30000`);
  });

  // One file after another on one machine, the suite was a quarter of an hour of every release's wait. It is run in
  // parts, each the suite as it always ran on its share of the files: `bun test --parallel`, tried first, left a
  // worker that never answered on a hosted runner and the run with it, and with every core taken tests that measure
  // time failed.
  test("is run in parts by `--shard`, never on parallel workers; a part's flag goes after the script's own words", () => {
    for (const script of [SCRIPTS.test, SCRIPTS["test:contracts"], SCRIPTS["test:pro"], SCRIPTS["test:site"]]) expect(script).not.toContain("--parallel");
    // `bun run test --shard=1/4` appends the flag: the script ends with what it tests, and a flag after it is the runner's.
    expect(SCRIPTS.test).toEndWith(" --path-ignore-patterns='**/internals/nougate/**'");
    const asked = ["pr.yml", "ci.yml"].map((name) => readFileSync(join(WORKFLOWS, name), "utf8").split("\n").filter((line) => line.includes("--shard") && !line.trim().startsWith("#")).map((line) => line.trim()));
    expect(asked).toEqual([['- run: bun run test --shard="${PART}/4"'], ['- run: bun run test --shard="${PART}/4"']]);
    for (const name of ["pr.yml", "ci.yml"]) {
      const workflow = readFileSync(join(WORKFLOWS, name), "utf8");
      expect(workflow).toContain("        part: [1, 2, 3, 4]\n");
      expect(workflow).toContain("          PART: ${{ matrix.part }}\n");
    }
  });

  test("is run as `bun run test` wherever it runs, never spelled out: verify, every other script, every workflow", () => {
    expect(SCRIPTS.verify).toContain("bun run test");
    // `test:contracts` is what a push runs in CI (ci.yml's `checks`): the contract tests alone, with the same thirty
    // seconds.
    expect(SCRIPTS["test:contracts"]).toStartWith(`${RUN}bun test --isolate --only-failures --timeout=30000 `);
    const scripts = Object.entries(SCRIPTS).filter(([name, script]) => !["test", "test:contracts", "test:pro", "test:site"].includes(name) && /\bbun test\b/.test(script)).map(([name]) => name);
    const steps = readdirSync(WORKFLOWS)
      .filter((name) => name.endsWith(".yml"))
      .flatMap((name) =>
        readFileSync(join(WORKFLOWS, name), "utf8")
          .split("\n")
          .flatMap((line, i) => (/\bbun test\b/.test(line) && !line.trim().startsWith("#") ? [`${name}:${i + 1}`] : [])),
      );
    expect({ scripts, steps }).toEqual({ scripts: [], steps: [] });
  });
});

/** The tests measured at three seconds or more on CI, by file: the slowest took four and a half. */
const SLOW: Record<string, string[]> = {
  "apps/engine/tests/external-agents/cli-secrets.test.ts": [
    "a turn that finds them changed while another works in the CLI waits for that one, and its shell has them",
  ],
  "apps/engine/tests/cli/cli-chat-piped.test.ts": [
    "every line is sent, in order, each after the last was answered",
    "a last line with no newline is sent, and the chat still ends",
    "/quit ends it: nothing after it is sent",
    "the transcript reads as the conversation went: each line, what its turn did, its answer",
    "progress is this conversation's stream — its chat on the dashboard's connection, from now, with the thinking frames",
  ],
  "apps/engine/tests/external-agents/mid-prompt.test.ts": [
    "a CLI that does not offer it is never sent one: the next prompt, once the running one ends",
    "past the hold, sent while the command still runs",
  ],
  "packages/gateways/tests/whatsapp-decisions.test.ts": ["a logout the bridge never confirms is not said to have happened: the phone may still list the number"],
};

describe("a test measured at three seconds or more on CI has a timeout of its own, the suite's", () => {
  for (const [file, names] of Object.entries(SLOW)) {
    for (const name of names) {
      test(name, () => {
        const source = readFileSync(join(ROOT, file), "utf8");
        const start = source.indexOf(`  test(${JSON.stringify(name)}, `);
        expect(start).toBeGreaterThan(-1);
        // Its closing line, at the indentation it opened at: `}, <ms>);` when it has one.
        const own = /^ {2}\}(?:, ([\d_]+))?\);$/m.exec(source.slice(start))?.[1];
        expect({ file, timeout: Number(own?.replaceAll("_", "") ?? 0) }).toEqual({ file, timeout: 30_000 });
      });
    }
  }
});
