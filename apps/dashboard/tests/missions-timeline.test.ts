/**
 * A mission's turns as its page's timeline (0.8.8, `modules/missions/lib/timeline.ts`): why each started, in words a
 * person reads — each pattern a sentence the daemon writes — and the turns themselves, newest first, a run of the same
 * failure as one entry, the wait before a turn said where it was long.
 */

import { describe, expect, test } from "bun:test";
import type { ChatTurn } from "@nouride/wire";
import { reasonOf, timelineOf, turnsShown } from "@/modules/missions/lib/timeline";

/** A mission turn's prompt: its page, with the "Why this turn:" the daemon wrote, then the checklist's line. */
const page = (why: string) => `MISSION msn_1 — turn 2 · 5m of 8h · 1M of 100M tokens\nGoal: fix it\nDone when: a person accepts.\nWhy this turn: ${why}\nChecklist: 1 of 3 steps done`;

describe("why a turn started", () => {
  test("a wake-up's text read for what woke it — nox's answer, a job's end, a helper's, a wait, an approval", () => {
    // The page's line for a wake-up is its whole text: on msn_2fa88b the timeline read "[System event — not a message
    // from a person. Nobody is waiting on a reply.]".
    const event = "[System event — not a message from a person. Nobody is waiting on a reply.]\n@nix\n";
    expect(reasonOf({ prompt: page(`${event}The answer from nox has arrived, to what you asked at 22:31 (2m ago)`) })).toEqual({ kind: "answer", text: "nox answered" });
    expect(reasonOf({ prompt: page(`${event}Background job job_1 finished successfully after 7s: \`du -sh\``) })).toEqual({ kind: "job", text: "a background job finished" });
    expect(reasonOf({ prompt: page(`${event}Background job job_1 was interrupted by a restart after 11s`) })).toEqual({ kind: "job", text: "a background job was interrupted" });
    // `helper-wake-text.ts`: its id, its goal quoted, then how it went.
    expect(reasonOf({ prompt: page(`${event}Background helper job_2 ("count the lines") stopped before it finished its work.`) })).toEqual({ kind: "job", text: "a background helper stopped short" });
    expect(reasonOf({ prompt: page(`${event}Background helper job_2 ("count the lines") finished after 2m.`) })).toEqual({ kind: "job", text: "a background helper finished" });
    // `budget-nudges.ts`'s lead nudge, as 0.8.16 writes it and as turns stored before it carry it.
    expect(reasonOf({ prompt: page('[still working, not finished] nox has been working on "Code review…" for 10 min (job_23ae); it was asked') })).toEqual({ kind: "working", text: "nox still working, 10 min in" });
    expect(reasonOf({ prompt: page('[still working — not finished] nox has been working on "Code review…" for 10 min (job_23ae); it was asked') })).toEqual({ kind: "working", text: "nox still working, 10 min in" });
    // Not by the call's own name: "claude-code:mcp__nouride__mission approved" was on a mission's page (live).
    expect(reasonOf({ prompt: page("[system] 5550001111 has just approved the `claude-code:mcp__nouride__mission` call you asked about") })).toEqual({ kind: "approval", text: "what it asked for was approved" });
    expect(reasonOf({ prompt: page("[system] 5550001111 has just refused the `nouride` call you asked about") })).toEqual({ kind: "approval", text: "what it asked for was refused" });
    // By the name of who answered, as the daemon says it since: a full one, or where they answered.
    expect(reasonOf({ prompt: page("[system] Mira Santoso has just approved the `exec` call you asked about") })).toEqual({ kind: "approval", text: "what it asked for was approved" });
    expect(reasonOf({ prompt: page("[system] mira, on the dashboard has just refused the `exec` call you asked about") })).toEqual({ kind: "approval", text: "what it asked for was refused" });
  });

  test("the mission's own reasons: its start, the next step, a person, a retry, a restart", () => {
    expect(reasonOf({ prompt: page("the mission starts. Write the checklist with `notes` (`steps`) first, then begin.") })).toEqual({ kind: "start", text: "the mission started" });
    expect(reasonOf({ prompt: page("continue with the next step.") })).toEqual({ kind: "next", text: "on to the next step" });
    expect(reasonOf({ prompt: page("Gading said to go on.") })).toEqual({ kind: "person", text: "Gading said to go on" });
    expect(reasonOf({ prompt: page("its model could not answer at the last try (overloaded). Trying again — carry on from the page.") })).toEqual({ kind: "retry", text: "tried again after its model failed" });
    expect(reasonOf({ prompt: page("the daemon restarted. Carry on from the page.") })).toEqual({ kind: "restart", text: "after a restart" });
    expect(reasonOf({ prompt: page("the daemon restarted while this mission was running. It was cut off in `exec`. Carry on from the page.") })).toEqual({ kind: "restart", text: "after a restart" });
    // `checking.ts` (0.8.10): its checks passed with a person's words unread — the sentence the daemon writes.
    expect(reasonOf({ prompt: page("your checks passed, but while they ran a person told you something you have not read — it is on this page. If it changes the work, do it; if not, call `mission` done again.") })).toEqual({
      kind: "told",
      text: "to read what a person told it during its checks",
    });
  });

  // The whole sentence stood on its chip, instructions to the agent and all: "a check failed. What it said is on this
  // page. Fix it, then call mission done again…" of a mission with no check, which its reviewer had sent back (live).
  test("a result refused says who refused it, and not what its agent was told to do about it", () => {
    expect(reasonOf({ prompt: page("the reviewer sent it back. What it found is on this page. Do what is missing, then call `mission` done again.") })).toEqual({ kind: "review", text: "the reviewer sent it back" });
    expect(reasonOf({ prompt: page('a check failed. What it said is on this page. Fix it, then call `mission` done again. Only where the check itself is wrong, and no work could ever pass it, propose another with action "replace_check".') })).toEqual({ kind: "check", text: "a check failed" });
    expect(reasonOf({ prompt: page('a check could not run, since it would have asked a person. Why is on this page. No work can pass it: propose one that only reads, with `mission` action "replace_check".') })).toEqual({ kind: "check", text: "a check could not run" });
  });

  test("a person's word: whose, and what they said of it, in words about the agent and not to it", () => {
    const person = (text: string) => ({ kind: "person", text }) as const;
    expect(reasonOf({ prompt: page("Rina answered your question: the blue one.") })).toEqual(person("Rina answered its question: the blue one"));
    expect(reasonOf({ prompt: page("Rina answered your question: the blue one. You said the mission was done while this question was open, and that was not taken. Do what the answer changes, then call `mission` done again.") })).toEqual(person("Rina answered its question: the blue one."));
    expect(reasonOf({ prompt: page("Rina answered your question: this one\n\nWith it: inputs/note-1/card.png") })).toEqual(person("Rina answered its question: this one"));
    expect(reasonOf({ prompt: page("Rina said to go on and left you a note, marked NEW on this page: follow it.") })).toEqual(person("Rina said to go on, with a note"));
    expect(reasonOf({ prompt: page("Rina said to go on after a pause (agent nouva paused it). The turn you were in was cut off and your background jobs were ended. Go on from your checklist.") })).toEqual(person("Rina said to go on after a pause"));
    expect(reasonOf({ prompt: page("Rina said to go on after a pause (Rina paused it) and left you a note, marked NEW on this page: follow it. The turn you were in was cut off.") })).toEqual(person("Rina said to go on after a pause, with a note"));
    expect(reasonOf({ prompt: page("Rina sent its result back without saying what is missing. Check the work against the goal again, then call `mission` done.") })).toEqual(person("Rina sent its result back"));
    expect(reasonOf({ prompt: page("Rina opened this mission again after it had ended (failed: gave up: no tool to write with), and left you a note, marked NEW on this page: follow it. What it did is in its folder.") })).toEqual(person("Rina opened it again, with a note"));
    expect(reasonOf({ prompt: page("Rina agreed to replace a check: `test -s b.md` is the mission's check now, in place of `test -s a.md`. Go on, and call `mission` done once the work is done.") })).toEqual(person("Rina agreed to replace a check"));
    expect(reasonOf({ prompt: page("Rina refused to replace a check: `test -s a.md` stays, and `test -s b.md` is not used. Do not propose that one again.") })).toEqual(person("Rina refused to replace a check"));
  });

  test("what it handed out, what it waited for, and what the clock did", () => {
    expect(reasonOf({ prompt: page("the mission you handed to nova, msn_1ab, is done: The menu has twelve lines.") })).toEqual({ kind: "answer", text: "the mission it gave nova is done" });
    expect(reasonOf({ prompt: page("the mission you handed to nova, msn_1ab, ended (failed): gave up: no menu") })).toEqual({ kind: "answer", text: "the mission it gave nova failed" });
    expect(reasonOf({ prompt: page("the mission you handed to nova, msn_1ab, ended (stopped): stopped by Rina") })).toEqual({ kind: "answer", text: "the mission it gave nova was stopped" });
    expect(reasonOf({ prompt: page("the approvals it parked were not answered in time and are refused. Do what can be done without them, or fail with what is left.") })).toEqual({ kind: "approval", text: "nobody answered what it asked for" });
    expect(reasonOf({ prompt: page("you have waited an hour for a job still running: job_1 (`bun run dev`). If it serves until it is stopped (a server, a watcher), it never ends.") })).toEqual({ kind: "working", text: "a background job still running after an hour" });
    expect(reasonOf({ prompt: page("the agent was asleep and has woken. Carry on from the page.") })).toEqual({ kind: "other", text: "its agent woke up" });
    expect(reasonOf({ prompt: page("nothing has happened in this mission for an hour. Carry on with the next step; if it cannot move, ask or fail.") })).toEqual({ kind: "other", text: "nothing had happened for an hour" });
  });

  test("a wake-up none of these name reads as a system event, never its raw text; anything else by its first sentence", () => {
    expect(reasonOf({ prompt: page("[System event — not a message from a person.]\nsomething new") }).text).toBe("a system event");
    expect(reasonOf({ prompt: page("the reviewer found gaps: tests missing") })).toEqual({ kind: "other", text: "the reviewer found gaps: tests missing" });
    expect(reasonOf({ prompt: page("its folder moved to v1.2 of the disk. Read `mission` show before you go on.") })).toEqual({ kind: "other", text: "its folder moved to v1.2 of the disk" });
    // A turn of no page at all: what started it, as the chat says it.
    expect(reasonOf({ prompt: "x", system: true, cause: { via: "job completion", outcome: "finished" } }).text).toBe("a background job finished");
  });
});

const turn = (n: number, over: Partial<ChatTurn> = {}): ChatTurn => ({
  id: `turn_${n}`,
  agentId: "nix",
  chatId: "msn_1",
  status: "done",
  prompt: page("continue with the next step."),
  reply: "",
  toolCalls: 1,
  startedAt: n * 60_000,
  endedAt: n * 60_000 + 30_000,
  durationMs: 30_000,
  steps: [],
  ...over,
});

describe("the turns, as entries", () => {
  test("newest first, numbered as they ran", () => {
    const entries = timelineOf([turn(1), turn(2), turn(3)]);
    expect(entries.map((entry) => (entry.kind === "turn" ? entry.number : 0))).toEqual([3, 2, 1]);
  });

  test("the same failure in a row is one entry, said once; a different one is its own", () => {
    // msn_2fa88b's first three: "Claude Code did not start: … You've hit your session limit", each a block of its own.
    const limit = "Claude Code did not start: session/prompt: Internal error: You've hit your session limit · resets 8:40pm (UTC)";
    const entries = timelineOf([
      turn(1, { status: "failed", error: limit }),
      turn(2, { status: "failed", error: limit }),
      turn(3, { status: "failed", error: limit }),
      turn(4, { status: "failed", error: "the model is overloaded" }),
      turn(5),
    ]);
    expect(entries.map((entry) => entry.kind)).toEqual(["turn", "turn", "repeat"]);
    const repeat = entries[2]!;
    expect(repeat.kind === "repeat" && [repeat.from, repeat.to, repeat.error, repeat.turns.length]).toEqual([1, 3, limit, 3]);
    expect(entries[1]!.kind === "turn" && entries[1]!.number).toBe(4);
  });

  test("the wait before a turn, where it was more than the daemon's own pace", () => {
    const entries = timelineOf([turn(1), turn(2), turn(40)]);
    // turn 2 started 30s after turn 1 ended; turn 40, 37m30s after turn 2.
    const waits = entries.map((entry) => entry.waitedMs);
    expect(waits).toEqual([37 * 60_000 + 30_000, null, null]);
  });
});

// A mission of forty turns drew forty cards down its page, under a checklist and a result that fold.
describe("the turns that show while they are folded", () => {
  const numbers = (entries: ReturnType<typeof timelineOf>, open = false) => turnsShown(entries, open).entries.map((entry) => (entry.kind === "turn" ? entry.number : `${entry.from}-${entry.to}`));

  test("the newest five, and how many older ones a press shows", () => {
    const entries = timelineOf(Array.from({ length: 8 }, (_, at) => turn(at + 1)));
    expect(numbers(entries)).toEqual([8, 7, 6, 5, 4]);
    expect(turnsShown(entries, false)).toMatchObject({ older: 3, folds: true });
  });

  test("opened, all of them, still with a way to fold them", () => {
    const entries = timelineOf(Array.from({ length: 8 }, (_, at) => turn(at + 1)));
    expect(numbers(entries, true)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(turnsShown(entries, true)).toMatchObject({ older: 0, folds: true });
  });

  test("five and fewer are whole, with nothing to press", () => {
    for (const count of [1, 5]) {
      const entries = timelineOf(Array.from({ length: count }, (_, at) => turn(at + 1)));
      expect(turnsShown(entries, false)).toMatchObject({ older: 0, folds: false });
      expect(numbers(entries).length).toBe(count);
    }
  });

  test("a run of failures held back counts each of its turns", () => {
    const limit = "the model is overloaded";
    // Turns 1 to 3 fail the same way and are one entry, the oldest: with five newer turns it is the one held back.
    const entries = timelineOf([...[1, 2, 3].map((n) => turn(n, { status: "failed", error: limit })), ...[4, 5, 6, 7, 8].map((n) => turn(n))]);
    expect(numbers(entries)).toEqual([8, 7, 6, 5, 4]);
    expect(turnsShown(entries, false).older).toBe(3);
  });
});

