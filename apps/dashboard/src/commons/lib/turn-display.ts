/**
 * Which exchanges are drawn from the history, and which one is drawn live.
 *
 * This is one decision and it has to be made in one place, because making it in two was a bug that
 * hid the newest exchange in every conversation. The two rules were written separately: "don't draw a
 * turn live if the history already has it", and "don't draw a turn in the history if it is the live
 * one". Both are individually sensible, and together they mean a finished turn that is *both* — which
 * is every conversation's last turn, the moment the transcript loads — is drawn by neither.
 *
 * What that looked like: open a conversation with one exchange in it and get a blank page. Send a
 * message and the older exchanges appear while the new one vanishes. Refresh and the newest is gone
 * again. Reported as "masuk history session tiba2 kosong… gw refresh yang baru ilang, yang lama
 * keload", and all three sentences are this function being two functions.
 *
 * So: decide what is live first, then let the history keep everything else.
 */

import type { AskAnswer, ChatTurn, LiveTurn, TurnCause, TurnStep } from "@nouride/wire";

export interface Display {
  /** Drawn as finished exchanges, oldest first. */
  history: ChatTurn[];
  /** Drawn with the live step feed: the newest turn where it is, and before it the one it took over from. */
  live: LiveTurn[];
}

/** What a conversation with one agent is followed by: its newest turn, and the one followed before that one took over. */
export interface Followed {
  now: LiveTurn | null;
  before?: HeldTurn;
}

/**
 * What is followed after one more read. A turn followed already is extended, never replaced: a read carries the steps
 * since the last. With another turn there, the one followed until now is kept beside it, without the message this one
 * asks: sent into it and never read, it is off that turn's record, and drawn in both it reads as sent twice.
 */
export function follow(was: Followed, turn: LiveTurn | null, at: number): Followed {
  if (!turn || !was.now) return { now: turn };
  if (was.now.id === turn.id) return { ...was, now: { ...turn, steps: [...was.now.steps, ...turn.steps] } };
  const steps = turn.messageId ? was.now.steps.filter((step) => step.messageId !== turn.messageId) : was.now.steps;
  return { now: turn, before: { turn: { ...was.now, steps }, leftAt: at } };
}

export function splitForDisplay(recorded: ChatTurn[], { now: live, before }: Followed, revealing: string | null = null, readAt = 0): Display {
  /**
   * Live if it is still working, or if the history has not caught up with it yet, or if its answer is still being
   * shown (`revealing`, the turn `LiveTurnView` says it has not finished writing out).
   *
   * The second covers the moment between a turn ending and the transcript being refetched —
   * without it the answer blinks out of existence for a few hundred milliseconds. The third, an answer that came
   * whole as the turn ended: the history has every word of it a moment later, and drawn from there it was nothing
   * and then everything, where every other answer is written out.
   */
  const shown =
    live && (live.status === "running" || !recorded.some((turn) => turn.id === live.id) || live.id === revealing)
      ? live
      : null;

  /**
   * And the turn before it, until the history has it: a message that waited begins its own turn the moment one ends,
   * and the exchange just answered was off the page until the history was read again, then moved in anew. As it was
   * last seen, and no longer than a read made since: one that does not have it is not waited for again.
   */
  const left = before && readAt <= before.leftAt && !recorded.some((turn) => turn.id === before.turn.id) ? [before.turn] : [];

  return {
    // Everything the daemon has finished, except the one thing being drawn live. `running` is filtered
    // too, defensively: the daemon already withholds those, and a running turn drawn as a finished one
    // is the frozen `… 0 steps` bubble this whole rewrite started with.
    history: recorded.filter((turn) => turn.status !== "running" && turn.id !== shown?.id),
    live: [...left, ...(shown ? [shown] : [])],
  };
}

/** A turn that is no longer the one followed, or left a room's list of turns at work: as it was last seen, and when it was found gone. */
export interface HeldTurn {
  turn: LiveTurn;
  leftAt: number;
}

/**
 * The same decision for a room, where several turns can be at work and the daemon's list holds only those.
 *
 * A turn that ended was in neither list for a moment, then in the history with every word: an answer that came whole
 * as its turn ended was drawn as nothing and then everything, the way a one-to-one conversation's was. So a turn this
 * page saw at work stays live once it is over (`held`): as it was last seen until the history has it, then as the
 * history has it, for as long as its view is still writing its answer out (`revealing`).
 *
 * `readAt`: when the history was read. One read after a turn ended that does not have it is not waited for again.
 */
export function splitRoomForDisplay(recorded: ChatTurn[], atWork: LiveTurn[], held: readonly HeldTurn[], revealing: ReadonlySet<string>, readAt: number): { history: ChatTurn[]; live: LiveTurn[] } {
  const working = new Set(atWork.map((turn) => turn.id));
  const finished = new Map(recorded.filter((turn) => turn.status !== "running").map((turn) => [turn.id, turn]));
  const over: LiveTurn[] = [];
  for (const { turn, leftAt } of held) {
    if (working.has(turn.id)) continue;
    const record = finished.get(turn.id);
    if (!record) {
      if (readAt <= leftAt) over.push(turn);
    } else if (revealing.has(turn.id)) over.push({ ...record, cursor: turn.cursor });
  }
  const live = [...atWork, ...over];
  const shown = new Set(live.map((turn) => turn.id));
  return { history: recorded.filter((turn) => turn.status !== "running" && !shown.has(turn.id)), live };
}

/**
 * The words around an asked agent's name on its answer's line (`AskAnswers`): what it handed back, or why there is less
 * than an answer. Around the name, which is drawn in the agent's colour.
 */
export function answerHeading(status: AskAnswer["status"], update = false): { before: string; after: string } {
  // A later word, sent before the answer (`tell_asker`): what it is, whatever the turn that sent it went on to do.
  if (update) return { before: "Update from ", after: "" };
  switch (status) {
    case "done":
      return { before: "Answer from ", after: "" };
    case "failed":
      return { before: "", after: " could not answer" };
    case "cancelled":
      return { before: "", after: " was stopped before it answered" };
    case "interrupted":
      return { before: "", after: " was cut off by a restart" };
  }
}

/** How a mission stood when its agent said its own word on it (`MISSION_WORD` in the engine). */
const MISSION_STANDS: Record<NonNullable<TurnCause["outcome"]>, string> = {
  finished: "a mission finished",
  failed: "a mission failed",
  stopped: "a mission was stopped",
  waiting: "a mission needs you",
  interrupted: "a mission was interrupted",
};

/**
 * Whether a turn takes another up: one a restart, its provider, its plan's limit, its own clock or its coding CLI's end
 * cut off, by itself or because its person said Continue. What it was told, under the heading, says which. One an
 * approval answered late takes up has words and a mark of its own, asked for first.
 */
export const pickedUp = (cause: TurnCause | undefined): boolean => cause?.via.endsWith(" resumed") === true;

/**
 * The heading of a turn the daemon started, from why it did (`ChatTurn.cause`). It matched the wake-up message's
 * wording before — a rewording in the engine changed what the chat said had happened to a job, with every test green.
 * A turn that gives no reason says only that the daemon started it.
 */
export function systemHeading(cause: TurnCause | undefined): string {
  // An agent asked with `ask_agent` that answered from the background (0.7.19): named, since its answer is what this
  // turn passes on.
  // Several agents asked in one call, whose answers came together: one turn passes on all of them.
  if (cause?.via === "job completion" && cause.jobs && cause.jobs.length > 1) return `${cause.jobs.length} agents answered from the background`;
  if (cause?.via === "job completion" && cause.asked) {
    switch (cause.outcome) {
      case "finished":
        return `${cause.asked} answered from the background`;
      case "failed":
        return `${cause.asked} stopped short in the background`;
      case "stopped":
        return `${cause.asked}'s work in the background was stopped`;
      case "interrupted":
        return `${cause.asked}'s work in the background was interrupted`;
    }
  }
  if (cause?.via === "job completion") {
    // A helper `delegate` started reports back on its own: it is not a command, and the heading says which.
    const what = cause.helper ? "a background helper" : "a background job";
    switch (cause.outcome) {
      case "finished":
        return `${what} finished`;
      case "failed":
        return cause.helper ? "a background helper stopped short" : "a background job failed";
      case "stopped":
        return `${what} was stopped`;
      case "interrupted":
        return `${what} was interrupted`;
    }
  }
  if (cause?.via === "mission word") return MISSION_STANDS[cause.outcome ?? "finished"];
  if (cause?.via === "job quiet") return "a background job is still running";
  if (cause?.via === "ask update") return cause.asked ? `an update from ${cause.asked}` : "an update from an agent it asked";
  if (cause?.via === "cli own words") return "its coding CLI went on by itself";
  if (cause?.via === "cli stopped") return "a restart stopped a command its coding CLI had left running";
  if (cause?.via === "group people") return "someone joined or left the group";
  if (cause?.via === "sign-in window closed") return "a sign-in window was closed";
  if (cause?.via === "schedule") return "a scheduled job ran";
  // Its answer to another agent's ask, said in the room it was asked in: nobody typed its question there.
  if (cause?.via === "shown answer") return cause.asked ? `a question from ${cause.asked}` : "a question from another agent";
  // What it sent here with `send` from another chat: nobody asked in this one.
  if (cause?.via === "sent message") return "sent from another chat";
  if (cause?.via === "approval resumed") return "an approval was answered";
  if (pickedUp(cause)) return "it picked up work that was cut off";
  return "Nouride started this turn";
}

/**
 * What came of the reason, under it. A message sent here from another chat woke nobody: it is what the agent said
 * there, kept here.
 */
export function systemOutcome(cause: TurnCause | undefined): string {
  return cause?.via === "sent message" ? "Nobody asked here · what it was told" : "Woke the agent · what it was told";
}

/**
 * Whether a turn answered a person's edit — its cause is `edit` (the daemon's `EDITED`), whether the message was edited
 * while it waited or after an earlier turn had answered it. What puts the "edited" mark on the person's message. A turn
 * the daemon started is never one, whatever it says its cause is.
 */
export function answersAnEdit(turn: Pick<ChatTurn, "cause" | "system">): boolean {
  return turn.cause?.via === "edit" && turn.system !== true;
}

/**
 * A message said while a turn worked, as drawn: an edit (`editOf`, stream 1.3) is marked "edited" and its text loses the
 * `✎ ` the record puts in front for a reader that knows no `editOf` — the mark says it once, in words.
 */
export function saidAsDrawn(step: Pick<TurnStep, "text" | "editOf">): { text: string; edited: boolean } {
  if (step.editOf === undefined) return { text: step.text, edited: false };
  return { text: step.text.replace(/^✎ /, ""), edited: true };
}

/** What the daemon keeps as the words of a message that was files alone (`pipeline/turn-state.ts` in the engine). */
const FILES_ALONE = "(attachment)";

/**
 * What the person wrote in the message a turn answers: nothing, when it was files alone. The files are drawn as files
 * over it, and a bubble saying "(attachment)" under them would be words nobody wrote.
 */
export function wordsOf(turn: Pick<ChatTurn, "prompt" | "attachments">): string {
  return turn.prompt === FILES_ALONE && (turn.attachments ?? []).some((file) => file.direction !== "out") ? "" : turn.prompt;
}

/** What stands in for a message of files alone until its turn is drawn: how many, in a person's words. */
export const filesWords = (count: number): string => (count === 1 ? "1 file" : `${count} files`);
