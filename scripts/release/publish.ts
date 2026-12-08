#!/usr/bin/env bun
/**
 * Cutting a release, the runbook's steps 5 and 6 as one command (REVIEW B1: about forty hand steps across four
 * repositories, `content/` left out of the runbook, and CI on `main` cancelled or red for a commit already green).
 *
 *   bun run scripts/release/publish.ts vX.Y.Z [--lts | --quiet] [--dry-run]
 *
 * It refuses, naming every reason at once, unless: the checkout is on the release's branch (`releases/vX.Y.Z`, or
 * `lts/<line>` for a long-term patch); the version files and the notes say this version; every tree is clean and
 * pushed; every submodule's pin is on its remote; each `main` can fast-forward to what the release pins (a long-term
 * patch leaves the mains alone); CI passed on the commit; the tag does not exist; and the `gh` here is new enough to
 * be asked for a pull request's checks (`ghRefusal`). A stepping stone leaving the
 * mirror's first page with the release on top is said and stops nothing (`mirror-page.ts`). Then, the order since 0.8.36: it opens the pull request
 * from the release branch to `main` (or takes the one open), asks for the Pro half of the suite beside the pull
 * request's own check (which is the suite on this repository's files), waits for both, merges it with a merge commit,
 * deletes the branch, moves the submodules' `main` to their pins, tags the merge commit (annotated `[quiet]` for a
 * quiet release) and waits for the release run and the public half. The suite is not asked for again on the merge
 * commit where it holds the files the branch held: the same files were tested three times a release, an hour of
 * waiting. Where `main` had more than the branch, the merge is other files, and the suite is asked for on it. A long-term patch has no pull request: its `lts/` branch's commit is tagged `[lts]`. A red check stops it
 * with nothing merged; a new commit on the branch and the same command again take the same pull request. `--dry-run`
 * stops after saying what it would run.
 *
 * Where the release's pull request is merged already (a release prepared up to the merge and left for its tag), the
 * same command, run on `main`, goes on from there: the suite on `main`'s commit unless it has passed on the files that
 * commit holds, the submodules' `main`, the tag, the release runs.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { floorOf, strandedFloors, type MirrorEntry } from "./mirror-page.ts";

const ROOT = new URL("../../", import.meta.url).pathname;
const REPO = "nouverse/nouride";
/** Where the Pro half of a release runs, since the main repository went public (2026-11-06). */
const PRO_REPO = "nouverse/nouride-pro";
const SUBMODULES = ["internals/pro", "internals/nougate"] as const;

export type Mode = "ordinary" | "lts" | "quiet";

export interface PublishFacts {
  tag: string;
  mode: Mode;
  branch: string;
  /** `package.json`'s version, and whether `docs/releases/<tag>.md` exists. */
  version: string;
  notes: boolean;
  /** Paths with uncommitted changes, `<tree>: <path>`. */
  dirty: string[];
  /** The branch's commit, and the remote's for it (null when it was never pushed). */
  head: string;
  pushedHead: string | null;
  /** Per submodule: its pin, whether a remote branch holds it, and whether its `main` can fast-forward to it. */
  pins: { path: string; pin: string; onRemote: boolean; mainFastForwards: boolean }[];
  /** Whether this repository's `main` can fast-forward to `head`. */
  mainFastForwards: boolean;
  /** Whether `ci.yml` passed on `head`. */
  ciGreen: boolean;
  /** What the mirror's first page would say with the release on top: said, never a refusal. */
  stranded: string[];
  tagExists: boolean;
  /**
   * On `main`: the release's pull request, merged already, with its merge commit and whether the checkout holds it;
   * null where none was merged. Left out on a release's own branch.
   */
  merged?: { pr: string; commit: string; held: boolean } | null;
  /** On `main`: whether the whole suite, both halves, passed on the files `head` holds. */
  suiteGreen?: boolean;
  /** On a release's branch: whether the Pro half of the suite passed on the files `head` holds. */
  privateGreen?: boolean;
  /** What `gh --version` printed here, empty where it did not answer. */
  gh: string;
}

/**
 * The oldest `gh` that can be asked everything here: `gh pr checks --json` came with it. An older one answers that
 * question "unknown flag: --json", which reads as checks not listed yet, so the wait for them went on without a word.
 */
const OLDEST_GH = [2, 50, 0] as const;

/** Why the `gh` that answered `gh --version` cannot publish a release, or null where it can. Pure. */
export function ghRefusal(answer: string): string | null {
  const needs = OLDEST_GH.join(".");
  const said = /^gh version (\d+)\.(\d+)\.(\d+)/m.exec(answer);
  if (!said) return `gh did not say its version (\`gh --version\`): the release is published through GitHub's CLI, ${needs} or newer`;
  const has = said.slice(1).map(Number);
  const differs = has.findIndex((part, at) => part !== OLDEST_GH[at]);
  if (differs < 0 || has[differs]! > OLDEST_GH[differs]!) return null;
  return `gh here is ${has.join(".")}, and publishing needs ${needs} or newer: an older one cannot read a pull request's checks (\`gh pr checks --json\`), and the wait for them never ends. Update gh, then run this again`;
}

/** A release whose pull request is merged, published from `main`: the steps before the merge are behind it. */
const fromMain = (f: Pick<PublishFacts, "mode" | "branch">) => f.mode !== "lts" && f.branch === "main";

/** Every reason not to publish, at once: fixing one and running again to meet the next is how a release takes an hour. */
export function refusals(f: PublishFacts): string[] {
  const out: string[] = [];
  const gh = ghRefusal(f.gh);
  if (gh) out.push(gh);
  const version = f.tag.replace(/^v/, "");
  const branch = f.mode === "lts" ? /^lts\/\d+\.\d+$/ : new RegExp(`^releases/${f.tag.replace(/\./g, "\\.")}$`);
  if (fromMain(f)) {
    if (!f.merged) out.push(`the checkout is on main, and no pull request from releases/${f.tag} was merged: check out releases/${f.tag}`);
    else if (!f.merged.held) out.push(`main here does not hold #${f.merged.pr}'s merge commit ${f.merged.commit.slice(0, 8)}: git pull`);
  } else if (!branch.test(f.branch)) out.push(`the checkout is on ${f.branch}, not ${f.mode === "lts" ? "a lts/<line> branch" : `releases/${f.tag}`}`);
  if (f.mode === "lts" && f.branch.startsWith("lts/") && !version.startsWith(`${f.branch.slice(4)}.`)) {
    out.push(`${f.tag} is not on the ${f.branch.slice(4)} line its branch is for`);
  }
  if (f.version !== version) out.push(`package.json says ${f.version}, not ${version}: run ./bump-version ${version}`);
  if (!f.notes) out.push(`docs/releases/${f.tag}.md is missing: the release pages are written from it`);
  for (const path of f.dirty) out.push(`uncommitted: ${path}`);
  if (f.pushedHead === null) out.push(`${f.branch} was never pushed`);
  else if (f.pushedHead !== f.head) out.push(`${f.branch} is not pushed as it stands (here ${f.head.slice(0, 8)}, the remote ${f.pushedHead.slice(0, 8)})`);
  for (const pin of f.pins) {
    if (!pin.onRemote) out.push(`${pin.path}'s pin ${pin.pin.slice(0, 8)} is on no branch of its remote: CI cannot clone it`);
    if (f.mode !== "lts" && !pin.mainFastForwards) out.push(`${pin.path}'s main cannot fast-forward to its pin ${pin.pin.slice(0, 8)}`);
  }
  if (f.mode !== "lts" && !f.mainFastForwards) out.push(`main cannot fast-forward to ${f.branch}: take what main has first (merge, never cherry-pick)`);
  // From `main` the suite is asked for by the command itself, on the commit it tags.
  if (!f.ciGreen && !fromMain(f)) out.push(`ci.yml has not passed on ${f.head.slice(0, 8)}: wait for it, or push and wait`);
  if (f.tagExists) out.push(`${f.tag} already exists`);
  return out;
}

/**
 * What is said beside the plan and stops nothing: a floor whose stepping stone is leaving the mirror's first page
 * (`mirror-page.ts`). A release was held for one with everything else green.
 */
export function notices(f: Pick<PublishFacts, "stranded"> & Partial<Pick<PublishFacts, "mode" | "branch" | "head" | "merged">>): string[] {
  const out = f.stranded.map((problem) => `the mirror: ${problem}`);
  if (f.branch === "main" && f.mode !== "lts" && f.merged && f.head && f.merged.commit !== f.head) {
    out.push(`main is past #${f.merged.pr}'s merge commit ${f.merged.commit.slice(0, 8)}: the tag goes on main's commit ${f.head.slice(0, 8)}`);
  }
  return out;
}

/** What it would run, in order, once nothing refuses: what `--dry-run` says. `<n>` and `<merge>` are read as it goes. */
export function plan(f: Pick<PublishFacts, "tag" | "mode" | "branch" | "pins"> & Partial<Pick<PublishFacts, "head" | "merged" | "suiteGreen" | "privateGreen">>): string[] {
  if (f.mode === "lts") return [`git tag -a ${f.tag} -m "[lts]" ${f.branch}`, `git push origin ${f.tag}`];
  if (fromMain(f) && f.merged && f.head) {
    const at = f.head.slice(0, 8);
    return [
      f.suiteGreen ? `(the suite has passed on the files ${at} holds: not asked for again)` : `gh workflow run ci.yml --repo ${REPO} --ref main, until its run on ${at} has ended green`,
      ...f.pins.map((pin) => `git -C ${pin.path} push origin ${pin.pin}:refs/heads/main`),
      tagLine(f, f.head),
      `git push origin ${f.tag}`,
      LEFT_BRANCHES(f.tag),
    ];
  }
  return [
    `gh pr create --repo ${REPO} --base main --head ${f.branch} --title ${f.tag} --body-file docs/releases/${f.tag}.md (or the one open)`,
    f.privateGreen ? `(the Pro half of the suite has passed on the files ${f.branch} holds: not asked for again)` : `gh workflow run ci.yml --repo ${REPO} --ref ${f.branch} -f half=private, the Pro half of the suite, until its run has ended green`,
    `gh pr checks <n> --repo ${REPO}, until the pull request's own checks (${PR_WORKFLOWS.join(", ")}) are listed and every check has ended, all green`,
    `gh pr merge <n> --repo ${REPO} --merge`,
    `git push origin --delete ${f.branch}`,
    `(the suite is not asked for again where <merge> holds the files ${f.branch} held; where it does not: gh workflow run ci.yml --repo ${REPO} --ref main, until its run on <merge> has ended green)`,
    ...f.pins.map((pin) => `git -C ${pin.path} push origin ${pin.pin}:refs/heads/main`),
    tagLine(f, "<merge>"),
    `git push origin ${f.tag}`,
    LEFT_BRANCHES(f.tag),
  ];
}

/** The plan's line for the submodules' own branches of the release. */
const LEFT_BRANCHES = (tag: string) => `(a submodule's own releases/${tag}, where its tip is the pin: git -C <submodule> push origin --delete releases/${tag})`;

function tagLine(f: Pick<PublishFacts, "tag" | "mode">, at: string): string {
  return f.mode === "ordinary" ? `git tag ${f.tag} ${at}` : `git tag -a ${f.tag} -m "[${f.mode}]" ${at}`;
}

/** How publishing reaches git, `gh` and the clock: the machine's own, or a test's stand-ins. */
export interface PublishIo {
  run: (cmd: string, args: string[]) => { ok: boolean; out: string };
  sleep: (ms: number) => void;
  say: (line: string) => void;
}

/**
 * The workflows whose checks are a pull request's own. A pull request just opened lists the checks of its branch's
 * `ci` runs at once, green from the push, and these a few seconds later: read before they are listed, "every check
 * has ended" was true of a pull request nothing had looked at, and 0.8.45's was merged six seconds after it was opened.
 * `publish.test.ts` holds the names to the workflow files.
 */
export const PR_WORKFLOWS = ["pr", "cla"] as const;

/** How `gh pr checks` is asked to print: a line a check, `workflow<TAB>name<TAB>state`. */
const CHECK_LINES = ["--json", "workflow,name,bucket", "--jq", ".[] | [.workflow, .name, .bucket] | @tsv"];

function checkRows(printed: string): { workflow: string; state: string }[] {
  return printed
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((cells) => cells.length >= 3)
    .map((cells) => ({ workflow: (cells[0] ?? "").trim(), state: (cells[2] ?? "").trim() }));
}

/** The pull request's own workflows with no check listed yet. Pure. */
export function unlistedChecks(printed: string): string[] {
  const listed = new Set(checkRows(printed).map((row) => row.workflow));
  return PR_WORKFLOWS.filter((workflow) => !listed.has(workflow));
}

/**
 * The checks of a pull request as `CHECK_LINES` prints them: red once one failed or was cancelled; green once a check
 * of each of the pull request's own workflows is listed and every check has ended; null while any runs or one of its
 * own is not listed yet. Pure.
 */
export function settledChecks(printed: string): "pass" | "fail" | null {
  const states = checkRows(printed).map((row) => row.state);
  if (states.some((state) => state === "fail" || state === "cancel")) return "fail";
  if (unlistedChecks(printed).length > 0 || states.some((state) => state === "pending")) return null;
  return "pass";
}

/** The number at the end of a pull request's address, as `gh pr create` prints it. */
function prNumber(out: string): string {
  return /\/pull\/(\d+)\s*$/.exec(out.trim())?.[1] ?? "";
}

/** The two halves of the suite: this repository's files, and the same with the private trees checked out. */
export interface Halves {
  public: boolean;
  private: boolean;
}

/**
 * Which halves of the suite have passed, from the jobs that succeeded, each as `<workflow file>:<job>`. The public
 * half is ci.yml's `verify`, the suite asked for, or pr.yml's `checks`, the same suite as a pull request's own check;
 * the Pro half is ci.yml's `verify-private`. A push's `checks` in ci.yml is the lint and the contract tests, and is
 * neither. release.yml reads the same at a tag (`ci-passed.test.ts` holds the two together). Pure.
 */
export function halvesPassed(jobs: readonly string[]): Halves {
  return { public: jobs.includes("ci.yml:verify") || jobs.includes("pr.yml:checks"), private: jobs.includes("ci.yml:verify-private") };
}

/**
 * The commits that hold the files `commit` holds, itself first: each parent of it with the same tree. A pull
 * request's merge commit and the branch it merged, where `main` had nothing the branch lacked: what was tested on one
 * was tested for the other. Read from the checkout, which holds both once fetched.
 */
export function sameFiles(io: Pick<PublishIo, "run">, commit: string): string[] {
  const tree = (of: string) => {
    const read = io.run("git", ["rev-parse", `${of}^{tree}`]);
    return read.ok ? read.out.trim() : "";
  };
  const mine = tree(commit);
  const parents = io.run("git", ["rev-list", "--parents", "-n", "1", commit]).out.trim().split(/\s+/).slice(1);
  return [commit, ...parents.filter((parent) => mine !== "" && tree(parent) === mine)];
}

/** The workflows whose jobs are the suite, by file: ci.yml when it is asked for, pr.yml on a pull request. */
const SUITE_WORKFLOWS = ["ci.yml", "pr.yml"] as const;

/** The jobs that succeeded on any of `commits`, in the suite's workflows, each as `<workflow file>:<job>`. */
export function passedJobs(io: Pick<PublishIo, "run">, commits: readonly string[]): string[] {
  const out: string[] = [];
  for (const commit of commits) {
    for (const workflow of SUITE_WORKFLOWS) {
      const runs = io.run("gh", ["run", "list", "--repo", REPO, "--workflow", workflow, "--commit", commit, "--status", "success", "--json", "databaseId", "--jq", ".[].databaseId"]);
      for (const id of runs.ok ? runs.out.split(/\s+/).filter(Boolean) : []) {
        const jobs = io.run("gh", ["run", "view", id, "--repo", REPO, "--json", "jobs", "--jq", '.jobs[] | select(.conclusion == "success") | .name']);
        if (jobs.ok) out.push(...jobs.out.split("\n").map((name) => name.trim()).filter(Boolean).map((name) => `${workflow}:${name}`));
      }
    }
  }
  return out;
}

/**
 * Publish an ordinary or quiet release through its pull request, or tag a long-term patch: the steps `plan` names, run.
 * Stops at the first that fails, saying which; nothing after it runs. Returns the commit tagged, or null when it stopped.
 */
export function publish(f: PublishFacts, io: PublishIo): string | null {
  const step = (cmd: string, ...args: string[]) => {
    const done = io.run(cmd, args);
    if (!done.ok) io.say(`✗ stopped at: ${[cmd, ...args].join(" ")}`);
    return done;
  };
  if (f.mode === "lts") {
    if (!step("git", "tag", "-a", f.tag, "-m", "[lts]", f.branch).ok || !step("git", "push", "origin", f.tag).ok) return null;
    return f.head;
  }
  if (fromMain(f)) return f.merged ? tagOn(f, io, step, f.head, f.suiteGreen === true) : null;

  const open = io.run("gh", ["pr", "list", "--repo", REPO, "--base", "main", "--head", f.branch, "--state", "open", "--json", "number", "--jq", ".[0].number // empty"]);
  let pr = open.ok ? open.out.trim() : "";
  if (pr) io.say(`the pull request open for ${f.branch}: #${pr}`);
  else {
    const made = step("gh", "pr", "create", "--repo", REPO, "--base", "main", "--head", f.branch, "--title", f.tag, "--body-file", `docs/releases/${f.tag}.md`);
    pr = made.ok ? prNumber(made.out) : "";
    if (!pr) return null;
    io.say(`opened #${pr}`);
  }

  // The Pro half of the suite, beside the pull request's own check, which is the suite on this repository's files:
  // asked for now so the two run together, unless it has passed on the files the branch holds.
  const proSince = f.privateGreen ? "" : isoNow();
  if (proSince && !step("gh", "workflow", "run", "ci.yml", "--repo", REPO, "--ref", f.branch, "-f", "half=private").ok) return null;

  // Up to three hours: the whole suite runs on the pull request, behind whatever else the runners have.
  let checks: "pass" | "fail" | null = null;
  let printed = "";
  for (let i = 0; i < 360 && checks === null; i++) {
    if (i > 0) io.sleep(30_000);
    printed = io.run("gh", ["pr", "checks", pr, "--repo", REPO, ...CHECK_LINES]).out;
    checks = settledChecks(printed);
  }
  if (checks !== "pass") {
    const unlisted = unlistedChecks(printed);
    const never = unlisted.length > 0 ? `✗ #${pr} never listed a check of its own (${unlisted.join(", ")}): nothing is merged` : `✗ the checks of #${pr} never ended`;
    io.say(checks === "fail" ? `✗ a check of #${pr} failed: nothing is merged. Fix it with a new commit on ${f.branch}, then run this again.` : never);
    return null;
  }

  if (proSince) {
    const pro = waitFor(io, REPO, "ci.yml", proSince, f.head);
    if (pro !== "success") {
      io.say(`✗ the Pro half of the suite on ${f.branch}'s commit ${f.head.slice(0, 8)}: ${pro}. Nothing is merged.`);
      return null;
    }
  }

  if (!step("gh", "pr", "merge", pr, "--repo", REPO, "--merge").ok) return null;
  const merge = io.run("gh", ["pr", "view", pr, "--repo", REPO, "--json", "mergeCommit", "--jq", ".mergeCommit.oid"]).out.trim();
  if (!/^[0-9a-f]{40}$/.test(merge)) {
    io.say(`✗ #${pr} was merged, and its merge commit could not be read: tag it by hand (the runbook's step 5)`);
    return null;
  }
  // The repository does not delete a merged branch itself.
  if (!step("git", "push", "origin", "--delete", f.branch).ok) return null;

  // The merge commit holds the files the branch held, where `main` had nothing the branch lacked: both halves have
  // just passed on them, and the suite is not run a second time for a new commit of the same files. Where the merge
  // is other files, nothing ran on them, and the suite is asked for on it. Fetched first: the merge was made on
  // GitHub, and the checkout reads its tree and tags it.
  step("git", "fetch", "-q", "origin");
  const tested = sameFiles(io, merge).includes(f.head);
  io.say(tested ? `#${pr}'s merge commit ${merge.slice(0, 8)} holds the files ${f.branch} held: the suite is not asked for again` : `#${pr}'s merge commit ${merge.slice(0, 8)} holds other files than ${f.branch} did: the suite is asked for on it`);
  return tagOn(f, io, step, merge, tested);
}

/**
 * From a commit of `main` to its tag: the suite on it unless it has passed on the files that commit holds, the
 * submodules' `main` moved to their pins, the tag pushed. The end of a release through its pull request, and the whole
 * of one whose pull request was merged before.
 */
function tagOn(f: PublishFacts, io: PublishIo, step: (cmd: string, ...args: string[]) => { ok: boolean; out: string }, commit: string, suitePassed: boolean): string | null {
  // Files no suite ran on: a tag pushed while that run works builds with its own and was red twice.
  if (!suitePassed) {
    const since = isoNow();
    if (!step("gh", "workflow", "run", "ci.yml", "--repo", REPO, "--ref", "main").ok) return null;
    const suite = waitFor(io, REPO, "ci.yml", since, commit);
    if (suite !== "success") {
      io.say(`✗ ci.yml on main's commit ${commit.slice(0, 8)}: ${suite}. Nothing is tagged.`);
      return null;
    }
  }

  for (const pin of f.pins) if (!step("git", "-C", pin.path, "push", "origin", `${pin.pin}:refs/heads/main`).ok) return null;
  const tag = f.mode === "ordinary" ? ["tag", f.tag, commit] : ["tag", "-a", f.tag, "-m", `[${f.mode}]`, commit];
  if (!step("git", ...tag).ok || !step("git", "push", "origin", f.tag).ok) return null;
  leftBranches(f, io);
  return commit;
}

/**
 * A submodule's own branch of the release, pushed so CI could clone the pin before its `main` held it: deleted once
 * `main` does, as this repository's branch is after its merge. Nine stood in the private repository, one a release,
 * for want of this line. Only where the branch's tip is the pin, so nothing `main` lacks goes with it; after the tag,
 * and never stopping the release: a branch that could not be deleted is said, and is one to delete by hand.
 */
function leftBranches(f: PublishFacts, io: PublishIo): void {
  const branch = `releases/${f.tag}`;
  for (const pin of f.pins) {
    const tip = io.run("git", ["-C", pin.path, "ls-remote", "origin", `refs/heads/${branch}`]).out.trim().split(/\s+/)[0] ?? "";
    if (tip !== pin.pin) continue;
    if (!io.run("git", ["-C", pin.path, "push", "origin", "--delete", branch]).ok) io.say(`! ${pin.path}'s ${branch} could not be deleted: its main holds it, delete it by hand`);
  }
}

/** Now, as GitHub writes a run's `createdAt`. A function so a test can read the order of the calls rather than a time. */
const isoNow = () => new Date().toISOString();

/**
 * The paths `git status --porcelain` names in one tree, as `<tree>: <path>`, the submodules' own entries left to their
 * trees. Each line is two status letters, a space, the path: the leading space of an unstaged change is a column, so
 * the output is never trimmed at its start (a `.github/…` change was said as `github/…`).
 */
export function dirtyPaths(porcelain: string, tree: string): string[] {
  return porcelain
    .split("\n")
    .filter((line) => line.length > 3)
    .map((line) => line.slice(3))
    .filter((path) => !SUBMODULES.some((submodule) => path === submodule))
    .map((path) => `${tree}: ${path}`);
}

/**
 * A command's answer, whole. The buffer is set: the default holds 1 MiB and a command past it reads as failed, which is
 * how the public list of releases, 1.09 MB with thirty releases' notes in it, became "the mirror's page could not be
 * read".
 */
export function run(cmd: string, args: string[], cwd = ROOT): { ok: boolean; out: string } {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, out: (result.stdout ?? "").trimEnd() };
}
const git = (args: string[], cwd = ROOT) => run("git", args, cwd);

function gather(tag: string, mode: Mode): PublishFacts {
  git(["fetch", "-q", "origin"]);
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).out;
  const head = git(["rev-parse", "HEAD"]).out;
  const remote = git(["rev-parse", "--verify", "-q", `origin/${branch}`]);
  const dirty = [ROOT, ...SUBMODULES.map((path) => join(ROOT, path))].flatMap((tree) =>
    dirtyPaths(git(["status", "--porcelain"], tree).out, tree === ROOT ? "." : tree.slice(ROOT.length)),
  );
  const pins = SUBMODULES.map((path) => {
    const cwd = join(ROOT, path);
    git(["fetch", "-q", "origin"], cwd);
    const pin = git(["rev-parse", `HEAD:${path}`]).out;
    return {
      path,
      pin,
      onRemote: git(["branch", "-r", "--contains", pin], cwd).out.length > 0,
      mainFastForwards: git(["merge-base", "--is-ancestor", "origin/main", pin], cwd).ok,
    };
  });
  // One still running is waited for, not refused: asked the moment a push's run was ending, the release was refused
  // for a run that was green seconds later, and the person told to wait and ask again.
  // On `main` only a run that was asked for is waited for: a push there runs the lint and the contract tests, not the
  // suite. Whether the suite passed is read after it, job by job (`halvesPassed`): a run asked for is not always both halves.
  const onMain = mode !== "lts" && branch === "main";
  const ciRuns = () => run("gh", ["api", ciRunsOf(head, onMain), "--jq", '[.workflow_runs[] | (.status + ":" + (.conclusion // ""))] | join(" ")']);
  const runs = suiteRuns(ciRuns, MACHINE, head);
  const listed = run("curl", ["-fsS", "-H", "accept: application/vnd.github+json", "https://api.github.com/repos/nouverse/nouride/releases?per_page=30"]);
  const page: MirrorEntry[] = listed.ok
    ? (JSON.parse(listed.out) as { tag_name: string; draft?: boolean; prerelease?: boolean }[])
        .filter((entry) => !entry.draft)
        .map((entry) => ({ tag: entry.tag_name, floor: floorOf(entry.tag_name), prerelease: entry.prerelease === true }))
    : [];
  if (!page.some((entry) => entry.tag === tag)) page.unshift({ tag, floor: floorOf(tag), prerelease: mode === "quiet" });
  const green = runs.ok && ciOnHead(runs.out) === "green";
  const halves = mode === "lts" ? { public: false, private: false } : halvesPassed(passedJobs(MACHINE, sameFiles(MACHINE, head)));
  return {
    tag,
    mode,
    branch,
    version: (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version,
    notes: existsSync(join(ROOT, "docs/releases", `${tag}.md`)),
    dirty,
    head,
    pushedHead: remote.ok ? remote.out : null,
    pins,
    mainFastForwards: git(["merge-base", "--is-ancestor", "origin/main", head]).ok,
    ciGreen: green,
    stranded: listed.ok ? strandedFloors(page) : ["the mirror's page could not be read"],
    tagExists: git(["rev-parse", "--verify", "-q", `refs/tags/${tag}`]).ok || git(["ls-remote", "--exit-code", "origin", `refs/tags/${tag}`]).ok,
    gh: run("gh", ["--version"]).out,
    ...(onMain ? { merged: mergedPull(tag, (commit) => git(["merge-base", "--is-ancestor", commit, head]).ok), suiteGreen: halves.public && halves.private } : { privateGreen: halves.private }),
  };
}

/** The release's pull request, merged: its number, its merge commit, and whether the checkout holds that commit. */
function mergedPull(tag: string, holds: (commit: string) => boolean): PublishFacts["merged"] {
  const found = run("gh", ["pr", "list", "--repo", REPO, "--base", "main", "--head", `releases/${tag}`, "--state", "merged", "--json", "number,mergeCommit"]);
  return found.ok ? readMerged(found.out, holds) : null;
}

/**
 * What `gh pr list --json number,mergeCommit` prints, read: the first pull request listed, the newest, with its merge
 * commit; null for anything else. gh's JSON is read here, with no jq program: one written with `\(.number)` in a
 * string lost its backslash, gh printed the program's text, and a release merged was said not to be. Pure but for
 * `holds`.
 */
export function readMerged(printed: string, holds: (commit: string) => boolean): PublishFacts["merged"] {
  let rows: unknown;
  try {
    rows = JSON.parse(printed);
  } catch {
    return null;
  }
  const first = (Array.isArray(rows) ? rows[0] : undefined) as { number?: unknown; mergeCommit?: { oid?: unknown } | null } | undefined;
  const commit = first?.mergeCommit?.oid;
  return typeof first?.number === "number" && typeof commit === "string" && /^[0-9a-f]{40}$/.test(commit) ? { pr: String(first.number), commit, held: holds(commit) } : null;
}

/**
 * Where the runs of `ci.yml` on a commit are listed. `askedOnly` leaves the runs a push made out: on `main` those are
 * the lint and the contract tests, and one of them green is not the suite having passed. Pure.
 */
export function ciRunsOf(head: string, askedOnly: boolean): string {
  return `repos/${REPO}/actions/workflows/ci.yml/runs?head_sha=${head}${askedOnly ? "&event=workflow_dispatch" : ""}&per_page=20`;
}

/** How long a run of `ci.yml` still going on the release's commit is waited for, and how often it is asked. */
const CI_WAIT_MS = 40 * 60_000;
const CI_LOOK_MS = 30_000;

/**
 * `ci.yml`'s runs on the commit, read again while one runs — and while a read fails, as `waitFor` reads a run. Taken as
 * no run, a read that failed had the release ask for the suite again; a newer run on the branch cancels the older
 * (`ci.yml`'s concurrency), so `main` showed a cancelled run and the release waited twenty minutes more (0.8.46).
 */
export function suiteRuns(read: () => { ok: boolean; out: string }, io: Pick<PublishIo, "sleep" | "say">, head: string, limitMs = CI_WAIT_MS, lookMs = CI_LOOK_MS): { ok: boolean; out: string } {
  let runs = read();
  for (let waited = 0; (!runs.ok || ciOnHead(runs.out) === "running") && waited < limitMs; waited += lookMs) {
    if (waited === 0) io.say(runs.ok ? `ci.yml is still running on ${head.slice(0, 8)}: waiting for it` : `ci.yml's runs on ${head.slice(0, 8)} could not be read: reading them again`);
    io.sleep(lookMs);
    runs = read();
  }
  return runs;
}

/**
 * `ci.yml` on a commit, from its runs as `status:conclusion` words (`completed:success in_progress:`): green once one
 * passed, running while none has and one has no outcome yet, none where every one has an outcome and none is a pass,
 * or there is none. A run that says it completed and names no outcome yet is not over. Pure.
 */
export function ciOnHead(runs: string): "green" | "running" | "none" {
  const each = runs.trim().split(/\s+/).filter(Boolean).map((word) => word.split(":"));
  if (each.some(([status, conclusion]) => status === "completed" && conclusion === "success")) return "green";
  return each.some(([status, conclusion]) => status !== "completed" || !conclusion) ? "running" : "none";
}

/**
 * A run's state as `gh run view --json status,conclusion` says it (`completed success`): its outcome once it has one,
 * null while it runs or when nothing could be read. Pure.
 */
export function settledRun(view: string): "success" | "failure" | null {
  const [status, conclusion] = view.trim().split(/\s+/);
  if (status !== "completed") return null;
  return conclusion === "success" ? "success" : "failure";
}

/**
 * The newest run of a workflow started since `since` (on `sha` when one is named), waited for: its conclusion, read
 * from the run. A watch's own exit is not: 0.8.18's publish said "release.yml: failure" because a TLS handshake to
 * GitHub timed out under the watch, while the run went on to build the release.
 */
function waitFor(io: PublishIo, repo: string, workflow: string, since: string, sha?: string): string {
  const which = `[.[] | select(.createdAt >= "${since}")${sha ? ` | select(.headSha == "${sha}")` : ""}][0].databaseId // empty`;
  for (let i = 0; i < 360; i++) {
    const found = io.run("gh", ["run", "list", "-R", repo, "--workflow", workflow, "--limit", "10", "--json", "databaseId,createdAt,headSha", "--jq", which]);
    if (found.ok && found.out) {
      for (let tries = 0; tries < 720; tries++) {
        const view = io.run("gh", ["run", "view", found.out, "-R", repo, "--json", "status,conclusion", "--jq", '.status + " " + .conclusion']);
        const settled = settledRun(view.ok ? view.out : "");
        if (settled) return settled;
        io.sleep(30_000);
      }
      return "never finished";
    }
    io.sleep(10_000);
  }
  return "never started";
}

const MACHINE: PublishIo = {
  run: (cmd, args) => run(cmd, args),
  sleep: (ms) => void spawnSync("sleep", [String(ms / 1000)]),
  say: (line) => console.log(line),
};

if (import.meta.main) {
  const tag = process.argv[2] ?? "";
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    console.error("usage: bun run scripts/release/publish.ts vX.Y.Z [--lts | --quiet] [--dry-run]");
    process.exit(2);
  }
  const mode: Mode = process.argv.includes("--lts") ? "lts" : process.argv.includes("--quiet") ? "quiet" : "ordinary";
  const facts = gather(tag, mode);
  const refused = refusals(facts);
  if (refused.length > 0) {
    console.error(`✗ ${tag} is not published:`);
    for (const reason of refused) console.error(`  - ${reason}`);
    process.exit(1);
  }
  for (const notice of notices(facts)) console.log(`! ${notice}`);
  const steps = plan(facts);
  console.log(`${tag}, ${mode}: every check passed. ${process.argv.includes("--dry-run") ? "It would run:" : "Running:"}`);
  for (const step of steps) console.log(`  ${step}`);
  if (process.argv.includes("--dry-run")) process.exit(0);
  const since = isoNow();
  if (publish(facts, MACHINE) === null) process.exit(1);
  console.log("waiting for the release run…");
  const release = waitFor(MACHINE, REPO, "release.yml", since);
  console.log(`release.yml: ${release}`);
  const publicHalf = release === "success" ? waitFor(MACHINE, REPO, "public-release.yml", since) : "not started";
  console.log(`the public half: ${publicHalf}`);
  // The Pro editions, their image and the boxes' update, in the private repository the release starts (2026-11-06).
  const proHalf = release === "success" ? waitFor(MACHINE, PRO_REPO, "release.yml", since) : "not started";
  console.log(`the Pro half: ${proHalf}`);
  process.exit(release === "success" && publicHalf === "success" && proHalf === "success" ? 0 : 1);
}
