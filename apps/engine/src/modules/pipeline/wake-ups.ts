/**
 * What the daemon itself puts into a chat's queue — the part of the pipeline the jobs, the external agents' CLIs, the
 * approval gate, a restart and the missions reach: a finished job and a quiet one, what a CLI said by itself, a late
 * answer to an approval, a turn a restart or its provider cut off, and a mission's turn.
 *
 * Each goes through the queue rather than starting a turn: the conversation may be busy, and a wake-up that jumped
 * the queue would interleave with a turn already running on the same history. The per-chat ordering, rate limit and
 * dedup all apply without a second code path.
 */

import { createLogger, newId, type ApprovalDecision, type ApprovalRequest, type ChatType, type GatewayName, type MessageEnvelope } from "@nouride/shared";
import { maskSecrets } from "@nouride/secrets";
import { isDirectChat } from "@/modules/gateways/app.ts";
import type { JobCompletion, JobRecord } from "@/modules/jobs/jobs.store.ts";
import type { GoesOn } from "./cut-short.ts";
import type { ResumableTurn } from "./provider-resume.ts";
import { JobWakes, type JobWakesDeps } from "./job-wakes.ts";
import { cliStoppedEnvelope, ownWordsEnvelope } from "./own-words-wake.ts";
import { groupPeopleEnvelope, type GroupPeopleChange } from "./group-people.ts";
import { approvalResumeEnvelope } from "./approval-resume.ts";
import { restartResumeEnvelope, workOf, type Cut, type ResumeWhy } from "./restart-resume.ts";
import { ASK_UPDATE, askUpdateMessage, type AskUpdate } from "./ask-update.ts";
import { signInEnvelope } from "./sign-in-wake.ts";
import { SYSTEM_SENDER } from "./deps.ts";
import { WaitingWakes } from "./waiting-wakes.ts";

const log = createLogger("pipeline");

/** A chat an external agent's CLI spoke in, or had a command running in. */
type CliChat = { agentId: string; gatewayId: string; chatId: string };

/** What an agent is woken in a chat with, made once it is free there; null where there is nothing to say by then. */
type Made = (chat: CliChat, gateway: GatewayName, chatType: ChatType) => MessageEnvelope | null;

export class WakeUps {
  /** Wake-ups waiting for a turn to finish before they are pushed — the pipeline's `idle()` and `drain()` wait for them. */
  readonly pending = new WaitingWakes();
  private readonly jobs: JobWakes;
  /** What a turn taken up is told, made again from how the approvals it was cut off waiting on stand by then. */
  private readonly told = new WeakMap<MessageEnvelope, () => string>();

  constructor(private readonly o: Omit<JobWakesDeps, "pending">) {
    this.jobs = new JobWakes({ ...o, pending: this.pending });
  }

  /** The jobs one `ask_agent` call moved to the background, whose answers come together — `answers-together.ts`. */
  asksTogether(jobIds: readonly string[]): void {
    this.jobs.asksTogether(jobIds);
  }

  /** What a person's turn takes of answers held for the rest of their call — `JobWakes.takeAnswers`. */
  takeAnswers(at: { agentId: string; gatewayId: string; chatId: string }): { note: string; jobs: string[] } | null {
    return this.jobs.takeAnswers(at);
  }

  /**
   * A finished background job re-enters the pipeline as a message.
   *
   * The sender is the daemon, not a person, so it bypasses `admit` — the job was started by an
   * already-authorized turn, and making the runtime pair with itself would be nonsense.
   */
  wakeForJob(raw: JobCompletion): void {
    this.jobs.completion(raw);
  }

  /** A running job that has gone quiet — see `JobWatchdog` and `JobWakes.quiet`. */
  wakeForQuietJob(job: JobRecord, text: string): void {
    this.jobs.quiet(job, text);
  }

  /** Whether what the daemon said is no longer so when its turn comes: nothing to say, and no turn for it. */
  outdated(envelope: MessageEnvelope): boolean {
    return this.jobs.outdated(envelope);
  }

  /**
   * A turn taken up says how its approvals stand as it begins, not as it was queued. Messages that waited are answered
   * first, and their turn may take the answer: told that the question was still open, the agent asked its person again
   * for the call they had just refused.
   */
  asOfNow(envelope: MessageEnvelope): void {
    const text = this.told.get(envelope);
    if (text) envelope.text = text();
  }

  /** A turn of a conversation that is not a chat's — a mission's (`modules/missions/`), into the same queue. */
  queueTurn(envelope: MessageEnvelope): boolean {
    return this.o.queue.push(envelope);
  }

  /** An external agent's CLI said something by itself, between turns: a turn in its chat reads it (`own-words-wake.ts`). */
  wakeForOwnWords(chat: CliChat, made: Made = ownWordsEnvelope): void {
    const gateway = this.o.deps.gateways.get(chat.gatewayId);
    if (!gateway) return;
    const push = () => {
      const envelope = made(chat, gateway.platform, this.o.chatTypes.of(chat.gatewayId, chat.chatId) ?? "dm");
      if (envelope) this.o.queue.push(envelope);
    };
    this.pending.add(chat, this.o.turnContext.waitUntilFree(chat.agentId, chat.chatId, chat.gatewayId).then(push));
  }

  /**
   * An asked agent's later word (`tell_asker`): into the chat it was asked from, for the agent that asked, once that agent
   * is free there — the road a job's end takes. Masked of both agents' credentials, as an answer is; counted as a wake-up
   * of the chain with no person in it.
   */
  wakeForAskUpdate(update: AskUpdate): void {
    const gateway = this.o.deps.gateways.get(update.gatewayId);
    if (!gateway) return;
    const env = { ...this.o.deps.childEnv?.(update.to), ...this.o.deps.childEnv?.(update.from), ...this.o.deps.ownSecrets?.() };
    const push = () => {
      this.o.admission.noteJobWake(update.gatewayId, update.chatId);
      this.o.queue.push({
        id: newId("msg"),
        timestamp: Date.now(),
        gateway: gateway.platform,
        gatewayId: update.gatewayId,
        chatId: update.chatId,
        chatType: this.o.chatTypes.of(update.gatewayId, update.chatId) ?? "dm",
        senderId: SYSTEM_SENDER,
        senderName: "Nouride",
        mentions: [update.to],
        text: maskSecrets(askUpdateMessage(update), env),
        raw: { via: ASK_UPDATE, asked: update.from, update: update.update },
      });
    };
    this.pending.add(update, this.o.turnContext.waitUntilFree(update.to, update.chatId, update.gatewayId).then(push));
  }

  /**
   * A mission ended, or waits on its person: the agent they talk with is woken in that chat to say so (`missions/word.ts`).
   * Masked of `by`'s credentials as well, the agent whose work it tells of. Not counted as a wake-up of the chain
   * (`noteJobWake`): a mission starts on a person's word, so nothing a turn it starts does leads back here.
   */
  wakeForMission(chat: CliChat, by: string, made: () => Pick<MessageEnvelope, "text" | "raw" | "outsideContent"> | null): void {
    const env = { ...this.o.deps.childEnv?.(chat.agentId), ...this.o.deps.childEnv?.(by), ...this.o.deps.ownSecrets?.() };
    this.wakeForOwnWords(chat, (to, gateway, chatType) => {
      const word = made();
      return word && { id: newId("msg"), timestamp: Date.now(), gateway, gatewayId: to.gatewayId, chatId: to.chatId, chatType, senderId: SYSTEM_SENDER, senderName: "Nouride", mentions: [to.agentId], ...word, text: maskSecrets(word.text, env) };
    });
  }

  /** People came to a group that asked to be told, or went from it: a line there, for its agent (`group-people.ts`). */
  wakeForGroupPeople(change: GroupPeopleChange, agentId: string): void {
    const gateway = this.o.deps.gateways.get(change.gatewayId);
    if (!gateway) return;
    const push = () => void this.o.queue.push(groupPeopleEnvelope(change, agentId, gateway.platform));
    this.pending.add(change, this.o.turnContext.waitUntilFree(agentId, change.chatId, change.gatewayId).then(push));
  }

  /**
   * A turn is over: where it left a sign-in others share made again and not written down, its agent is told in that chat
   * (`sign-in-wake.ts`). A mission's is no platform's: nothing is looked for there, and its agent's next turn in a chat finds it.
   */
  async wakeForSignIn(chat: CliChat): Promise<void> {
    const said = this.o.deps.gateways.has(chat.gatewayId) ? await this.o.deps.signInLeft?.(chat.agentId) : null;
    if (said) this.wakeForOwnWords(chat, (to, gateway, chatType) => signInEnvelope(to, gateway, chatType, said));
  }

  /** A command an external agent's CLI had left running, which the last process was stopped with: its chat is told. */
  wakeForCliStopped(chat: CliChat): void {
    this.wakeForOwnWords(chat, cliStoppedEnvelope);
  }

  /**
   * Put an agent back on a job after a human answered late.
   *
   * The turn that asked stopped waiting on purpose — it holds back a slice of its deadline so the
   * model can report and carry on instead of dying mid-call — but the question stayed open. When it
   * is finally answered there is no promise left to release, so the answer only means something if
   * somebody starts a new turn with it.
   *
   * Sent as a system event into the same conversation. That matters twice: an empty reply from a
   * system event sends nothing, so an agent with nothing to add stays quiet; and the queue keeps it
   * behind whatever that conversation is already doing rather than running two turns at once.
   *
   * The command is restated rather than replayed. Nothing here can resume a tool call from a turn
   * that has ended — the arguments, the working directory and the model's own plan are gone — so the
   * honest move is to hand the agent back the facts and let it decide.
   */
  resumeAfterApproval(request: ApprovalRequest, decision: ApprovalDecision, by: string): boolean {
    // A call an app made by itself: no agent asked, so none is put back to work. The same call made again takes the answer.
    if (isDirectChat(request.chatId)) return false;
    const gateway = this.o.deps.gateways.get(request.gateway);
    if (!gateway) {
      log.warn("cannot resume after a late approval: the gateway is gone", { approval: request.id, gateway_id: request.gateway });
      return false;
    }
    const chatType = this.o.chatTypes.of(request.gateway, request.chatId) ?? "dm";
    if (!this.o.queue.push(approvalResumeEnvelope(request, decision, by, gateway.platform, chatType))) {
      log.warn("a late approval could not be handed back to the agent", { approval: request.id });
      return false;
    }
    log.info("resuming after a late approval", { approval: request.id, decision });
    return true;
  }

  /**
   * A turn that was cut off, taken up again — `restart-resume.ts` says by what. `waiting`: the approvals it was cut off
   * waiting on, which the restart kept. In the words and the name of the person whose work it is, where the turn was
   * itself taking theirs up. It is on `GoingOn` before it goes into the queue, which may take it at once.
   */
  resumeTurn(turn: ResumableTurn, why: ResumeWhy = "restart", waiting: readonly ApprovalRequest[] = [], cut?: Cut): boolean {
    const { goingOn } = this.o.turnContext;
    // Asked for twice, as a Continue pressed twice asks, it is taken up once. The queue refused the second as a repeat,
    // and taken off for that, the first was read as stopped when its turn came: nothing carried on.
    if (goingOn.queued(turn.id)) return true;
    const gateway = this.o.deps.gateways.get(turn.gatewayId);
    const { prompt, senderId } = workOf(turn, (id) => this.o.deps.turns?.get(id));
    goingOn.add(turn, true);
    const made = (platform: GatewayName, open: readonly ApprovalRequest[]) =>
      restartResumeEnvelope({ ...turn, prompt, senderId }, platform, this.o.chatTypes.of(turn.gatewayId, turn.chatId) ?? "dm", why, open, cut);
    const envelope = gateway && made(gateway.platform, waiting);
    if (envelope && waiting.length > 0) this.told.set(envelope, () => made(envelope.gateway, waiting.map((asked) => this.o.deps.approvals.get?.(asked.id) ?? asked)).text);
    const taken = envelope !== undefined && this.o.queue.push(envelope);
    if (!taken) goingOn.over(turn.id);
    return taken;
  }

  /** A turn its clock or its CLI's end has just cut off, its chat told that it goes on (`cut-short.ts`): now, unless its person said stop as it was told. */
  carryOn(turn: ResumableTurn, goes: GoesOn): void {
    if (!this.o.turnContext.goingOn.has(turn.id)) return;
    const said = { turn_id: turn.id, agent_id: turn.agentId, chat_id: turn.chatId, why: goes.why };
    if (this.resumeTurn(turn, goes.why, [], goes.cut)) log.info("taking up a turn that was cut short", said);
    else log.warn("a turn that was cut short could not be taken up", said);
  }
}
