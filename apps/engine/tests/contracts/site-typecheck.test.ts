/**
 * The site's Astro pages are typechecked somewhere: `bun run lint:site` (`astro-check`), in `verify` and in CI.
 *
 * `lint:types` leaves `apps/site` to Astro (`NOT_FOR_TSC`), and until 0.7.11 nothing ran Astro's check, so the six
 * pages and their components were typechecked by nothing. It is not in the commit hook for its cost — see
 * `lint-sources.ts` — which makes the two places it does run the ones to hold.
 *
 * The checker is run by its own command and not through `astro check`. Where the checker cannot be loaded, that one asks
 * for it to be installed and ends well, and so it did in every CI run for a week, once an update elsewhere had put a
 * version under the checker that it could not work with. Nothing had looked at a page, and every run was green.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../temp-dirs.ts";

const ROOT = join(import.meta.dir, "../../../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
type Manifest = { scripts: Record<string, string>; devDependencies?: Record<string, string> };
const manifest = JSON.parse(read("package.json")) as Manifest;
const site = JSON.parse(read("apps/site/package.json")) as Manifest;

/** The site's own `check`, run with stand-ins for its two commands: how it ends, and which of them were called. */
function checked(checkerLoads: boolean): { ended: number | null; called: string[] } {
  const dir = tempDir("site-check");
  const bin = join(dir, "node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  const command = (name: string, ends: number) => writeFileSync(join(bin, name), `#!/bin/sh\necho "$(basename "$0") $*" >> "${dir}/called"\nexit ${ends}\n`, { mode: 0o755 });
  // Astro's own command ends well whether or not it could load the checker; the checker's does not.
  command("astro", 0);
  command("astro-check", checkerLoads ? 0 : 1);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "a-site", scripts: { check: site.scripts.check } }));
  const ran = spawnSync(process.execPath, ["run", "check"], { cwd: dir, stdio: "ignore" });
  return { ended: ran.status, called: readFileSync(join(dir, "called"), "utf8").trim().split("\n").map((line) => line.trim()) };
}

describe("the site's pages", () => {
  test("lint:site is the site's own check, with the checker installed", () => {
    expect(manifest.scripts["lint:site"]).toBe("bun run --cwd apps/site check");
    expect(site.devDependencies?.["@astrojs/check"]).toBeDefined();
  });

  test("it writes the types of the pages' content first, then runs the checker", () => {
    expect(checked(true)).toEqual({ ended: 0, called: ["astro sync", "astro-check"] });
  });

  test("a checker that cannot be loaded fails it", () => {
    expect(checked(false).ended).not.toBe(0);
  });

  test("verify runs it, and so does CI", () => {
    expect(manifest.scripts.verify).toContain("bun run lint:site");
    expect(read(".github/workflows/ci.yml")).toMatch(/^\s*- run: bun run lint:site$/m);
  });
});
