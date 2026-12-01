/**
 * What already passed on a commit's files is not run again. `main` takes a release branch by a pull request's merge
 * commit, which holds the files the branch held: on `main` each of a push's jobs in ci.yml is skipped where it passed
 * on that commit or on a parent of it with the same tree. And a tag does not run the whole suite again where it passed
 * on those files: ci.yml's `verify`, which runs when the suite is asked for, or pr.yml's `checks`, the same suite as a
 * pull request's own check. A push runs the lint and the contract tests, never the suite. Both read a job's own
 * conclusion, never a run's: `main`'s run, which skips its jobs, is a successful run too.
 *
 * The suite ran three times a release on the same files, the Pro half twice: an hour of waiting. The two steps are
 * run here as the workflows hold them, over a stand-in for `gh`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const WORKFLOWS = join(import.meta.dir, "../../../../.github/workflows");
const CI = readFileSync(join(WORKFLOWS, "ci.yml"), "utf8");
const RELEASE = readFileSync(join(WORKFLOWS, "release.yml"), "utf8");
/** How both find what passed: the jobs that succeeded, by name, in the successful runs of a commit. */
const BY_JOB = `--jq '.jobs[] | select(.conclusion == "success") | .name'`;
/** How both find the commits that answer: the commit, and each parent of it with the same tree. */
const SAME_FILES = `if [ -n "\${tree}" ] && [ "\${theirs}" = "\${tree}" ]; then same="\${same} \${parent}"; fi`;

/** A workflow's jobs, each its block of lines, by id. */
function jobs(workflow: string): Record<string, string> {
  const lines = workflow.slice(workflow.indexOf("\njobs:\n") + 7).split("\n");
  const out: Record<string, string> = {};
  let current = "";
  for (const line of lines) {
    const header = /^ {2}([a-z][\w-]*):$/.exec(line);
    if (header) current = header[1]!;
    else if (current) out[current] = `${out[current] ?? ""}${line}\n`;
  }
  return out;
}

describe("ci.yml", () => {
  const all = jobs(CI);
  const condition = (id: string): string => /^ {4}if: (.*)$/m.exec(all[id] ?? "")?.[1] ?? "";
  /** What a push runs. `passed` and `changes` decide and run nothing a release depends on. */
  const ON_A_PUSH = ["checks", "helper"];
  /** What runs when asked: the whole suite (its lint, its four parts, the one name for both passed), and the same over the private submodules. */
  const THE_SUITE = ["verify-lint", "verify-suite", "verify"];
  const WHEN_ASKED = [...THE_SUITE, "verify-private"];

  test("has a push's jobs, the suite's, the Pro half, and the two that decide: no other", () => {
    expect(Object.keys(all).toSorted()).toEqual(["changes", "passed", ...ON_A_PUSH, ...WHEN_ASKED].toSorted());
  });

  test("asks what passed only on main, allowed to read the runs, by each job's own conclusion", () => {
    const passed = all.passed ?? "";
    expect(passed).toContain(SAME_FILES);
    expect(passed).toContain("    if: ${{ github.ref == 'refs/heads/main' && github.repository_owner == 'nouverse' }}\n");
    expect(passed).toContain("      actions: read");
    expect(passed).toContain(BY_JOB);
    expect(passed).toContain(`for job in ${ON_A_PUSH.join(" ")}; do`);
  });

  test("skips each of a push's jobs where it passed, and runs it everywhere else: a skipped `passed` does not skip it", () => {
    for (const id of ON_A_PUSH) {
      expect({ id, needs: /^ {4}needs: \[passed[,\]]/m.test(all[id]!) }).toEqual({ id, needs: true });
      // Without a status function GitHub skips a job whose need was skipped: every job off `main` would go.
      expect({ id, cancelled: condition(id).startsWith("${{ !cancelled() && ") }).toEqual({ id, cancelled: true });
      expect({ id, skipped: condition(id).includes(`needs.passed.outputs.${id.replaceAll("-", "_")} != 'yes'`) }).toEqual({ id, skipped: true });
    }
  });

  test("a push runs the lint and the contract tests, never the whole suite", () => {
    const checks = all.checks ?? "";
    expect(condition("checks")).toContain("github.event_name == 'push'");
    for (const step of ["bun run lint:check", "bun run lint:site", "bun run test:contracts"]) expect(checks).toContain(`      - run: ${step}\n`);
    expect(checks).not.toContain("      - run: bun run test\n");
  });

  test("the whole suite runs when asked and only then, with nothing to skip it: a tag reads these two jobs by name", () => {
    expect(CI).toMatch(/^on:\n {2}push:\n(?: .*\n)*? {2}workflow_dispatch:\n/m);
    for (const id of ["verify-lint", "verify-suite", "verify-private"]) expect({ id, needs: /^ {4}needs:/m.test(all[id]!) }).toEqual({ id, needs: false });
    expect(condition("verify-private")).toBe("${{ github.event_name == 'workflow_dispatch' && github.repository_owner == 'nouverse' }}");
    // The Pro half can be asked for alone, beside a pull request's own check, which is these jobs on the same files.
    for (const id of THE_SUITE) expect({ id, condition: condition(id) }).toEqual({ id, condition: "${{ github.event_name == 'workflow_dispatch' && inputs.half != 'private' && github.repository_owner == 'nouverse' }}" });
    expect(CI).toMatch(/^ {2}workflow_dispatch:\n {4}inputs:\n {6}half:\n(?: {8}.*\n)*? {8}options: \[both, private\]\n {8}default: both\n/m);
    // `verify` is the name a tag reads: it runs nothing itself and passes only where the lint and every part did.
    // With no status function in its condition a job whose need failed is skipped, and skipped is not passed.
    expect(all.verify).toContain("    needs: [verify-lint, verify-suite]\n");
    expect(condition("verify")).not.toMatch(/always\(\)|cancelled\(\)|failure\(\)/);
    expect(all["verify-suite"]).toContain("      fail-fast: false\n");
    expect(all["verify-lint"]).toContain("      - run: bun run lint:check\n");
    expect(all["verify-suite"]).toContain('      - run: bun run test --shard="${PART}/4"\n');
    // A push's checks and an asked-for suite on one branch are two answers: neither run cancels the other.
    expect(CI).toContain("  group: ci-${{ github.event_name }}-${{ github.ref }}\n");
  });
});

describe("release.yml", () => {
  test("reads the same: each job's own conclusion in any successful run, not the newest run's", () => {
    const step = RELEASE.slice(RELEASE.indexOf("- name: Did CI already pass on this commit"), RELEASE.indexOf("- name: Is this a quiet release"));
    expect(step).toContain(BY_JOB);
    expect(step).not.toContain(".[0].databaseId");
    expect(step).toContain(SAME_FILES);
  });
});

/** The script of a workflow's step, as the runner would run it: the lines under its `run: |`, their indent taken off. */
function scriptOf(workflow: string, name: string): string {
  const from = workflow.indexOf("        run: |\n", workflow.indexOf(`      - name: ${name}\n`)) + "        run: |\n".length;
  const lines = workflow.slice(from).split("\n");
  const end = lines.findIndex((line) => line.trim() !== "" && !line.startsWith("          "));
  return lines.slice(0, end === -1 ? undefined : end).map((line) => line.slice(10)).join("\n");
}

describe("the two steps, run over a stand-in for gh", () => {
  const [MERGE, BRANCH, MAIN_BEFORE] = ["m".repeat(40), "b".repeat(40), "a".repeat(40)];
  let world: string;
  beforeEach(() => {
    world = mkdtempSync(join(tmpdir(), "ci-passed-"));
    for (const folder of ["bin", "tree", "parents", "runs/ci.yml", "runs/pr.yml", "jobs"]) mkdirSync(join(world, folder), { recursive: true });
    // `gh`, answering from files: a commit's tree and parents, the successful runs of a workflow on a commit, a run's
    // jobs that succeeded. Anything it has no file for is nothing, as GitHub answers for a commit with no runs.
    writeFileSync(
      join(world, "bin/gh"),
      `#!/bin/bash
value() { while [ $# -gt 1 ]; do if [ "$1" = "$want" ]; then echo "$2"; return; fi; shift; done; }
case "$1 $2" in
  "api "*) [ -e "$WORLD/down" ] && exit 1; sha="\${2##*/}"; case "$4" in .tree.sha) cat "$WORLD/tree/$sha" 2>/dev/null ;; *) cat "$WORLD/parents/$sha" 2>/dev/null ;; esac ;;
  "run list") want=--workflow; workflow=$(value "$@"); want=--commit; cat "$WORLD/runs/$workflow/$(value "$@")" 2>/dev/null ;;
  "run view") cat "$WORLD/jobs/$3" 2>/dev/null ;;
esac
exit 0
`,
    );
    chmodSync(join(world, "bin/gh"), 0o755);
  });
  afterEach(() => rmSync(world, { recursive: true, force: true }));

  const put = (path: string, lines: string[]) => writeFileSync(join(world, path), lines.length > 0 ? `${lines.join("\n")}\n` : "");
  /** A pull request's merge commit on `main`: its two parents, and whether it holds the files the branch held. */
  function merged(sameFiles: boolean): void {
    put(`parents/${MERGE}`, [MAIN_BEFORE, BRANCH]);
    put(`tree/${MERGE}`, [sameFiles ? "tree-of-the-branch" : "tree-of-the-two-together"]);
    put(`tree/${BRANCH}`, ["tree-of-the-branch"]);
    put(`tree/${MAIN_BEFORE}`, ["tree-of-main-before"]);
  }
  /** A successful run of a workflow on a commit, and the jobs of it that succeeded. */
  let runs = 0;
  function passedOn(commit: string, workflow: "ci.yml" | "pr.yml", jobs: string[]): void {
    runs += 1;
    const listed = join(world, `runs/${workflow}/${commit}`);
    writeFileSync(listed, `${(() => { try { return readFileSync(listed, "utf8"); } catch { return ""; } })()}${runs}\n`);
    put(`jobs/${runs}`, jobs);
  }
  /** The step's script, run as the runner runs one: what it wrote to its outputs. */
  function outputs(script: string): Record<string, string> {
    const out = join(world, "output");
    writeFileSync(out, "");
    const ran = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
      encoding: "utf8",
      env: { PATH: `${join(world, "bin")}:${process.env.PATH}`, WORLD: world, GITHUB_REPOSITORY: "nouverse/nouride", GITHUB_SHA: MERGE, GITHUB_OUTPUT: out, GH_TOKEN: "none" },
    });
    expect({ status: ran.status, stderr: ran.stderr }).toEqual({ status: 0, stderr: "" });
    return Object.fromEntries(readFileSync(out, "utf8").split("\n").filter(Boolean).map((line) => line.split("=") as [string, string]));
  }
  const atTag = () => outputs(scriptOf(RELEASE, "Did CI already pass on this commit"));
  const onMain = () => outputs(scriptOf(CI, "Which jobs already passed on this commit, or on a parent with the same files"));

  test("a tag on a merge commit that holds the branch's files: the pull request's check and the Pro half asked for beside it are the suite, passed", () => {
    merged(true);
    passedOn(BRANCH, "pr.yml", ["checks"]);
    passedOn(BRANCH, "ci.yml", ["verify-private"]);
    expect(atTag()).toEqual({ ci_green: "yes", ci_private_green: "yes" });
  });

  test("a merge commit of other files answers for itself alone: what passed on the branch was not run on these", () => {
    merged(false);
    passedOn(BRANCH, "pr.yml", ["checks"]);
    passedOn(BRANCH, "ci.yml", ["verify", "verify-private"]);
    expect(atTag()).toEqual({ ci_green: "no", ci_private_green: "no" });
    // The suite asked for on the merge commit itself is the answer then, as before.
    passedOn(MERGE, "ci.yml", ["verify", "verify-private"]);
    expect(atTag()).toEqual({ ci_green: "yes", ci_private_green: "yes" });
  });

  test("a push's checks are not the suite, on the commit or on the branch; and a pull request's check says nothing of the Pro code", () => {
    merged(true);
    passedOn(MERGE, "ci.yml", ["passed", "changes", "checks"]);
    passedOn(BRANCH, "ci.yml", ["changes", "checks"]);
    expect(atTag()).toEqual({ ci_green: "no", ci_private_green: "no" });
    passedOn(BRANCH, "pr.yml", ["checks"]);
    expect(atTag()).toEqual({ ci_green: "yes", ci_private_green: "no" });
  });

  test("a commit whose tree cannot be read answers for itself alone, and the step does not fail", () => {
    merged(true);
    passedOn(BRANCH, "pr.yml", ["checks"]);
    passedOn(BRANCH, "ci.yml", ["verify-private"]);
    writeFileSync(join(world, "down"), "");
    expect(atTag()).toEqual({ ci_green: "no", ci_private_green: "no" });
  });

  test("on main, a push's jobs that passed on the branch are skipped for a merge of the same files, and run for a merge of others", () => {
    merged(true);
    passedOn(BRANCH, "ci.yml", ["changes", "checks"]);
    expect(onMain()).toEqual({ checks: "yes" });
    passedOn(BRANCH, "ci.yml", ["helper"]);
    expect(onMain()).toEqual({ checks: "yes", helper: "yes" });
    merged(false);
    expect(onMain()).toEqual({});
  });
});
