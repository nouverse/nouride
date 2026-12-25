/**
 * What a mission's page decides about its Follow-up (`modules/missions/lib/follow-up.ts`) and how it reads a question
 * (`commons/lib/question.ts`): what waits for the reader, where the page opens, whose words each line of the history
 * is, and whether they were read. Each case is a way the page could tell a person something that is not so: an answer
 * read as a note, an old question as one still open, somebody else's words as the reader's own.
 */

import { describe, expect, test } from "bun:test";
import type { ApprovalRequest, MissionAnswered, MissionDetail, MissionSettled, MissionView } from "@nouride/wire";
import { questionLine, questionParts } from "@/commons/lib/question";
import {
  answerReadSaid,
  answerTitle,
  answerWords,
  commandFor,
  historyOf,
  isMissionTab,
  lettered,
  noteTitle,
  openingTab,
  readSaid,
  stoodBefore,
  stripOf,
  waitsOf,
  wantsSaid,
  whyAsked,
} from "@/modules/missions/lib/follow-up";
import { doneSaid, goalSaid, needsYouSaid, progressOf, rowLine, seenAs, seenTone, standingLine } from "@/modules/missions/lib/mission";
import { badgeOf, cardLine, headLine } from "@/modules/missions/lib/board";
import { noticeWords } from "@/commons/lib/mission-notices";
import { waitingLine } from "@/commons/lib/mission-waits";

const HOUR = 3_600_000;
const asked = (at: number, over: Partial<MissionAnswered> = {}): MissionAnswered => ({ question: `Question ${at}?`, at, asked: "meanwhile", ...over });
const mission = (over: Partial<MissionView> = {}): MissionView =>
  ({
    id: "msn_1", agentId: "nix", goal: "Sell it", title: null, status: "running", seen: "working", waitKind: null, reason: null, answers: [], told: [], checks: [], createdAt: 0, startedAt: 0, updatedAt: 0, endedAt: null,
    turnsUsed: 1, workedMs: 3 * HOUR + 4 * 60_000, tokensUsed: 1_000_000, limits: { hours: 24, turns: 100, tokens: 800_000_000 }, shown: { turns: false, tokens: "known" }, ...over,
  }) as unknown as MissionView;
const command = { kind: "command", command: "systemctl restart shop\nsecond line", clipped: false } as const;
const yes = (over: Partial<ApprovalRequest> = {}): ApprovalRequest => ({ id: "apr_1", agentId: "nix", chatId: "msn_1", tool: "exec", params: {}, preview: command, requestedAt: 5, timeoutMs: 1, ...over }) as ApprovalRequest;
const detail = (over: Partial<MissionView> = {}, more: Partial<MissionDetail> = {}) => ({ mission: mission(over), parked: [], settled: [], ...more }) as unknown as MissionDetail;
const named = (id: string) => (id === "nouva" ? "Nouva" : id);

describe("a question, in its first line and the rest", () => {
  test("the first line is the question, without Markdown's marks; what follows keeps them", () => {
    expect(questionParts("**Turn it on** now?\n\nAll `tests` pass.\n\n1. One\n2. Two")).toEqual({ first: "Turn it on now?", rest: "All `tests` pass.\n\n1. One\n2. Two" });
    expect(questionParts("  Which branch?  ")).toEqual({ first: "Which branch?", rest: "" });
  });

  test("a sentence broken over lines is one line; a title, an option, a finished sentence and a new one are not its other half", () => {
    expect(questionParts("Singapore,\nor Jakarta, which is\nnearer?\nBoth are up.")).toEqual({ first: "Singapore, or Jakarta, which is nearer?", rest: "Both are up." });
    expect(["# The region\nwhich one?", "**The region**\nwhich one?", "Which region\na) Singapore\nb) Jakarta", "Which region?\nas fast as it goes", "Which region\nBoth are up."].map(questionLine)).toEqual(["The region", "The region", "Which region", "Which region?", "Which region"]);
    // Longer than a line's room: its first sentence, and what is under it from there.
    const parts = questionParts(`Which\nregion? ${"word ".repeat(60).trim()}\n\nBoth are up.`);
    expect([parts.first, parts.rest.startsWith("word word"), parts.rest.endsWith("Both are up.")]).toEqual(["Which region?", true, true]);
  });

  test("one written as a single long paragraph is its first sentence, and nothing of it is lost", () => {
    const long = `${"word ".repeat(20).trim()} and "a name. With a stop" here? ${"more ".repeat(40).trim()}.`;
    const parts = questionParts(long);
    expect(parts.first.endsWith("here?")).toBe(true);
    expect(`${parts.first} ${parts.rest}`).toBe(long);
    // No sentence ends in it: cut at a word, with the whole of it under the cut.
    const endless = "word ".repeat(100).trim();
    expect(questionParts(endless).first).toMatch(/^(word )+word…$/);
    expect(questionParts(endless).rest).toBe(endless);
  });

  test("one that opens with a block of code is still whole under its first line", () => {
    const code = "```\nrm -rf build\n```\nMay I?";
    expect(questionParts(code).rest).toBe(code);
    expect(questionLine("\n\n# May I delete it?\nIt is 40 GB.")).toBe("May I delete it?");
  });
});

describe("what waits, and where the page opens", () => {
  test("the open question and each parked approval are counted; for one who may not answer, nothing waits", () => {
    const open = asked(9);
    const one = detail({ answers: [asked(1, { answer: "yes" }), open] }, { parked: [yes(), yes({ id: "apr_2" })] });
    expect(waitsOf(one, true)).toEqual({ question: open, approvals: one.parked, n: 3 });
    expect(waitsOf(one, false)).toEqual({ question: null, approvals: [], n: 0 });
    expect(waitsOf(detail({ answers: [asked(1, { answer: "yes" })] }), true).n).toBe(0);
  });

  test("Follow-up with something waiting, else Progress; only its own three tabs are an address", () => {
    expect([openingTab({ n: 1 }), openingTab({ n: 0 })]).toEqual(["follow-up", "progress"]);
    expect(["progress", "follow-up", "details", "answers", undefined, 1].map(isMissionTab)).toEqual([true, true, true, false, false, false]);
  });

  test("Progress says the question first, then the first approval, and how many more there are", () => {
    const question = asked(9, { question: "**Turn it on?**\n\nMore." });
    expect(stripOf({ question, approvals: [yes()], n: 2 }, "Nix")).toEqual({ said: "Nix asked a question.", what: "Turn it on?", more: 1, press: "Answer" });
    expect(stripOf({ question: null, approvals: [yes(), yes()], n: 2 }, "Nix")).toEqual({ said: "Nix wants to run a command.", what: "systemctl restart shop", more: 1, press: "Look" });
    expect(stripOf({ question: null, approvals: [], n: 0 }, "Nix")).toBeNull();
  });
});

describe("the history", () => {
  test("one list, newest first: a question by its answer, each thing once, the open question left to its card", () => {
    const open = asked(90);
    const settled = [{ id: "apr_1", tool: "exec", askedAt: 20, at: 60, answer: "once" }] as MissionSettled[];
    const one = detail({ answers: [asked(10, { answer: "A) yes", answeredAt: 70 }), asked(40, { answer: "no" }), open], told: [{ id: "tel_1", by: "Gading", at: 65, text: "in English" }] }, { settled });
    expect(historyOf(one, open).map((entry) => entry.key)).toEqual(["question-10", "note-tel_1", "yes-apr_1", "question-40"]);
    // To one who may not answer it, the open question is a line of the history.
    expect(historyOf(one, null)[0]!.key).toBe("question-90");
  });

  test("whose words: the reader's, another person's, an agent's by its name, the command line's, nobody known", () => {
    const say = (said: { by?: string; mine?: true }) => [noteTitle(said, "Nix", named), answerTitle(said, named)];
    expect(say({ by: "Gading", mine: true })).toEqual(["Your note to Nix", "You answered"]);
    // The same name without the server's word for it is another person.
    expect(say({ by: "Gading" })).toEqual(["Gading's note to Nix", "Gading answered"]);
    expect(say({ by: "agent nouva" })).toEqual(["Nouva's note to Nix", "Nouva answered"]);
    expect(say({ by: "agent gone" })).toEqual(["gone's note to Nix", "gone answered"]);
    expect(say({ by: "cli" })).toEqual(["A note to Nix from the command line", "Answered from the command line"]);
    expect(say({})).toEqual(["A note to Nix", "Answered"]);
  });

  test("read, not read yet, never read; and nothing said of an answer from before that was kept", () => {
    expect([readSaid({ read: 2 }, "Nix", false), readSaid({}, "Nix", false), readSaid({}, "Nix", true), readSaid({ read: 0 }, "Nix", true)]).toEqual(["Nix has read it", "Not read yet", "Nix did not read it", "Nix has read it"]);
    expect(answerReadSaid({}, "Nix", false)).toBeNull();
    expect(answerReadSaid({ answeredAt: 5 }, "Nix", false)).toBe("Not read yet");
    expect(answerReadSaid({ answeredAt: 5, read: 3 }, "Nix", true)).toBe("Nix has read it");
  });
});

describe("a yes its agent wants", () => {
  test("said by what it does, whatever the tool or the coding CLI is called", () => {
    const wants = (over: Parameters<typeof wantsSaid>[0], past?: boolean) => wantsSaid(over, "Nix", past);
    expect(wants({ tool: "claude-code:Bash", kind: "command" })).toBe("Nix wants to run a command");
    expect(wants({ tool: "exec", kind: "command" }, true)).toBe("Nix wanted to run a command");
    expect(["new_file", "overwrite", "edit"].map((kind) => wants({ tool: "claude-code:Write", kind: kind as "edit" }))).toEqual(["Nix wants to write a new file", "Nix wants to replace a file", "Nix wants to change a file"]);
    expect(wants({ tool: "claude-code:WebFetch", kind: "params" })).toBe("Nix wants to use WebFetch");
    expect(wants({ tool: "send" }, true)).toBe("Nix wanted to use send");
    expect(wants({ tool: "folder", hardlineClass: "folder" })).toBe("Nix wants to open a folder");
    expect(wants({ tool: "agent_copy", hardlineClass: "agent-copy" })).toBe("Nix wants a copy of another agent's sign-in");
    expect(["setting", "admin-setting"].map((hardlineClass) => wants({ tool: "nouride", hardlineClass, kind: "params" }))).toEqual(["Nix wants to change a setting", "Nix wants to change a setting"]);
    // A connector added is of the same class, and is no setting.
    expect(wants({ tool: "nouride", hardlineClass: "admin-setting", kind: "command" })).toBe("Nix wants to run a command");
    expect(wants({ tool: "exec", hardlineClass: "admin-setting", kind: "command" })).toBe("Nix wants to run a command");
    // A command that names another agent's folder is asked under the same class, and is the command it is.
    expect(wants({ tool: "claude-code:Bash", hardlineClass: "agent-copy", kind: "command" })).toBe("Nix wants to run a command");
  });

  test("what its CLI says the command is for stands over it; why it is asked is left out only where the card says it already", () => {
    expect(commandFor(yes({ params: { command: "x", description: " Restart the shop " } }))).toBe("Restart the shop");
    expect(commandFor(yes({ params: { CommandLine: "x", toolSummary: "Restart the shop" } }))).toBe("Restart the shop");
    expect(commandFor(yes({ params: { description: "What the note is about" }, preview: { kind: "params", json: "{}", clipped: false } }))).toBeNull();
    expect(whyAsked("Claude Code asks to run this command", command)).toBeNull();
    expect(whyAsked("Claude Code asks to run this command: it opens Nouva's own folder", command)).toBe("Claude Code asks to run this command: it opens Nouva's own folder");
    expect(whyAsked("Claude Code asks to edit /a/b.md", { kind: "new_file", path: "/a/b.md", lines: 1, bytes: 1 })).toBeNull();
    expect(whyAsked("Claude Code asks to delete /a/b.md", { kind: "new_file", path: "/a/b.md", lines: 1, bytes: 1 })).toBe("Claude Code asks to delete /a/b.md");
    expect(whyAsked("It stops a service", command)).toBe("It stops a service");
    expect(whyAsked(undefined, command)).toBeNull();
  });
});

describe("another check in place of one", () => {
  const change = (at: number, old: string, now: string, agreed?: boolean) => asked(at, { question: "It reads the wrong page.\n\nThe rest.", check: { old, new: now, ...(agreed === undefined ? {} : { agreed }) }, ...(agreed === undefined ? {} : { answer: agreed ? "Agree" : "Refuse" }) });
  const waiting = { status: "waiting", seen: "needs_you", waitKind: "input", reason: "It reads the wrong page.\n\nThe rest.\n\nNow: `a`\nNew: `b`" } as const;

  test("is a yes it waits for wherever a mission is named in a line, never a question with its commands run into it", () => {
    const works = mission({ answers: [change(1, "a", "b")] });
    const waits = mission({ ...waiting, answers: [change(1, "a", "b")] });
    expect([seenAs(works), seenAs(waits), badgeOf(works), badgeOf(waits)]).toEqual(["Working · needs a yes", "Needs you · a yes", "Needs you · a yes", "Needs you · a yes"]);
    expect([rowLine(works), cardLine(works), cardLine(waits)]).toEqual([1, 2, 3].map(() => ({ label: "Asks", text: "to replace a check: It reads the wrong page." })));
    expect(rowLine(waits)).toEqual({ label: "Needs you", text: "It wants to replace a check: It reads the wrong page." });
    expect([waitingLine(works), waitingLine(waits)]).toEqual(["Wants to replace a check, and works on meanwhile: It reads the wrong page.", "Waiting for your yes to replace a check: It reads the wrong page."]);
    expect(noticeWords(waits, "needs you", "Nix").line).toBe("Nix wants to replace a check: “It reads the wrong page.”");
    // A question stays one.
    expect([seenAs(mission({ ...waiting, answers: [asked(1)] })), needsYouSaid(mission({ ...waiting, reason: "Which?", answers: [asked(1)] }))]).toEqual(["Needs you · a question", "It asks: Which?"]);
  });

  test("what a check stands in place of: each one before it, the newest first, and none that was refused", () => {
    const first = change(1, "a", "b", true);
    const refused = change(2, "b", "x", false);
    const second = change(3, "b", "c", true);
    expect(stoodBefore("c", [first, refused, second]).map(({ old, asked: by }) => [old, by.at])).toEqual([["b", 3], ["a", 1]]);
    expect(stoodBefore("d", [first, second])).toEqual([]);
    expect(stoodBefore("x", [first, refused])).toEqual([]);
    // Put back as it was: gone back through once each, never round for good.
    expect(stoodBefore("a", [first, change(4, "b", "a", true)]).map(({ old }) => old)).toEqual(["b", "a"]);
  });
});

describe("an answer, as it is sent", () => {
  test("the option picked and the words added are one answer, the option first, as a button in a chat sends it", () => {
    const [first, second] = lettered(["Turn it on", "Wait"]);
    expect([first, second]).toEqual([{ letter: "A", text: "Turn it on", answer: "A) Turn it on" }, { letter: "B", text: "Wait", answer: "B) Wait" }]);
    expect(answerWords(first!.answer, "  after ten  ")).toBe("A) Turn it on. after ten");
    expect(answerWords("B) Wait!", "please")).toBe("B) Wait! please");
    expect(answerWords(first!.answer, " ")).toBe("A) Turn it on");
    expect(answerWords(null, " mine ")).toBe("mine");
    expect(answerWords(null, "  ")).toBe("");
  });
});

describe("the head of the page and the line under it", () => {
  const plan = (done: number, all: number) => ({ steps: Array.from({ length: all }, (_, at) => ({ state: at < done ? "done" : "pending" })) });

  test("how far it is: the steps settled and the time worked; a limit at eight tenths takes the time's place, the nearest one first", () => {
    expect(progressOf(mission(), plan(4, 7))).toEqual({ steps: "4 of 7 done", share: 4 / 7, spent: "3h 04m", near: false });
    expect(progressOf(mission(), null)).toMatchObject({ steps: null, share: null, spent: "3h 04m" });
    // Rounded, as the chat and the command line say it (`hoursAndMinutes`); and one done in seconds is not "0m".
    expect([60_000, 89_000, 90_000, 215_591, 3_576_000, 3 * HOUR + 220_000].map((ms) => progressOf(mission({ workedMs: ms }), null).spent)).toEqual(["1m", "1m", "2m", "4m", "1h 00m", "3h 04m"]);
    expect([0, 1, 40_000, 59_999].map((ms) => progressOf(mission({ workedMs: ms }), null).spent)).toEqual(["0m", "under 1m", "under 1m", "under 1m"]);
    // One skipped is settled too: nothing is left to do of it.
    expect(progressOf(mission(), { steps: [{ state: "done" }, { state: "skipped" }, { state: "pending" }] }).steps).toBe("2 of 3 done");
    expect(progressOf(mission({ workedMs: 19.2 * HOUR }), plan(1, 2))).toMatchObject({ spent: "19h 12m of 24h", near: true });
    expect(progressOf(mission({ workedMs: 19.1 * HOUR }), plan(1, 2)).near).toBe(false);
    expect(progressOf(mission({ workedMs: 20 * HOUR, tokensUsed: 790_000_000 }), plan(1, 2)).spent).toBe("790M of 800M tokens");
    // Its turns are a limit only where that limit is shown as one, and nothing stops one that has ended.
    expect(progressOf(mission({ turnsUsed: 99 }), plan(1, 2)).near).toBe(false);
    expect(progressOf(mission({ turnsUsed: 99, shown: { turns: true, tokens: "known" } }), plan(1, 2)).spent).toBe("99 of 100 turns");
    expect(progressOf(mission({ seen: "done", status: "done", workedMs: 23 * HOUR }), plan(2, 2))).toMatchObject({ spent: "23h 00m", near: false });
  });

  test("done, its bar is whole whatever its agent ticked off, and the steps it never did are not said to be left to do", () => {
    const over = (seen: string) => mission({ seen, status: seen } as Partial<MissionView>);
    const said = (at: MissionView, of: ReturnType<typeof plan> | null) => ({ steps: progressOf(at, of).steps, share: progressOf(at, of).share, standing: standingLine(at, of) });
    expect(said(over("done"), plan(4, 9))).toEqual({ steps: "4 of 9 steps ticked off", share: 1, standing: "Done · 4 of 9 steps ticked off" });
    expect(said(over("done"), plan(9, 9))).toEqual({ steps: "9 of 9 done", share: 1, standing: "Done · 9 of 9" });
    expect(said(over("done"), null)).toEqual({ steps: null, share: 1, standing: "Done" });
    // One that did not get there says how far it got.
    expect(said(over("ended"), plan(4, 9))).toMatchObject({ steps: "4 of 9 done", share: 4 / 9 });
    expect(said(mission(), plan(4, 9))).toMatchObject({ steps: "4 of 9 done", share: 4 / 9 });
  });

  test("how it came to be done: its checks and its reviewer, or why a person closed it", () => {
    const done = { checks: ["a", "b"], reviewed: true, reason: null, workedMs: 206 * 60_000 } as unknown as MissionView;
    expect(doneSaid(done)).toBe("2 of 2 checks passed · reviewer agreed · 3h 26m");
    expect(doneSaid({ ...done, checks: ["a"], reviewed: false })).toBe("1 of 1 check passed · 3h 26m");
    expect(doneSaid({ ...done, checks: [], reviewed: false })).toBe("3h 26m");
    expect(doneSaid({ ...done, reason: "accepted by Gading, without its checks passing" })).not.toContain("2 of 2 checks passed");
  });

  test("a goal that is its name is said once; a waiting yes is on its badge, in the colour of what needs the reader", () => {
    expect(goalSaid(mission({ goal: "Sell it" }))).toBeNull();
    expect(goalSaid(mission({ title: "The shop", goal: "Sell it" }))).toBe("Sell it");
    expect([seenAs(mission(), 1), seenAs(mission(), 0)]).toEqual(["Working · needs a yes", "Working"]);
    expect(seenAs(mission({ answers: [asked(1)] }), 1)).toBe("Working · asked a question");
    expect(seenTone(mission(), 1)).toContain("text-warning");
    expect(seenTone(mission(), 0)).not.toContain("text-warning");
  });

  test("while it works, how long ago it began; waiting or ended, since when; the day only where that is not today", () => {
    const now = new Date(2026, 5, 10, 18).getTime();
    expect(headLine(mission({ startedAt: now - 3 * HOUR, activeAt: now - 60_000, updatedAt: now }), now)).toEqual({ line: "started 3 h ago", day: null });
    expect(headLine(mission({ startedAt: now - 30 * HOUR, updatedAt: now }), now).day).not.toBeNull();
    expect(headLine(mission({ seen: "needs_you", status: "waiting", waitKind: "paused", updatedAt: now - 2 * HOUR }), now)).toEqual({ line: "paused 2 h ago", day: null });
    expect(headLine(mission({ seen: "done", status: "done", endedAt: now - 5 * 60_000, updatedAt: now }), now).line).toBe("ended 5 min ago");
  });
});
