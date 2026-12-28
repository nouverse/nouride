/**
 * What the Missions pages decide about a mission before drawing it (0.8.0): what a person sees it as, which of the four
 * things they can say to it apply now, how far it is against each limit, why each turn started, the list row's line,
 * what the form sends, and the "now" line read from the live feed. The pages' own tests (`mount.test.ts`, "missions")
 * render these from the engine's answers.
 */

import { describe, expect, test } from "bun:test";
import type { LiveTurn, MissionSettings, MissionView, TurnStep } from "@nouride/wire";
import { stepNow } from "@/commons/lib/steps";
import { badgeOf, cardLine, columnOf, timeLine, whenLines } from "@/modules/missions/lib/board";
import { waitingLine, waitsForReader } from "@/commons/lib/mission-waits";
import { missionName } from "@/commons/lib/mission-name";
import { isHeldUp } from "@/commons/lib/mission-road";
import { actionsFor, afterSaid, briefShown, inFolder, isPaused, meters, needsYouSaid, refusedLast, rowLine, searchedIn, seenAs, seenTone, triesAgain, whyStarted, worksOnSaid } from "@/modules/missions/lib/mission";
import { ownPicture } from "@/modules/missions/components/MissionResult";
import { startInput } from "@/modules/missions/components/NewMissionForm";
import { limitsAreNumbers } from "@/modules/missions/components/OwnLimits";
import { boundsNow, fieldText, fits, limitsPatch, range, slotsNow } from "@/modules/missions/lib/limits";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { NowLine, nowSaid } from "@/modules/missions/components/NowLine";

const MISSION: MissionView = {
  id: "msn_3f2a91c0d4",
  agentId: "nova",
  startedBy: "usr_1",
  byAgent: null,
  gatewayId: "web:dashboard",
  chatId: "missions",
  goal: "Upgrade the client",
  checks: ["bun test"],
  review: null,
  reviewOn: true,
  status: "running",
  waitKind: null,
  reason: null,
  report: null,
  files: [],
  lastCheck: null,
  answers: [],
  told: [],
  workdir: "/work/nova/missions/msn_3f2a91c0d4",
  branch: null,
  limits: { hours: 8, turns: 50, tokens: 50_000_000 },
  turnsUsed: 0,
  tokensUsed: 0,
  createdAt: 1,
  startedAt: 1,
  updatedAt: 1,
  endedAt: null,
  seen: "working",
  workedMs: 0,
  shown: { turns: true, tokens: "known" },
};
const waiting = (waitKind: MissionView["waitKind"], extra: Partial<MissionView> = {}): MissionView => ({ ...MISSION, status: "waiting", seen: "needs_you", waitKind, ...extra });

describe("what a person sees", () => {
  test("needs you says with what; ended says how; a queued or checking mission is working and says which", () => {
    expect(seenAs(waiting("input"))).toBe("Needs you · a question");
    expect(seenAs(waiting("approval"))).toBe("Needs you · approval");
    expect(seenAs(waiting("limit"))).toBe("Needs you · a limit");
    expect(seenAs(waiting("stuck"))).toBe("Needs you · stuck");
    expect(seenAs(waiting("accept"))).toBe("Needs you · accept");
    // A draft waits on the accept that starts it: it says Draft, as its card does, and is no call on the reader.
    expect(seenAs(waiting("accept", { startedAt: null }))).toBe("Draft");
    expect(seenTone(waiting("accept", { startedAt: null }))).toContain("text-secondary");
    expect(seenTone(waiting("accept"))).toContain("text-warning");
    expect(seenAs({ ...MISSION, status: "failed", seen: "ended" })).toBe("Ended · failed");
    expect(seenAs({ ...MISSION, status: "stopped", seen: "ended" })).toBe("Ended · stopped");
    // Nothing of it had run: it is dropped, as the button under it in a chat says.
    expect(seenAs({ ...MISSION, status: "stopped", seen: "ended", startedAt: null })).toBe("Ended · dropped");
    expect(seenAs({ ...MISSION, status: "queued" })).toBe("Working · queued");
    expect(seenAs({ ...MISSION, status: "checking" })).toBe("Working · checking");
    expect(seenAs(MISSION)).toBe("Working");
    expect(seenAs({ ...MISSION, status: "done", seen: "done" })).toBe("Done");
  });

  test("its name is its title, never words cut from its goal; a daemon that sends no title, its goal as it is", () => {
    const goal = "Automated Nouride test. Deliver the text to the chat, exactly once. Then call mission done.";
    expect(missionName({ title: "The delivery test", goal })).toBe("The delivery test");
    expect(missionName({ title: "  The delivery test  ", goal })).toBe("The delivery test");
    // No title sent: the goal on one line and whole. Where it is drawn cuts it by lines; nothing here guesses a name.
    expect(missionName({ goal })).toBe(goal);
    expect(missionName({ title: "  ", goal: "  Sum up\nthe week's mail.  " })).toBe("Sum up the week's mail.");
  });

  test("the list's search looks in its title too", () => {
    expect(searchedIn({ ...MISSION, title: "The delivery test" })).toContain("The delivery test");
  });

  test("the search looks in the goal, the agent, the id and the card's line", () => {
    const done = { ...MISSION, status: "done" as const, seen: "done" as const, report: "Wrote hello.txt and checked it" };
    expect(searchedIn({ ...done, title: "The client upgrade" })).toEqual(["The client upgrade", "Upgrade the client", "nova", "msn_3f2a91c0d4", "Wrote hello.txt and checked it"]);
    // What a chat names it by, and the question it waits on, find it too.
    expect(searchedIn(waiting("input", { reason: "Which branch should it target?" })).join(" ")).toContain("Which branch should it target?");
  });
});

describe("what a person can say to it now", () => {
  test("each verb only where the daemon would take it", () => {
    // Pause where the daemon pauses: at work or in the queue; not while its checks run, nor waiting for a person.
    expect(actionsFor(MISSION)).toEqual(["pause", "stop"]);
    expect(actionsFor({ ...MISSION, status: "queued" })).toEqual(["pause", "stop"]);
    expect(actionsFor({ ...MISSION, status: "checking" })).toEqual(["stop"]);
    expect(actionsFor(waiting("input"))).toEqual(["answer", "acceptAsIs", "stop"]);
    expect(actionsFor(waiting("accept"))).toEqual(["accept", "continue", "stop"]);
    for (const kind of ["limit", "stuck", "unknown_outcome", "retry"] as const) expect(actionsFor(waiting(kind))).toEqual(["continue", "acceptAsIs", "stop"]);
    // Held up for its model (0.8.7): said as what it is, and that it tries again by itself. Never "paused", which is a
    // mission someone paused.
    // Nor "Needs you": it tries again by itself, and a person shown one there took the going on for theirs to press.
    expect(seenAs(waiting("retry"))).toBe("Held up · tries again by itself");
    // When, by the time the daemon says: a mission that tries in ten minutes read the same as one that had given up.
    const at = 1_800_000_000_000;
    expect(needsYouSaid(waiting("retry", { reason: "usage limit reached", retryAt: at + 43 * 60_000 }), at)).toBe("Its model could not answer: usage limit reached. It tries again by itself in 43 min, then an hour apart at most, for about a day. Continue tries now.");
    expect(triesAgain(at - 5_000, at)).toBe("It tries again by itself in less than a minute, then an hour apart at most, for about a day.");
    // A daemon that says no time: the rhythm alone.
    expect(needsYouSaid(waiting("retry", { reason: "usage limit reached" }), at)).toBe("Its model could not answer: usage limit reached. It tries again by itself, an hour apart at most, for about a day. Continue tries now.");
    // A reason that ends its own sentence is not given a second stop ("… has been told.. It tries").
    expect(needsYouSaid(waiting("retry", { reason: "My credentials are not working. The operator has been told." }), at)).toBe("Its model could not answer: My credentials are not working. The operator has been told. It tries again by itself, an hour apart at most, for about a day. Continue tries now.");
    expect(rowLine(waiting("retry", { reason: "usage limit reached" }))?.label).toBe("Held up");
    expect(isHeldUp(waiting("retry"))).toBe(true);
    expect(isHeldUp(waiting("paused"))).toBe(false);
    expect(isHeldUp({ ...MISSION, waitKind: "retry" })).toBe(false);
    // Parked approvals are answered on their own cards; continuing past them is not offered — accepting it as it is is.
    expect(actionsFor(waiting("approval"))).toEqual(["acceptAsIs", "stop"]);
    // Ended, the one thing left is deleting it (0.8.13); open, there is no Delete — the daemon refuses one still open.
    for (const status of ["done", "failed", "stopped"] as const) expect(actionsFor({ ...MISSION, status })).toEqual(["delete"]);
  });

  test("one told to start after another: what it waits for by name, what it followed, and Start it anyway when that one did not end done", () => {
    const gate = { id: "msn_aa11bb22cc33", title: "The gate", status: "running" as const };
    const queued: MissionView = { ...MISSION, status: "queued", startedAt: null, after: gate, queuedFor: "waits for The gate" };
    // In its queue: the one it follows by name, on its row, its card and its page's now line, and a link up its page.
    expect(rowLine(queued)).toEqual({ label: "Queued", text: "waits for The gate" });
    expect(cardLine(queued)).toEqual({ label: "Queued", text: "waits for The gate" });
    expect(nowSaid(queued, undefined, [])).toBe("Waits for The gate");
    expect(afterSaid(queued)).toBe("Starts after The gate, once it is done.");
    // A daemon that said no reason, or none yet: a free slot, as before.
    expect(rowLine({ ...MISSION, status: "queued" })).toEqual({ label: "Queued", text: "waits for a free slot" });
    expect(afterSaid(MISSION)).toBeNull();
    expect(afterSaid({ ...MISSION, after: { ...gate, status: "done" } })).toBe("Started after The gate, once it was done.");
    expect(afterSaid({ ...MISSION, startedAt: null, after: { id: gate.id, title: null, status: null } })).toBe("Was to start after mission msn_aa11bb, which was deleted.");

    // That one failed: nothing ran, and the reader is asked whether it starts anyway.
    const asked = waiting("after", { startedAt: null, reason: "The gate, which it was to start after, failed", after: { ...gate, status: "failed" } });
    expect(actionsFor(asked)).toEqual(["startAnyway", "stop"]);
    expect(columnOf(asked)).toBe("needs");
    expect(badgeOf(asked)).toBe("Needs you · start it?");
    expect(seenAs(asked)).toBe("Needs you · start it?");
    expect(needsYouSaid(asked)).toBe("It has not started: The gate, which it was to start after, failed. Work that needed that one may be wrong without it. Start it anyway, or Stop to drop it.");
    expect(waitingLine(asked)).toBe("Not started: the one it was to follow did not end done. Start it anyway or drop it");
    expect(afterSaid(asked)).toBe("Was to start after The gate, which failed.");
  });

  test("a paused one: its own word, who paused it, and Resume and Stop alone", () => {
    const paused = waiting("paused", { reason: "paused by Gading", pausedBy: "Gading" });
    expect(isPaused(paused)).toBe(true);
    expect(isPaused(waiting("retry"))).toBe(false);
    expect(seenAs(paused)).toBe("Paused");
    // As quiet as one that ended: nothing calls on the reader until they want it to go on.
    expect(seenTone(paused)).toBe(seenTone({ ...MISSION, status: "stopped", seen: "ended" }));
    expect(seenTone(paused)).not.toBe(seenTone(waiting("limit")));
    expect(actionsFor(paused)).toEqual(["resume", "stop"]);
    expect(needsYouSaid(paused)).toBe("Paused by Gading. Its work so far is kept, and the time it is paused is not counted. Resume lets it go on from its checklist, whenever you like.");
    expect(rowLine(paused)).toEqual({ label: "Needs you", text: needsYouSaid(paused) });
    // On the board: with what needs the reader, under its own tag, with who and since when.
    expect(columnOf(paused)).toBe("needs");
    expect(badgeOf(paused)).toBe("Paused");
    // One that was stopped, and one dropped before any of it had run.
    expect([1, null].map((startedAt) => badgeOf({ ...paused, status: "stopped", waitKind: null, seen: "ended", startedAt }))).toEqual(["Stopped", "Dropped"]);
    expect(cardLine(paused)).toEqual({ label: "Paused", text: "by Gading. Its work so far is kept. Resume lets it go on." });
    expect(timeLine(paused, paused.updatedAt + 3 * 60_000)).toBe("paused 3 min ago");
    expect(whenLines(paused).map((line) => line.label)).toContain("Paused since");
    // No count and no card among what waits for the reader: a wait they chose is not a reminder.
    expect(waitsForReader(paused)).toBe(false);
    expect(waitsForReader(waiting("limit"))).toBe(true);
    expect(waitingLine(paused)).toBe("Paused. Resume it when you like");
  });
});

describe("one at work that asked a question and went on", () => {
  const asking: MissionView = { ...MISSION, answers: [{ question: "Mermaid, at 735 KB?", at: 1, asked: "meanwhile" }] };

  test("its badge says so, its row's line is the question, and Answer is offered with Stop", () => {
    expect(seenAs(asking)).toBe("Working · asked a question");
    expect(rowLine(asking)).toEqual({ label: "Asks", text: "Mermaid, at 735 KB?" });
    expect(actionsFor(asking)).toEqual(["answer", "pause", "stop"]);
  });

  test("it is in Needs you on the board: the answer is the reader's to give", () => {
    expect(columnOf(asking)).toBe("needs");
    // Answered, it works like any other; one the reader only reads asks its own person, and is at work to them.
    expect(columnOf({ ...asking, answers: [{ ...asking.answers[0]!, answer: "ya" }] })).toBe("working");
    expect(columnOf({ ...asking, changeable: false })).toBe("working");
    expect(columnOf(MISSION)).toBe("working");
  });

  test("answered, or one the reader only reads, it is a mission at work like any other", () => {
    const answered: MissionView = { ...asking, answers: [{ ...asking.answers[0]!, answer: "ya" }] };
    expect(seenAs(answered)).toBe("Working");
    expect(actionsFor(answered)).toEqual(["pause", "stop"]);
    expect(rowLine(answered)?.label).toBe("Now");
    expect(seenAs({ ...asking, changeable: false })).toBe("Working");
  });
});

describe("the four meters", () => {
  test("steps settled of the checklist — a skipped one counts — and each limit as used of allowed, turns with their steps", () => {
    const plan = { steps: [{ state: "done" }, { state: "skipped" }, { state: "active" }, { state: "pending" }] };
    const [steps, turns, hours, spent] = meters({ ...MISSION, turnsUsed: 12, workedMs: 72 * 60_000, tokensUsed: 1_250_000 }, plan, 37);
    expect(steps).toMatchObject({ label: "Checklist", said: "2 of 4", share: 0.5 });
    // A turn is a whole round of work: "12 of 50" alone read as twelve actions (0.8.0).
    expect(turns).toMatchObject({ label: "Turns", said: "12 of 50 · 37 steps", near: false });
    expect(meters({ ...MISSION, turnsUsed: 1 }, plan, 1)[1]?.said).toBe("1 of 50 · 1 step");
    expect(meters({ ...MISSION, turnsUsed: 0 }, plan)[1]?.said).toBe("0 of 50");
    expect(hours).toMatchObject({ label: "Hours", said: "1h 12m of 8h", near: false });
    expect(spent).toMatchObject({ label: "Tokens", said: "1.3M of 50M", near: false });
  });

  test("a coding CLI's turn at work: what it has spent so far, said as an estimate with a bar, where it read unknown", () => {
    const atWork = (running: number, tokensUsed = 0) => meters({ ...MISSION, tokensUsed, shown: { turns: false, tokens: tokensUsed > 0 ? "known" : "unknown", running } }, null)[3]!;
    expect(atWork(26_742_673)).toMatchObject({ label: "Tokens", said: "about 26.7M of 50M so far, an estimate", near: false });
    expect(atWork(26_742_673).share).toBeCloseTo(0.5348, 3);
    expect(atWork(26_742_673)).not.toHaveProperty("bar");
    // Added to what earlier turns counted, and the meter turns at 80% of the limit with it.
    expect(atWork(5_000_000, 10_000_000)).toMatchObject({ said: "about 15M of 50M so far, an estimate", near: false });
    expect(atWork(31_000_000, 10_000_000)).toMatchObject({ said: "about 41M of 50M so far, an estimate", near: true });
    // No turn at work: what it was.
    expect(meters({ ...MISSION, shown: { turns: false, tokens: "unknown" } }, null)[3]).toMatchObject({ said: "unknown of 50M (its coding CLI reports none)", bar: false });
  });

  test("an hours limit reads in hours and minutes: one raised from where a mission stood is no long float (0.8.8)", () => {
    const said = (hours: number) => meters({ ...MISSION, workedMs: 72 * 60_000, limits: { ...MISSION.limits, hours } }, null)[2]!.said;
    expect(said(8.960713333333333)).toBe("1h 12m of 8h 58m");
    expect(said(8)).toBe("1h 12m of 8h");
    expect(said(1.5)).toBe("1h 12m of 1h 30m");
    expect(said(0.25)).toBe("1h 12m of 15m");
  });

  test("a meter turns at 80% of its limit, where the daemon warns the chat — not before", () => {
    const at = (turnsUsed: number) => meters({ ...MISSION, turnsUsed }, null)[1]!.near;
    expect(at(39)).toBe(false);
    expect(at(40)).toBe(true);
    expect(meters({ ...MISSION, workedMs: 0.8 * 1.5 * 3_600_000, limits: { ...MISSION.limits, hours: 1.5 } }, null)[2]).toMatchObject({ said: "1h 12m of 1h 30m", near: true });
  });

  test("no checklist yet is said so, with no bar to fill", () => {
    expect(meters(MISSION, null)[0]).toMatchObject({ said: "no checklist yet", share: null });
  });

  test("a coding CLI's mission: its turns a count with no limit and no bar, its tokens unknown or a floor (0.8.8)", () => {
    // msn_53b16d: 1h03m in 2 turns and 215 steps, drawn "2 of 100" with a bar — a limit no CLI mission is held to.
    const cli: MissionView = { ...MISSION, turnsUsed: 2, tokensUsed: 0, shown: { turns: false, tokens: "unknown" } };
    const [, turns, , spent] = meters(cli, null, 215);
    expect(turns).toEqual({ label: "Turns", said: "2 turns · 215 steps", share: null, near: false, bar: false });
    expect(spent).toEqual({ label: "Tokens", said: "unknown of 50M (its coding CLI reports none)", share: null, near: false, bar: false });
    expect(meters({ ...cli, turnsUsed: 1 }, null)[1]?.said).toBe("1 turn");
    // Past what a model's mission would be held to, still no warning: the limit is not in force.
    expect(meters({ ...cli, turnsUsed: 99 }, null)[1]).toMatchObject({ near: false, share: null });
    // Reported for some turns only: at least that many, against the limit that holds.
    expect(meters({ ...cli, tokensUsed: 45_000_000, shown: { turns: false, tokens: "partial" } }, null)[3]).toMatchObject({ said: "at least 45M of 50M", near: true });
    // A model's mission keeps its bars.
    expect(meters(MISSION, null).filter((meter) => meter.bar === false)).toEqual([]);
  });
});

describe("what refused its last result", () => {
  test("a check, with its output as it was printed; or the reviewer, by its words and not as a check that failed", () => {
    expect(refusedLast("$ grep -q hello out.txt\n[no output, exit code 1]")).toEqual({ by: "check", title: "Last check failed", said: "$ grep -q hello out.txt\n[no output, exit code 1]" });
    expect(refusedLast("Reviewer: It names no shade.\nNor who chose it.")).toEqual({ by: "reviewer", title: "Why the reviewer sent it back", said: "It names no shade.\nNor who chose it." });
    expect(refusedLast("Reviewer, out of time before it judged the work: checked half of it")).toEqual({ by: "reviewer", title: "What the reviewer found before its time ran out", said: "checked half of it" });
  });
});

describe("why a turn started", () => {
  test("the page's own line, which the daemon writes from what woke it", () => {
    const prompt = "MISSION msn_1 — turn 3 of at most 50\nGoal: x\nWhy this turn: Gading answered your question: yes.\nChecklist: …";
    expect(whyStarted({ prompt, system: true, cause: { via: "mission" } })).toBe("Gading answered your question: yes");
    // Written for the model, with tool names in backticks; read by a person as words.
    expect(whyStarted({ prompt: "Why this turn: the mission starts. Write the checklist with `notes` (`steps`) first, then begin.", system: true })).toBe("the mission starts. Write the checklist with notes (steps) first, then begin");
  });

  test("a job's end, from its cause, when the page has no line", () => {
    expect(whyStarted({ prompt: "job done", system: true, cause: { via: "job completion", outcome: "finished" } })).toBe("a background job finished");
    expect(whyStarted({ prompt: "x", system: true })).toBe("Nouride started this turn");
  });
});

describe("what it needs from a person", () => {
  test("a sentence for each wait, naming the page's buttons — and a draft says whose it is", () => {
    expect(needsYouSaid(waiting("limit", { reason: "its turn limit (50 turns)" }))).toBe("It reached its turn limit (50 turns). Continue raises that limit by what Limits sets for it; Stop ends it.");
    expect(needsYouSaid(waiting("accept", { reason: "Wrote result.txt." }))).toBe("Its work is done and its checks passed. Accept the result, or Continue with what is missing.");
    expect(needsYouSaid(waiting("accept", { checks: [] }))).toBe("Its work is done. Accept the result, or Continue with what is missing.");
    expect(needsYouSaid(waiting("accept", { startedAt: null, byAgent: "nox" }))).toBe("A draft by nox: nothing runs until someone starts it.");
    // Drafted for a connected app: the app is what its person knows it by.
    expect(needsYouSaid(waiting("accept", { startedAt: null, byAgent: "nox", byApp: "Claude Code" }))).toBe("A draft from Claude Code: nothing runs until someone starts it.");
    expect(needsYouSaid(waiting("approval", { reason: "#apr_1 exec: rm -rf build" }))).toBe("Nothing else can move until you answer #apr_1 exec: rm -rf build.");
    expect(needsYouSaid(waiting("stuck", { reason: "three turns in a row failed" }))).toBe("It is stuck: three turns in a row failed. Continue to try again, Stop to end it.");
  });

  test("a result file inside its folder is named from there; one outside keeps its whole path", () => {
    expect(inFolder("/work/m/out/report.md", "/work/m/")).toBe("out/report.md");
    expect(inFolder("/elsewhere/report.md", "/work/m")).toBe("/elsewhere/report.md");
  });
});

describe("the list row's line", () => {
  test("the step it is on, what it waits for, its report, why it ended", () => {
    expect(rowLine({ ...MISSION, checklist: { done: 1, total: 3, active: "Write report.md" } })).toEqual({ label: "Now", text: "Write report.md" });
    expect(rowLine({ ...MISSION, checklist: null })).toEqual({ label: "Now", text: "writing its checklist" });
    expect(rowLine({ ...MISSION, status: "queued", reason: "waits for msn_1" })).toEqual({ label: "Queued", text: "waits for msn_1" });
    expect(rowLine(waiting("input", { reason: "Which branch?" }))).toEqual({ label: "Needs you", text: "It asks: Which branch?" });
    expect(rowLine({ ...MISSION, status: "done", seen: "done", report: "All green." })).toEqual({ label: "Report", text: "All green." });
    expect(rowLine({ ...MISSION, status: "stopped", seen: "ended", reason: "stopped by Gading" })).toEqual({ label: "Why", text: "stopped by Gading" });
  });
});

describe("the new mission form", () => {
  test("checks one per line with blanks dropped, the reviewer's words or none at all, and only what was set", () => {
    const base = { agent: "nova", goal: "  Upgrade the client  ", checks: "bun test\n\n  bun run lint \n", review: "  the changelog says it ", noReview: false, workdir: " " };
    expect(startInput(base)).toEqual({ agent: "nova", goal: "Upgrade the client", checks: ["bun test", "bun run lint"], review: "the changelog says it" });
    // Skipping the reviewer wins over criteria typed before the box was ticked.
    expect(startInput({ ...base, noReview: true, workdir: "/srv/api" })).toEqual({ agent: "nova", goal: "Upgrade the client", checks: ["bun test", "bun run lint"], noReview: true, workdir: "/srv/api" });
    // Ticked while it had checks, and they were taken away again: with none, the reviewer is what decides, by the words typed for it.
    expect(startInput({ ...base, checks: " \n ", noReview: true })).toEqual({ agent: "nova", goal: "Upgrade the client", review: "the changelog says it" });
    expect(startInput({ ...base, checks: "", review: "" })).toEqual({ agent: "nova", goal: "Upgrade the client" });
    // Its name where one was typed; left empty, none is sent and the daemon names it from its goal.
    expect(startInput({ ...base, checks: "", review: "", title: "  The client upgrade  " })).toEqual({ agent: "nova", title: "The client upgrade", goal: "Upgrade the client" });
    expect(startInput({ ...base, checks: "", review: "", title: "   " })).toEqual({ agent: "nova", goal: "Upgrade the client" });
  });

  test("its brief where one was typed, and its own limits as numbers: tokens typed in millions are sent whole, a field left empty is not sent", () => {
    const base = { agent: "nova", goal: "Upgrade the client", checks: "", review: "", noReview: false, workdir: "" };
    expect(startInput({ ...base, brief: "  Read the changelog first.\nThen the tests.  ", limits: { hours: " 24 ", turns: "", tokens: "400" } })).toEqual({
      agent: "nova",
      goal: "Upgrade the client",
      brief: "Read the changelog first.\nThen the tests.",
      limits: { hours: 24, tokens: 400_000_000 },
    });
    // Half an hour, and a part of a million: as typed, tokens rounded to whole ones.
    expect(startInput({ ...base, limits: { hours: "0.5", turns: "120", tokens: "0.25" } }).limits).toEqual({ hours: 0.5, turns: 120, tokens: 250_000 });
    // Nothing typed in any: no limits of its own, and no brief.
    expect(startInput({ ...base, brief: "   ", limits: { hours: "", turns: " ", tokens: "" } })).toEqual({ agent: "nova", goal: "Upgrade the client" });
    // What is not a number is told apart before anything is sent.
    expect(limitsAreNumbers({ hours: "12", turns: "", tokens: "250" })).toBe(true);
    expect(limitsAreNumbers({ hours: "a day", turns: "", tokens: "" })).toBe(false);
  });

  test("a limit is sent only inside the bounds the daemon reports", () => {
    const hours = { min: 0.25, max: 168, integer: false };
    const turns = { min: 1, max: 1000, integer: true };
    expect([fits(1.5, hours), fits(0.1, hours), fits(169, hours)]).toEqual([true, false, false]);
    expect([fits(50, turns), fits(2.5, turns), fits(0, turns), fits(Number.NaN, turns)]).toEqual([true, false, false, false]);
    expect(fits(5_000_000_000, { min: 100_000, integer: true })).toBe(true);
  });
});

describe("the limits form", () => {
  // Six agents on, five of them at the number they share: the slots on the box follow its room, three, and may go to six.
  const LIMITS: MissionSettings = {
    perAgent: 1,
    maxRunning: 3,
    limitHours: 12,
    limitTurns: 50,
    limitTokens: 50_000_000,
    auto: true,
    room: 3,
    following: 5,
    defaults: { perAgent: 1, maxRunning: 3, limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 },
    bounds: {
      perAgent: { min: 1, integer: true },
      maxRunning: { min: 1, max: 6, integer: true },
      limitHours: { min: 0.25, max: 168, integer: false },
      limitTurns: { min: 1, max: 100_000, integer: true },
      limitTokens: { min: 100_000, integer: true },
    },
    editable: true,
  };

  test("a field at its default is empty, so what was changed stands out; tokens are shown in millions", () => {
    expect(["perAgent", "maxRunning", "limitHours", "limitTurns", "limitTokens"].map((key) => fieldText(LIMITS, key as never))).toEqual(["", "", "12", "", ""]);
    // The slots set by hand are set, even at the number the agents would give.
    expect(fieldText({ ...LIMITS, auto: false }, "maxRunning")).toBe("3");
    expect(fieldText({ ...LIMITS, limitTokens: 2_500_000 }, "limitTokens")).toBe("2.5");
    expect([range("maxRunning", LIMITS.bounds.maxRunning), range("limitHours", LIMITS.bounds.limitHours), range("limitTokens", LIMITS.bounds.limitTokens)]).toEqual(["1–6", "0.25–168, fractions allowed", "0.1M or more"]);
    // An agent's number is a person's to choose: no most.
    expect(range("perAgent", LIMITS.bounds.perAgent)).toBe("1 or more");
  });

  test("a save sends what was typed, tokens back from millions, and an emptied field as null — back to its default", () => {
    expect(limitsPatch(LIMITS, { maxRunning: "5", limitTokens: "2.5", limitHours: "" })).toEqual({ patch: { maxRunning: 5, limitTokens: 2_500_000, limitHours: null }, bad: [] });
    // What a field already held is no change: an empty field at its default, or the value typed back.
    expect(limitsPatch(LIMITS, { perAgent: "", limitHours: "12", limitTurns: " " })).toEqual({ patch: {}, bad: [] });
    // Back to following the agents, from a number set by hand.
    expect(limitsPatch({ ...LIMITS, auto: false, maxRunning: 4 }, { maxRunning: "" })).toEqual({ patch: { maxRunning: null }, bad: [] });
  });

  test("a value outside the bounds the daemon reports is held back, not sent", () => {
    expect(limitsPatch(LIMITS, { maxRunning: "7", limitTurns: "20" })).toEqual({ patch: { limitTurns: 20 }, bad: ["maxRunning"] });
    expect(limitsPatch(LIMITS, { limitTokens: "0.05", perAgent: "2.5", limitHours: "x" }).bad).toEqual(["limitTokens", "perAgent", "limitHours"]);
    expect(limitsPatch(LIMITS, { perAgent: "0" }).bad).toEqual(["perAgent"]);
  });

  test("the server's most moves with the agents' number typed beside it, so both are raised in one save", () => {
    // Five agents at ten each and the one with a number of its own: fifty-one at once, where six was the most saved.
    expect(boundsNow(LIMITS, { perAgent: "10" }).maxRunning.max).toBe(51);
    expect(limitsPatch(LIMITS, { perAgent: "10", maxRunning: "10" })).toEqual({ patch: { perAgent: 10, maxRunning: 10 }, bad: [] });
    expect(limitsPatch(LIMITS, { perAgent: "10", maxRunning: "52" }).bad).toEqual(["maxRunning"]);
    // Down as well: what the lower number leaves room for, never what was saved.
    const three = { ...LIMITS, perAgent: 3, bounds: { ...LIMITS.bounds, maxRunning: { min: 1, max: 16, integer: true } } };
    expect(limitsPatch(three, { perAgent: "1", maxRunning: "7" }).bad).toEqual(["maxRunning"]);
    // Emptied, it is the default again; one that cannot be saved moves nothing.
    expect(boundsNow(three, { perAgent: " " }).maxRunning.max).toBe(6);
    expect([boundsNow(three, { perAgent: "1.5" }).maxRunning.max, boundsNow(three, { perAgent: "0" }).maxRunning.max, boundsNow(three, {}).maxRunning.max]).toEqual([16, 16, 16]);
  });

  test("what is said under the form is of the numbers as a save would leave them", () => {
    const follows = { most: 3, follows: true, room: 3 };
    expect(slotsNow(LIMITS, {})).toEqual({ slots: 1, server: follows });
    expect(slotsNow(LIMITS, { perAgent: "10" })).toEqual({ slots: 10, server: follows });
    // The server's own number is one missions run at: past its room it is said, whatever each agent may run.
    expect(slotsNow(LIMITS, { maxRunning: "6" })).toEqual({ slots: 6, server: { most: 6, follows: false, room: 3 } });
    expect(slotsNow({ ...LIMITS, auto: false, maxRunning: 5 }, {})).toEqual({ slots: 5, server: { most: 5, follows: false, room: 3 } });
    // Emptied, the server follows its room again, and an agent's number its default.
    expect(slotsNow({ ...LIMITS, auto: false, maxRunning: 5, perAgent: 9 }, { maxRunning: "", perAgent: "" })).toEqual({ slots: 1, server: follows });
    // A number that cannot be saved is not spoken of: the one saved is, which here is none.
    expect(slotsNow(LIMITS, { maxRunning: "99", perAgent: "0" })).toEqual({ slots: 1, server: follows });
  });
});

describe("now", () => {
  const step = (seq: number, kind: TurnStep["kind"], text: string, extra: Partial<TurnStep> = {}): TurnStep => ({ seq, at: seq, kind, text, ms: 0, ...extra });
  const live = (steps: TurnStep[]): LiveTurn => ({ id: "t", agentId: "nova", chatId: "msn_1", status: "running", prompt: "", reply: "", toolCalls: 0, startedAt: 0, steps, cursor: 0 });

  test("the newest call still open — a parallel batch's last, not the first to finish", () => {
    const steps = [step(1, "tool", "exec bun test", { callId: "a" }), step(2, "tool", "read report.md", { callId: "b" }), step(3, "tool_done", "exec ok · 3s", { callId: "a" })];
    expect(stepNow(steps)).toEqual({ what: "call", text: "read report.md" });
    expect(nowSaid(MISSION, live(steps), [])).toBe("read report.md");
    // Both still open: the one asked for last is the one said.
    expect(stepNow(steps.slice(0, 2))).toEqual({ what: "call", text: "read report.md" });
  });

  test("between calls: the model's newest thought, or thinking; a parked call is a wait", () => {
    expect(stepNow([step(1, "tool", "exec ls", { callId: "a" }), step(2, "tool_done", "exec ok", { callId: "a" })])).toEqual({ what: "thinking", text: null });
    expect(stepNow([step(1, "reasoning", "The tests need the new client first.")])).toEqual({ what: "thinking", text: "The tests need the new client first." });
    expect(stepNow([step(1, "waiting", "waiting for approval: exec")])).toEqual({ what: "waiting", text: "waiting for approval: exec" });
    expect(nowSaid(MISSION, live([]), [])).toBe("Thinking…");
  });

  test("with no turn running: its checks, the queue, a job it waits on, or the next turn", () => {
    expect(nowSaid({ ...MISSION, status: "checking" }, undefined, [])).toBe("Running its checks");
    // Its commands passed and the reviewer looks: minutes a pass, said as what it is (0.8.10).
    expect(nowSaid({ ...MISSION, status: "checking" }, undefined, [], { pass: 2, of: 3, since: 0 })).toBe("The reviewer is looking: pass 2 of 3");
    expect(nowSaid({ ...MISSION, status: "queued", reason: null }, undefined, [])).toBe("Waiting for a free slot");
    expect(nowSaid(MISSION, undefined, [{ id: "job_1", command: "bun run build", startedAt: 0 }])).toBe("Waiting on bun run build");
    expect(nowSaid(MISSION, undefined, [])).toBe("Between turns. The next starts shortly");
  });
});

describe("a turn at work, on the mission's page", () => {
  const now = Date.now();
  const step = (at: number, seq: number) => ({ seq, at, kind: "tool", text: "exec", ms: 1 }) as TurnStep;
  const live = (steps: TurnStep[]) => ({ status: "running", startedAt: now - 70 * 60_000, steps }) as unknown as LiveTurn;
  const drawn = (mission: MissionView, turn: LiveTurn | undefined) => renderToString(createElement(NowLine, { mission, live: turn, jobs: [] }));

  test("says when it last took a step, beside how long it has run: an hour's turn looks the same alive or stuck", () => {
    expect(drawn(MISSION, live([step(now - 30 * 60_000, 1), step(now - 4 * 60_000, 2)]))).toContain("last step 4 min ago");
    // No step on the page yet: what the mission's record says of it.
    expect(drawn({ ...MISSION, activeAt: now - 9 * 60_000 }, live([]))).toContain("last step 9 min ago");
    expect(drawn(MISSION, live([]))).not.toContain("last step");
  });

  test("a step of this minute is not said again: it is the line itself", () => {
    expect(drawn(MISSION, live([step(now - 20_000, 1)]))).not.toContain("last step");
    expect(drawn({ ...MISSION, activeAt: now - 5_000 }, live([]))).not.toContain("last step");
  });

  test("says nothing of it between turns", () => {
    expect(drawn({ ...MISSION, activeAt: now - 9 * 60_000 }, undefined)).not.toContain("last step");
  });
});

describe("the Brief card (0.8.11)", () => {
  test("its own folder's BRIEF.md, or the file its goal names — opened by its file's name", () => {
    expect(briefShown("/w/private/nova/missions/msn_1/BRIEF.md", "msn_1")).toEqual({ name: "BRIEF.md", said: "Kept in its folder: each turn starts from it, beside the goal." });
    expect(briefShown("/w/private/nouva/audit_rina/BRIEF.md", "msn_1")).toEqual({ name: "BRIEF.md", said: "Named in its goal: /w/private/nouva/audit_rina/BRIEF.md" });
    expect(briefShown("/w/private/nouva/brief-kk.md", "msn_1").name).toBe("brief-kk.md");
    expect(briefShown(null, "msn_1").name).toBe("BRIEF.md");
  });
});

describe("a picture a report names", () => {
  const FOLDER = "/w/private/nix/missions/msn_1";
  const FILES = [`${FOLDER}/report-notes.md`, `${FOLDER}/flow.png`, `${FOLDER}/charts/before it.JPG`, `${FOLDER}/logo.svg`, "/home/you/project/shot.webp"].map((path) => ({ path, send: false }));
  const at = (name: string) => ownPicture("msn_1", FILES, FOLDER, name);

  test("is one of the mission's own result files: as its folder has it, by its name alone, with ./ or a link's %20", () => {
    expect(at("flow.png")).toBe("/api/control/missions/msn_1/files/1");
    expect(at("./flow.png")).toBe("/api/control/missions/msn_1/files/1");
    expect(at("charts/before%20it.JPG")).toBe("/api/control/missions/msn_1/files/2");
    expect(at("before it.JPG")).toBe("/api/control/missions/msn_1/files/2");
    // In a folder the person named, outside the mission's own: by its whole path or its name.
    expect(at("/home/you/project/shot.webp")).toBe("/api/control/missions/msn_1/files/4");
    expect(at("shot.webp")).toBe("/api/control/missions/msn_1/files/4");
  });

  test("a name it does not hold, a file that is no picture and an SVG are none: nothing is drawn from them", () => {
    expect(at("elsewhere.png")).toBeNull();
    expect(at("report-notes.md")).toBeNull();
    expect(at("logo.svg")).toBeNull();
    expect(at("https://example.com/flow.png")).toBeNull();
    expect(at("%E0%A4%A")).toBeNull();
  });
});

describe("the model a mission works on, as its page says it", () => {
  const open = { startedAt: 1_000 };

  test("the stronger model, with that it costs more; the agent's own, with why", () => {
    expect(worksOnSaid({ ...open, worksOn: { model: "strong-model", stronger: true } }, "Nova")).toBe("Works on strong-model, Nova's stronger model. A stronger model costs more.");
    expect(worksOnSaid({ ...open, worksOn: { model: "own-model", stronger: false } }, "Nova")).toBe("Works on own-model, Nova's own model. No stronger model is set for it.");
  });

  test("one not started yet will work on it: a draft is read before anything is spent", () => {
    expect(worksOnSaid({ startedAt: null, worksOn: { model: "strong-model", stronger: true } }, "Nova")).toBe("Will work on strong-model, Nova's stronger model. A stronger model costs more.");
  });

  test("a coding app that stayed on the agent's own model is said so, with the stronger model it could not switch to", () => {
    expect(worksOnSaid({ ...open, worksOn: { model: "sonnet", cli: "Claude Code", stronger: false, kept: "huge" } }, "Nova")).toBe(
      "Works on sonnet, Nova's own model. Claude Code could not switch this mission to its stronger model, huge.",
    );
  });

  test("a coding app's model is said by the name it offers it under, as the picker lists it, not the value it is picked with", () => {
    const named = (value: string) => ({ haiku: "Haiku 5.5", opus: "Opus 5.5" })[value];
    expect(worksOnSaid({ ...open, worksOn: { model: "haiku", cli: "Claude Code", stronger: false, chosen: true } }, "Nova", named)).toBe("Works on Haiku 5.5, chosen for this mission.");
    expect(worksOnSaid({ ...open, worksOn: { model: "sonnet", cli: "Claude Code", stronger: false, chosen: true, kept: "opus" } }, "Nova", named)).toBe(
      "Works on sonnet, Nova's own model. Claude Code could not switch this mission to Opus 5.5, chosen for it.",
    );
  });

  test("a coding app's default it has not named yet is said as that app's", () => {
    expect(worksOnSaid({ ...open, worksOn: { cli: "Claude Code", stronger: false } }, "Nova")).toBe("Works on Claude Code's default, Nova's own model. No stronger model is set for it.");
  });

  test("nothing where the server says none: a mission that ended, or a server from before the field", () => {
    expect(worksOnSaid(open, "Nova")).toBeNull();
  });
});
