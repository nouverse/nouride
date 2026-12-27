/**
 * `scripts/release/publish.ts`: what it refuses before a tag, every reason at once, and what it runs once nothing does,
 * with `gh` and `git` stood in for: the release's pull request opened (or the open one taken), the Pro half of the
 * suite asked for beside its own check, both waited for, merged with a merge commit, the branch deleted, the tag on
 * the merge. The suite is not asked for a second time on the merge commit where it holds the files the branch held:
 * the same files were tested three times a release. A long-term patch has no pull request and is tagged `[lts]` on
 * its branch; a quiet release is tagged `[quiet]`.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ciRunsOf, dirtyPaths, halvesPassed, notices, passedJobs, plan, publish, readMerged, refusals, run, sameFiles, settledRun, type PublishFacts, type PublishIo, ciOnHead, suiteRuns } from "../../../../scripts/release/publish.ts";
import { checksUnread, ghRefusal, PR_WORKFLOWS, settledChecks, unlistedChecks } from "../../../../scripts/release/pull-checks.ts";

const PIN = (path: string, pin: string) => ({ path, pin, onRemote: true, mainFastForwards: true });
const READY: PublishFacts = {
  tag: "v0.8.18",
  mode: "ordinary",
  branch: "releases/v0.8.18",
  version: "0.8.18",
  notes: true,
  licenseCopy: [],
  dirty: [],
  head: "a".repeat(40),
  pushedHead: "a".repeat(40),
  pins: [PIN("internals/pro", "b".repeat(40)), PIN("internals/nougate", "c".repeat(40))],
  mainFastForwards: true,
  ciGreen: true,
  stranded: [],
  tagExists: false,
  gh: "gh version 2.106.1 (2026-12-04)\nhttps://github.com/cli/cli/releases/tag/v2.106.1",
};

describe("publishing a release", () => {
  test("a ready release is refused nothing, and its dry run names the pull request's steps before the tag", () => {
    expect(refusals(READY)).toEqual([]);
    expect(plan(READY)).toEqual([
      "gh pr create --repo nouverse/nouride --base main --head releases/v0.8.18 --title v0.8.18 --body-file docs/releases/v0.8.18.md (or the one open)",
      "gh workflow run ci.yml --repo nouverse/nouride --ref releases/v0.8.18 -f half=private, the Pro half of the suite, until its run has ended green",
      "gh pr checks <n> --repo nouverse/nouride, until the pull request's own checks (pr, cla) are listed and every check has ended, all green",
      "gh pr merge <n> --repo nouverse/nouride --merge",
      "git push origin --delete releases/v0.8.18",
      "(the suite is not asked for again where <merge> holds the files releases/v0.8.18 held; where it does not: gh workflow run ci.yml --repo nouverse/nouride --ref main, until its run on <merge> has ended green)",
      `git -C internals/pro push origin ${"b".repeat(40)}:refs/heads/main`,
      `git -C internals/nougate push origin ${"c".repeat(40)}:refs/heads/main`,
      "git tag v0.8.18 <merge>",
      "git push origin v0.8.18",
      "(a submodule's own releases/v0.8.18, where its tip is the pin: git -C <submodule> push origin --delete releases/v0.8.18)",
    ]);
    // The Pro half that passed on the branch's files already (the suite asked for on a candidate) is not asked for twice.
    expect(plan({ ...READY, privateGreen: true })[1]).toBe("(the Pro half of the suite has passed on the files releases/v0.8.18 holds: not asked for again)");
  });

  test("every reason is said at once", () => {
    const said = refusals({
      ...READY,
      branch: "releases/v0.8.19",
      version: "0.8.17",
      notes: false,
      licenseCopy: ["the License page's copy of the editions has no picture of pro: bun run scripts/release/license-copy.ts"],
      dirty: ["internals/pro: docs/rfc/README.md"],
      pushedHead: "e".repeat(40),
      pins: [{ path: "internals/pro", pin: "b".repeat(40), onRemote: false, mainFastForwards: false }],
      mainFastForwards: false,
      ciGreen: false,
      stranded: ["v0.8.0 upgrades only from 0.7.28, …"],
      tagExists: true,
    });
    expect(said).toEqual([
      "the checkout is on releases/v0.8.19, not releases/v0.8.18",
      "package.json says 0.8.17, not 0.8.18: run ./bump-version 0.8.18",
      "docs/releases/v0.8.18.md is missing: the release pages are written from it",
      "the License page's copy of the editions has no picture of pro: bun run scripts/release/license-copy.ts",
      "uncommitted: internals/pro: docs/rfc/README.md",
      "releases/v0.8.19 is not pushed as it stands (here aaaaaaaa, the remote eeeeeeee)",
      "internals/pro's pin bbbbbbbb is on no branch of its remote: CI cannot clone it",
      "internals/pro's main cannot fast-forward to its pin bbbbbbbb",
      "main cannot fast-forward to releases/v0.8.19: take what main has first (merge, never cherry-pick)",
      "ci.yml has not passed on aaaaaaaa: wait for it, or push and wait",
      "v0.8.18 already exists",
    ]);
  });

  // A release was held for a stone still on the mirror's page, with everything else green.
  test("a stepping stone leaving the mirror's page is said beside the plan and refuses nothing", () => {
    const leaving = { ...READY, stranded: ["v0.8.0 upgrades only from 0.7.28, …"] };
    expect(refusals(leaving)).toEqual([]);
    expect(notices(leaving)).toEqual(["the mirror: v0.8.0 upgrades only from 0.7.28, …"]);
    expect(notices(READY)).toEqual([]);
  });

  test("a branch never pushed is said so", () => {
    expect(refusals({ ...READY, pushedHead: null })).toEqual(["releases/v0.8.18 was never pushed"]);
  });

  test("a long-term patch: from its lts/ branch, the mains left alone, tagged [lts]", () => {
    const lts: PublishFacts = { ...READY, tag: "v1.0.8", mode: "lts", branch: "lts/1.0", version: "1.0.8", mainFastForwards: false, pins: READY.pins.map((pin) => ({ ...pin, mainFastForwards: false })) };
    expect(refusals(lts)).toEqual([]);
    expect(plan(lts)).toEqual(['git tag -a v1.0.8 -m "[lts]" lts/1.0', "git push origin v1.0.8"]);
    expect(refusals({ ...lts, tag: "v1.1.1", version: "1.1.1" })).toEqual(["v1.1.1 is not on the 1.0 line its branch is for"]);
    expect(refusals({ ...lts, branch: "releases/v1.0.8" })).toEqual(["the checkout is on releases/v1.0.8, not a lts/<line> branch"]);
  });

  test("a quiet release moves the mains and is tagged [quiet]", () => {
    expect(plan({ ...READY, mode: "quiet" }).slice(-3, -1)).toEqual(['git tag -a v0.8.18 -m "[quiet]" <merge>', "git push origin v0.8.18"]);
  });
});

/**
 * A release was published on a machine whose `gh` was older than `gh pr checks --json`. Asked for the pull request's
 * checks it answered "unknown flag: --json", which read as checks not listed yet, and the command waited without a
 * word. Both answers below are copied from the program: the older build's and a current one's.
 */
describe("the gh that is asked", () => {
  const OLD = "gh version 2.46.0 (2024-03-20)\nhttps://github.com/cli/cli/releases/tag/v2.46.0";

  test("one older than `gh pr checks --json` is refused at the start, by its version and the one needed", () => {
    expect(ghRefusal(READY.gh)).toBeNull();
    expect(ghRefusal(OLD)).toBe(
      "gh here is 2.46.0, and publishing needs 2.50.0 or newer: an older one cannot read a pull request's checks (`gh pr checks --json`), and the wait for them never ends. Update gh, then run this again",
    );
    expect(refusals({ ...READY, gh: OLD })).toEqual([ghRefusal(OLD)!]);
    expect(refusals(READY)).toEqual([]);
  });

  test("the line is the version that first had it: that one passes, the one before it does not, and a number is read as a number", () => {
    const answering = (version: string) => ghRefusal(`gh version ${version} (2024-05-29)\nhttps://github.com/cli/cli/releases/tag/v${version}`);
    expect(answering("2.50.0")).toBeNull();
    expect(answering("2.49.2")).toStartWith("gh here is 2.49.2, and publishing needs 2.50.0 or newer");
    // 2.106 is past 2.50, though "1" sorts before "5"; and a major past 2 is past it whatever follows.
    expect(answering("2.106.0")).toBeNull();
    expect(answering("3.0.0")).toBeNull();
    expect(answering("1.99.9")).toStartWith("gh here is 1.99.9");
  });

  test("a gh that is not there, or says nothing that is a version, is refused too", () => {
    for (const nothing of ["", "bash: gh: command not found"]) {
      expect(ghRefusal(nothing)).toBe("gh did not say its version (`gh --version`): the release is published through GitHub's CLI, 2.50.0 or newer");
    }
  });
});

describe("what is uncommitted", () => {
  test("a path is read whole, the first line's leading space a column, not something to trim", () => {
    expect(dirtyPaths(" M .github/workflows/release.yml\nA  scripts/release/publish.ts\n?? notes.md", ".")).toEqual([
      ".: .github/workflows/release.yml",
      ".: scripts/release/publish.ts",
      ".: notes.md",
    ]);
  });

  test("a submodule's own entry is left to its tree, which is read on its own", () => {
    expect(dirtyPaths(" M internals/pro\n M internals/nougate", ".")).toEqual([]);
  });
});

describe("waiting for a run", () => {
  // Asked while a push's run was ending, the release was refused for a run green seconds later.
  test("ci on the release's commit: green once one run passed, running while none has and one is not over, none otherwise", () => {
    expect(ciOnHead("completed:success")).toBe("green");
    // The push's checks green, the asked-for suite still going: green is green.
    expect(ciOnHead("in_progress: completed:success")).toBe("green");
    expect(ciOnHead("in_progress:")).toBe("running");
    expect(ciOnHead("queued: completed:failure")).toBe("running");
    expect(ciOnHead("completed:failure completed:cancelled")).toBe("none");
    expect(ciOnHead("")).toBe("none");
    // A run that says it completed and names no outcome yet is not over: waited for, not refused.
    expect(ciOnHead("completed:")).toBe("running");
  });

  test("its outcome is the run's own, read once it completed: a watch cut off by the network is no failure (0.8.18)", () => {
    expect(settledRun("completed success")).toBe("success");
    expect(settledRun("completed failure")).toBe("failure");
    expect(settledRun("completed cancelled")).toBe("failure");
    // Still running, or nothing read (the TLS handshake that timed out): watched again, never called failed.
    expect(settledRun("in_progress ")).toBeNull();
    expect(settledRun("queued ")).toBeNull();
    expect(settledRun("")).toBeNull();
  });
});

const MERGE = "d".repeat(40);

/**
 * `gh` and `git` as a script: each call is answered by the first rule whose words it starts with (a rule's answer may
 * be a list, one a call, the last kept), and every call is recorded. A call no rule names succeeds and prints nothing.
 */
function stood(rules: Rules) {
  const calls: string[] = [];
  const said: string[] = [];
  const left = new Map(rules.map(([words, answer]) => [words, Array.isArray(answer) ? [...answer] : [answer]]));
  const io: PublishIo = {
    run: (cmd, args) => {
      const line = [cmd, ...args].join(" ");
      calls.push(line);
      const words = rules.find(([start]) => line.startsWith(start))?.[0];
      const answers = words ? left.get(words)! : [];
      const answer = (answers.length > 1 ? answers.shift() : answers[0]) ?? {};
      return { ok: answer.ok ?? true, out: answer.out ?? "", ...(answer.err ? { err: answer.err } : {}) };
    },
    sleep: () => {},
    say: (line) => void said.push(line),
  };
  /** The calls that change something, in order: what was asked of GitHub and pushed. Reads are left out. */
  const acts = () => calls.filter((line) => !/^(gh (pr (list|checks|view)|run (list|view))|git rev-(parse|list)|git -C \S+ ls-remote)\b/.test(line));
  return { io, calls, said, acts };
}

/** The branch's own `ci` runs, green from its push: what a pull request lists the moment it is opened. */
const BRANCH_CI = "ci\tchanges\tpass\nci\tchecks\tpass\nci\tverify\tskipping";
const GREEN = `${BRANCH_CI}\npr\tchecks\tpass\ncla\tcla\tpass`;
/** `main` before the merge, and the merge commit's two parents: that commit, then the release branch's. */
const BASE = "9".repeat(40);
type Answer = { ok?: boolean; out?: string; err?: string };
type Rules = [string, Answer | Answer[]][];
/** The checkout after the merge: the merge commit holds the files the branch held, `main` having had nothing more. */
const SAME_FILES: Rules = [
  [`git rev-list --parents -n 1 ${MERGE}`, { out: `${MERGE} ${BASE} ${READY.head}` }],
  [`git rev-parse ${MERGE}^{tree}`, { out: "tree-of-the-release" }],
  [`git rev-parse ${READY.head}^{tree}`, { out: "tree-of-the-release" }],
  [`git rev-parse ${BASE}^{tree}`, { out: "tree-of-main-before" }],
];
/** And where `main` had a commit the branch lacked: the merge is files nothing was run on. */
const OTHER_FILES: Rules = [[`git rev-parse ${MERGE}^{tree}`, { out: "tree-of-the-two-together" }], ...SAME_FILES.filter(([words]) => !words.startsWith(`git rev-parse ${MERGE}`))];
const ON_ITS_WAY: Rules = [
  ...SAME_FILES,
  ["gh pr list", { out: "" }],
  ["gh pr create", { out: "https://github.com/nouverse/nouride/pull/41\n" }],
  ["gh pr checks", [{ ok: false, out: "" }, { out: BRANCH_CI }, { ok: false, out: `${BRANCH_CI}\npr\tchecks\tpending\ncla\tcla\tpass` }, { out: GREEN }]],
  ["gh pr view", { out: `${MERGE}\n` }],
  ["gh run list", { out: "777" }],
  ["gh run view", [{ out: "in_progress " }, { out: "completed success" }]],
];

describe("publishing through the release's pull request, gh stood in for", () => {
  test("opened, the Pro half asked for beside its checks, both waited for, merged with a merge commit, the branch deleted, then the tag: no suite a second time on the same files", () => {
    const gh = stood(ON_ITS_WAY);
    expect(publish(READY, gh.io)).toBe(MERGE);
    expect(gh.acts()).toEqual([
      "gh pr create --repo nouverse/nouride --base main --head releases/v0.8.18 --title v0.8.18 --body-file docs/releases/v0.8.18.md",
      "gh workflow run ci.yml --repo nouverse/nouride --ref releases/v0.8.18 -f half=private",
      "gh pr merge 41 --repo nouverse/nouride --merge",
      "git push origin --delete releases/v0.8.18",
      "git fetch -q origin",
      `git -C internals/pro push origin ${"b".repeat(40)}:refs/heads/main`,
      `git -C internals/nougate push origin ${"c".repeat(40)}:refs/heads/main`,
      `git tag v0.8.18 ${MERGE}`,
      "git push origin v0.8.18",
    ]);
    // Asked four times: nothing listed yet, the branch's green runs alone (a release was merged here), its own check running,
    // all green.
    expect(gh.calls.filter((line) => line.startsWith("gh pr checks 41"))).toHaveLength(4);
    expect(gh.calls.find((line) => line.startsWith("gh pr checks 41"))).toContain("--json workflow,name,bucket");
    // The one run waited for is the Pro half's, on the branch's commit, and it has ended before anything is merged.
    const waited = gh.calls.filter((line) => line.startsWith("gh run list"));
    expect(waited).toHaveLength(1);
    expect(waited[0]).toContain(`select(.headSha == "${READY.head}")`);
    expect(gh.calls.findLastIndex((line) => line.startsWith("gh run view"))).toBeLessThan(gh.calls.findIndex((line) => line.startsWith("gh pr merge")));
    expect(gh.said.at(-1)).toBe("#41's merge commit dddddddd holds the files releases/v0.8.18 held: the suite is not asked for again");
  });

  test("where main had more than the branch, the merge is other files: the suite is asked for on it and waited for on that commit", () => {
    const gh = stood([...OTHER_FILES, ...ON_ITS_WAY.filter(([words]) => !words.startsWith("git rev-"))]);
    expect(publish(READY, gh.io)).toBe(MERGE);
    expect(gh.acts().slice(3)).toEqual([
      "git push origin --delete releases/v0.8.18",
      "git fetch -q origin",
      "gh workflow run ci.yml --repo nouverse/nouride --ref main",
      `git -C internals/pro push origin ${"b".repeat(40)}:refs/heads/main`,
      `git -C internals/nougate push origin ${"c".repeat(40)}:refs/heads/main`,
      `git tag v0.8.18 ${MERGE}`,
      "git push origin v0.8.18",
    ]);
    expect(gh.calls.filter((line) => line.startsWith("gh run list")).at(-1)).toContain(`select(.headSha == "${MERGE}")`);
    expect(gh.said.at(-1)).toBe("#41's merge commit dddddddd holds other files than releases/v0.8.18 did: the suite is asked for on it");
    // A checkout that cannot say what either holds is not taken as the same files.
    const blind = stood(ON_ITS_WAY.filter(([words]) => !words.startsWith("git rev-")));
    expect(publish(READY, blind.io)).toBe(MERGE);
    expect(blind.acts()).toContain("gh workflow run ci.yml --repo nouverse/nouride --ref main");
  });

  test("the Pro half that has passed on the branch's files is not asked for again, and nothing is waited for but the pull request's checks", () => {
    const gh = stood(ON_ITS_WAY);
    expect(publish({ ...READY, privateGreen: true }, gh.io)).toBe(MERGE);
    expect(gh.acts().some((line) => line.startsWith("gh workflow run"))).toBe(false);
    expect(gh.calls.some((line) => line.startsWith("gh run"))).toBe(false);
  });

  test("the Pro half red: nothing is merged, deleted or tagged", () => {
    const gh = stood([["gh run view", { out: "completed failure" }], ...ON_ITS_WAY.filter(([words]) => words !== "gh run view")]);
    expect(publish(READY, gh.io)).toBeNull();
    expect(gh.acts()).toEqual([
      "gh pr create --repo nouverse/nouride --base main --head releases/v0.8.18 --title v0.8.18 --body-file docs/releases/v0.8.18.md",
      "gh workflow run ci.yml --repo nouverse/nouride --ref releases/v0.8.18 -f half=private",
    ]);
    expect(gh.said.at(-1)).toBe("✗ the Pro half of the suite on releases/v0.8.18's commit aaaaaaaa: failure. Nothing is merged.");
  });

  test("a pull request already open for the branch is taken, not opened again", () => {
    const gh = stood([["gh pr list", { out: "38\n" }], ...ON_ITS_WAY.filter(([words]) => words !== "gh pr list")]);
    expect(publish(READY, gh.io)).toBe(MERGE);
    expect(gh.acts().filter((line) => line.startsWith("gh pr"))).toEqual(["gh pr merge 38 --repo nouverse/nouride --merge"]);
  });

  test("a red check stops it before the merge: nothing merged, deleted or tagged, and the person told how to go on", () => {
    const gh = stood([["gh pr checks", { ok: false, out: `${BRANCH_CI}\npr\tchecks\tfail\ncla\tcla\tpass` }], ...ON_ITS_WAY.filter(([words]) => words !== "gh pr checks")]);
    expect(publish(READY, gh.io)).toBeNull();
    expect(gh.acts()).toEqual([
      "gh pr create --repo nouverse/nouride --base main --head releases/v0.8.18 --title v0.8.18 --body-file docs/releases/v0.8.18.md",
      "gh workflow run ci.yml --repo nouverse/nouride --ref releases/v0.8.18 -f half=private",
    ]);
    expect(gh.said.at(-1)).toContain("nothing is merged");
  });

  /**
   * What an older `gh` answers `gh pr checks --json`, copied from the program (the official 2.46.0 build): nothing
   * printed, a failed exit, these words. Read as checks not listed yet, it was asked again every half minute for up to
   * three hours while every check was green.
   */
  const UNKNOWN_FLAG = "unknown flag: --json\n\nUsage:  gh pr checks [<number> | <url> | <branch>] [flags]\n\nFlags:\n      --fail-fast          Exit watch mode on first check failure";

  test("a read of the checks that keeps failing ends the run with gh's own words: nothing is merged, deleted or tagged", () => {
    const gh = stood([["gh pr checks", { ok: false, out: "", err: UNKNOWN_FLAG }], ...ON_ITS_WAY.filter(([words]) => words !== "gh pr checks")]);
    expect(publish(READY, gh.io)).toBeNull();
    expect(gh.calls.filter((line) => line.startsWith("gh pr checks")).length).toBe(3);
    expect(gh.acts()).toEqual([
      "gh pr create --repo nouverse/nouride --base main --head releases/v0.8.18 --title v0.8.18 --body-file docs/releases/v0.8.18.md",
      "gh workflow run ci.yml --repo nouverse/nouride --ref releases/v0.8.18 -f half=private",
    ]);
    // Said at the first failure, so nobody watches a wait that says nothing, and again where it ends.
    expect(gh.said).toContain("! the checks of #41 could not be read, and gh says: unknown flag: --json. Asking again.");
    expect(gh.said.at(-1)).toBe("✗ the checks of #41 could not be read 3 times in a row, and gh says: unknown flag: --json. Nothing is merged: once gh answers, run this again, and it takes #41 as it stands.");
  });

  test("one read that fails is said and asked again: a connection cut once does not end three hours of waiting", () => {
    const cut = { ok: false, out: "", err: 'Post "https://api.github.com/graphql": net/http: TLS handshake timeout' };
    const gh = stood([["gh pr checks", [cut, { out: BRANCH_CI }, cut, cut, { out: GREEN }]], ...ON_ITS_WAY.filter(([words]) => words !== "gh pr checks")]);
    expect(publish(READY, gh.io)).toBe(MERGE);
    // Each one is said. Two in a row after a good read are counted from that read, so they are not the end.
    expect(gh.said.filter((line) => line.startsWith("! the checks of #41 could not be read")).length).toBe(3);
    expect(gh.said.some((line) => line.startsWith("✗"))).toBe(false);
  });

  test("a pull request with no check yet is waited for without a word, and rows printed beside a failed exit are read", () => {
    expect(checksUnread({ ok: true, out: GREEN })).toBeNull();
    // gh's own words for a pull request nothing has run on yet, from its source.
    expect(checksUnread({ ok: false, out: "", err: "no checks reported on the 'releases/v0.8.18' branch" })).toBeNull();
    expect(checksUnread({ ok: false, out: BRANCH_CI })).toBeNull();
    expect(checksUnread({ ok: false, out: "", err: UNKNOWN_FLAG })).toBe("unknown flag: --json");
    expect(checksUnread({ ok: false, out: "" })).toBe("nothing");
    const gh = stood([["gh pr checks", [{ ok: false, out: "", err: "no checks reported on the 'releases/v0.8.18' branch" }, { out: GREEN }]], ...ON_ITS_WAY.filter(([words]) => words !== "gh pr checks")]);
    expect(publish(READY, gh.io)).toBe(MERGE);
    expect(gh.said.filter((line) => line.includes("could not be read"))).toEqual([]);
  });

  test("the suite red on a merge commit of other files: merged, and never tagged", () => {
    // The Pro half passes on the branch; the suite asked for on the merge is the run that fails.
    const gh = stood([...OTHER_FILES, ["gh run view", [{ out: "completed success" }, { out: "completed failure" }]], ...ON_ITS_WAY.filter(([words]) => words !== "gh run view" && !words.startsWith("git rev-"))]);
    expect(publish(READY, gh.io)).toBeNull();
    expect(gh.acts().some((line) => line.startsWith("git tag") || line.startsWith("git push origin v0.8.18"))).toBe(false);
    expect(gh.acts()).toContain("gh pr merge 41 --repo nouverse/nouride --merge");
    expect(gh.said.at(-1)).toContain("Nothing is tagged");
  });

  test("a quiet release is tagged [quiet] on the merge; a long-term patch has no pull request at all", () => {
    const quiet = stood(ON_ITS_WAY);
    publish({ ...READY, mode: "quiet" }, quiet.io);
    expect(quiet.acts().at(-2)).toBe(`git tag -a v0.8.18 -m [quiet] ${MERGE}`);
    const lts = stood([]);
    expect(publish({ ...READY, tag: "v1.0.8", mode: "lts", branch: "lts/1.0" }, lts.io)).toBe(READY.head);
    expect(lts.calls).toEqual(["git tag -a v1.0.8 -m [lts] lts/1.0", "git push origin v1.0.8"]);
  });
});

describe("what a command answers", () => {
  // The public list of releases grew past 1 MiB with thirty releases' notes in it, and the read was taken as a failure.
  test("is read whole past a megabyte, and still says a command that failed", () => {
    const long = run(process.execPath, ["-e", "process.stdout.write('x'.repeat(2_000_000))"]);
    expect([long.ok, long.out.length]).toEqual([true, 2_000_000]);
    expect(run(process.execPath, ["-e", "process.exit(3)"]).ok).toBe(false);
  });
});

describe("a pull request's checks", () => {
  test("green once its own checks are listed and all have ended; red on a failure or a cancel; waited for while one runs", () => {
    expect(settledChecks(GREEN)).toBe("pass");
    expect(settledChecks(`${BRANCH_CI}\npr\tchecks\tfail\ncla\tcla\tpending`)).toBe("fail");
    expect(settledChecks(`${BRANCH_CI}\npr\tchecks\tcancel\ncla\tcla\tpass`)).toBe("fail");
    expect(settledChecks(`${BRANCH_CI}\npr\tchecks\tpending\ncla\tcla\tpass`)).toBeNull();
    expect(settledChecks("")).toBeNull();
  });

  test("the branch's green runs alone are not the pull request's checks: 0.8.45's was merged on them, six seconds old", () => {
    expect(settledChecks(BRANCH_CI)).toBeNull();
    expect(unlistedChecks(BRANCH_CI)).toEqual(["pr", "cla"]);
    // One of its own listed and the other not yet: still waited for, and the one missing is named.
    expect(settledChecks(`${BRANCH_CI}\ncla\tcla\tpass`)).toBeNull();
    expect(unlistedChecks(`${BRANCH_CI}\ncla\tcla\tpass`)).toEqual(["pr"]);
    expect(settledChecks(`${BRANCH_CI}\npr\tchecks\tpass`)).toBeNull();
    // A job of `ci` named as the pull request's workflow is, is not it: the workflow is read, never the job's name.
    expect(settledChecks("ci\tpr\tpass\nci\tcla\tpass")).toBeNull();
    // A red run of the branch is a red check whether or not the pull request's own are listed yet.
    expect(settledChecks("ci\tchecks\tfail")).toBe("fail");
  });

  test("a pull request that never lists a check of its own is not merged, and the person is told which", () => {
    const gh = stood([["gh pr checks", { out: `${BRANCH_CI}\ncla\tcla\tpass` }], ...ON_ITS_WAY.filter(([words]) => words !== "gh pr checks")]);
    expect(publish(READY, gh.io)).toBeNull();
    expect(gh.acts()).toEqual([
      "gh pr create --repo nouverse/nouride --base main --head releases/v0.8.18 --title v0.8.18 --body-file docs/releases/v0.8.18.md",
      "gh workflow run ci.yml --repo nouverse/nouride --ref releases/v0.8.18 -f half=private",
    ]);
    expect(gh.said.at(-1)).toBe("✗ #41 never listed a check of its own (pr): nothing is merged");
  });

  test("the workflows waited for are the ones the repository has, by the names their files give them", () => {
    const root = join(import.meta.dir, "../../../..");
    for (const workflow of PR_WORKFLOWS) {
      const text = readFileSync(join(root, ".github/workflows", `${workflow}.yml`), "utf8");
      expect(text).toMatch(new RegExp(`^name: ${workflow}$`, "m"));
      // Both run for a pull request into `main`: renamed, or moved off pull requests, the release would wait three hours.
      expect(text).toMatch(/^ {2}pull_request(_target)?:/m);
    }
  });
});

const ON_MAIN: PublishFacts = { ...READY, branch: "main", ciGreen: false, head: MERGE, pushedHead: MERGE, merged: { pr: "41", commit: MERGE, held: true }, suiteGreen: false };

describe("a release whose pull request is merged already, published from main", () => {
  test("is refused nothing, and its plan is the suite on main's commit, the submodules' main, the tag", () => {
    expect(refusals(ON_MAIN)).toEqual([]);
    expect(plan(ON_MAIN)).toEqual([
      "gh workflow run ci.yml --repo nouverse/nouride --ref main, until its run on dddddddd has ended green",
      `git -C internals/pro push origin ${"b".repeat(40)}:refs/heads/main`,
      `git -C internals/nougate push origin ${"c".repeat(40)}:refs/heads/main`,
      `git tag v0.8.18 ${MERGE}`,
      "git push origin v0.8.18",
      "(a submodule's own releases/v0.8.18, where its tip is the pin: git -C <submodule> push origin --delete releases/v0.8.18)",
    ]);
    expect(plan({ ...ON_MAIN, suiteGreen: true })[0]).toBe("(the suite has passed on the files dddddddd holds: not asked for again)");
    expect(notices(ON_MAIN)).toEqual([]);
  });

  test("on main with no pull request of the release merged, or without its merge commit, it is refused and says what to do", () => {
    expect(refusals({ ...ON_MAIN, merged: null })).toEqual(["the checkout is on main, and no pull request from releases/v0.8.18 was merged: check out releases/v0.8.18"]);
    expect(refusals({ ...ON_MAIN, merged: { pr: "41", commit: MERGE, held: false } })).toEqual(["main here does not hold #41's merge commit dddddddd: git pull"]);
    // What a release needs on its branch it needs here too: the version, the notes, a pushed and clean tree, no tag.
    expect(refusals({ ...ON_MAIN, version: "0.8.17", notes: false, pushedHead: "e".repeat(40), tagExists: true })).toHaveLength(4);
    // And a long-term patch is never read as this: `main` is not its branch.
    expect(refusals({ ...ON_MAIN, mode: "lts", tag: "v1.0.8", version: "1.0.8" })[0]).toBe("the checkout is on main, not a lts/<line> branch");
  });

  test("the suite is asked for on main, waited for on that commit, then the tag: no pull request is opened, merged or deleted", () => {
    const gh = stood(ON_ITS_WAY);
    expect(publish(ON_MAIN, gh.io)).toBe(MERGE);
    expect(gh.acts()).toEqual([
      "gh workflow run ci.yml --repo nouverse/nouride --ref main",
      `git -C internals/pro push origin ${"b".repeat(40)}:refs/heads/main`,
      `git -C internals/nougate push origin ${"c".repeat(40)}:refs/heads/main`,
      `git tag v0.8.18 ${MERGE}`,
      "git push origin v0.8.18",
    ]);
    expect(gh.calls.some((line) => line.startsWith("gh pr"))).toBe(false);
    expect(gh.calls.find((line) => line.startsWith("gh run list"))).toContain(`select(.headSha == "${MERGE}")`);
  });

  test("a suite that has passed on the files the commit holds is not asked for again", () => {
    const gh = stood(ON_ITS_WAY);
    expect(publish({ ...ON_MAIN, suiteGreen: true }, gh.io)).toBe(MERGE);
    expect(gh.acts()[0]).toBe(`git -C internals/pro push origin ${"b".repeat(40)}:refs/heads/main`);
    expect(gh.calls.some((line) => line.startsWith("gh workflow run") || line.startsWith("gh run"))).toBe(false);
  });

  test("the suite red on main's commit: nothing is tagged and no main is moved", () => {
    const gh = stood([["gh run view", { out: "completed failure" }], ...ON_ITS_WAY.filter(([words]) => words !== "gh run view")]);
    expect(publish(ON_MAIN, gh.io)).toBeNull();
    expect(gh.acts()).toEqual(["gh workflow run ci.yml --repo nouverse/nouride --ref main"]);
    expect(gh.said.at(-1)).toContain("Nothing is tagged");
  });

  test("main past the merge commit: the tag goes on main's commit, and that is said", () => {
    const past = { ...ON_MAIN, head: "e".repeat(40), pushedHead: "e".repeat(40) };
    expect(refusals(past)).toEqual([]);
    expect(notices(past)).toEqual(["main is past #41's merge commit dddddddd: the tag goes on main's commit eeeeeeee"]);
    expect(plan(past).at(-3)).toBe(`git tag v0.8.18 ${"e".repeat(40)}`);
    const gh = stood(ON_ITS_WAY);
    expect(publish(past, gh.io)).toBe("e".repeat(40));
    expect(gh.calls.find((line) => line.startsWith("gh run list"))).toContain(`select(.headSha == "${"e".repeat(40)}")`);
  });

  test("on main only a suite that was asked for counts: a push's run there is the lint and the contract tests", () => {
    expect(ciRunsOf(MERGE, true)).toBe(`repos/nouverse/nouride/actions/workflows/ci.yml/runs?head_sha=${MERGE}&event=workflow_dispatch&per_page=20`);
    expect(ciRunsOf(MERGE, false)).toBe(`repos/nouverse/nouride/actions/workflows/ci.yml/runs?head_sha=${MERGE}&per_page=20`);
    // And the workflow still runs the suite only when asked: were `verify` moved to pushes, this filter would hide it.
    const ci = readFileSync(join(import.meta.dir, "../../../..", ".github/workflows/ci.yml"), "utf8");
    expect(ci).toMatch(/^ {2}verify:\n(?: {4}.*\n)*? {4}if: \$\{\{ github\.event_name == 'workflow_dispatch'/m);
  });

  test("the merged pull request is read from what gh prints, and anything else is none", () => {
    // gh's own answer to `pr list --state merged --json number,mergeCommit`, copied from a real one.
    const printed = `[{"mergeCommit":{"oid":"${MERGE}"},"number":41}]\n`;
    expect(readMerged(printed, () => true)).toEqual({ pr: "41", commit: MERGE, held: true });
    expect(readMerged(printed, () => false)).toEqual({ pr: "41", commit: MERGE, held: false });
    // The newest comes first: a release merged twice (a fix after its first merge) is tagged from the later one.
    expect(readMerged(`[{"mergeCommit":{"oid":"${"f".repeat(40)}"},"number":42},{"mergeCommit":{"oid":"${MERGE}"},"number":41}]`, () => true)?.pr).toBe("42");
    for (const none of ["[]", "", "not json", `[{"number":41,"mergeCommit":null}]`, `[{"number":41,"mergeCommit":{"oid":"abc"}}]`, `{"number":41}`, `41 ${MERGE}`, `[{"mergeCommit":{"oid":"${MERGE}"}}]`, `[{"number":"41","mergeCommit":{"oid":"${MERGE}"}}]`]) expect(readMerged(none, () => true)).toBeNull();
  });

  test("gh is asked for the merged pull request in a form no shell or string escape can change", () => {
    // A dry run on main, the release's pull request merged, said none was: the question was a jq program written
    // "\(.number)" in a JavaScript string, which drops the backslash, and gh printed the program's text. The reader's
    // test fed it the right text by hand. gh is asked for JSON alone now, and the reader reads that.
    const source = readFileSync(join(import.meta.dir, "../../../..", "scripts/release/publish.ts"), "utf8");
    const asked = source.split("\n").find((line) => line.includes('"--state", "merged"')) ?? "";
    expect(asked).toContain('"--json", "number,mergeCommit"]');
    expect(asked).not.toContain("--jq");
  });
});

describe("the suite's runs on the commit, read before the release", () => {
  test("a read that fails is read again, not taken for no run: the release asked for another, which cancelled the one running", () => {
    const answers = [{ ok: false, out: "" }, { ok: true, out: "in_progress:" }, { ok: true, out: "completed:success" }];
    const said: string[] = [];
    const slept: number[] = [];
    const runs = suiteRuns(() => answers.shift()!, { sleep: (ms) => void slept.push(ms), say: (line) => void said.push(line) }, "abcdef1234", 120_000, 30_000);
    expect(runs).toEqual({ ok: true, out: "completed:success" });
    expect(slept).toEqual([30_000, 30_000]);
    expect(said).toEqual(["ci.yml's runs on abcdef12 could not be read: reading them again"]);
  });

  test("none there, read once: nothing to wait for", () => {
    let reads = 0;
    expect(suiteRuns(() => (reads++, { ok: true, out: "" }), { sleep: () => {}, say: () => {} }, "abcdef1234")).toEqual({ ok: true, out: "" });
    expect(reads).toBe(1);
  });

  test("a read that keeps failing is given up at the limit, and is no run then", () => {
    let reads = 0;
    expect(suiteRuns(() => (reads++, { ok: false, out: "" }), { sleep: () => {}, say: () => {} }, "abcdef1234", 90_000, 30_000).ok).toBe(false);
    expect(reads).toBe(4);
  });
});

describe("the same files are tested once", () => {
  test("the halves that passed are read from the jobs by their workflow: the suite asked for, or a pull request's own check", () => {
    expect(halvesPassed([])).toEqual({ public: false, private: false });
    expect(halvesPassed(["ci.yml:verify", "ci.yml:verify-private"])).toEqual({ public: true, private: true });
    // A pull request's check is the suite on this repository's files, and says nothing of the Pro code.
    expect(halvesPassed(["pr.yml:checks"])).toEqual({ public: true, private: false });
    expect(halvesPassed(["ci.yml:verify-private"])).toEqual({ public: false, private: true });
    // A push's `checks` in ci.yml is the lint and the contract tests: the same name, and not the suite.
    expect(halvesPassed(["ci.yml:checks", "ci.yml:changes", "ci.yml:passed", "pr.yml:verify-private"])).toEqual({ public: false, private: false });
  });

  test("the commits that hold a commit's files: itself, and each parent with the same tree", () => {
    expect(sameFiles(stood(SAME_FILES).io, MERGE)).toEqual([MERGE, READY.head]);
    expect(sameFiles(stood(OTHER_FILES).io, MERGE)).toEqual([MERGE]);
    // A commit with one parent that changed something, as any ordinary commit: itself alone.
    expect(sameFiles(stood([[`git rev-list --parents -n 1 ${READY.head}`, { out: `${READY.head} ${BASE}` }], ...SAME_FILES]).io, READY.head)).toEqual([READY.head]);
    // Trees that cannot be read are not the same tree: two failed reads are both nothing, and nothing is not a match.
    expect(sameFiles(stood([[`git rev-list --parents -n 1 ${MERGE}`, { out: `${MERGE} ${BASE} ${READY.head}` }], ["git rev-parse", { ok: false }]]).io, MERGE)).toEqual([MERGE]);
    expect(sameFiles(stood([[`git rev-list --parents -n 1 ${MERGE}`, { out: `${MERGE} ${BASE} ${READY.head}` }]]).io, MERGE)).toEqual([MERGE]);
  });

  test("the jobs that passed on those commits are asked of both of the suite's workflows, run by run", () => {
    const gh = stood([
      [`gh run list --repo nouverse/nouride --workflow ci.yml --commit ${READY.head}`, { out: "11\n12" }],
      [`gh run list --repo nouverse/nouride --workflow pr.yml --commit ${READY.head}`, { out: "21" }],
      ["gh run list", { out: "" }],
      ["gh run view 11", { out: "changes\nchecks" }],
      ["gh run view 12", { out: "verify-private" }],
      ["gh run view 21", { out: "checks" }],
    ]);
    const jobs = passedJobs(gh.io, [MERGE, READY.head]);
    expect(jobs).toEqual(["ci.yml:changes", "ci.yml:checks", "ci.yml:verify-private", "pr.yml:checks"]);
    expect(halvesPassed(jobs)).toEqual({ public: true, private: true });
    // Only runs that succeeded are listed, and each job by its own conclusion: a green run that skipped a job did not run it.
    expect(gh.calls.filter((line) => line.startsWith("gh run list")).every((line) => line.includes("--status success"))).toBe(true);
    expect(gh.calls.filter((line) => line.startsWith("gh run view")).every((line) => line.includes('select(.conclusion == "success")'))).toBe(true);
    // A list that cannot be read is no job passed, not a crash.
    expect(passedJobs(stood([["gh run list", { ok: false, out: "boom" }]]).io, [MERGE])).toEqual([]);
  });
});

describe("a submodule's own branch of the release, once its main holds the pin", () => {
  const PRO_BRANCH = "git -C internals/pro ls-remote origin refs/heads/releases/v0.8.18";
  const listed = (commit: string) => ({ out: `${commit}\trefs/heads/releases/v0.8.18` });
  const DELETE = "git -C internals/pro push origin --delete releases/v0.8.18";

  test("is deleted after the tag where its tip is the pin, and a submodule with no such branch is asked nothing more", () => {
    const gh = stood([[PRO_BRANCH, listed("b".repeat(40))], ...ON_ITS_WAY]);
    expect(publish(READY, gh.io)).toBe(MERGE);
    expect(gh.acts().slice(-3)).toEqual([`git tag v0.8.18 ${MERGE}`, "git push origin v0.8.18", DELETE]);
    // Nougate has no branch of the release: looked for, and nothing deleted there.
    expect(gh.calls).toContain("git -C internals/nougate ls-remote origin refs/heads/releases/v0.8.18");
    expect(gh.acts().some((line) => line.startsWith("git -C internals/nougate push origin --delete"))).toBe(false);
  });

  test("is left where its tip is another commit: something main does not hold may be on it", () => {
    const gh = stood([[PRO_BRANCH, listed("f".repeat(40))], ...ON_ITS_WAY]);
    expect(publish(READY, gh.io)).toBe(MERGE);
    expect(gh.acts()).not.toContain(DELETE);
  });

  test("a delete that fails is said and stops nothing: the release is tagged, and the tag's commit is still the answer", () => {
    const gh = stood([[PRO_BRANCH, listed("b".repeat(40))], [DELETE, { ok: false }], ...ON_ITS_WAY]);
    expect(publish(READY, gh.io)).toBe(MERGE);
    expect(gh.said.at(-1)).toBe("! internals/pro's releases/v0.8.18 could not be deleted: its main holds it, delete it by hand");
  });

  test("a release that stopped before its tag deletes nothing", () => {
    const gh = stood([[PRO_BRANCH, listed("b".repeat(40))], ["git push origin v0.8.18", { ok: false }], ...ON_ITS_WAY]);
    expect(publish(READY, gh.io)).toBeNull();
    expect(gh.acts()).not.toContain(DELETE);
  });

  test("a release published from main deletes it too", () => {
    const gh = stood([[PRO_BRANCH, listed("b".repeat(40))], ...ON_ITS_WAY]);
    expect(publish({ ...ON_MAIN, suiteGreen: true }, gh.io)).toBe(MERGE);
    expect(gh.acts().at(-1)).toBe(DELETE);
  });
});
