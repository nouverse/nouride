/**
 * A chat's turn cut off by its own clock, or by its agent's coding CLI ending under it: what its chat is told, and
 * whether the daemon takes it up by itself.
 *
 * Nobody asked for either end, and the work may well finish on a second try: a command hung, a CLI crashed. So it goes
 * on by itself, once, as a turn a restart cut off does (`restart-resume.ts`), and its chat reads one line that says why
 * it stopped and that it goes on. The line says how to go on instead, with Continue under it where the connection has
 * buttons, where the daemon does not: a turn that was itself taking another up, and one cut off in a call the gate asks
 * a person about, since doing a delete or a payment twice is worse than waiting.
 */

import { cutAsksSentence, worstCut } from "@/modules/turns/cut-calls.ts";
import { carryingOnSentence, sayContinueSentence, type ClosedTurn, type InterruptCause } from "@/modules/turns/close.ts";
import { isResumption, type Cut } from "./restart-resume.ts";
import type { TurnContext } from "./turn-context.ts";
import type { TurnState } from "./turn-state.ts";

/** Why a turn is taken up now, and the call it was cut off in. */
export interface GoesOn {
  why: "silent" | "cli";
  cut?: Cut;
}

export interface CutShort {
  /** Why it stopped and what comes of it, as its chat is told. Empty where what it asked its person is there already. */
  line: string;
  /** Its person goes on with it, by saying so: the line says how, and Continue goes under it. */
  asks?: true;
  /** It is taken up now, by itself. */
  goesOn?: GoesOn;
}

/** Null for a turn that ended any other way. */
export function cutShort(ctx: Pick<TurnContext, "choices">, turn: Pick<TurnState, "envelope" | "record" | "shape">, cause: InterruptCause, closed: ClosedTurn): CutShort | null {
  const why = cause.kind === "silent" ? "silent" : cause.kind === "error" && cause.cliEnded ? "cli" : null;
  if (why === null) return null;
  const stopped = cause.kind === "silent" ? `⚠️ I was stopped after ${cause.after} without a step.` : `⚠️ ${ended(cause.kind === "error" ? cause.message : "")}`;
  // A question with choices is its answer: its person has it, and what they choose is the next turn's.
  if (ctx.choices.hasAsked(turn.record?.id)) return { line: "" };
  // A mission takes its own next step.
  if (turn.shape) return { line: stopped };
  const room = turn.envelope.chatType !== "dm";
  const cut = worstCut(closed.cutCalls) ?? undefined;
  if (cut?.kind === "asks") return { line: `${stopped} ${cutAsksSentence(cut.call, room)}`, asks: true };
  // Without a record nothing would find it taken up already, and it would be taken up for ever.
  if (!turn.record || isResumption(turn.envelope.id)) return { line: `${stopped} ${sayContinueSentence(closed, room)}`, asks: true };
  return { line: `${stopped} ${carryingOnSentence(closed, room)}`, goesOn: { why, ...(cut ? { cut } : {}) } };
}

/** A sentence with its end, whatever wrote it. */
const ended = (sentence: string): string => (/[.!?]$/.test(sentence) ? sentence : `${sentence}.`);
