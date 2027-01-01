#!/usr/bin/env bun
/**
 * The tests the Pro checks run: the Pro tree's own, and this repository's tests that can come out differently with
 * the private trees checked out.
 *
 *   bun run scripts/pro-half.ts                  # the files, one a line
 *   bun run scripts/pro-half.ts <command…>       # the command, run over them: `bun run test:pro`
 *
 * The Pro checks ran the whole suite once, seventeen hundred of this repository's test files beside the Pro tree's
 * twenty, to an answer the pull request's own check had already given: a test that reads nothing under `internals/`
 * meets the same files in both, and can only fail there for the machine it ran on. That is what it did: twenty
 * minutes of a release's wait, and reds no change had caused.
 *
 * What can differ is told from the code, not kept as a list. From source, nothing under `internals/` is reached by a
 * package's name: `import("nouride-appliance")` and the other plugins resolve only in a Pro build, whose bundler is
 * given them. So a test meets the private trees only by path, and a path names `internals`: in the test, or in
 * something it imports (a lint's script, the build's). The one test that links a plugin into `node_modules` for its
 * own run, to import it by name, names the path it links, and is picked by it. A test is in the Pro half when its file, or any file of this
 * repository its imports reach, names `internals` in its code. Comments do not count: the engine's say where a
 * plugin lives, and by them every test of the engine would be in.
 *
 * Checked against what the tests do, once: every test file run alone with its file accesses traced, the ones that
 * touched `internals/pro` or `internals/nougate` were all among these (pro-half.test.ts holds the list).
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const ROOT = realpathSync(join(import.meta.dir, ".."));
const TEST = /(\.|_)(test|spec)\.[cm]?[jt]sx?$/;
const SOURCE = /\.[cm]?[jt]sx?$/;
const transpilers = { ts: new Bun.Transpiler({ loader: "ts" }), tsx: new Bun.Transpiler({ loader: "tsx" }) };

interface Read {
  /** Whether its code names `internals`, comments apart. */
  names: boolean;
  /** The files of this repository it imports, by path from the root. */
  imports: string[];
}

/** A file as far as this needs it: one that cannot be parsed is read as naming `internals`, so its tests are in. */
function read(root: string, file: string): Read {
  const path = join(root, file);
  // Without its first line where that names an interpreter: the transpiler refuses one, and a script that starts
  // with it was then read as naming `internals` whatever it held, its own imports never followed. And a macro's import
  // as any other: the transpiler runs a macro, cannot find one from a text alone, and refuses the whole file.
  const text = readFileSync(path, "utf8")
    .replace(/^#![^\n]*/, "")
    .replace(/(\bfrom\s*["'][^"'\n]+["'])\s*with\s*\{\s*type:\s*["']macro["']\s*,?\s*\}/g, "$1");
  if (!SOURCE.test(file)) return { names: /\binternals\b/.test(text), imports: [] };
  const transpiler = /x$/.test(file) ? transpilers.tsx : transpilers.ts;
  try {
    const imports: string[] = [];
    for (const { path: specifier } of transpiler.scanImports(text)) {
      let resolved: string;
      try {
        resolved = realpathSync(Bun.resolveSync(specifier, dirname(path)));
      } catch {
        continue;
      }
      const inside = relative(root, resolved);
      if (!inside.startsWith("..") && !inside.includes("node_modules/") && !inside.startsWith("internals/")) imports.push(inside);
    }
    return { names: /\binternals\b/.test(transpiler.transformSync(text)), imports };
  } catch {
    return { names: true, imports: [] };
  }
}

/** This repository's test files that name `internals`, or import a file that does, however far down. */
export function readsPrivateTrees(root: string, tests: readonly string[]): string[] {
  const known = new Map<string, Read>();
  const of = (file: string) => {
    let seen = known.get(file);
    if (!seen) known.set(file, (seen = read(root, file)));
    return seen;
  };
  return tests.filter((test) => {
    const reached = new Set([test]);
    for (const file of reached) {
      const { names, imports } = of(file);
      if (names) return true;
      for (const next of imports) reached.add(next);
    }
    return false;
  });
}

/** Every test file under `apps/` and `packages/` that git tracks: what `bun run test` finds there. */
export function publicTests(root: string): string[] {
  const listed = Bun.spawnSync(["git", "-C", root, "ls-files", "apps", "packages"]);
  if (listed.exitCode !== 0) throw new Error(`git ls-files failed: ${listed.stderr.toString()}`);
  return listed.stdout.toString().split("\n").filter((file) => TEST.test(file)).sort();
}

if (import.meta.main) {
  if (!existsSync(join(ROOT, "internals/pro/package.json"))) {
    console.error("internals/pro is not checked out: the Pro half is run where it is (git submodule update --init)");
    process.exit(1);
  }
  const files = ["./internals/pro/", ...readsPrivateTrees(ROOT, publicTests(ROOT)).map((file) => `./${file}`)];
  const command = process.argv.slice(2);
  if (command.length === 0) console.log(files.join("\n"));
  else process.exitCode = Bun.spawnSync([...command, ...files], { cwd: ROOT, stdio: ["inherit", "inherit", "inherit"] }).exitCode;
}
