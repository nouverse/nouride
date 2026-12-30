/**
 * A turn cut off too long ago to be taken up unasked: its person is asked, once.
 *
 * A turn a restart cut off is taken up by itself only when it was cut off within the last quarter of an hour
 * (`restart-resume.ts`): a command run hours later may be stale. Past that nothing happened at all, and the person had
 * been told the work would carry on. A power cut of an hour is ordinary, and whoever was waiting does not know to say
 * "continue". So at boot each such turn's chat is told what was cut off and how long ago, and asked:
 *
 * - **Never taken up unasked.** The window stands. The question is all the daemon does by itself.
 * - **Once.** The time it was asked is on the turn's record (`turn_records.resume_asked_at`), and a turn with one is
 *   neither asked about again nor taken up by a later boot.
 * - **Not about last week.** Only a turn cut off within `ASK_WITHIN_MS`.
 * - **A conversation's, still waiting.** Not a scheduled run, which its schedule runs again; not a turn already taken
 *   up; not where something started in the chat since, because then the person has moved on.
 *
 * Where the connection carries buttons the question has one, Continue, and a press on it takes the turn up the way
 * the daemon would have inside the window. Saying "continue" does the same without one.
 *
 * A person's own turn that ended early in a room with work kept has one too (`turn-endings.ts`), and, in any chat, one
 * that was taken up by itself already: its line says how to go on, which in a room means tagging the agent again, and
 * the press saves that. It needs nothing kept here either: the turn's record says how it ended.
 */

import { createLogger, type ButtonPress, type MessageButton, type PressAnswer } from "@nouride/shared";
import type { Notifier } from "@/commons/notify.ts";
import { mayAnswer } from "@/modules/tools/approval-answerers.ts";
import { lineOf, resumeQuestion, resumeSettled } from "@/modules/turns/close.ts";
import { goOnWords } from "@/modules/turns/go-on-words.ts";
import { SCHEDULED, type TurnRecord, type TurnsPort } from "@/modules/turns/turns.store.ts";
import { INBOX_FRESH_MS, INBOX_KEEP_MS } from "./inbox.store.ts";
import { askedWords, isResumption, resumptionId, workOf } from "./restart-resume.ts";
import { settledLine } from "./way-on.ts";

const log = createLogger("pipeline");

/**
 * How long ago a turn may have been cut off and still be asked about: two days, as long as the inbox remembers a
 * chat's messages (`INBOX_KEEP_MS`). A starting value. Past it the question would be about work nobody is waiting on.
 */
export const ASK_WITHIN_MS = INBOX_KEEP_MS;

const PRESS = "carry-on:";
/** Under a person's own turn that ended early: its own data, so a press on it is never read by another line's rule. */
const ENDED = "go-on:";

/** The button under the question. Its data names the turn, so a press needs nothing this process remembers. */
export function continueButton(turnId: string): MessageButton {
  return { label: "Continue", data: `${PRESS}${turnId}`, style: "positive" };
}

/** The button under a person's own turn that ended early with work kept. */
export function continueEndedButton(turnId: string): MessageButton {
  return { label: "Continue", data: `${ENDED}${turnId}`, style: "positive" };
}

/**
 * Whether a turn lost in a crash is one its person is asked about: not one to take up unasked (`soon`) and cut off within
 * `ASK_WITHIN_MS`, in a chat somebody reads, and not a schedule's own.
 */
export function asksAfterCrash(turn: { soon: boolean; agoMs: number; chatId: string; scheduled: boolean }): boolean {
  return !turn.soon && turn.agoMs <= ASK_WITHIN_MS && !turn.chatId.startsWith("cron:") && !turn.scheduled;
}

/**
 * The turns the last process's shutdown stopped that are asked about now: cut off longer ago than the window, or before
 * `workFrom`, and everything the header says. One lost in a crash is not here: its report, written as this boot closed
 * it, is the question (`boot/durable.ts`).
 */
export function turnsToAsk(input: { turns: Pick<TurnsPort, "interruptedBetween" | "startedFor" | "startedInChatSince">; now: number; workFrom?: number }): TurnRecord[] {
  const from = input.now - ASK_WITHIN_MS;
  return input.turns.interruptedBetween(from, Math.max(input.now - INBOX_FRESH_MS, input.workFrom ?? 0)).filter(
    (turn) =>
      !turn.chatId.startsWith("cron:") &&
      turn.cause?.via !== SCHEDULED &&
      !isResumption(turn.messageId) &&
      !input.turns.startedFor(resumptionId(turn.id), from) &&
      // Anything begun in the chat after the cut: they wrote again, or the work went on another way.
      !input.turns.startedInChatSince(turn.gatewayId, turn.chatId, turn.endedAt ?? turn.startedAt),
  );
}

type Asker = Pick<Notifier, "ask">;

/** Say `text` in the turn's chat with Continue under it where the connection carries buttons. Whether it was said. */
export async function postWithContinue(notifier: Asker, turn: Pick<TurnRecord, "id" | "gatewayId" | "chatId">, text: string): Promise<boolean> {
  return (await notifier.ask({ gatewayId: turn.gatewayId, chatId: turn.chatId }, () => text, [continueButton(turn.id)])) !== null;
}

/**
 * Ask each turn's chat, and mark the ones that were asked: one that could not be said is asked at the next boot.
 * `onAsked` is told each question as it was said: it is no turn's reply, so the record of the chat has it nowhere else.
 */
export async function askToCarryOn(input: {
  toAsk: readonly TurnRecord[];
  turns: Pick<TurnsPort, "markResumeAsked">;
  notifier: Asker;
  onAsked: (turn: TurnRecord, question: string) => void;
  /** Whether the turn's chat is a room: there its question says to tag the agent. */
  inRoom: (turn: TurnRecord) => boolean;
  now: number;
}): Promise<number> {
  let asked = 0;
  for (const turn of input.toAsk) {
    const room = input.inRoom(turn);
    const question = resumeQuestion(askedWords(turn, room), input.now - (turn.endedAt ?? turn.startedAt), room);
    if (!(await postWithContinue(input.notifier, turn, question))) continue;
    input.turns.markResumeAsked(turn.id, input.now);
    input.onAsked(turn, question);
    asked += 1;
  }
  if (asked > 0) log.info("asked whether to carry on with turns cut off a while ago", { turns: asked });
  return asked;
}

/**
 * A press on Continue: the turn is taken up, once, for whoever may say so — in a one-to-one chat the person in it, in
 * a room the person whose turn it was or an admin, the rule an approval's buttons go by.
 */
export function continuePresses(deps: {
  turns: Pick<TurnsPort, "get" | "startedFor">;
  /**
   * Take the turn up — `Pipeline.resumeTurn`. False where its connection is gone. `why`: a restart cut it off a while
   * ago (`asked`), or it ended by itself (`ended`), which is what its agent is told.
   */
  resume: (turn: TurnRecord & { handedOver?: true }, why: "asked" | "ended") => boolean;
  isAdmin: (who: { gatewayId: string; senderId: string }) => boolean;
  /**
   * Work another agent handed over that ended early, its line still waiting (`way-on.ts`): Continue is under it too,
   * and whoever may talk to its agent there may press, since no one person's turn it was. `settle` once pressed.
   */
  handedOver?: { waits(turnId: string): boolean; mayAsk(press: ButtonPress, agentId: string): boolean; settle(turnId: string): void };
  // The shape a connection's presses are routed by (`gateways/presses.ts`), said here so this domain needs no other's type.
}): { owns(data: string): boolean; press(press: ButtonPress): Promise<PressAnswer> } {
  const gone: PressAnswer = { notice: "That is not waiting any more." };
  const notTheirs: PressAnswer = { notice: "Only the person who asked for it, or an admin, can say that here." };
  const couldNot = (press: ButtonPress): PressAnswer => ({ notice: `I could not pick that up from here: ${goOnWords(press.chatType !== "dm")} instead.` });
  const here = (turn: TurnRecord, press: ButtonPress) => turn.gatewayId === press.gatewayId && turn.chatId === press.chatId;
  /** The turn whose work it is: one that took another up has the daemon for its sender, and the daemon's words. */
  const work = (turn: TurnRecord) => workOf(turn, deps.turns.get.bind(deps.turns));
  const settled = (turn: TurnRecord, press: ButtonPress, now: boolean) => resumeSettled(askedWords(work(turn), press.chatType !== "dm"), now);
  const theirs = (turn: TurnRecord, press: ButtonPress) =>
    mayAnswer({ chatType: press.chatType, senderId: press.senderId, isAdmin: () => deps.isAdmin(press) }, { requestedBy: work(turn).senderId ?? "" });
  /** The line as it was, and who chose: what an ended turn's line reads once pressed. */
  const continued = (turn: TurnRecord, press: ButtonPress) => settledLine(lineOf(turn), `Continued by ${press.senderName}.`);

  /** Under a person's own turn that a failure or its clock ended. */
  const ended = (press: ButtonPress): PressAnswer => {
    const turn = deps.turns.get(press.data.slice(ENDED.length));
    if (!turn || !(turn.status === "failed" || turn.status === "cancelled") || !here(turn, press)) return gone;
    if (!theirs(turn, press)) return notTheirs;
    // Once: the turn that takes it up is found by the id it is given.
    if (deps.turns.startedFor(resumptionId(turn.id), turn.startedAt)) return { notice: "I have carried on with that already." };
    if (!deps.resume(turn, "ended")) return couldNot(press);
    log.info("taking up a turn that ended early, as its person asked", { turn_id: turn.id, agent_id: turn.agentId });
    return { notice: "Carrying on.", settled: continued(turn, press) };
  };

  return {
    owns: (data) => data.startsWith(PRESS) || data.startsWith(ENDED),
    async press(press: ButtonPress): Promise<PressAnswer> {
      if (press.data.startsWith(ENDED)) return ended(press);
      const turn = deps.turns.get(press.data.slice(PRESS.length));
      const handed = turn !== null && turn !== undefined && turn.status !== "interrupted" && deps.handedOver?.waits(turn.id) === true;
      if (!turn || !(turn.status === "interrupted" || handed) || !here(turn, press)) return gone;
      if (handed) {
        if (!deps.handedOver!.mayAsk(press, turn.agentId)) return { notice: "Only someone who may talk to that agent here can say that." };
        // Handed-over work still: ended early again, its room is offered the same way on.
        if (!deps.resume({ ...turn, handedOver: true }, "ended")) return couldNot(press);
        deps.handedOver!.settle(turn.id);
        log.info("taking up handed-over work its room asked to carry on", { turn_id: turn.id, agent_id: turn.agentId });
        return { notice: "Carrying on.", settled: continued(turn, press) };
      }
      if (!theirs(turn, press)) return notTheirs;
      // Taken up already: by an earlier press, or by the daemon inside its window.
      if (deps.turns.startedFor(resumptionId(turn.id), turn.startedAt)) return { notice: "I have carried on with that already.", settled: settled(turn, press, false) };
      if (!deps.resume(turn, "asked")) return couldNot(press);
      log.info("taking up a turn its person asked to carry on", { turn_id: turn.id, agent_id: turn.agentId });
      return { notice: "Carrying on.", settled: settled(turn, press, true) };
    },
  };
}
