/**
 * `scripts/site-half.ts` and the two jobs of pr.yml it decides: a pull request that changes the site or the
 * documentation alone is held to the tests that read them, and every other one to the whole suite. The two mistakes
 * that matter are a change of the code taken for one of the site, and a release that reads the small run as the whole.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readsSite, siteOnly, siteTests } from "../../../../scripts/site-half.ts";

const ROOT = join(import.meta.dir, "../../../..");
const PR = readFileSync(join(ROOT, ".github/workflows/pr.yml"), "utf8");
const job = (id: string) => new RegExp(`\\n  ${id}:\\n([\\s\\S]*?)(?=\\n  [A-Za-z0-9_-]+:\\n|$)`).exec(PR.slice(PR.indexOf("\njobs:")))?.[1] ?? "";

describe("which change is the site's alone", () => {
  test("pages, the landing page, documents and the site's own contract tests", () => {
    for (const path of ["apps/site/src/content/docs/en/docs/deployment/pro.mdx", "apps/site/src/components/Landing.astro", "apps/site/astro.config.mjs", "docs/CONTRIBUTING.md", "README.md", "apps/engine/tests/contracts/site-contrast.test.ts"]) {
      expect({ path, site: siteOnly([path]) }).toEqual({ path, site: true });
    }
  });

  test("not the code, what is installed, a workflow, a skill, or one such file among pages", () => {
    for (const path of ["apps/engine/src/index.ts", "apps/dashboard/src/main.tsx", "apps/site/package.json", "bun.lock", "package.json", "scripts/install.sh", ".github/workflows/pr.yml", "content/skills/slides/SKILL.md", "packages/shared/README.md", "internals/pro", "apps/engine/tests/contracts/pull-request-workflows.test.ts"]) {
      expect({ path, site: siteOnly(["README.md", path]) }).toEqual({ path, site: false });
    }
  });

  test("files that are not known, or none, are not it", () => {
    expect(siteOnly(null)).toBe(false);
    expect(siteOnly([])).toBe(false);
  });
});

describe("the answer pr.yml reads", () => {
  /** A repository of one commit and a second on it, and what the script writes for the two. */
  function answers(change: (write: (path: string, text: string) => void, git: (...args: string[]) => void) => void, from = "HEAD^1"): string {
    const dir = mkdtempSync(join(tmpdir(), "nouride-site-half-"));
    try {
      const git = (...args: string[]) => {
        const ran = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, encoding: "utf8" });
        if (ran.status !== 0) throw new Error(ran.stderr);
      };
      const write = (path: string, text: string) => {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      };
      write("scripts/site-half.ts", readFileSync(join(ROOT, "scripts/site-half.ts"), "utf8"));
      write("apps/engine/src/a.ts", "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n");
      write("README.md", "one\n");
      git("init", "-q");
      git("add", ".");
      git("commit", "-qm", "one");
      change(write, git);
      git("add", ".");
      git("commit", "-qm", "two");
      write("out", "");
      const ran = spawnSync(process.execPath, ["run", "scripts/site-half.ts", "--changed", from, "HEAD"], { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: join(dir, "out") } });
      expect(ran.status).toBe(0);
      return readFileSync(join(dir, "out"), "utf8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test("yes for a page, no for a page and a line of code", () => {
    expect(answers((write) => write("apps/site/src/content/docs/en/a b.md", "page\n"))).toBe("site=yes\n");
    expect(answers((write) => { write("README.md", "two\n"); write("apps/engine/src/a.ts", "export const a = 2;\n"); })).toBe("site=no\n");
  });

  test("a file moved out of the code into the docs is a change of the code", () => {
    expect(answers((write, git) => { write("docs/keep.md", "\n"); git("mv", "apps/engine/src/a.ts", "docs/a.ts"); })).toBe("site=no\n");
  });

  test("a commit that is not there is a no", () => {
    expect(answers((write) => write("README.md", "two\n"), "0123456789012345678901234567890123456789")).toBe("site=no\n");
  });
});

describe("the tests it is held to", () => {
  const picked = siteTests();

  test("every contract test, and those elsewhere that read a page or a document", () => {
    const contracts = readdirSync(join(ROOT, "apps/engine/tests/contracts")).filter((name) => name.endsWith(".test.ts")).map((name) => `apps/engine/tests/contracts/${name}`);
    // This file is here before git knows it, on the machine it is written on.
    expect(contracts.filter((file) => !picked.includes(file) && !file.endsWith("/site-half.test.ts"))).toEqual([]);
    for (const file of ["apps/dashboard/tests/mount-license.test.ts", "apps/engine/tests/cli/users-reset.test.ts", "apps/engine/tests/tools/connector-ask.test.ts"]) expect(picked).toContain(file);
    expect(picked.filter((file) => !file.includes("/contracts/")).length).toBeLessThan(40);
  });

  test("the site's folder in a comment is not a test that reads it", () => {
    expect(readsSite('const page = join(ROOT, "apps/site/src/consts.mjs");')).toBe(true);
    expect(readsSite("// as apps/site says\n/** in docs/DEPLOY.md */\nconst a = 1;")).toBe(false);
  });
});

describe("pr.yml", () => {
  test("the suite runs unless the answer is yes, and the site's job only on a yes", () => {
    expect(job("suite")).toContain("    needs: [changes]\n    if: ${{ needs.changes.outputs.site != 'yes' && github.repository_owner == 'nouverse' }}\n");
    expect(job("site")).toContain("    needs: [changes]\n    if: ${{ needs.changes.outputs.site == 'yes' && github.repository_owner == 'nouverse' }}\n");
    expect(job("site")).toContain("      - run: bun run --cwd apps/site build\n      - run: bun run test:site\n");
  });

  test("a release's pull request is never asked, so it waits on the whole suite", () => {
    expect(job("changes")).toContain("        if: ${{ !startsWith(github.head_ref, 'releases/') }}\n        run: bun run scripts/site-half.ts --changed HEAD^1 HEAD\n");
    expect(job("changes")).toContain("          fetch-depth: 2\n");
  });

  test("`checks`, which a release reads as the whole suite, does not stand for the site's job", () => {
    expect(job("checks")).toContain("    needs: [lint, suite]\n");
  });
});
