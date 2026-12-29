/**
 * How a chat turn ends before it finished.
 *
 * Whatever ends it — `/stop`, a provider error after its retries, its own clock, its coding CLI ending under it, a
 * shutdown stopping it at a step or aborting it — what it did is folded into the conversation
 * (`TurnContext.closeUnfinished`), its record is closed with the status that says why, and its person is told what they
 * need: nothing after their own `/stop`; the error, and that the work is kept, after a failure; what finished and what
 * was cut off, after a restart; why it stopped and that it goes on, after its clock or its CLI's end (`cut-short.ts`).
 */

import type { ChatMessage, MessageButton, MessageEnvelope } from "@nouride/shared";
import { hasWords } from "@/commons/silence.ts";
import { lastsWords } from "@/modules/cron/parse.ts";
import type { TurnResult } from "@/modules/llm/executor/types.ts";
import { turnSource } from "@/modules/memory/index.ts";
import { interruptionReport, keptSentence, retrySentence, type ClosedTurn, type InterruptCause, type Onward } from "@/modules/turns/close.ts";
import { toCheck } from "@/modules/turns/cut-calls.ts";
import type { FinishTurn } from "@/modules/turns/turns.store.ts";
import { keepAgentWords } from "./archive-said.ts";
import { cutShort } from "./cut-short.ts";
import { INBOX_FRESH_MS } from "./inbox.store.ts";
import type { ResumableTurn } from "./provider-resume.ts";
import { askedWords, isResumption, workOf } from "./restart-resume.ts";
import { continueButton, continueEndedButton } from "./resume-ask.ts";
import { RESTARTING, SILENT, type TurnContext } from "./turn-context.ts";
import { close, type TurnState } from "./turn-state.ts";
import { handToButtons } from "./way-on.ts";

/**
 * Why the turn ended before it finished: what its signal says, or what `failed` does where nothing stopped it. Without
 * `failed` it came back from a step boundary, where the daemon going down stops it, its own clock, or a person who put
 * its agent to sleep.
 *
 * An aborted turn is not a failure — somebody pressed stop, it went too long without a step, or the daemon is
 * going down — and a transcript that files them under one status cannot tell you which of your turns you
 * killed.
 */
export function causeOf(ctx: Pick<TurnContext, "paused" | "deps">, turn: Pick<TurnState, "agent" | "controller" | "active" | "clock">, failed?: { message: string; cliEnded?: true }): InterruptCause {
  const { reason } = turn.controller.signal;
  if (turn.active.stopped) return { kind: "stopped" };
  if (reason === RESTARTING) return { kind: "restart" };
  if (failed && reason !== SILENT) return { kind: "error", ...failed };
  // Going down or put to sleep since its clock rang: that is what happens to it now, and nothing carries on.
  if (ctx.paused) return { kind: "restart" };
  if (reason !== SILENT || ctx.deps.registry.isPaused(turn.agent.config.id)) return { kind: "stopped", asleep: true };
  return { kind: "silent", after: lastsWords(turn.clock.turnMs) };
}

/**
 * What the record keeps of it for an operator. What a stop threw as it landed says nothing of why it was stopped, and
 * one a person stopped has no more to tell than its status does.
 */
export function whyEnded(cause: InterruptCause, error?: string): string | undefined {
  if (cause.kind === "silent") return `it took no step for ${cause.after}, and its clock stopped it`;
  if (cause.kind === "restart") return "the daemon restarted while this turn was running";
  if (cause.kind === "stopped") return cause.asleep ? "the agent was put to sleep while this turn was running" : undefined;
  return error ?? cause.message;
}

export const ENDED_AS = { restart: "interrupted", error: "failed", stopped: "cancelled", silent: "cancelled" } as const satisfies Record<InterruptCause["kind"], FinishTurn["status"]>;

/** What the turn cost, as its record keeps it: every one of its requests sent the whole conversation again. `override`: the model its chat chose. */
export function spent(turn: Pick<TurnState, "agent">, result: TurnResult, override: string | undefined): Partial<FinishTurn> {
  return {
    model: result.answeredBy ?? override ?? turn.agent.config.llm.model,
    toolCalls: result.toolCalls,
    iterations: result.iterations,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
  };
}

/** A turn that is over, as what takes it up again is given it. */
export function resumable(turn: TurnState, id: string): ResumableTurn {
  const { agent, envelope, text } = turn;
  return { id, agentId: agent.config.id, gatewayId: envelope.gatewayId, chatId: envelope.chatId, prompt: text, messageId: envelope.id, senderId: envelope.senderId, ...(handedOver(envelope) ? { handedOver: true } : {}) };
}

/**
 * What a coding CLI's turn had said when it ended. Its journal holds nothing the CLI said, so this is read from its
 * result, or, where it threw, from its record as it was written there. Null for an agent of our own, whose journal has
 * it all, and for a CLI that had said nothing before it failed. `unsent`: what its chat was not given yet, where known.
 */
export function saidByCli(turn: Pick<TurnState, "agent" | "record" | "asked" | "journal">, result: TurnResult | undefined): { whole: string; unsent: string; messages: ChatMessage[] } | null {
  if (turn.agent.config.external === undefined) return null;
  if (result) {
    const unsent = hasWords(result.text) ? result.text.trim() : "";
    return { whole: result.told ?? unsent, unsent, messages: result.turnMessages };
  }
  const whole = turn.record?.said.trim() ?? "";
  // Its journal holds the question, and what went into the turn after it (`AccountMoves.ends`).
  const sent = turn.journal?.entries().flatMap((entry) => ("message" in entry ? [entry.message] : [])) ?? [];
  const asked = sent.length > 0 ? sent : turn.asked ? [turn.asked] : [];
  return whole && asked.length > 0 ? { whole, unsent: "", messages: [...asked, { role: "assistant", content: whole, timestamp: Date.now() }] } : null;
}

export async function endEarly(
  ctx: TurnContext,
  turn: TurnState,
  how: {
    cause: InterruptCause;
    /** The error as the person is told it, after a failure, and as the record keeps it for an operator. */
    message?: string;
    error?: string;
    /** A provider that failed for a while, not one that refused: the turn is tried again — `provider-resume.ts`. */
    retryable?: boolean;
    /** A limit that said when it ends: the turn is held until then rather than tried a few minutes on. */
    retryAt?: number;
    /** The turn as it was stopped at a step, and the model its chat chose for it. One that threw has none. */
    result?: TurnResult;
    override?: string;
  },
): Promise<void> {
  const { envelope, record, agent } = turn;
  const { cause, result } = how;
  const again = isResumption(envelope.id);
  const room = envelope.chatType !== "dm";
  const byCli = saidByCli(turn, result);
  // Scheduled before the turn closes, so the person is told in the same message that it will be tried again.
  const retrying =
    cause.kind === "error" && how.retryable === true && record !== undefined && ctx.resumeLater?.({ ...resumable(turn, record.id), ...(how.retryAt === undefined ? {} : { retryAt: how.retryAt }) }) === true;
  const ended = ctx.closeUnfinished(
    { active: turn.active, key: turn.key, history: turn.upkept ?? turn.history, asked: turn.asked, journal: turn.journal, cause, ...(byCli ? { said: byCli.messages } : {}), worked: again || (record?.worked ?? 0) > 0 },
    (closed) => {
      const cut = cutShort(ctx, turn, cause, closed);
      // The daemon going down in the middle of a call the gate asks about: its person checks it, and no boot takes it up.
      const check = cause.kind === "restart" && !again && !turn.shape ? toCheck(closed.cutCalls) : null;
      // Otherwise the daemon cannot know for how long it goes: what it says holds either way (`restart-resume.ts`). A
      // mission goes on from its page, however long that was.
      const onward: Onward = again ? { kind: "once" } : turn.shape ? { kind: "kept" } : check !== null ? { kind: "check", call: check } : { kind: "if-soon", withinMs: INBOX_FRESH_MS };
      // Nobody takes it up but whoever says so: nothing to press under one that goes on by itself.
      const left = !retrying && (!cut || cut.asks === true);
      // Work another agent handed over, ended so: the room is offered a way on (`way-on.ts`).
      const wayOn = left ? wayOnFor(ctx, turn, cause) : null;
      const line = cut
        ? cut.line
        : cause.kind === "restart"
          ? interruptionReport(closed, askedWords(workOf({ messageId: envelope.id, senderId: envelope.senderId, prompt: turn.text, cause: turn.cause }, (id) => ctx.deps.turns?.get(id)), room), onward, room)
          : retrying
            ? [withoutRetryAdvice(how.message), retrySentence(closed, how.retryAt !== undefined, room)].filter(Boolean).join(" ")
            : cause.kind === "stopped"
              ? // Not what it threw: that is the call the stop cut off, "The model is not responding right now".
                cause.asleep && keptSentence(closed, room)
              : [how.message, keptSentence(closed, room)].filter(Boolean).join(" ");
      // One paragraph, sent as a message of its own: a press on what is under it finds it by that (`lineOf`).
      const said = [line, wayOn ? HAND_ON_WORDS : null].filter(Boolean).join(" ").replace(/\n{2,}/g, "\n");
      // The promise as data on the turn, beside the words that make it: what the boot after a restart reads.
      const promise: Partial<FinishTurn> = cut?.goesOn ? { retryPromised: "now" } : retrying ? { retryPromised: true, ...(how.retryAt === undefined ? {} : { retryAt: how.retryAt }) } : {};
      close(turn, {
        status: ENDED_AS[cause.kind],
        // All its CLI said, where part went out before: kept to the end alone, the dashboard lost the rest.
        reply: [byCli?.whole, said].filter(Boolean).join("\n\n"),
        error: whyEnded(cause, how.error),
        // Not a CLI that was sent nothing yet: no model of its agent's answered a word.
        ...(result && (result.answeredBy || agent.config.external === undefined) ? spent(turn, result, how.override) : {}),
        ...promise,
      });
      if (record && cut?.goesOn) ctx.goingOn.add(resumable(turn, record.id));
      if (record && check !== null) ctx.deps.turns?.markResumeAsked(record.id, Date.now());
      turn.goesOn = cut?.goesOn;
      // Owed until it lands, like an answer — after `/stop` nothing is sent, so nothing is owed.
      if (cause.kind !== "stopped" && said) ctx.awaitDelivery(record?.id);
      return { said, wayOn, buttons: left ? (wayOn ?? ownContinue(turn, cause, closed, { asks: cut?.asks === true || check !== null, again })) : null };
    },
  );
  // `/stop` used to be followed by the agent reporting its own cancellation as an error. Nobody needs to
  // be told twice that the thing they stopped stopped.
  if (cause.kind === "stopped") return;
  await turn.progress?.beforeAnswer("failed");
  // What its CLI had written and its chat was not given yet, above why it stops there.
  const unsaid = byCli?.unsent && !turn.preamble?.alreadySaid(byCli.unsent) ? byCli.unsent : "";
  if (unsaid) {
    if (record) keepAgentWords(ctx.deps, envelope, agent.config.id, unsaid, turnSource(record.id, "reply"));
    await ctx.voice.reply(envelope, unsaid, agent.config.id);
  }
  // Why it stopped is the agent's own account of its work, on its own connection; an error is the daemon speaking. Either
  // is what the person is waiting to hear, so one that never lands is sent after the restart.
  const delivered = (): void => ctx.markDelivered(record?.id);
  const own = cause.kind !== "error" || cause.cliEnded === true;
  if (ended.wayOn && record) ctx.waysOn.offer(record.id);
  if (ended.said && (await ctx.voice.reply(envelope, ended.said, own ? agent.config.id : undefined, { onDelivered: delivered, quotes: true, ...(ended.buttons ? { buttons: ended.buttons } : {}) }))) delivered();
}

/** Whether a failure or its own clock ended it: what its person, or its room, may be asked to go on with. */
const stoppedByItself = (cause: InterruptCause): boolean => cause.kind === "error" || cause.kind === "silent";

/**
 * Continue, under a turn that ended with its work kept and nobody to take it up but its person: the line says how in
 * words, and a press saves them. Null where the line says no such thing.
 *
 * In a one-to-one chat, where the word alone is as short as a press, only under a turn that had been taken up by itself
 * already (`again`) or is left for its person to check (`asks`): they were told it carries on, and this is where that ended.
 */
function ownContinue(turn: TurnState, cause: InterruptCause, closed: ClosedTurn, { asks, again }: { asks: boolean; again: boolean }): MessageButton[] | null {
  if (!turn.record) return null;
  // Cut off by the daemon going down, a second time or in a call to check: the next boot leaves it too, and takes this press.
  if (cause.kind === "restart") return again || asks ? [continueButton(turn.record.id)] : null;
  if (!asks && (!stoppedByItself(cause) || !closed.worked || (turn.envelope.chatType === "dm" && !again))) return null;
  return [continueEndedButton(turn.record.id)];
}

/** Said with the buttons, and instead of them where a connection has none. */
const HAND_ON_WORDS = "Or tag another agent to hand it on.";

/** Work one of our agents handed over, or the taking up of it. A stranger's bot never gets a turn (`classifyInbound`). */
function handedOver(envelope: MessageEnvelope): boolean {
  return envelope.senderIsBot === true || envelope.fromAgent !== undefined || (envelope.raw as { handedOver?: unknown } | null | undefined)?.handedOver === true;
}

/**
 * Continue and Hand to, for a turn in a room that one of our agents' hand-overs began and that a failure or its own
 * clock ended: nobody is waiting on it the way a person waits on their own question, so the room is asked.
 * Null for any other turn: a person's own has `ownContinue`.
 */
function wayOnFor(ctx: TurnContext, turn: TurnState, cause: InterruptCause): MessageButton[] | null {
  const { envelope, record, agent } = turn;
  if (!stoppedByItself(cause) || !record || !handedOver(envelope) || envelope.chatType === "dm") return null;
  const others = (ctx.otherAgentsFor(agent.config.id, envelope)?.names ?? []).map((id) => ({ id, name: ctx.deps.registry.get(id)?.config.displayName || id }));
  return [continueButton(record.id), ...handToButtons(record.id, others)];
}

/** A provider error's own "try again", dropped where the daemon says in the same breath that it will. */
function withoutRetryAdvice(message: string | undefined): string | undefined {
  return message?.replace(/(?<!\s)\s*(Give me a moment and try again|Try again shortly)\.\s*$/, "");
}
