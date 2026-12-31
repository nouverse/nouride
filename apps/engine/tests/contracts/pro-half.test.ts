/**
 * `scripts/pro-half.ts`: which of this repository's tests the Pro checks run beside the Pro tree's own. Told from
 * the code: a test that names `internals`, or imports a file that does. The Pro checks ran the whole suite before,
 * to the answer a pull request's own check had given on the same files.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { publicTests, readsPrivateTrees } from "../../../../scripts/pro-half.ts";

const ROOT = join(import.meta.dir, "../../../..");

/**
 * The test files that touched `internals/pro` or `internals/nougate` when each was run alone with its file
 * accesses traced, the private trees checked out (every test file under `apps/` and `packages/`, once). What
 * the tests do, to hold what the code says against: one of these not picked is a test the Pro checks would no longer
 * run, though its answer can differ there.
 */
const TRACED = [
  "apps/engine/tests/appliance/external.test.ts",
  "apps/engine/tests/contracts/build-flags.test.ts",
  "apps/engine/tests/contracts/build-gateway.test.ts",
  "apps/engine/tests/contracts/check-deps.test.ts",
  "apps/engine/tests/contracts/check-functions.test.ts",
  "apps/engine/tests/contracts/check-pointers.test.ts",
  "apps/engine/tests/contracts/check-seams.test.ts",
  "apps/engine/tests/contracts/check-size.test.ts",
  "apps/engine/tests/contracts/check-timers.test.ts",
  "apps/engine/tests/contracts/error-names.test.ts",
  "apps/engine/tests/contracts/free-maps.test.ts",
  "apps/engine/tests/contracts/no-silent-skips.test.ts",
  "apps/engine/tests/contracts/nougate-host.test.ts",
  "apps/engine/tests/contracts/pipeline-bench-only.test.ts",
  "apps/engine/tests/contracts/pro-gate.test.ts",
  "apps/engine/tests/contracts/public-tree.test.ts",
  "apps/engine/tests/contracts/release-floor.test.ts",
  "apps/engine/tests/contracts/release-notes.test.ts",
  "apps/engine/tests/contracts/release-steps.test.ts",
  "apps/engine/tests/contracts/types-install.test.ts",
  "apps/engine/tests/contracts/workflow-runner.test.ts",
  "apps/engine/tests/daemon/nougate-inproc.test.ts",
  "apps/engine/tests/persona/project-skills.test.ts",
  "apps/engine/tests/web/multi-user-external.test.ts",
  "apps/engine/tests/web/oidc-login.test.ts",
];

describe("the Pro half of the suite", () => {
  const picked = readsPrivateTrees(ROOT, publicTests(ROOT));

  test("holds every test that was seen to read the private trees", () => {
    const here = TRACED.filter((file) => existsSync(join(ROOT, file)));
    expect(here.filter((file) => !picked.includes(file))).toEqual([]);
    // The list is of files that are there: one renamed or removed is taken out of it, not left to pass by absence.
    expect(TRACED.filter((file) => !here.includes(file))).toEqual([]);
  });

  test("is a small part of the suite: a test that reads nothing under internals/ is not in it", () => {
    const all = publicTests(ROOT);
    expect(all.length).toBeGreaterThan(1_000);
    // One file every test of the server reaches, read as naming them, trebled the half and stayed under a tenth.
    expect(picked.length).toBeLessThan(all.length / 20);
    // The dashboard's tests and the runtime's read none of it.
    expect(picked.filter((file) => file.startsWith("apps/dashboard/") || file.startsWith("packages/runtime/"))).toEqual([]);
  });
});

describe("a test is picked", () => {
  let root: string;
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "nr-pro-half-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const pickedOf = (...tests: string[]) => readsPrivateTrees(root, tests);

  test("when its own code names internals, in a path or put together", () => {
    write("a.test.ts", 'import { join } from "node:path";\nexport const pro = join("internals", "pro");\n');
    write("b.test.ts", "export const path = `${process.cwd()}/internals/nougate`;\n");
    expect(pickedOf("a.test.ts", "b.test.ts")).toEqual(["a.test.ts", "b.test.ts"]);
  });

  test("when a file it imports does, however far down, and by a dynamic import too", () => {
    write("lib/reads.ts", 'export const PRO = "internals/pro";\n');
    write("lib/through.ts", 'export * from "./reads.ts";\n');
    write("far.test.ts", 'import { PRO } from "./lib/through.ts";\nexport const seen = PRO;\n');
    write("lazy.test.ts", 'export const load = () => import("./lib/through.ts");\n');
    write("alone.test.ts", 'export const nothing = "apps/engine";\n');
    expect(pickedOf("far.test.ts", "lazy.test.ts", "alone.test.ts")).toEqual(["far.test.ts", "lazy.test.ts"]);
  });

  // The engine's own files say where a plugin lives, in their comments: by those, every test of the engine was in.
  test("not for a comment that names it, its own or an imported file's", () => {
    write("lib/says.ts", "/** The rules live in internals/pro/packages/multi-user. */\nexport const local = 1;\n");
    write("c.test.ts", '// reads nothing under internals/\nimport { local } from "./lib/says.ts";\nexport const seen = local;\n');
    expect(pickedOf("c.test.ts")).toEqual([]);
  });

  test("not for a type it imports, which is gone before the test runs; and files that import each other end", () => {
    write("lib/types.ts", 'export type Pro = "internals/pro";\nexport const PATH = "internals/pro";\n');
    write("lib/one.ts", 'import { two } from "./two.ts";\nexport const one = () => two;\n');
    write("lib/two.ts", 'import { one } from "./one.ts";\nexport const two = () => one;\n');
    write("d.test.ts", 'import type { Pro } from "./lib/types.ts";\nimport { one } from "./lib/one.ts";\nexport const seen: Pro | typeof one = one;\n');
    expect(pickedOf("d.test.ts")).toEqual([]);
  });

  // Twenty-two of the scripts start with their interpreter's line, which the transpiler refuses: each was read as
  // naming internals whatever it held, and what it imported was never followed.
  test("by what a script holds past its interpreter's line: not picked for the line, and its imports are followed", () => {
    write("scripts/plain.ts", '#!/usr/bin/env bun\nexport const words = ["apps"];\n');
    write("scripts/reads.ts", '#!/usr/bin/env bun\nexport { PRO } from "../lib/pro.ts";\n');
    write("lib/pro.ts", 'export const PRO = "internals/pro";\n');
    write("plain.test.ts", 'import { words } from "./scripts/plain.ts";\nexport const seen = words;\n');
    write("reads.test.ts", 'import { PRO } from "./scripts/reads.ts";\nexport const seen = PRO;\n');
    expect(pickedOf("plain.test.ts", "reads.test.ts")).toEqual(["reads.test.ts"]);
  });

  test("by what a file holds that takes a value from a macro: not picked for that, and the macro's own file is followed", () => {
    write("lib/plain.macro.ts", 'export const text = () => "words";\n');
    write("lib/pro.macro.ts", 'export const text = () => "internals/pro";\n');
    for (const name of ["plain", "pro"]) {
      write(`lib/${name}.ts`, `import { text } from "./${name}.macro.ts" with { type: "macro" };\nexport const TEXT = text();\n`);
      write(`${name}.test.ts`, `import { TEXT } from "./lib/${name}.ts";\nexport const seen = TEXT;\n`);
    }
    expect(pickedOf("plain.test.ts", "pro.test.ts")).toEqual(["pro.test.ts"]);
  });

  test("when it cannot be read as code: in, not left out on a guess", () => {
    write("broken.test.ts", "export const = ;\n");
    expect(pickedOf("broken.test.ts")).toEqual(["broken.test.ts"]);
  });
});
