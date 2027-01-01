/**
 * Taking up a turn a restart cut off — once, and only soon after.
 *
 * A turn the daemon stopped for a restart, or lost in a crash, is closed with what it did and its chat is
 * told (`modules/turns/close.ts`). That used to be where it ended: nothing ran again until somebody said
 * "continue", which for work left running overnight meant the morning. Now the daemon says it for them once
 * the gateways are up, on the conditions a person would want:
 *
 * - **Soon after.** Cut off within the last quarter of an hour — `INBOX_FRESH_MS`, the window the inbox
 *   answers late messages in. A daemon down for longer was stopped on purpose, or something is wrong, and
 *   work that dies with it is what should happen.
 * - **Once.** The turn that takes it up is marked — `resume:<turn>` as its message id — and a turn so marked
 *   is not taken up again: one that crashes the daemon would otherwise restart it for ever.
 * - **A conversation's.** A cron run has a schedule and a record of its own.
 * - **Not in the middle of a call the gate asks about.** A delete or a send done twice is worse than waiting, so its
 *   person checks first and says whether it goes on (`turns/cut-calls.ts`), whether the daemon was stopped or died.
 */

import { type ApprovalRequest, clip, inert, type MessageEnvelope, oneLine } from "@nouride/shared";
import { scheduledWords } from "@/modules/cron/prompts.ts";
import { cutLine, type CutCall, type CutKind } from "@/modules/turns/cut-calls.ts";
import { personsWords } from "@/modules/turns/persons-words.ts";
import { SCHEDULED, type TurnRecord, type TurnsPort } from "@/modules/turns/turns.store.ts";
import { firstId } from "./asleep.ts";
import { SYSTEM_SENDER } from "./deps.ts";
import { INBOX_FRESH_MS } from "./inbox.store.ts";
import { describeApprovalParams } from "./messages.ts";

const RESUME_PREFIX = "resume:";

/** A turn this boot found in its journal: cut off when the last thing in it happened. */
interface Recovered {
  turnId: string;
  kind: "chat" | "job";
  report: string | null;
  /** Its report leaves it to its person. */
  asked: boolean;
  cutAt: number;
}

/** Which turns to take up: cut off within the window, a conversation's, and not themselves a resumption. */
export function turnsToResume(input: {
  recovered: readonly Recovered[];
  turns: Pick<TurnsPort, "get" | "interruptedSince" | "startedFor">;
  now: number;
  /** Nothing cut off before this: it was another machine's (`transfer/held.ts`). */
  workFrom?: number;
}): TurnRecord[] {
  const since = Math.max(input.now - INBOX_FRESH_MS, input.workFrom ?? 0);
  const found = new Set(input.recovered.map((turn) => turn.turnId));
  // Stopped by the last process's shutdown, which closed them as it stopped them…
  const stopped = input.turns.interruptedSince(since).filter((turn) => !found.has(turn.id));
  // …or lost in a crash, which this boot closed just now — so the cut is the journal's last moment, not now.
  const lost = input.recovered
    .filter((turn) => turn.kind === "chat" && turn.report !== null && !turn.asked && turn.cutAt >= since)
    .flatMap((turn) => input.turns.get(turn.turnId) ?? []);
  return [...stopped, ...lost].filter(
    (turn) =>
      turn.status === "interrupted" &&
      !turn.chatId.startsWith("cron:") &&
      // A job's own turn in the chat whose history it keeps: the schedule runs it again, nobody asked it in words.
      turn.cause?.via !== SCHEDULED &&
      !isResumption(turn.messageId) &&
      // Taken up already, by a boot before this one in the same quarter of an hour: two restarts in a row
      // would otherwise take the same turn up twice.
      !input.turns.startedFor(resumptionId(turn.id), since),
  );
}

/** The message id of the turn that takes `turnId` up — what marks it as taken. */
export function resumptionId(turnId: string): string {
  return `${RESUME_PREFIX}${turnId}`;
}

/** A turn that was itself taking another up — `resume:<turn>` as its message id. Never taken up again. */
export function isResumption(messageId: string | null | undefined): boolean {
  return messageId?.startsWith(RESUME_PREFIX) === true;
}

/** The turn this message takes up, or null for any other message. */
export function takenUpBy(messageId: string | null | undefined): string | null {
  return isResumption(messageId) ? firstId(messageId!).slice(RESUME_PREFIX.length) : null;
}

/**
 * The turn whose work this one is about: itself, or, for one that took another up, the one that began it. Its words are
 * what the person asked, and its sender is whose it is: a resumption's own are the daemon's.
 */
export function workOf<T extends Pick<TurnRecord, "messageId" | "prompt" | "senderId">>(turn: T, get: (turnId: string) => TurnRecord | null | undefined): T | TurnRecord {
  let work: T | TurnRecord = turn;
  for (let before = takenUpBy(work.messageId); before !== null; before = takenUpBy(work.messageId)) {
    const found = get(before);
    if (!found) break;
    work = found;
  }
  return work;
}

/** At most this much of what was asked, in a line about it. */
const ASKED_MAX = 80;

/**
 * What a line about a turn calls its work by: the words its person asked it in, which are in the chat already. Nothing
 * where the daemon began it, on a job's end or an approval answered late: those words are the agent's to read, and a
 * person was shown "[system] …". A scheduled turn has its job's own. In a room without the tags: the line is a message
 * of its own there, and whoever was tagged was called on again.
 */
export function askedWords(work: Pick<TurnRecord, "prompt" | "senderId" | "cause">, room: boolean): string {
  const words = work.senderId === SYSTEM_SENDER && work.cause?.via !== SCHEDULED ? wordsOfItsJob(work.prompt) : work.prompt;
  return clip(oneLine(room ? inert(words) : words), ASKED_MAX);
}

/** A turn the daemon began, by its schedule's own words where a schedule began it in this chat, and else by none. */
function wordsOfItsJob(prompt: string): string {
  const words = scheduledWords(prompt);
  return words === prompt ? "" : words;
}

/**
 * Why a turn is taken up: the daemon restarted and is back within the window, its model provider failed for longer
 * than a retry rides out, it was held until its plan's limit ended, a restart cut it off a while ago and its person has now said to carry on (`resume-ask.ts`),
 * it ended early on a failure or its clock and somebody pressed Continue under the line that said so, or its clock or its
 * CLI's end has just cut it off (`cut-short.ts`).
 */
export type ResumeWhy = "restart" | "provider" | "held" | "asked" | "ended" | "silent" | "cli";

/** The call a restart cut the turn off in, read for what it may have done (`turns/cut-calls.ts`). */
export type Cut = { kind: CutKind; call: CutCall };

/** An approval a turn was cut off waiting on, and how it stands. */
type KeptApproval = Pick<ApprovalRequest, "tool" | "params"> & Partial<Pick<ApprovalRequest, "status" | "decision">>;

/**
 * What an agent is told of an approval by how it stands: still open, answered since, or closed with no answer. The
 * question is one call's (`callKey`): an agent that added a check to its command had a second one put to its person,
 * seconds after they had refused the first.
 */
const STANDS = {
  open:
    "is still open, and has been put in front of them again. If it is still needed, make that same call again, every " +
    "argument the same: it waits for their answer instead of asking twice. With anything added or changed, they are asked again.",
  refused: "has been refused since. Do not make that call again, and do not look for another way to do the same thing.",
  approved:
    "has been approved since. Where its result is in the conversation above, it ran: do not make that call again. " +
    "Where it is not, make that same call, every argument the same.",
  closed: "was closed with no answer, and nothing ran.",
} as const;

function standing({ status, decision }: KeptApproval): keyof typeof STANDS {
  if (decision) return decision === "deny" ? "refused" : "approved";
  return status === undefined || status === "pending" ? "open" : "closed";
}

function keptSaid(waiting: readonly KeptApproval[]): string {
  return (Object.keys(STANDS) as (keyof typeof STANDS)[])
    .map((how) => {
      const calls = waiting.filter((request) => standing(request) === how).map((request) => [`\`${request.tool}\``, describeApprovalParams(request)].filter(Boolean).join(" "));
      return calls.length ? ` The approval you were waiting on (${calls.join("; ")}) ${STANDS[how]}` : "";
    })
    .join("");
}

/**
 * What the agent is told: what it was doing, and to carry on — checking what was cut off before repeating it. With
 * `waiting`, the approvals it was cut off waiting on, which the restart kept and asked again: the same call made
 * again waits on that question (`approvals-kept.ts`), so it is told to make it rather than to ask in words. Not of one
 * answered by the time its turn comes, which may be behind messages that waited in the chat (`WakeUps.asOfNow`).
 */
export function restartResumeEnvelope(
  turn: Pick<TurnRecord, "id" | "agentId" | "gatewayId" | "chatId" | "prompt" | "senderId"> & { handedOver?: true },
  platform: MessageEnvelope["gateway"],
  chatType: MessageEnvelope["chatType"],
  why: ResumeWhy = "restart",
  waiting: readonly KeptApproval[] = [],
  cut?: Cut,
): MessageEnvelope {
  const quoted = clip(oneLine(personsWords(turn)), 200);
  const kept = keptSaid(waiting);
  const cutIn = cut ? ` ${cutLine(cut)}` : "";
  const what = {
    restart: `The daemon restarted while you were working on "${quoted}", and it is back.${cutIn}${kept}`,
    asked: `The daemon restarted a while ago while you were working on "${quoted}", and they have now asked you to carry on.`,
    // No restart happened, and an agent told one did looks for what a restart cut off.
    ended: `Your work on "${quoted}" ended before it was finished, and they have now asked you to carry on.`,
    held: `Your plan's limit stopped you while you were working on "${quoted}", and that limit has ended now.`,
    provider: `Your model provider failed while you were working on "${quoted}", and it has had a few minutes to recover.`,
    // With what to do about it: the same command begun the same way hangs the same way, and this is the one try it has.
    silent:
      `You were stopped while you were working on "${quoted}": nothing came from you, or from what you were running, for longer than a turn may go without a step.${cutIn} ` +
      "Give what may hang a time limit, or run it in the background.",
    cli: `Your CLI stopped while you were working on "${quoted}", and has been started again.${cutIn}`,
  }[why];
  return {
    id: resumptionId(turn.id),
    timestamp: Date.now(),
    gateway: platform,
    gatewayId: turn.gatewayId,
    chatId: turn.chatId,
    chatType,
    senderId: SYSTEM_SENDER,
    senderName: "Nouride",
    // In a room, naming the agent is what routes this to the one that was working.
    mentions: [turn.agentId],
    text:
      `[system] ${what} What you had done, and what was cut off, is in the conversation above. Carry on from ` +
      "where you stopped: check what a cut-off step did before you repeat it. If the work is already done, or " +
      "something said since has changed what is wanted, say so in one line instead.",
    // `for`: whose work it is, who may put a word into it while it runs (`steering.ts`).
    raw: { via: `${why === "asked" ? "restart" : why} resumed`, turn: turn.id, ...(turn.senderId ? { for: turn.senderId } : {}), ...(turn.handedOver ? { handedOver: true } : {}) },
  };
}
