/**
 * The turns running now, by agent, chat and connection: whether one is busy, a peer turn held there, what a turn
 * read while it worked and what it never did, who waits for it to end, and stopping it.
 *
 * The table and its rules, apart from the per-turn facts beside it in `turn-context.ts` (workspaces, read roots, the
 * person, spend, approval level). `TurnContext` extends it, so the pipeline and the three things that run turns ask
 * one object, as before.
 */

import { createLogger, type ChatMessage, type MessageEnvelope, type SessionKey } from "@nouride/shared";
import type { PipelineDeps } from "./deps.ts";
import { isTell, STEER_CAP, steerMessage } from "./steering.ts";
import { inboxIds } from "./inbox.store.ts";
import { mergeEnvelopes, outsideOf, type HandleTools } from "./messages.ts";
import { giveBack } from "./given-back.ts";
import { GoingOn } from "./going-on.ts";
import type { AgentMessageVerdict } from "@/modules/router/agent-mentions.ts";

const log = createLogger("pipeline.active-turns");

/**
 * Why a turn was aborted, when a person is the reason.
 *
 * The distinction the reply path needs. A turn its clock stopped says so, and goes on. A turn somebody stopped
 * should say nothing at all: they have already been told "Paused, and cancelled what I was doing",
 * and a second message afterwards is the agent getting the last word after being asked to stop.
 *
 * A reason on the signal, because `AbortSignal` carries one and every layer between here and the reply path already
 * forwards the signal itself — and on the turn as well (`ActiveTurn.stopped`), since a signal keeps its first reason.
 */
export const STOPPED_BY_PERSON = "stopped-by-person";

/** The abort reason of a turn that took no step for as long as one may (`turn-clock.ts`), told from one past its longest time. */
export const SILENT = "silent";

/**
 * The abort reason a shutdown gives the turns it could not wait for. Told apart from a stop and from the
 * deadline because the turn is closed as interrupted by a restart, and the person is told so.
 */
export const RESTARTING = "daemon-restarting";

/**
 * One in-flight turn: what stops it, and where to say something about it.
 *
 * The address is *stored* rather than parsed back out of the turn key, and that is not a
 * convenience. A chat id can contain a colon — a cron session's is `cron:<jobId>` — so
 * `<agent>:<chat>:<gateway>` cannot be split back into three reliably. A stop and the shutdown notice need all
 * three parts, so guessing was not an option.
 */
export interface ActiveTurn {
  controller: AbortController;
  /** A person stopped it, whatever had stopped it a moment before: its clock, or the daemon going down. */
  stopped?: true;
  agentId: string;
  chatId: string;
  gatewayId: string;
  /** Messages sent while it works, read at its next step — `steering.ts`. Absent on a turn nobody steers. */
  steers?: MessageEnvelope[];
  /** How many it has read: past `STEER_CAP` the next waits for it to finish. */
  steered?: number;
  /** What each message `takeSteers` handed out was made of, for one nothing read (`unsteer`). */
  handed?: Map<ChatMessage, MessageEnvelope[]>;
  /**
   * Past its last step: the answer is written, and what is left is sending it and tidying up — compacting
   * the conversation can take half a minute. A message sent now is the next turn's, taken without the
   * "I'll read that before my next step" there is no next step to keep.
   */
  answered?: boolean;
  /** A steering reply is being written (`steer-reply.ts`): one at a time. */
  replying?: boolean;
  /** Stops that reply: the turn read the message, answered or ended first, and its own answer is the reply now. */
  replyAbort?: AbortController;
  /** Steering replies sent and not yet shown to the model with the messages they answered. */
  replied?: string[];
  /** Its record, found the first time a message steering it was drawn there (`steer-accept.ts`). */
  recordId?: string;
  /** The steps drawn there for each message it has not read — taken back if it never does (`releaseTurn`). */
  drawn?: Map<MessageEnvelope, number[]>;
  /** When it began — what "busy for how long" is measured from (`busyNotice`). */
  startedAt?: number;
  /**
   * On a peer turn: the agent that asked and what it asked, with the person whose turn asked. `/helpers` at the agent
   * doing the work says it: its list read "no helper is working" while it was at work for another agent.
   */
  asked?: { by: string; task: string; senderId: string | null };
  /** The message it answers: who may steer it in a room, and what it is working on. */
  trigger?: MessageEnvelope;
  /** Who has been told it is busy, so each is told once (`whileBusy`). */
  told?: Set<string>;
  /** Messages past `STEER_CAP` drawn on it with the notice that they wait (`steer-accept.ts`): taken back when it ends. */
  waiting?: MessageEnvelope[];
  /**
   * What its agent was sent while it was at work here, its next turns in the order it came: work other agents handed
   * it, one for each of them (`holdHandover`), and the daemon's own events (`keep`).
   */
  handovers?: MessageEnvelope[];
  /** What it read as it worked, by message id: an edit of one is a correction to its work, as one of its question is. */
  read?: Map<string, string>;
  /**
   * Called when a message is put in front of it while it works — a steer, a person's `tell` to its mission (0.8.10). A
   * coding CLI's turn listens while a prompt runs, to hand the words over then rather than once the prompt ends.
   */
  onSteer?: () => void;
  /**
   * What its conversation holds now, where that was changed while it worked: nothing after `/new` or `/reset`, the summary
   * after `/compact`, null once it was deleted. What it said goes on this at its end, not on what it read as it began.
   */
  base?: ChatMessage[] | null;
  /** Which tools of its toolset use or keep a credential's handle (`equip`): what one steered into a coding CLI's turn is said to be used with (`secretsNote`). */
  handles?: HandleTools;
}

/** A hand-over as it came in: the agent that handed it over, and how deep in its chain. */
export interface HandedOver {
  from: string;
  hops: number;
}

/** Every message id `envelope` answers to once a turn read it. */
const readIds = (envelope: MessageEnvelope): string[] => [envelope.id, ...(envelope.mergedIds ?? []), ...(envelope.edit ? [envelope.edit.of] : [])];

export class ActiveTurns {
  /** Turn key (`<agent>:<chat>:<gateway>`) → the turn it identifies. */
  readonly activeTurns = new Map<string, ActiveTurn>();
  /** Peer turns, by the same key: an agent at work for another agent is at work in that chat (`holdPeer`). */
  private readonly peerTurns = new Map<string, ActiveTurn>();
  private readonly turnEndWaiters = new Map<string, (() => void)[]>();
  /** Where a steer no turn read goes — the queue, as the next turn: ahead of what came after it, or last. Set by the pipeline. */
  requeue?: (envelope: MessageEnvelope, after?: (waiting: MessageEnvelope) => boolean) => void;
  /** The first message waiting there that `match` picks. Set by the pipeline. */
  queued?: (match: (waiting: MessageEnvelope) => boolean) => MessageEnvelope | undefined;
  /** A person's `tell` its mission's turn was handed (0.8.10): marked read on the mission. Set where missions run. */
  toldRead?: (missionId: string, tellIds: string[], read: boolean) => void;
  /**
   * Those messages, and the agent each was for: its next turn, not a message to route again. A room's has been
   * routed already — a second pass would ask every agent it named, and meet the claim it took the first time —
   * and the queue would take it for a platform's redelivery of the same id.
   */
  readonly returned = new WeakMap<MessageEnvelope, string>();
  /** How each waiting hand-over came in. It is an agent's message still when its turn comes, at its depth in the chain. */
  readonly handed = new WeakMap<MessageEnvelope, HandedOver>();
  /** The turns about to be taken up by the daemon, until the turn that does it begins: a person's stop takes them off. */
  readonly goingOn = new GoingOn((turnId) => this.deps.turns?.leaveStopped(turnId, Date.now()));

  /** When each agent's last turn ended: said by a turn as it ends, and before that read from the records, once. */
  private readonly ended = new Map<string, number | null>();

  constructor(readonly deps: PipelineDeps) {}

  /**
   * When this agent's last turn ended, or null with none on record: what its card counts "last worked" from. The
   * records have no index by agent and `/status` asks every few seconds, so they are read once for each agent.
   */
  lastWorked(agentId: string): number | null {
    if (!this.ended.has(agentId)) this.ended.set(agentId, this.deps.turns?.lastEndedFor(agentId) ?? null);
    return this.ended.get(agentId) ?? null;
  }

  /**
   * Whether this agent already has a turn running in this chat.
   *
   * `activeTurns` existed for cancellation and nothing ever asked it this — `set` simply overwrote,
   * so a second message to a busy agent started a second turn that wrote to the same session as the
   * first. The chat queue hid it: one turn at a time per chat meant a second message waited. A room
   * runs several turns at once on purpose, so the guard has to be real rather than incidental.
   *
   * The key is the same string `runTurn` builds, and it is built here so the two cannot drift.
   */
  isBusy(agentId: string, chatId: string, gatewayId: string): boolean {
    return this.turnIn(agentId, chatId, gatewayId) !== undefined;
  }

  /** The turn this agent has running in this chat, if it has one — its own, or a peer turn for another agent. */
  turnIn(agentId: string, chatId: string, gatewayId: string): ActiveTurn | undefined {
    const key = ActiveTurns.turnKey(agentId, chatId, gatewayId);
    return this.activeTurns.get(key) ?? this.peerTurns.get(key);
  }

  /**
   * A peer turn, held in the chat it runs in so its agent is at work there: a person addressing it is told so,
   * a scheduled turn and a job's wake-up wait, and a second ask is refused. Null when the agent already is. Without
   * the request it answers, which the room never saw and a busy notice must not quote, and with nothing to steer.
   */
  holdPeer(agentId: string, chatId: string, gatewayId: string, asked?: ActiveTurn["asked"]): (() => void) | null {
    if (this.isBusy(agentId, chatId, gatewayId)) return null;
    const key = ActiveTurns.turnKey(agentId, chatId, gatewayId);
    const turn: ActiveTurn = { controller: new AbortController(), agentId, chatId, gatewayId, startedAt: Date.now(), ...(asked ? { asked } : {}) };
    this.peerTurns.set(key, turn);
    return () => {
      if (this.peerTurns.get(key) !== turn) return;
      this.peerTurns.delete(key);
      this.ended.set(agentId, Date.now());
      this.handBack(turn);
      this.wakeWaiters(key);
    };
  }

  /** A conversation changed beside the turn at work in it, by a command or a delete: what it holds now (`ActiveTurn.base`). */
  rebase({ agentId, chatId, gatewayId }: SessionKey, holds: ChatMessage[] | null): void {
    const turn = this.activeTurns.get(ActiveTurns.turnKey(agentId, chatId, gatewayId));
    if (turn) turn.base = holds;
  }

  /** The turns this agent runs for other agents now, the oldest first: whom it is working for (`/helpers`). */
  atWorkForOthers(agentId: string): ActiveTurn[] {
    return [...this.peerTurns.values()].filter((turn) => turn.agentId === agentId && turn.asked).sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
  }

  /**
   * Remove a finished turn and wake anything waiting for this key to become free.
   *
   * Both call-sites (the budget refusal and the `finally` block) used to call `activeTurns.delete`
   * directly, which meant a `wakeForJob` push into a room's queue could arrive before the delete
   * and be dropped by `isBusy` — the agent was still "busy" even though the turn was over in every
   * way that mattered. Funnelling through here lets `waitUntilFree` resolve the moment the turn is
   * actually gone.
   */
  releaseTurn(turnKey: string): void {
    // Sent while it worked and never read — it was writing its answer, or it was stopped: the next turn's.
    const turn = this.activeTurns.get(turnKey);
    const unread = turn?.steers?.splice(0) ?? [];
    turn?.replyAbort?.abort();
    this.activeTurns.delete(turnKey);
    // Deleted with the conversation they were sent in: as the next turn's question they began it again.
    if (turn?.base === null) for (const envelope of unread.splice(0)) this.deps.inbox?.settle(inboxIds(envelope), "done");
    // Waiting in the queue already, each the next turn's question: only the lines drawn for it come off.
    if (turn?.waiting?.length) this.undraw(turn, turn.waiting);
    if (turn && unread.length > 0) this.undraw(turn, unread);
    // A `tell` its turn never read stays unread on the mission, and its next turn's page carries it — as the next
    // message it would start a turn whose reason is the person's words, or be dropped by a mission no longer running.
    giveBack(unread.filter((envelope) => !isTell(envelope)), {
      find: (match) => this.queued?.(match),
      put: (envelope, after) => {
        if (turn) this.returned.set(envelope, turn.agentId);
        this.requeue?.(envelope, after);
      },
    });
    if (turn) this.ended.set(turn.agentId, Date.now());
    if (turn) this.handBack(turn);
    this.wakeWaiters(turnKey);
  }

  /** Whatever waits for this agent to be free in this chat, once it is — its own turn and any peer turn gone. */
  private wakeWaiters(turnKey: string): void {
    if (this.activeTurns.has(turnKey) || this.peerTurns.has(turnKey)) return;
    const waiters = this.turnEndWaiters.get(turnKey);
    if (waiters) {
      this.turnEndWaiters.delete(turnKey);
      for (const resolve of waiters) resolve();
    }
  }

  /**
   * What a button somebody pressed asks of an agent: its next turn, as a message handed back is (`returned`). Written to
   * the inbox first, as a typed one is, and with its agent named on it, for the router to read after a restart: whose it
   * is stands here in memory alone, and a pick the daemon stopped on was lost under a question that said it was taken.
   */
  pressed(envelope: MessageEnvelope, agentId: string, handed?: HandedOver): void {
    const named: MessageEnvelope = { ...envelope, mentions: [agentId] };
    this.deps.inbox?.pressed(named);
    if (handed) this.handed.set(named, handed);
    this.returned.set(named, agentId);
    this.requeue?.(named);
  }

  /**
   * Off the turn's record, what was drawn there for messages it never read: each is the next turn's question now,
   * and drawn in both it would read as sent twice. "Got it" goes with it — it was said of a step that never came.
   */
  private undraw(turn: ActiveTurn, unread: readonly MessageEnvelope[]): void {
    const seqs = unread.flatMap((envelope) => turn.drawn?.get(envelope) ?? []);
    if (!turn.recordId || seqs.length === 0) return;
    try {
      this.deps.turns?.unstep(turn.recordId, seqs);
    } catch (err) {
      log.debug("steering steps not taken back", { turn: turn.recordId, error: String(err) });
    }
  }

  /** Past its last step — `ActiveTurn.answered`. */
  answered(turnKey: string): void {
    const turn = this.activeTurns.get(turnKey);
    if (turn) turn.answered = true;
    turn?.replyAbort?.abort();
  }

  /**
   * The messages sent to this turn since its last step, as one for the model — `steering.ts`. Each is
   * handled as far as the inbox is concerned the moment it is read, so a restart does not answer it twice.
   *
   * What one carried from outside joins `outside`, the turn's own list, as if its question had carried it
   * (`TurnRequest.outsideContent`): a forward sent while the agent worked was read as the person's own words.
   */
  takeSteers(turnKey: string, outside: string[] = []): ChatMessage | null {
    const turn = this.activeTurns.get(turnKey);
    const read = turn?.steers?.splice(0) ?? [];
    if (!turn || read.length === 0) return null;
    turn.replyAbort?.abort();
    turn.steered = (turn.steered ?? 0) + read.length;
    // Whether an edit read here is of what this turn works on, decided before this round's own messages count as read.
    const own = (messageId: string) => ActiveTurns.works(turn, messageId) !== undefined;
    const agent = this.deps.registry.get(turn.agentId);
    const message = steerMessage(read, [turn.agentId, agent?.config.displayName ?? ""], turn.replied?.splice(0), own, { ownShell: agent?.config.external !== undefined, ...turn.handles });
    for (const envelope of read) {
      outside.push(...(outsideOf(envelope).outsideContent ?? []).filter((what) => !outside.includes(what)));
      this.deps.inbox?.settle(inboxIds(envelope), "done");
      for (const id of readIds(envelope)) (turn.read ??= new Map()).set(id, envelope.text);
    }
    this.markTold(turn, read, true);
    (turn.handed ??= new Map()).set(message, read);
    return message;
  }

  /** A person's `tell`s among `envelopes`, marked on their mission as read by this turn, or as not read after all. */
  private markTold(turn: ActiveTurn, envelopes: readonly MessageEnvelope[], read: boolean): void {
    const told = envelopes.filter(isTell).map((envelope) => (envelope.raw as { tell: string }).tell);
    if (told.length > 0) this.toldRead?.(turn.chatId, told, read);
  }

  /**
   * What `takeSteers` handed out and nothing read, back in front of the turn as it was: its rows open, uncounted, and at
   * the turn's end its next one's question (`releaseTurn`). A coding CLI reads no history of Nouride's, so kept in the
   * conversation alone it would never reach it.
   */
  unsteer(turnKey: string, messages: readonly ChatMessage[]): void {
    const turn = this.activeTurns.get(turnKey);
    const back = messages.flatMap((message) => turn?.handed?.get(message) ?? []);
    if (!turn || back.length === 0) return;
    turn.steers?.unshift(...back);
    turn.steered = (turn.steered ?? 0) - back.length;
    for (const envelope of back) {
      this.deps.inbox?.reopen(inboxIds(envelope));
      for (const id of readIds(envelope)) turn.read?.delete(id);
    }
    this.markTold(turn, back, false);
  }

  /**
   * Words for a turn at work that did not come as a chat message — a person's `tell` to a mission (0.8.10): read at its
   * next step as a steer is, under the same cap, and drawn on its record as one. Where not taken: no turn there, one
   * past its last step, or one that has read all it reads.
   */
  steerInto(agentId: string, chatId: string, gatewayId: string, envelope: MessageEnvelope): "taken" | "full" | "ending" | "none" {
    const turn = this.activeTurns.get(ActiveTurns.turnKey(agentId, chatId, gatewayId));
    if (!turn?.steers) return "none";
    if (turn.answered) return "ending";
    if ((turn.steered ?? 0) + turn.steers.length >= STEER_CAP) return "full";
    turn.steers.push(envelope);
    this.drawTold(turn, envelope);
    turn.onSteer?.();
    return "taken";
  }

  /** On the turn's record, as a steer is drawn (`steer-accept.ts`): the dashboard reads a turn from there. Never fails. */
  private drawTold(turn: ActiveTurn, envelope: MessageEnvelope): void {
    const turns = this.deps.turns;
    if (!turns) return;
    try {
      const recordId = turn.recordId ?? turns.runningFor(turn.agentId, turn.gatewayId, turn.chatId);
      if (!recordId) return;
      turn.recordId = recordId;
      const seq = turns.step(recordId, "steer", `${envelope.senderName ?? "A person"} told it: ${envelope.text}`);
      if (seq > 0) (turn.drawn ??= new Map()).set(envelope, [seq]);
    } catch (err) {
      log.debug("a tell not drawn on the turn", { chat_id: turn.chatId, error: String(err) });
    }
  }

  /**
   * The turn at work on a message — its question, or one it read as it worked — and what that message said: where an edit
   * of it goes. A turn past its last step still counts; what it is sent becomes the next turn's question.
   */
  answering(gatewayId: string, chatId: string, messageId: string): { turn: ActiveTurn; text: string } | undefined {
    for (const turn of this.activeTurns.values()) {
      if (turn.gatewayId !== gatewayId || turn.chatId !== chatId) continue;
      const text = ActiveTurns.works(turn, messageId);
      if (text !== undefined) return { turn, text };
    }
    return undefined;
  }

  /** A message handed to a turn and not yet read that `match` picks — still waiting, for its edit. */
  unread(match: (envelope: MessageEnvelope) => boolean): MessageEnvelope | undefined {
    for (const turn of this.activeTurns.values()) {
      const found = turn.steers?.find(match);
      if (found) return found;
    }
    return undefined;
  }

  /** What `messageId` said, when `turn` works on it — its question, or a message it read — and undefined when it does not. */
  private static works(turn: ActiveTurn, messageId: string): string | undefined {
    const asked = turn.trigger;
    if (asked && (asked.id === messageId || asked.mergedIds?.includes(messageId) || asked.edit?.of === messageId)) return asked.text;
    return turn.read?.get(messageId);
  }

  /**
   * Whether this message is waiting in a turn's steers. A room's is steered from inside the queue's handler,
   * which would mark it handled on the way out (`InboxDesk.track`) — before any turn has read it.
   */
  holds(envelope: MessageEnvelope): boolean {
    for (const turn of this.turnsAtWork()) {
      if (turn.steers?.includes(envelope)) return true;
      // A hand-over that joined one already waiting is inside it, under its own id.
      if (turn.handovers?.some((one) => one === envelope || one.id === envelope.id || one.mergedIds?.includes(envelope.id))) return true;
    }
    return false;
  }

  /**
   * Whose a message put back for its agent is: a hand-over that waited is an agent's still, at its depth in its chain,
   * so its budget goes on counting and a second wait holds it again; anything else was a person's.
   */
  verdictOf(envelope: MessageEnvelope): AgentMessageVerdict {
    const handed = this.handed.get(envelope);
    return handed ? { kind: "agent", from: handed.from, hops: handed.hops } : { kind: "human" };
  }

  /** What was kept while `turn` ran: each is a turn of its own now, in the order it came. */
  private handBack(turn: ActiveTurn): void {
    for (const handover of turn.handovers?.splice(0) ?? []) {
      this.returned.set(handover, turn.agentId);
      this.requeue?.(handover);
    }
  }

  /** Every turn at work: each agent's own, and a peer turn held in a chat for another agent. */
  private *turnsAtWork(): Iterable<ActiveTurn> {
    yield* this.activeTurns.values();
    yield* this.peerTurns.values();
  }

  /**
   * Keep an agent's hand-over until `turn` ends. One waits for each handing agent: a second from the same agent joins
   * its first, as two messages sent in a burst are one, so nothing is lost and an agent that tags twice starts one
   * turn. True when it joined one already waiting, which the room has heard of.
   */
  holdHandover(turn: ActiveTurn, envelope: MessageEnvelope, by: HandedOver): boolean {
    const waiting = (turn.handovers ??= []);
    const at = waiting.findIndex((one) => this.handed.get(one)?.from === by.from);
    const before = at >= 0 ? waiting[at] : undefined;
    const earlier = before ? this.handed.get(before) : undefined;
    const kept = before ? mergeEnvelopes(before, envelope) : envelope;
    this.handed.set(kept, { from: by.from, hops: Math.max(by.hops, earlier?.hops ?? 0) });
    if (before) waiting[at] = kept;
    else waiting.push(kept);
    return before !== undefined;
  }

  /**
   * Keep what the daemon sent an agent at work here until `turn` ends: a job that ended, an approval answered late, work
   * to go on with, a schedule's message. Each is news of its own and gets its own turn.
   */
  keep(turn: ActiveTurn, envelope: MessageEnvelope): void {
    (turn.handovers ??= []).push(envelope);
  }

  /** Whether something `match` picks is kept on a turn at work, to be a turn of its own once that one ends. */
  keeps(match: (envelope: MessageEnvelope) => boolean): boolean {
    return [...this.turnsAtWork()].some((turn) => turn.handovers?.some(match));
  }

  /**
   * Resolve immediately when this agent is free, or when its current turn ends.
   *
   * Used by `wakeForJob`: in a room the queue's per-key concurrency lets multiple handlers through,
   * and `isBusy` drops the ones that arrive while the agent is still finishing — which is always,
   * because the job that just completed was started by the turn that is still wrapping up. Waiting
   * here means the wake-up enters the queue after the turn key is released, so `isBusy` passes and
   * the queue's own ordering delivers it.
   */
  waitUntilFree(agentId: string, chatId: string, gatewayId: string): Promise<void> {
    const key = ActiveTurns.turnKey(agentId, chatId, gatewayId);
    if (!this.isBusy(agentId, chatId, gatewayId)) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const list = this.turnEndWaiters.get(key) ?? [];
      list.push(resolve);
      this.turnEndWaiters.set(key, list);
    });
  }

  /** The one spelling of a turn's identity — agent, chat, connection. */
  static turnKey(agentId: string, chatId: string, gatewayId: string): string {
    return `${agentId}:${chatId}:${gatewayId}`;
  }

  /**
   * A person's stop: each turn `match` picks, at work or about to be taken up by itself. How many. One rule for every
   * way they say it, and for both: work stopped as it ran and begun again by the daemon a minute later was not stopped.
   */
  private stopWhere(match: (at: { agentId: string; chatId: string; gatewayId: string }) => boolean): number {
    const running = this.running().filter(match);
    for (const turn of running) {
      turn.stopped = true;
      turn.controller.abort(STOPPED_BY_PERSON);
    }
    return running.length + this.goingOn.stop(match);
  }

  /**
   * Cancel an in-flight turn by turn key. Returns `true` if a turn was actually running and has been
   * aborted.
   */
  cancelTurn(turnKey: string): boolean {
    return this.stopWhere((at) => ActiveTurns.turnKey(at.agentId, at.chatId, at.gatewayId) === turnKey) > 0;
  }

  /**
   * Stop what one agent is doing in one conversation, whichever connection started it.
   *
   * What `/stop` needs, and the connection is the part it cannot know. A turn is keyed by the
   * gateway instance that delivered its trigger, and the command is keyed by the one that delivered
   * *the command* — in a channel where several bots are present those are routinely different, so
   * looking the turn up by full key found nothing and `/stop` answered "Paused. I'll stay connected
   * but won't reply." while the agent carried on working. Seen live, and the wording is what gave it
   * away: the cancelled branch never ran.
   *
   * A turn is one agent in one conversation. Which socket carried the message that started it is
   * bookkeeping, and matching on it made `/stop` unreliable in exactly the rooms it matters in.
   */
  cancelTurnsForAgent(agentId: string, chatId: string): number {
    return this.stopWhere((at) => at.agentId === agentId && at.chatId === chatId);
  }

  /**
   * Every turn running right now, with its address.
   *
   * A copy, because the caller — the shutdown notice — aborts as it goes, and aborting is what
   * removes entries from this map. Iterating it directly would be mutating while iterating.
   */
  running(): ActiveTurn[] {
    return [...this.activeTurns.values()];
  }

  /**
   * Stop whatever is running in one conversation, whichever agent is running it.
   *
   * The caller here is a person watching a turn go wrong — from the dashboard, they have a chat id
   * and not an agent id, because the agent was chosen by the router and never shown to them. Asking
   * the browser to name the agent would mean asking it to reimplement routing.
   */
  cancelTurnsInChat(gatewayId: string, chatId: string): number {
    return this.stopWhere((at) => at.chatId === chatId && at.gatewayId === gatewayId);
  }
}
