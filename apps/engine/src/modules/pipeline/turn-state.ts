/**
 * One turn's state: what it was given, what it opened, and what it has done so far — what flows between the phases of
 * `TurnRunner.runTurn` (`turn.ts`). The turn's opening phase is here too, since it is what makes the state, and the two
 * endings any phase may reach: the mission told how the turn ended, and the record closed.
 */

import {
  createLogger,
  resolveTurnDurationMs,
  toUserMessage,
  type ChatMessage,
  type Gateway,
  type LoadedAgent,
  type MessageEnvelope,
  type Session,
  type SessionKey,
} from "@nouride/shared";
import { APPLIANCE_REPLY_FLUSH, TurnRecorder } from "@/modules/turns/recorder.ts";
import type { TurnJournal } from "@/modules/turns/journal.store.ts";
import { FILES_ALONE } from "@/modules/turns/columns.ts";
import type { TurnCause } from "@nouride/wire";
import type { ChatProgress } from "./chat-progress.ts";
import type { Preamble } from "./preamble.ts";
import type { TurnNudges } from "./budget-nudges.ts";
import { SILENT, TurnContext, type ActiveTurn } from "./turn-context.ts";
import type { GoesOn } from "./cut-short.ts";
import { takenUpBy } from "./restart-resume.ts";
import { turnClock, type TurnClock } from "./turn-clock.ts";
import type { TurnOutcome, TurnShape } from "./turn-shape.ts";
import { editCause } from "./edit-rules.ts";
import { wakeCause } from "./job-wakes.ts";
import { isSystemEvent } from "./deps.ts";
import { quotedOf } from "./quoted.ts";
import { pageOfJob } from "./active-artifact.ts";
import { jobWake } from "./pages-owed.ts";
import { redact } from "@nouride/secrets";
import { describeToolCall } from "@/commons/activity.ts";

/** The cause of a person's turn that took answers held for the rest of their call, when nothing else caused it. */
const ANSWERS_IN = "answers in";

const log = createLogger("pipeline.turn");

/** What a turn is started with: the agent, the message, its conversation and what the person wrote. */
export interface TurnGiven {
  agent: LoadedAgent;
  envelope: MessageEnvelope;
  key: SessionKey;
  /** What the person wrote, the address taken off by the caller. What it answers is the envelope's, and joins it for the model alone. */
  text: string;
  /** A turn that is not a chat's — a mission's (`turn-shape.ts`): its page, its person, its parked approvals. */
  shape: TurnShape | undefined;
}

export interface TurnState extends TurnGiven {
  /** The turn's identity in the running table — one spelling, `TurnContext.turnKey`'s. */
  readonly turnKey: string;
  readonly controller: AbortController;
  /** Its row in the running table: what is handed to it there, and whether a person stopped it. */
  readonly active: ActiveTurn;
  /** What stops it at its time. When that is (`deadlineAt`) is what the approval gate leaves the model room before. */
  readonly clock: TurnClock;
  readonly session: Session;
  /** What the turn starts from: the conversation so far — or, for a mission's turn, nothing but its page. */
  readonly history: ChatMessage[];
  /** Who the turn is for: the sender — or the person who started the mission, whose level and People entry apply. */
  readonly person: { gatewayId: string; senderId: string };
  /** The message as that person's. */
  readonly asPerson: MessageEnvelope;
  readonly gateway: Gateway | undefined;
  /** What the daemon pushed this for, when nobody typed it — or the edit it answers. */
  readonly cause: TurnCause | undefined;
  /** The answers of agents asked together that this person's turn took while the rest were at work (`answers-together.ts`). */
  readonly answersIn: string | undefined;
  /** The durable record of this turn — see `modules/turns/turns.store.ts`. */
  readonly record: TurnRecorder | undefined;
  /** Told once, however the turn ends — the mission decides its next step from it. */
  told: boolean;
  /** Closed once: the first ending that reaches the record is the one it keeps. */
  finished: boolean;
  /**
   * The message this turn is answering, once it has been composed.
   *
   * On the state because the only thing that can save it is the failure path, and the failure path is a `catch`
   * around everything that builds it. Undefined means the turn died before there was a question to keep — nothing
   * composed, nothing to lose.
   */
  asked?: ChatMessage;
  /** Opened with the question, for the same reason `asked` is on the state. */
  journal?: TurnJournal;
  /** Whether the bubble ends as a failure. */
  failed: boolean;
  /** Cut off by its clock or its CLI's end, and taken up by itself once its place is free (`cut-short.ts`). */
  goesOn?: GoesOn | undefined;
  /** What a compaction before the answer left, kept if the turn ends early: the summary is paid for either way. */
  upkept?: ChatMessage[];
  /** The agent's own connection, where everything it emits goes — its bubble, its typing, its words. */
  voiceGateway: Gateway | undefined;
  /** The in-chat progress line, where the connection can edit a message. */
  progress: ChatProgress | undefined;
  /** The opening line before long work (`preamble.ts`). */
  preamble: Preamble | undefined;
  /** The long reply's nudges (`budget-nudges.ts`). */
  nudges: TurnNudges | undefined;
}

/**
 * The turn's opening: its identity, its conversation loaded, its record begun, and then its clock started and its place
 * in the running table taken.
 *
 * The place last, with nothing after it that throws: taken first, a conversation that could not be read left its chat
 * held by a turn that never ran, and every later message was steered into it. A mission is told of one that could not be
 * opened as of one that failed, or it waits for that turn for good.
 *
 * The record is opened before the cost cap is checked, so a refused turn is a row that says why rather than a message
 * that appears in one chat window and exists nowhere else. Everything after this reports into it: the steps, the
 * answer as it is written, and how it ended.
 */
export function beginTurn(ctx: TurnContext, given: TurnGiven): TurnState {
  try {
    return opened(ctx, given);
  } catch (err) {
    given.shape?.ended({ toolCalls: 0, worked: 0, tokens: 0, failed: true, error: toUserMessage(err), interrupted: false, readOutside: false });
    throw err;
  }
}

function opened(ctx: TurnContext, given: TurnGiven): TurnState {
  const { agent, envelope, key, text, shape } = given;
  // One spelling, shared with `TurnContext.isBusy` — two copies of a turn's identity is two answers
  // to "is this agent working", and the guard would pass while the map said otherwise.
  const turnKey = TurnContext.turnKey(key.agentId, key.chatId, key.gatewayId);
  const session = ctx.deps.sessions.load(key);
  const history = shape ? [] : session.messages;
  const person = shape?.person ?? { gatewayId: envelope.gatewayId, senderId: envelope.senderId };
  const asPerson: MessageEnvelope = shape ? { ...envelope, gatewayId: person.gatewayId, senderId: person.senderId } : envelope;
  const gateway = ctx.deps.gateways.get(envelope.gatewayId);
  // Or the edit it answers: a message corrected while it waited, or an edit of one already answered.
  // A person's message does not wait for answers held for the rest of their call: its turn takes the ones in.
  const taken = !shape && !isSystemEvent(envelope) && !envelope.senderIsBot ? (ctx.takeAnswers?.({ agentId: agent.config.id, gatewayId: envelope.gatewayId, chatId: envelope.chatId }) ?? null) : null;
  const caused = wakeCause(envelope) ?? editCause(envelope);
  // Its record names the jobs whose answers it passed on, so the chat draws them on it (`ask-answers.store.ts`).
  const cause: TurnCause | undefined = taken ? { ...(caused ?? { via: ANSWERS_IN }), jobs: taken.jobs } : caused;
  const record = TurnRecorder.begin(ctx.deps.turns, {
    sessionId: session.id,
    agentId: agent.config.id,
    gatewayId: envelope.gatewayId,
    chatId: envelope.chatId,
    messageId: envelope.id,
    senderId: envelope.senderId,
    // What the person actually wrote. The overheard-context block and the attachment notice are the
    // harness talking, and a transcript that shows them as the question is a transcript of a
    // conversation nobody had.
    prompt: text.trim() || wordless(envelope, agent),
    quoted: quotedOf(envelope),
    // What the daemon pushed this for, when nobody typed it — the transcript's heading for it.
    ...(cause ? { cause } : {}),
    // Metadata only, and taken from the envelope rather than from what the store managed to save:
    // a file that failed to download was still *sent*, and a transcript that hides it explains
    // nothing about the answer that follows.
    ...(envelope.attachments?.length
      ? {
          attachments: envelope.attachments.map((attachment) => ({
            name: attachment.filename ?? "file",
            mimeType: attachment.mimeType,
            kind: attachment.type,
            ...(attachment.size === undefined ? {} : { bytes: attachment.size }),
            direction: "in" as const,
            // The upload path, replaced below with the durable copy once the intake has run. Kept
            // here so a turn that dies before the intake still says what arrived with it.
            ...(attachment.url ? { path: attachment.url } : {}),
          })),
        }
      : {}),
  }, ctx.deps.appliance?.() ? APPLIANCE_REPLY_FLUSH : undefined);
  if (record) record.onPage = (page) => ctx.pagesOwed.carried(session.id, page);
  if (record) jobPageStep(ctx, record, envelope, { agentId: agent.config.id, sessionId: session.id });

  const controller = new AbortController();
  // The agent's own time when it names one, the daemon's otherwise.
  const turnMs = resolveTurnDurationMs(
    agent.config.llm.maxTurnDurationMs,
    ctx.deps.config.llm.limits.maxTurnDurationMs,
  );
  const clock = turnClock(turnMs, () => controller.abort(SILENT), ctx.deps.turnTimers);
  const active: ActiveTurn = {
    controller, agentId: key.agentId, chatId: key.chatId, gatewayId: key.gatewayId,
    steers: [], steered: 0, startedAt: Date.now(), trigger: envelope,
  };
  ctx.activeTurns.set(turnKey, active);
  // From here a stop finds the turn at work, not the one it takes up.
  const resumes = takenUpBy(envelope.id);
  if (resumes !== null) ctx.goingOn.over(resumes);
  return {
    ...given, turnKey, controller, active, clock, session, history, person, asPerson, gateway, cause, record, answersIn: taken?.note,
    told: false, finished: false, failed: false,
    voiceGateway: undefined, progress: undefined, preamble: undefined, nudges: undefined,
  };
}

/** What the record says was asked where the message has no words: files alone say so, and a tag alone is the tag, which its adapter took off. */
function wordless(envelope: MessageEnvelope, agent: LoadedAgent): string {
  return envelope.attachments?.length ? FILES_ALONE : `@${agent.config.displayName}`;
}

/**
 * The page a background command wrote, as a step of the turn its end woke: the command, then its end carrying the page
 * (`tool_done.page`). The dashboard draws its card from that step, and a chat app's answer carries its way from the
 * same record. A page written by a job had neither on the dashboard: Nova backgrounded a one-second script that wrote
 * a sales dashboard, and the person asked where it was. Not where this conversation was given that page already.
 */
function jobPageStep(ctx: TurnContext, record: TurnRecorder, envelope: MessageEnvelope, at: { agentId: string; sessionId: string }): void {
  const woke = jobWake(envelope, at.agentId, (id) => ctx.deps.jobs?.get(id) ?? null, (job) => pageOfJob(ctx.deps.sessions, ctx.deps.config.daemon.workspaceDir, at, job, ctx.pagesOwed));
  if (!woke || ctx.pagesOwed.isGiven(at.sessionId, woke.page)) return;
  // Said as the executor says a call (`saidOf`): its line, a credential's shape taken out.
  record.step("tool", redact(describeToolCall("exec", { command: woke.job.command })).text, { callId: woke.id, name: "exec" });
  record.step("tool_done", "exec ok", { callId: woke.id, name: "exec", error: false, outcome: "ok", page: woke.page });
}

/** The mission told how its turn ended, once — whichever ending gets there first. */
export function tell(turn: TurnState, outcome: TurnOutcome): void {
  if (turn.told || !turn.shape) return;
  turn.told = true;
  try {
    turn.shape.ended(outcome);
  } catch (err) {
    log.error("a shaped turn's end could not be taken in", { agent_id: turn.agent.config.id, chat_id: turn.envelope.chatId, error: String(err) });
  }
}

/** The turn's record closed, once — whichever ending gets there first. */
export function close(turn: TurnState, patch: Parameters<TurnRecorder["finish"]>[0]): void {
  if (turn.finished) return;
  turn.finished = true;
  turn.record?.finish(patch);
}
