/**
 * What the Helpers page says of a piece of work, decided apart from how it is drawn (`modules/jobs/lib/job.ts`): how it
 * stands, who handed it to whom, what came of it, its day in the list and the chat it reports to.
 */

import { describe, expect, test } from "bun:test";
import type { BackgroundJob, JobReport } from "@nouride/wire";
import { jobTitle } from "@/commons/lib/job-words";
import { answerDraft, answerHeading, answerOf, byDay, doerOf, givenOf, handedOver, inTab, lineOf, parseJobsSearch, reportsTo, searchedIn, stateOf, type JobState } from "@/modules/jobs/lib/job";

const NAMES: Record<string, string> = { nix: "Nix", nouva: "Nouva" };
const nameOf = (id: string) => NAMES[id] ?? id;

const job = (over: Partial<BackgroundJob> = {}): BackgroundJob => ({
  id: "job_1",
  agentId: "nix",
  gatewayId: "telegram:nix",
  chatId: "555",
  command: "bun test",
  kind: "command",
  cwd: "/srv/work",
  status: "succeeded",
  pid: null,
  exitCode: null,
  startedAt: 1_000,
  endedAt: 61_000,
  logBytes: 6_000,
  logUpdatedAt: 61_000,
  processAlive: null,
  ...over,
});
const report = (over: Partial<JobReport> = {}): JobReport => ({ agentId: "nix", status: "success", summary: "", files: [], metrics: { toolCalls: 1, steps: 1, ms: 1 }, ...over });
const helper = (over: Partial<BackgroundJob> = {}) => job({ kind: "helper", command: "helper: Check the links", brief: { goal: "Check the links" }, ...over });
const asked = (over: Partial<BackgroundJob> = {}) => job({ kind: "ask", command: "ask nouva: Review it", ask: { agent: "nouva", task: "Review it" }, ...over });
const running = { status: "running", processAlive: true, endedAt: null } as const;

describe("how it stands", () => {
  test.each<[string, BackgroundJob, JobState]>([
    ["at work", job(running), "running"],
    ["at work, a coding app's own, whose process Nouride does not hold", job({ ...running, processAlive: null, cli: "Claude Code" }), "running"],
    ["a row a stopped Nouride left saying it runs", job({ ...running, processAlive: false }), "unfinished"],
    ["at work and waiting for a person", helper({ ...running, needsYou: true }), "needs"],
    ["ended asking for a person", helper({ report: report({ status: "requires_human" }), needsYou: true }), "needs"],
    ["the same once somebody has answered in its chat", helper({ report: report({ status: "requires_human" }) }), "unfinished"],
    ["a helper that ran out of turns", helper({ status: "failed", report: report({ status: "incomplete" }) }), "unfinished"],
    ["a helper that failed", helper({ status: "failed", report: report({ status: "failed" }) }), "failed"],
    ["cut off by a restart", helper({ status: "interrupted" }), "unfinished"],
    ["stopped, whatever it had handed back", helper({ status: "killed", report: report({ status: "failed" }) }), "stopped"],
    ["a command that answered no", job({ status: "failed", exitCode: 2 }), "failed"],
    ["done", job(), "done"],
  ])("%s", (_, one, state) => {
    expect(stateOf(one)).toBe(state);
  });

  test("Running is what an agent's card counts, by the row; what needs a look is the daemon's to say", () => {
    const stale = job({ ...running, processAlive: false });
    expect([job(running), stale, job()].map((one) => inTab(one, "running"))).toEqual([true, true, false]);
    // A failed one somebody has written about since is no longer among them.
    expect([job({ status: "failed", look: true }), job({ status: "failed" })].map((one) => inTab(one, "look"))).toEqual([true, false]);
    expect([job(running), job({ status: "failed" })].every((one) => inTab(one, "all"))).toBe(true);
  });
});

describe("who did what for whom", () => {
  test("is said with the names, whatever ran it", () => {
    const said = (one: BackgroundJob) => Object.values(handedOver(one, nameOf)).join(" ");
    expect(said(asked())).toBe("Nix asked Nouva");
    expect(said(helper())).toBe("Nix started a helper");
    expect(said(job())).toBe("Nix ran a command");
    expect(said(job(running))).toBe("Nix is running a command");
    expect(said(job({ ...running, service: true }))).toBe("Nix started a server");
    expect(said(job({ ...running, cli: "Claude Code" }))).toBe("Nix is running a command in Claude Code");
    expect(said(helper({ ...running, cli: "Codex" }))).toBe("Nix started a helper in Codex");
  });

  test("the face is of whoever does the work, and a command has none", () => {
    expect([asked(), helper(), job()].map(doerOf)).toEqual(["nouva", "nix", null]);
  });
});

describe("what it is called", () => {
  test("by its title, and before there is one by the opening of what it was given", () => {
    expect(jobTitle(asked({ title: "Review of the pull request" }))).toBe("Review of the pull request");
    expect(jobTitle(helper({ brief: { goal: "**Render** the `async` video\n\nAll of it." } }))).toBe("Render the async video");
    // The marks around its words go, never a path's stars, a name's underscores or an issue's number.
    expect(jobTitle(helper({ brief: { goal: "## Move **every** `src/**/*.test.ts` and my_file.txt for #12" } }))).toBe("Move every src/**/*.test.ts and my_file.txt for #12");
    expect(jobTitle(asked({ ask: { agent: "nouva", task: "Review it" } }))).toBe("Review it");
    expect(jobTitle(job({ command: "npx remotion render" }))).toBe("npx remotion render");
    // A row from before a helper's brief was kept: the command's prefix is no part of the name.
    expect(jobTitle(helper({ brief: null }))).toBe("Check the links");
    const long = jobTitle(helper({ brief: { goal: "Compare the prices of every plan ".repeat(10) } }));
    expect(long.length).toBeLessThanOrEqual(90);
    // Cut between two words.
    expect(long).toEndWith("the prices of…");
  });
});

/** One of each way it can stand: its line in the list, then the box with its answer. */
const RAN_OUT = "it ran out of the steps it may take";
describe("what came of it", () => {
  test.each<[string, BackgroundJob, string]>([
    ["done, by its first paragraph", helper({ report: report({ summary: "3 broken links." }) }), "3 broken links."],
    ["a command its agent told of", job({ told: "The build is done." }), "The build is done."],
    ["a command nobody told of, gone well", job(), "Finished without an error."],
    ["and with an error", job({ status: "failed", exitCode: 2 }), "Stopped with an error (exit code 2)."],
    ["a helper that said nothing", helper({ report: report() }), "It ended without a word."],
    ["at work, by the newest it wrote", helper({ ...running, soFar: "Reading the last ten pages." }), "Reading the last ten pages."],
    ["at work and silent", helper(running), "Working on it."],
    ["a command that printed nothing yet", job(running), "Nothing printed yet."],
    ["a server", job({ ...running, service: true }), "It serves until it is stopped."],
    ["a coding app's own", job({ ...running, cli: "Claude Code" }), "Claude Code started it by itself, and keeps what it writes."],
    ["at work and waiting", helper({ ...running, needsYou: true, soFar: "Now the push." }), "It waits for your answer before it goes on."],
    // Its own words open on what it did, which alone would read as an answer.
    ["short of its end, why before its words", helper({ status: "failed", report: report({ status: "incomplete", summary: "Two of five pages are done.", reason: RAN_OUT }) }), "It ran out of the steps it may take. Two of five pages are done."],
    ["short of its end for a step nobody allowed", helper({ report: report({ status: "requires_human", summary: "The rest is ready." }) }), "Something it asked to do was not allowed, so that part was not done. The rest is ready."],
    ["asking for a person, its words alone", helper({ needsYou: true, report: report({ status: "requires_human", summary: "The page is ready. The card is yours to order." }) }), "The page is ready. The card is yours to order."],
    ["cut off by a restart", helper({ status: "interrupted" }), "Nouride restarted while it ran, which cut it off."],
    ["and started again", helper({ status: "interrupted", startedAgain: "job_2" }), "Nouride restarted while it ran, which cut it off. It was started again."],
    ["a row left by a stopped Nouride", job({ ...running, processAlive: false }), "Nouride stopped while it ran, and it stopped with it."],
    ["stopped by the reader", helper({ status: "killed", stoppedBy: "you" }), "Stopped by you. What it had written so far is kept."],
    ["stopped, nobody knows by whom", helper({ status: "killed" }), "Stopped. What it had written so far is kept."],
  ])("in the list: %s", (_, one, line) => {
    expect(lineOf(one)).toBe(line);
  });

  test("the box is headed by how it stands", () => {
    const heads = [helper(running), helper({ ...running, needsYou: true }), helper({ needsYou: true }), job({ status: "failed" }), helper({ status: "interrupted" }), helper({ status: "killed", stoppedBy: "ana" }), job()];
    expect(heads.map(answerHeading)).toEqual(["So far", "Waiting for your answer", "Half done", "What went wrong", "How far it got", "Stopped by ana", "What came of it"]);
  });

  test("the box has the conclusion whole; why it fell short is the page's own sentence, apart from its words", () => {
    const summary = "Let me look first.\n\n# Links\n\n3 broken links.";
    expect(answerOf(helper({ report: report({ summary, conclusion: "# Links\n\n3 broken links." }) }))).toEqual({ wrote: "# Links\n\n3 broken links." });
    expect(answerOf(helper({ report: report({ summary }) }))).toEqual({ wrote: summary });
    expect(answerOf(helper({ status: "failed", report: report({ status: "incomplete", summary: "Two of five.", reason: RAN_OUT }) }))).toEqual({ says: "It ran out of the steps it may take.", wrote: "Two of five." });
    expect(answerOf(helper({ status: "failed", report: report({ status: "failed", summary: "The site is down." }) }))).toEqual({ wrote: "The site is down." });
    expect(answerOf(helper({ status: "interrupted", soFar: "Read ten pages." }))).toEqual({ says: "Nouride restarted while it ran, which cut it off.", wrote: "Read ten pages." });
    expect(answerOf(helper({ status: "killed", report: report({ status: "failed" }), soFar: "Read ten pages." }))).toEqual({ says: "What it had written so far is kept.", wrote: "Read ten pages." });
  });

  test("a command's box has what its agent said, else how it ended and the last it printed", () => {
    // The row's first paragraph, until its page's own answer is in with the whole of it.
    expect(answerOf(job({ told: "The build is done." }))).toEqual({ wrote: "The build is done." });
    expect(answerOf(job({ told: "The build is done." }), { told: "The build is done.\n\nIt took a while.", printed: "ok" })).toEqual({ wrote: "The build is done.\n\nIt took a while." });
    expect(answerOf(job(), { printed: "12 passed" })).toEqual({ says: "Finished without an error.", printed: "12 passed" });
    expect(answerOf(job({ status: "failed", exitCode: 2 }), { printed: "no space left" })).toEqual({ says: "Stopped with an error (exit code 2).", printed: "no space left" });
    // What went wrong is worth its last lines even where its agent spoke of it.
    expect(answerOf(job({ status: "failed", exitCode: 2, told: "It failed." }), { printed: "no space left" })).toEqual({ wrote: "It failed.", printed: "no space left" });
    expect(answerOf(job(running), { printed: "building" })).toEqual({ printed: "building" });
    expect(answerOf(job(running))).toEqual({ says: "Nothing printed yet." });
  });

  test("one that waits says so alone: what it asks is under it", () => {
    expect(answerOf(helper({ ...running, needsYou: true, soFar: "Now the push." }))).toEqual({ says: "It waits for your answer before it goes on." });
    expect(answerOf(helper({ needsYou: true, report: report({ status: "requires_human", summary: "Yours to order." }) }))).toEqual({ wrote: "Yours to order." });
  });
});

describe("what it was given", () => {
  test("an ask's task under who asked, a command as it was run, and each part of a helper's brief that has words", () => {
    expect(givenOf(asked(), nameOf)).toEqual({ heading: "What Nix asked", parts: [{ text: "Review it" }], code: false });
    expect(givenOf(job(), nameOf)).toEqual({ heading: "What it ran", parts: [{ text: "bun test" }], code: true });
    expect(givenOf(helper({ brief: { goal: "Check the links", context: "They are in /srv/docs.", constraints: "  ", deliverable: "A list." } }), nameOf)).toEqual({
      heading: "What it was given",
      parts: [{ text: "Check the links" }, { label: "What it was told", text: "They are in /srv/docs." }, { label: "What to hand back", text: "A list." }],
      code: false,
    });
    expect(givenOf(helper({ brief: null }), nameOf).parts).toEqual([{ text: "Check the links" }]);
  });
});

describe("the list", () => {
  /** Noon on a Thursday, by this machine's clock. */
  const now = new Date(2026, 10, 12, 12, 0).getTime();
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).getTime();

  test("what is at work first, then a part to each day it ended on, the newest first in each", () => {
    const rows = [
      job({ id: "monday", startedAt: at(9, 9), endedAt: at(9, 10) }),
      job({ id: "began first", ...running, startedAt: at(11, 8) }),
      job({ id: "early", startedAt: at(12, 7), endedAt: at(12, 8) }),
      // Begun yesterday and ended today: it is today's.
      job({ id: "late", startedAt: at(11, 22), endedAt: at(12, 11) }),
      job({ id: "began last", ...running, startedAt: at(12, 9) }),
      job({ id: "yesterday", startedAt: at(11, 9), endedAt: at(11, 10) }),
      job({ id: "weeks ago", startedAt: at(2, 9), endedAt: at(2, 10) }),
    ];
    const days = byDay(rows, (row) => row, now).map(({ heading, rows: day }) => [heading, day.map((row) => row.id)]);
    expect(days).toEqual([
      ["Now", ["began last", "began first"]],
      ["Today", ["late", "early"]],
      ["Yesterday", ["yesterday"]],
      [new Date(at(9, 10)).toLocaleDateString([], { weekday: "long" }), ["monday"]],
      [new Date(at(2, 10)).toLocaleDateString([], { day: "numeric", month: "short" }), ["weeks ago"]],
    ]);
  });

  test("a search looks at what a row shows, at what it was given and at its id", () => {
    const looked = searchedIn(asked({ title: "Review of the change", report: report({ summary: "Two findings." }) }), nameOf);
    for (const words of ["Review of the change", "Nix", "asked", "Nouva", "Two findings.", "Review it", "job_1"]) expect(looked).toContain(words);
    // All of a brief and of a command, past the opening a row says and the line its job is kept under.
    const goal = "Check the links.\nStart with the page on Telegram.";
    expect(searchedIn(helper({ title: "Broken links", brief: { goal } }), nameOf)).toContain(goal);
    const script = `cat > check.py <<'EOF'\n${"print('a line of it')\n".repeat(20)}EOF\npython3 check.py`;
    expect(searchedIn(job({ title: "Look for broken links", command: script }), nameOf)).toContain(script);
  });
});

describe("what it reports to", () => {
  test("a chat by its platform and name, a mission and an automation by their pages, and none by nothing", () => {
    expect(reportsTo(job(), nameOf, "Family")).toMatchObject({ link: { to: "/chat/$sessionId", params: { sessionId: "ses_nix:telegram:nix:555" } }, open: "Open the chat", words: "Telegram, Family" });
    expect(reportsTo(job(), nameOf, undefined)?.words).toBe("Telegram, Nix's chat");
    expect(reportsTo(job({ gatewayId: "web:mission", chatId: "msn_1" }), nameOf, undefined)).toMatchObject({ link: { to: "/missions/$missionId", params: { missionId: "msn_1" } }, open: "Open the mission" });
    expect(reportsTo(job({ chatId: "cron:cron_1" }), nameOf, undefined)).toMatchObject({ link: { to: "/automations/$id", params: { id: "cron_1" } }, open: "Open the automation" });
    // A coding app's own that may be any of its agent's chats.
    expect(reportsTo(job({ gatewayId: "", chatId: "" }), nameOf, undefined)).toBeNull();
  });

  test("an answer begins on which work it is about", () => {
    expect(answerDraft(asked({ title: "The card at the sign-in" }))).toBe('About "The card at the sign-in": ');
  });
});

test("the address holds a tab and an agent, and nothing else is read from it", () => {
  expect(parseJobsSearch({ tab: "look", agent: "nix", page: 3 })).toEqual({ tab: "look", agent: "nix" });
  expect(parseJobsSearch({ tab: "failed", agent: "" })).toEqual({});
  expect(parseJobsSearch({ tab: "all" })).toEqual({});
});
