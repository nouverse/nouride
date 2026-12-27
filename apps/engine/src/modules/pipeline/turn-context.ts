/**
 * The shared ground every turn stands on, whoever started it.
 *
 * Three things run turns — a person's message, a scheduled job, and a subagent — and each of them
 * needs the same handful of answers: which tools this agent has, where its workspace is, what it may
 * read, what today's spend is, and how to stop it. That set used to be private methods on the
 * pipeline, which is why all three had to live in the same file as the queue wiring.
 *
 * The table of turns running now — what is busy, what to stop, what waits — is `ActiveTurns` (`active-turns.ts`), which
 * this extends: its callers ask one object, and the table's state and rules are in a file of their own.
 *
 * Holds the live tool map because it is replaced after construction: `work` (its `status`) needs facts
 * from the pipeline while the pipeline needs the tool map, so the map arrives second — see
 * `Pipeline.setTools`.
 */

import { estimateMessagesTokens } from "@nouride/llm";
import { capStoredTurns } from "@/modules/llm/context.ts";
import { TokenScales } from "@/modules/llm/context-scale.ts";
import { WindowFits } from "@/modules/llm/window-fit.ts";
import type { ImageFit } from "@/modules/llm/images.ts";
import type { TurnResult } from "@/modules/llm/executor/types.ts";
import { closeTurn, type ClosedTurn, type InterruptCause } from "@/modules/turns/close.ts";
import type { TurnJournal } from "@/modules/turns/journal.store.ts";
import { startJobFor } from "@/modules/jobs/jobs.store.ts";
import { goalLine } from "@/modules/tools/builtins/delegate-brief.ts";
import { agentCommandsHaveOwnUsers, ensureDir } from "@nouride/runtime";
import { backgroundInForce, type InForce } from "@/commons/machine.ts";
import { machineFacts } from "@/modules/missions/slots.ts";
import { createLogger, type Attachment, type ChatMessage, type LoadedAgent, type MessageEnvelope, type SessionKey, type ToolContext, type Tool } from "@nouride/shared";
import { projectSkillReadRoots, skillsDirFor } from "@nouride/persona";
import { privateWorkspace, scratchpadFor, sharedWorkspace } from "@nouride/persona";
import { hostReadRoots } from "@/modules/toolchain/facts.ts";
import { resolveApprovalLevel, type ApprovalResolution } from "@nouride/policy";
import { CarefulHints } from "@/modules/tools/careful-hint.ts";
import type { ApprovalLevel } from "@nouride/shared";
import { todaysVerdict, type BudgetVerdict } from "@/modules/llm/budget.ts";
import { accountsOf, findPerson } from "@/modules/people/match.ts";
import { roomName as nameOfRoom } from "@/modules/rooms/room-names.store.ts";
import { personWhoOpened } from "@/modules/sessions/sessions.store.ts";
import { recallSaysAnything, type Recall } from "@/modules/memory/index.ts";
import { ImageShrinker } from "@/modules/attachments/shrink-image.ts";
import type { PipelineDeps } from "./deps.ts";
import type { LoadNow } from "./messages.ts";
import type { Voice } from "./voice.ts";
import type { ChatTypes } from "./chat-types.ts";
import type { ResumableTurn } from "./provider-resume.ts";
import type { GoesOn } from "./cut-short.ts";
import { TurnLanes } from "./lanes.ts";
import { describePeers } from "@/modules/router/agent-mentions.ts";
import type { HarnessFacts } from "@/modules/llm/prompt/types.ts";
import { ActiveTurns, type ActiveTurn } from "./active-turns.ts";
import { Waited } from "./waited.ts";
import { Asleep } from "./asleep.ts";
import { WaysOn } from "./way-on.ts";
import { OpenChoices } from "./choices.ts";
import { RoomAnswers } from "./peer-shown.ts";
import { FallbackOutages } from "./fallback-alert.ts";
import { FallbackHolds } from "@/modules/llm/executor/fallback-holds.ts";
import { PagesOwed } from "./pages-owed.ts";
import type { AskUpdate } from "./ask-update.ts";
import { artifactIn } from "./active-artifact.ts";
import { keepSentCopy, wireFiles, type FilesTo, type SendAttachmentResult } from "./sent-files.ts";
import { fileGoesTo } from "@/modules/tools/builtins/attach.ts";
import { pagePath } from "@/modules/web/links.ts";

export { RESTARTING, SILENT, STOPPED_BY_PERSON, type ActiveTurn } from "./active-turns.ts";

const log = createLogger("pipeline.turn-context");

export class TurnContext extends ActiveTurns {
  /** Replaced via `Pipeline.setTools` once built — see the note there. */
  tools: Map<string, Tool>;
  /** Each turn's lanes, by the turn — gone once nothing it started is running or waiting (`inLane`). */
  private readonly lanes = new Map<string, TurnLanes>();
  /**
   * Every call id each turn has used, by the turn — shared with the helpers and peers it starts, whose steps are rows of
   * its stream: an id is unique within a turn (`executor/call-ids.ts`), and a gateway that sends none gives each of
   * them `call_0` again. Dropped when the turn ends (`forgetCallIds`).
   */
  private readonly callIds = new Map<string, Set<string>>();
  /** The asks and helpers a turn waits on now, for the chat's strip (`waited.ts`). */
  readonly waited = new Waited();
  /** A free slot under the ceiling for a turn's helpers and peers, or null at it — set by the pipeline (`lanes.ts`). */
  borrowSlot: () => (() => void) | null = () => () => {};
  /**
   * Set when the daemon starts to shut down: every running turn stops at its next step boundary, and no
   * new one starts. Read by the executor through `TurnRequest.pause`.
   */
  paused = false;
  /** Try a turn its provider ended again, a few minutes on — set by the pipeline, see `provider-resume.ts`. */
  resumeLater?: (turn: ResumableTurn) => boolean;
  /** Take up now a turn its clock or its CLI's end cut off, unless its person said stop — set by the pipeline (`cut-short.ts`). */
  carryOn?: (turn: ResumableTurn, goes: GoesOn) => void;
  /** The message a turn answered, handled in the turn's own settle — `InboxDesk.settleWithTurn`. Set by the pipeline. */
  settleMessage?: (envelope: MessageEnvelope) => void;
  /** Tell the agent a job of its reports to, in that job's chat, how long it has run — set by the pipeline (`JobWakes.quiet`). */
  nudgeLead?: (jobId: string, text: string) => void;
  /** An asked agent's later word, into the asking agent's chat — set by the pipeline (`WakeUps.wakeForAskUpdate`). */
  askUpdate?: (update: AskUpdate) => void;
  /** A chat's turn is over: a sign-in made again in it and written down nowhere — set by the pipeline (`WakeUps.wakeForSignIn`). */
  leftSignIn?: (chat: { agentId: string; gatewayId: string; chatId: string }) => Promise<void>;
  /** A person's turn takes the answers held for the rest of their call — set by the pipeline (`JobWakes.takeAnswers`). */
  takeAnswers?: (at: { agentId: string; gatewayId: string; chatId: string }) => { note: string; jobs: string[] } | null;
  /** What each conversation's provider counted per estimated token, for its next turn to start from — `context-scale.ts`. */
  readonly tokenScales = new TokenScales();
  /** Each agent's prompt against its model's window, as its last turn measured it — `llm/window-fit.ts`. */
  readonly windowFits = new WindowFits();
  /** What an asleep agent is sent meanwhile — `asleep.ts`. Its requeue is the pipeline's. */
  readonly asleep = new Asleep();
  /** What the buttons under a stopped chain and under handed-over work that ended early need (`way-on.ts`). */
  readonly waysOn = new WaysOn();
  /** The questions agents asked with choices, open to a press, and the turns that asked one (`choices.ts`). */
  readonly choices = new OpenChoices();
  /** The agents each turn asked, and the answers said for it in the room (`peer-shown.ts`). */
  readonly roomAnswers = new RoomAnswers();
  /** Which models are falling back now, so the operator hears of each outage once (`fallback-alert.ts`). */
  readonly outages = new FallbackOutages();
  /** The pages a conversation's work made that no answer there has carried a way to yet (`pages-owed.ts`). */
  readonly pagesOwed = new PagesOwed();
  /** Which agents' models are passed over for their fallback a while, so the next turns start there (`fallback-holds.ts`). */
  readonly fallbackHolds = new FallbackHolds();
  /** The smaller copies of pictures too large on a side, made once and kept for the requests after (`shrink-image.ts`). */
  private readonly shrinker = new ImageShrinker();
  /** The daemon's hint under `careful`, counted per person per day — `tools/careful-hint.ts`. */
  private readonly carefulHints = new CarefulHints({ timeZone: () => this.deps.config.daemon.timezone });

  constructor(
    deps: PipelineDeps,
    readonly voice: Voice,
    /**
     * Room or one-to-one, per chat.
     *
     * Here because all three things that start turns need it and only one of them is handed an
     * envelope that carries the answer. See `chat-types.ts`.
     */
    readonly chatTypes: ChatTypes,
  ) {
    super(deps);
    this.tools = deps.tools;
  }

  /**
   * How a picture too large on a side for a model is made to fit, for every executor built here: a turn, a job, a
   * helper, a peer and a side question each resolve the same conversation's pictures. Read per executor, so a change
   * of `[media] max_image_side` is the next turn's.
   */
  get fitImages(): ImageFit {
    return { maxSide: this.deps.config.media.maxImageSide, shrink: (path, maxSide) => this.shrinker.shrink(path, maxSide) };
  }

  /** The room's name for the runtime block (`roomName`), in a room that has one — none for a one-to-one. */
  roomNameOf(envelope: MessageEnvelope): { roomName?: string } {
    if (envelope.chatType === "dm") return {};
    const roomName = nameOfRoom(this.deps, { gatewayId: envelope.gatewayId, platform: envelope.gateway, chatId: envelope.chatId });
    return roomName ? { roomName } : {};
  }

  /** What a connection says about writing for it (`Gateway.formatting`), as a run's request carries it — nothing when it says nothing. */
  formattingFor(gatewayId: string): { formatting?: string } {
    const formatting = this.deps.gateways.get(gatewayId)?.formatting;
    return formatting ? { formatting } : {};
  }

  /** The call ids turn `turnId` has used — its own run's and its helpers' and peers' alike. */
  callIdsOf(turnId: string): Set<string> {
    const ids = this.callIds.get(turnId) ?? new Set<string>();
    this.callIds.set(turnId, ids);
    return ids;
  }

  /** The turn is over, and so is everything it started. */
  forgetCallIds(turnId: string | undefined): void {
    if (turnId) this.callIds.delete(turnId);
  }

  /** Work a turn started — a helper, a peer — on that turn's lanes (`lanes.ts`). `owner` is the turn: its id, or its session. */
  async inLane<R>(owner: string, work: () => Promise<R>): Promise<R> {
    const pool = this.lanes.get(owner) ?? new TurnLanes(() => this.borrowSlot());
    this.lanes.set(owner, pool);
    try {
      return await pool.run(work);
    } finally {
      if (pool.idle && this.lanes.get(owner) === pool) this.lanes.delete(owner);
    }
  }

  /**
   * Fold a turn that did not finish into its conversation — `modules/turns/close.ts` — then clear its
   * journal and close its record, in one transaction.
   *
   * Every call the turn made keeps its result, a call cut off is said to be, and the assistant has the
   * last word, so the next message has everything the turn did. Without a journal — none configured,
   * or the turn died before the question was composed — what is kept is the question and the note,
   * which is what an interrupted turn always kept.
   */
  closeUnfinished<T>(
    input: {
      active: ActiveTurn;
      key: SessionKey;
      history: ChatMessage[];
      asked: ChatMessage | undefined;
      journal: TurnJournal | undefined;
      cause: InterruptCause;
      /** What a coding CLI's turn was sent and said: its journal holds its question alone. */
      said?: readonly ChatMessage[];
      /** It did something, whatever is read of it here: a coding CLI's own steps are in no journal. */
      worked?: boolean;
    },
    /** What its end is, decided once: its record is closed by it, in the same transaction, and its chat told. */
    finish: (closed: ClosedTurn) => T,
  ): T {
    const entries = input.said?.map((message) => ({ message })) ?? (input.journal ? input.journal.entries() : input.asked ? [{ message: input.asked }] : []);
    const closed = closeTurn(entries, input.cause, { complete: input.journal?.complete() ?? true, ...(input.said ? { said: true } : {}), ...(input.worked ? { worked: true } : {}) });
    const ended = this.atomically(() => {
      if (entries.length > 0) this.keepIn(input, { messages: [...input.history, ...closed.messages], turnMessages: closed.messages });
      if (input.journal) this.deps.journal?.clear(input.journal.turnId);
      return finish(closed);
    });
    log.info("closed an unfinished turn", {
      cause: input.cause.kind,
      chat_id: input.key.chatId,
      done: closed.done.length,
      cut_off: closed.cut.length,
      not_started: closed.notStarted.length,
    });
    return ended;
  }

  /**
   * What a turn that is over leaves in its conversation: `messages`, what was there as it began with its own after it.
   * Where the conversation was changed meanwhile (`ActiveTurn.base`), its own go on what is there now. Put back as it had
   * been, it was whole again after a `/new` that said it was cleared, and there again after it was deleted.
   */
  keepIn({ active, key }: { active: ActiveTurn; key: SessionKey }, said: Pick<TurnResult, "messages" | "turnMessages"> & { contextTokens?: number }): ChatMessage[] {
    const { base } = active;
    if (base === null) return [];
    const whole = base ? [...base, ...said.turnMessages] : said.messages;
    // Capped here, not in the executor: that trims what it *sends* (the context window), and this bounds what is *stored*.
    // Without it a session grew for the lifetime of its chat, and every turn trimmed a longer one again.
    const kept = capStoredTurns(whole, this.deps.config.security.maxConversationTurns);
    if (kept.length < whole.length) log.info("stored history trimmed to the conversation cap", { agent_id: key.agentId, chat_id: key.chatId, dropped: whole.length - kept.length });
    this.deps.sessions.save(key, kept, (base ? undefined : said.contextTokens) ?? estimateMessagesTokens(kept));
    return kept;
  }

  /**
   * A turn's reply landed — now, or later when a buffered copy is flushed. A reply recorded and never
   * delivered is what the next boot sends (`boot/delivery.ts`), so this is what keeps that from becoming
   * a second copy.
   */
  markDelivered(turnId: string | undefined): void {
    if (!turnId) return;
    try {
      this.deps.delivery?.markDelivered(turnId);
    } catch (err) {
      log.debug("delivery not recorded", { turn: turnId, error: String(err) });
    }
  }

  /** A turn's reply is committed and about to be sent — inside the settle, so a crash before the send leaves it owed. */
  awaitDelivery(turnId: string | undefined): void {
    if (turnId) this.deps.delivery?.awaiting(turnId);
  }

  /** One transaction when the daemon gave us one, the writes in order otherwise. */
  atomically<T>(work: () => T): T {
    return this.deps.atomically ? this.deps.atomically(work) : work();
  }

  /**
   * The agents addressable in this chat, or `null` when nothing has an opinion.
   *
   * One place, because two callers need the same answer and a second copy of this rule is a second
   * chance to get it wrong: the prompt's OTHER AGENTS section decides who an agent is *told* it can
   * tag, and `couldAnswerUnaddressed` decides whether an untagged message may be answered at all.
   * Those two disagreeing produces an agent that tags a name the router will not deliver to.
   *
   * **`null` is not an empty room.** It means this chat has no membership list, which is true of
   * every Discord and Telegram conversation — the platform decides who is in the channel and
   * `voice.ts` records that we cannot know it. Callers keep their existing behaviour on `null`.
   *
   * Filtered through the registry, so a member that has since been disabled or deleted is not
   * offered. A name in the table is a record of a decision; whether it can answer today is the
   * registry's business.
   */
  roomAgents(envelope: MessageEnvelope): string[] | null {
    const store = this.deps.rooms;
    if (!store) return null;
    const members = store.membersOf(envelope.gatewayId, envelope.chatId);
    if (members.length === 0) return null;

    const live = new Set(this.deps.registry.enabled().map((agent) => agent.config.id));
    return members.filter((agentId) => live.has(agentId));
  }

  /**
   * What the prompt's OTHER AGENTS section is told, for a turn and for `/prompt` alike — one builder, since the two
   * assembled it apart and drifted: `/prompt` named every enabled agent in a room built of three. Who can be reached here
   * (only the agents that could actually answer: a room's members where it has some), how to address each, how far a
   * chain may run, how a handover travels — a tag in a room, the bus in a DM — and what each is for, from its pack.
   *
   * A room names every agent of it, whoever pinned what: each can be tagged there. A one-to-one chat names as many as
   * the office seats, so a box with many agents does not put them all in every prompt; `total` counts every one that
   * could be asked, and the rest are found with `agent_search`. Either way the orchestrator first, then A to Z.
   */
  otherAgentsFor(agentId: string, envelope: MessageEnvelope): HarnessFacts["otherAgents"] {
    if (!this.deps.config.agents.mentionsEnabled) return undefined;
    const reachable = this.deps.registry.enabled().map((other) => other.config.id).filter((other) => other !== agentId);
    const members = this.roomAgents(envelope);
    const here = members ? new Set(members) : envelope.chatType === "dm" ? this.deps.registry.seated(this.accountsOfChat(envelope)) : undefined;
    const everyone = here ? reachable.filter((other) => here.has(other)) : reachable;
    // In a room, an agent whose own bot cannot read it is not one a tag reaches (`Gateway.sees`): live on Discord, Nouva
    // tagged Nexa in a channel Nexa's bot could not view, and nothing came of it. Said apart, so the agent can say why.
    const absent = envelope.chatType === "dm" ? [] : everyone.filter((other) => this.ownConnectionSees(other, envelope) === false);
    const names = everyone.filter((other) => !absent.includes(other));
    return {
      names,
      ...(absent.length > 0 ? { absent } : {}),
      about: describePeers(names, (id) => this.deps.registry.get(id)),
      total: reachable.length,
      mentions: this.voice.agentMentionTokens(envelope.gateway),
      maxHops: this.deps.config.agents.mentionMaxHops,
      channel: envelope.chatType === "dm" ? "bus" : "mention",
      ...(envelope.chatType !== "dm" && this.deps.config.daemon.orchestrator === agentId ? { frontDesk: true } : {}),
      ...(this.deps.config.daemon.orchestrator && everyone.includes(this.deps.config.daemon.orchestrator) ? { orchestrator: this.deps.config.daemon.orchestrator } : {}),
    };
  }

  /**
   * The dashboard accounts of the person a one-to-one chat is with, whose pins say who is named there. The person who
   * opened it, not whoever wrote last: an admin who writes in another person's chat changes nothing of what is said in
   * it, and the prompt stays the same through the conversation. None where that person has no account, and in a
   * conversation nobody opened (a mission's, an automation's own): then nobody's pins are used.
   */
  private accountsOfChat(envelope: MessageEnvelope): string[] {
    return accountsOf(this.deps.config.people, this.deps.sessions.openerOfChat(envelope.gatewayId, envelope.chatId) ?? personWhoOpened(envelope));
  }

  /** Whether an agent's own connection on this platform can read the room — undefined when it has none, or cannot tell. */
  private ownConnectionSees(agentId: string, envelope: MessageEnvelope): boolean | undefined {
    const own = this.deps.config.gateways.find((gateway) => gateway.enabled && gateway.platform === envelope.gateway && gateway.agent === agentId);
    return own ? this.deps.gateways.get(own.id)?.sees?.(envelope.chatId) : undefined;
  }

  /**
   * The agent's own work directory, created on demand.
   *
   * `data/workspace/<agent>/`. Derived, never configured — the whole point. An agent that can do nothing
   * until someone declares a directory does not work out of the box, and the first person to hit that
   * wrote a root pointing at a directory that did not exist and then watched it fail to find a file
   * sitting in plain sight.
   *
   * `[workspace] roots` still exists, and is now what it should have been from the start: opt-in access
   * to directories that **already exist** — a project repo, a shared folder — not a prerequisite for the
   * agent to function.
   *
   * Under `workspace_dir` rather than in the pack because this is mutable output, and the pack is
   * config-as-code that gets committed.
   *
   * ## Two directories, and why the default is the shared one
   *
   * `shared/` is reachable by every agent; `private/<id>/` by one. The default working directory —
   * what the prompt tells the agent a relative path resolves to — is **shared**, because handover is
   * the normal case in a multi-agent install and isolation-by-default silently broke it: with a
   * workspace per agent, `@nox benerin build ini` pointed at a path outside every root Nox had.
   *
   * For a single-agent install the two are indistinguishable in effect, so defaulting to shared costs
   * that case nothing.
   */
  workspaceFor(agentId: string): { shared: string; own: string } {
    const root = this.deps.config.daemon.workspaceDir;
    const shared = sharedWorkspace(root);
    const own = privateWorkspace(root, agentId);
    ensureDir(shared);
    // Created here rather than on first use, for the same reason the job log directory is: the prompt
    // names this path, and an agent told to put throwaway work in a directory that does not exist yet
    // spends its first command finding that out. Where each agent is its own user the helper makes both, as the
    // agent's: a scratchpad the daemon made would be one its commands could not write in.
    if (!agentCommandsHaveOwnUsers()) {
      ensureDir(own);
      ensureDir(scratchpadFor(own));
    }
    return { shared, own };
  }

  /**
   * Put a file in the conversation, and say whether it got there — for `send`.
   *
   * The target comes from `ctx` and not from an argument: a tool holding the gateway map could send
   * anywhere, to any conversation, and the whole point of this one is that it can only reach the chat
   * it was called from, or for a scheduled job's run the chat a person gave its job.
   *
   * `delivered` rather than leaving the caller to read it off `ids.length`. An empty id list means two
   * different things — "the platform refused it" and "this transport has no message ids" — and the
   * second is the normal case for the dashboard. Reading them as one reported `could not be delivered`
   * for two images that were on screen at the time, and the agent passed that on to the operator as a
   * broken gateway. Only the thing holding the gateway can tell the difference, and this is it.
   */
  async sendAttachment(ctx: ToolContext, attachment: Attachment | readonly Attachment[]): Promise<SendAttachmentResult> {
    const files = "type" in attachment ? [attachment] : [...attachment];
    // The chat of the call, and for a scheduled job's run the chat its job reports to (`fileGoesTo`).
    const to = fileGoesTo(ctx);
    const sent = await wireFiles(this.deps, to, files);
    // Not one the platform refused, or with no connection to go out on: one held for a connection that is down is kept.
    if (sent.refused !== undefined || !this.deps.gateways.get(to.gatewayId)) return sent;
    /**
     * Kept a copy, and written onto the turn that sent it (`keepSentCopy`).
     *
     * Done in this funnel rather than in a gateway because every `send` passes through here — and
     * because the local gateway has nowhere to put a file at all. Its `send` keeps only text, so
     * before this an agent that sent a report in the dashboard produced *nothing* visible: the tool
     * reported success and the chat showed neither the file nor a note about it.
     *
     * A side effect worth having: a file sent to Telegram is now readable from the dashboard too.
     */
    await this.keepOutboundCopies(ctx, to, files);
    return sent;
  }

  /** The page of the agent's own artifact a sent file was read from, as the turn's record of the file keeps it; none for any other file. */
  private pageSentFrom(agentId: string, attachment: Attachment): { page: string } | Record<string, never> {
    const artifact = attachment.readFrom ? artifactIn(this.deps.config.daemon.workspaceDir, agentId, attachment.readFrom) : null;
    return artifact ? { page: pagePath({ kind: "artifact", agentId, path: artifact }) } : {};
  }

  /**
   * Save what the agent just sent, beside what the person sent, and note it on the turn: the sender's own account of
   * what it did, where the chat's list of files (`keepSentCopy`) is what the room can see. The copies lie with the
   * files of the chat they went to (`to`), and the turn that sent them is the call's: a job's run keeps its own record.
   *
   * On the turn before the send returns, in the order sent. Left to end by themselves they landed in the order they
   * were written, and whoever read the turn at its end could find a file missing.
   */
  private async keepOutboundCopies(ctx: ToolContext, to: FilesTo, files: readonly Attachment[]): Promise<void> {
    const turns = this.deps.turns;
    if (!turns || !this.deps.attachments) return;
    const turnId = turns.runningFor(ctx.agentId, ctx.gatewayId, ctx.chatId);
    if (!turnId) return;
    const chat = { ...to, agentId: ctx.agentId, platform: this.deps.gateways.get(to.gatewayId)?.platform ?? ctx.gateway };
    const copies = await Promise.all(files.map((file) => keepSentCopy(this.deps, chat, file)));
    for (const [at, file] of files.entries()) {
      const copy = copies[at];
      turns.addAttachment(turnId, {
        name: file.filename ?? "file",
        mimeType: file.mimeType,
        kind: file.type,
        ...(file.size === undefined ? {} : { bytes: file.size }),
        direction: "out",
        ...(file.caption ? { caption: file.caption } : {}),
        ...(copy ? { path: copy.path } : {}),
        ...this.pageSentFrom(ctx.agentId, file),
      });
    }
  }

  /**
   * Directories a turn may read but never write.
   *
   * Two of them, and the second was a bug found live. A pooled skill is advertised to the agent by
   * path, and `agents/skills/` is not inside the agent's own pack — so `read` refused the exact path
   * the prompt had just named. The agent worked around it with `exec cat`, got the right answer, and
   * nothing looked broken: a sandbox that says no to the file tools and yes to a shell is the shape
   * where a limit exists on paper only.
   *
   * Read-only rather than a workspace root, deliberately. Every skill in the pool belongs to every
   * agent now, so one of them rewriting a file silently changes how the others behave. Authoring
   * goes through `skill_write`, which is approval-gated and audited; `write` on the same path is
   * neither.
   */
  readOnlyRoots(agent: LoadedAgent, sessionId: string): string[] {
    return [
      ...(this.deps.jobs ? [this.deps.jobs.logDirFor(agent.config.id)] : []),
      // The spilled tool output the excerpt points at. Without this the header says "open it with
      // `read`" and the sandbox refuses the path — a pointer the agent can see and cannot follow,
      // which is the failure mode the job-log root was added to fix. This agent's, for this
      // conversation, and nobody else's: see `ToolOutputSpill.rootFor`.
      ...(this.deps.spill?.rootsFor({ agentId: agent.config.id, sessionId }) ?? []),
      // Its work notes, and what was set aside from them: the notes name the archive's path (`notes/tail.ts`).
      ...(this.deps.notes ? [this.deps.notes.folderOf(agent.config.id)] : []),
      skillsDirFor(this.deps.config.daemon.agentsDir),
      // The skills this build ships with, for exactly the reason the line above exists: they are named
      // in the prompt by absolute path, and without this `read` refuses the path it was just handed.
      ...(this.deps.builtinSkillsDir ? [this.deps.builtinSkillsDir] : []),
      // A project's skills, for every root the pack named. Readable and never writable: one agent
      // rewriting a project skill would silently change how everyone working in that repository
      // behaves, and `skill_write` writes into the agent's own pack, which is where a skill an
      // agent authored belongs.
      //
      // This line was written once before and lost — the edit that added it sat in a block that
      // failed an assertion earlier and never wrote. The live test passed anyway because the test
      // project happened to sit *inside* the workspace, which is already a root. A skill root
      // outside one — `~/workspace/my-project`, the case this feature exists for — was advertised
      // in the prompt and then refused by `read`.
      //
      // A skill linked into `.agents/skills/` from elsewhere in the root adds where it really is: `read` checks a path
      // by where it leads, so the link named in the prompt was refused otherwise (`projectSkillReadRoots`).
      ...agent.config.skillRoots.flatMap((root) => projectSkillReadRoots(root)),
      // HOME and the install's program directories, for an agent that could `cat` them anyway — see
      // `hostReadRoots`. Not for one without a shell: for that agent they would be new reach.
      ...(agent.config.tools.enabled.includes("exec") ? hostReadRoots() : []),
    ];
  }

  /**
   * What this agent remembers that may be shown in this chat. Undefined when memory is not wired or
   * nothing is remembered — and then the prompt has no recall section rather than an empty one.
   *
   * Never throws: a memory that cannot be read this turn is a turn without recall, not a turn that
   * fails. Logged, because it would otherwise look like the agent forgetting.
   */
  async recallFor(agentId: string, envelope: MessageEnvelope): Promise<Recall | undefined> {
    const memory = this.deps.memory;
    if (!memory) return undefined;
    try {
      const recall = memory.recall({
        agentId,
        gatewayId: envelope.gatewayId,
        senderId: envelope.senderId,
        chatId: envelope.chatId,
        chatType: envelope.chatType,
      });
      return recallSaysAnything(recall) ? recall : undefined;
    } catch (err) {
      log.warn("could not read memory for this turn, answering without recall", { agent_id: agentId, error: String(err) });
      return undefined;
    }
  }

  /**
   * Who this is, from `[[people]]`.
   *
   * Both id spellings and every id a person holds — see `apps/engine/src/modules/people/match.ts`. The
   * matching moved out of here because it stopped being a string comparison: on Discord, which of our
   * connections a message arrives on depends on which bot the person tagged, so a connection-qualified id
   * alone recognised somebody talking to Nero and left the same person a stranger the moment they tagged Nox.
   *
   * The platform's display name is never consulted, because it is a string the sender chooses:
   * `sender_access` already records it as "display only, and *untrusted*", and matching on it here would
   * undo that in the one place it would matter.
   */
  personFor(envelope: MessageEnvelope): { name: string; notes?: string } | undefined {
    return findPerson(this.deps.config.people, envelope);
  }

  /**
   * Today's spend against the cap.
   *
   * One place for chat and job turns alike, so both are held to the same number. The dashboard reads
   * the same `usage.since` it is computed from.
   */
  checkSpend(): BudgetVerdict {
    const verdict = todaysVerdict(this.deps.usage, this.deps.config);
    // Every caller that spends asks here, so the day's steps toward the cap are said from one place.
    this.deps.spendAlerts?.check(verdict);
    return verdict;
  }

  /**
   * How much this (agent, person) pair gets asked, resolved fresh on every call.
   *
   * Fresh because an operator can change it from the dashboard while a turn is running, and a captured
   * value would answer for the moment the turn started. The three layers and the order between them
   * are in `@nouride/policy`'s `approvals.ts`; this only reads them.
   *
   * `person` is who is talking to this agent, and a turn nobody is talking to has none: a peer turn another agent
   * asked for resolves on its own posture and the daemon's. A person's "stop asking me" was said to the agent
   * they talk to; read for a peer, it let that agent's model hand work to one with tools the person never let run
   * unasked — and have it run unasked.
   */
  approvalLevel(agent: LoadedAgent, person?: { gatewayId: string; senderId: string }): ApprovalLevel {
    return this.approvalResolution(agent, person).level;
  }

  private approvalResolution(agent: LoadedAgent, person?: { gatewayId: string; senderId: string }): ApprovalResolution {
    const personal = person ? this.deps.autoApprove?.levelFor(person.gatewayId, person.senderId) : undefined;
    return resolveApprovalLevel({
      ...(agent.config.approvals ? { agent: agent.config.approvals } : {}),
      ...(personal ? { person: personal } : {}),
      daemon: this.deps.config.security.approvals,
    });
  }

  /** One more question put to `person` from `agent`, and the daemon's hint to carry with it, if this is the one. */
  carefulHint(agent: LoadedAgent, person: { gatewayId: string; senderId: string }): string | null {
    return this.carefulHints.next(`${person.gatewayId}\u0000${person.senderId}`, this.approvalResolution(agent, person));
  }

  /**
   * How many helpers and asks `agent` may have in the background, read as it is needed, and who set it: a change from
   * the dashboard applies to the next one started.
   */
  backgroundLimit(agent: LoadedAgent): InForce {
    return backgroundInForce(this.deps.config.delegate, this.deps.machine, agent.config.maxBackgroundHelpers);
  }

  /** What runs now against what may, as a turn's message says it while anything does (`turnReminders`). */
  loadNow(agent: LoadedAgent): LoadNow {
    return {
      background: { running: this.deps.jobs?.backgroundTurns(agent.config.id).length ?? 0, limit: this.backgroundLimit(agent).limit },
      ...(this.deps.missionCommands ? { missions: this.deps.missionCommands.load() } : {}),
    };
  }

  /**
   * This agent's helpers and asks working in the background for this conversation, oldest first — `turnReminders` says
   * them. An ask's goal is its job line, `ask <agent>: <task>`.
   */
  helpersRunning(agentId: string, at: Pick<MessageEnvelope, "gatewayId" | "chatId">): { id: string; goal: string; startedAt: number }[] {
    return (this.deps.jobs?.backgroundTurns(agentId) ?? [])
      .filter((job) => job.gatewayId === at.gatewayId && job.chatId === at.chatId)
      .map((job) => ({ id: job.id, goal: job.brief ? goalLine(job.brief) : job.command, startedAt: job.startedAt }));
  }

  /**
   * Live state the per-call gate needs.
   *
   * A method rather than a stored object: both callers resolve a toolset per turn, and the answer
   * to "can a human be reached" must be read then, not when the pipeline was built.
   */
  toolsetDeps() {
    return {
      ...(this.deps.mcp ? { mcpTools: this.deps.mcp.toolsFor.bind(this.deps.mcp) } : {}),
      ...(this.deps.personaTool ? { personaTool: this.deps.personaTool } : {}),
      ...(this.deps.skillRootTool ? { skillRootTool: this.deps.skillRootTool } : {}),
      ...(this.deps.folderTool ? { folderTool: this.deps.folderTool } : {}),
      ...(this.deps.folderAsks ? { folderAsks: this.deps.folderAsks } : {}),
      ...(this.deps.agentCopyTool ? { agentCopyTool: this.deps.agentCopyTool } : {}),
      ...(this.deps.audit ? { audit: this.deps.audit } : {}),
      ...(this.deps.jobs
        ? {
            startJob: startJobFor(this.deps.jobs),
          }
        : {}),
      ...(this.deps.commandLeft ? { leftBy: this.deps.commandLeft } : {}),
      ...(this.deps.grants ? { liveGrants: (agentId: string) => this.deps.grants!.liveKeys(agentId) } : {}),
      ...(this.deps.toolGrants
        ? { liveToolGrants: (agentId: string) => this.deps.toolGrants!.liveKeys(agentId) }
        : {}),
      ...(this.deps.approvals.canAsk ? { canAsk: () => this.deps.approvals.canAsk!() } : {}),
      /**
       * Who this agent could hand work to, read per turn.
       *
       * Never captured: `agent_create` and a pack reload both change the answer inside a running
       * daemon, and this is what decides whether `ask_agent` is offered at all.
       *
       * Empty when `mentions_enabled` is off, so that one switch governs both transports. The setting
       * means "agents do not address each other on this daemon", and leaving the bus running under a
       * different name would make it mean "…except in DMs", which is not what an operator who turned
       * it off asked for.
       */
      peerAgents: (agentId: string) =>
        this.deps.config.agents.mentionsEnabled
          ? this.deps.registry
              .enabled()
              .map((agent) => agent.config.id)
              .filter((id) => id !== agentId)
          : [],
      ...(this.deps.childEnv ? { childEnv: this.deps.childEnv } : {}),
      // The credentials sent in chat — read per call.
      ...(this.deps.heldSecrets ? { heldSecrets: this.deps.heldSecrets } : {}),
      ...(this.deps.ownSecrets ? { ownSecrets: this.deps.ownSecrets } : {}),
      // Read per turn, so a limit set from the dashboard is the next turn's. None where this process runs no jobs.
      ...(this.deps.jobs
        ? { backgroundHelpers: (agentId: string) => backgroundInForce(this.deps.config.delegate, this.deps.machine, this.deps.registry.get(agentId)?.config.maxBackgroundHelpers).limit }
        : {}),
      // The machine and the missions it runs at once, as the prompt says them: read at boot and from the config, so
      // the cached part of the prompt holds from turn to turn.
      machine: (agentId: string) => machineFacts(this.deps.machine, this.deps.config.missions, this.deps.registry, agentId),
    };
  }

}
