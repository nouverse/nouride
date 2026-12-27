#!/usr/bin/env bun
/**
 * A pull request that changes the site or the documentation alone, and the tests it is held to.
 *
 *   bun run scripts/site-half.ts                       # the test files, one a line
 *   bun run scripts/site-half.ts <command…>            # the command, run over them: `bun run test:site`
 *   bun run scripts/site-half.ts --changed <a> <b>     # writes site=yes or site=no to $GITHUB_OUTPUT (pr.yml)
 *
 * Eight minutes of a link's change went to the whole suite, whose tests of the engine and the dashboard read no page
 * of the manual. The tests that do are the contract tests, all of them, and the few elsewhere whose code names the
 * site's folder or a document at the root: told from the code, as `pro-half.ts` does, so a new one is in by itself.
 *
 * Yes only where every changed file is one of the site's or the documentation's. Files that cannot be listed, or none,
 * are a no: the whole suite is never skipped by a guess. A file moved out of the code is a change of the code, so a
 * rename is read as its two paths.
 */

import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const CONTRACTS = "apps/engine/tests/contracts/";

/** What the site is made of but what it installs, the documents, and the contract tests that are the site's own. */
const SITE = [/^apps\/site\/(?!package\.json$)/, /^docs\//, /^[^/]+\.md$/, /^apps\/engine\/tests\/contracts\/site-[^/]+\.test\.ts$/];

export function siteOnly(paths: readonly string[] | null): boolean {
  return paths !== null && paths.length > 0 && paths.every((path) => SITE.some((rule) => rule.test(path)));
}

/** Whether a test's code, comments apart, names the site's folder or a document of this repository. */
export function readsSite(code: string): boolean {
  const said = code.split("\n").filter((line) => !/^\s*(\/\/|\/?\*)/.test(line)).join("\n");
  return /(?:apps|\.\.)\/site\b|["'`/]docs\/[A-Z][A-Z_.a-z]*\.md\b|\b(?:GETTING_STARTED|CONTRIBUTING)\.md\b/.test(said);
}

export function siteTests(): string[] {
  const listed = Bun.spawnSync(["git", "ls-files", "--", "apps/*.test.ts", "apps/*.test.tsx", "packages/*.test.ts", "packages/*.test.tsx"], { cwd: ROOT });
  if (listed.exitCode !== 0) throw new Error(`the test files could not be listed: ${listed.stderr.toString().trim()}`);
  const files = listed.stdout.toString().split("\n").filter(Boolean);
  return files.filter((file) => file.startsWith(CONTRACTS) || readsSite(readFileSync(join(ROOT, file), "utf8")));
}

/** The paths between two commits, a rename as both of its own; null where git cannot say. */
function changedPaths(before: string, after: string): string[] | null {
  const said = Bun.spawnSync(["git", "diff", "--name-only", "--no-renames", "-z", before, after, "--"], { cwd: ROOT });
  return said.exitCode === 0 ? said.stdout.toString().split("\0").filter(Boolean) : null;
}

if (import.meta.main) {
  const [first, ...rest] = process.argv.slice(2);
  if (first === "--changed") {
    const paths = changedPaths(rest[0] ?? "", rest[1] ?? "");
    const site = siteOnly(paths) ? "yes" : "no";
    console.log(`${paths === null ? "the changed files could not be listed" : `${paths.length} changed file(s)`}: site=${site}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `site=${site}\n`);
  } else if (first === undefined) {
    console.log(siteTests().join("\n"));
  } else {
    const ran = Bun.spawnSync([first, ...rest, ...siteTests().map((file) => `./${file}`)], { cwd: ROOT, stdio: ["inherit", "inherit", "inherit"] });
    process.exit(ran.exitCode ?? 1);
  }
}
