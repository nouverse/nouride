/**
 * The reasons a mission's own turns start for, in words a person reads: each is a sentence the engine writes to the agent
 * (`missions/*`: `queueTurn`), told by how it starts. What follows is what the agent is to do about it, and no answer to
 * why the turn started. Read out whole, a turn after a refused result said "a check failed. What it said is on this page.
 * Fix it, then call mission done again. Only where the check itself is wrong…".
 *
 * On its own and importing nothing, so that the engine's tests read it too: a reason written there with no words here
 * fails them (`apps/engine/tests/missions/harness.ts`).
 */

/** What started a turn, as the timeline marks it. */
export type ReasonKind = "start" | "next" | "person" | "check" | "review" | "told" | "answer" | "job" | "approval" | "working" | "retry" | "restart" | "other";

export interface Reason {
  kind: ReasonKind;
  text: string;
}

/** An answer, without what its agent alone is told after it, where it had said it was done before the answer came. */
const answerOf = (words: string): string => words.replace(/ You said the mission was done while this question was open.*$/, "");

/** How a mission it gave another agent ended, by the status the engine names. */
const GIVEN_ENDED: Record<string, string> = { failed: "failed", stopped: "was stopped" };

const REASONS: readonly [starts: RegExp, kind: ReasonKind, said: (...found: string[]) => string][] = [
  [/^(.+?) answered your question: (.*)/, "person", (by, words) => `${by} answered its question: ${answerOf(words!)}`],
  [/^(.+?) said to go on( after a pause \(.*? paused it\))?( and left you a note)?/, "person", (by, pause, note) => `${by} said to go on${pause ? " after a pause" : ""}${note ? ", with a note" : ""}`],
  [/^(.+?) raised your limits/, "person", (by) => `${by} raised its limits`],
  [/^(.+?) sent its result back/, "person", (by) => `${by} sent its result back`],
  [/^(.+?) opened this mission again/, "person", (by) => `${by} opened it again, with a note`],
  [/^(.+?) (agreed|refused) to replace a check/, "person", (by, word) => `${by} ${word} to replace a check`],
  [/^the mission starts/, "start", () => "the mission started"],
  [/^continue/, "next", () => "on to the next step"],
  [/^the reviewer sent it back/, "review", () => "the reviewer sent it back"],
  [/^a check failed/, "check", () => "a check failed"],
  [/^a check could not run/, "check", () => "a check could not run"],
  // Its checks passed with a person's words still unread.
  [/^your checks passed, but while they ran/, "told", () => "to read what a person told it during its checks"],
  [/^the mission you handed to (.+?), \S+, (?:is done|ended \((\w+)\))/, "answer", (to, ended) => `the mission it gave ${to} ${ended ? (GIVEN_ENDED[ended] ?? "ended") : "is done"}`],
  [/^the approvals it parked were not answered/, "approval", () => "nobody answered what it asked for"],
  [/^you have waited an hour for/, "working", () => "a background job still running after an hour"],
  [/^its model could not answer/, "retry", () => "tried again after its model failed"],
  [/^your last turn ended because your replies reached the output limit/, "retry", () => "went on after its model ran out of room while thinking"],
  [/^the daemon restarted/, "restart", () => "after a restart"],
  [/^the agent was asleep/, "other", () => "its agent woke up"],
  [/^nothing has happened in this mission for an hour/, "other", () => "nothing had happened for an hour"],
];

/** The words for one, or null for a sentence that is none of them: a wake-up's, or a reason nobody has written words for. */
export function ownReason(why: string): Reason | null {
  for (const [starts, kind, said] of REASONS) {
    const found = starts.exec(why);
    if (found) return { kind, text: said(...found.slice(1)) };
  }
  return null;
}
