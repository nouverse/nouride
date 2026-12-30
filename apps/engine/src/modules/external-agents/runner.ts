/**
 * An external agent's turn (0.8.1): the conversation's message prompted to its coding CLI over ACP, and the answer
 * returned as a `TurnResult`, so the turn record, the reply, a mission's count and every place that reads them stay as
 * they are for a model's turn.
 *
 * What a CLI keeps, Nouride does not repeat: its context, its compaction, its system prompt. What Nouride keeps, the
 * CLI does not see: the transcript is written as a user message and the CLI's answer, the history as the CLI never
 * needs it. A person's message that arrives while the CLI works is its next prompt in the same turn, as a steer is to
 * a model. `/stop` and a shutdown are a `session/cancel`.
 */

import { modesOf, sandboxSaid, type CliRow, type CliUse, type McpServer, type PlanEntry, type PromptAnswer, type PromptUsage, type RequestPermissionParams, type StopReason as AcpStopReason } from "@nouride/acp";
import { contained, createLogger, effortOnCli, NourideError, type ChatMessage, type ExternalPermissions, type LoadedAgent, type StopReason } from "@nouride/shared";
import type { ExecutorDeps, TurnRequest, TurnResult } from "@/modules/llm/executor/types.ts";
import { clockNote, withReminders } from "@/modules/llm/executor/reminders.ts";
import { DECLINED, OUT_OF_ROUNDS } from "@/modules/llm/executor/settle.ts";
import type { PlanStep } from "@/modules/notes/store.ts";
import { AccountMoves, asNote, type Attempt } from "./account-moves.ts";
import { credentialsSaid } from "./credentials.ts";
import { KeptMasked } from "./kept-masked.ts";
import type { KeyWatch } from "./key-watch.ts";
import { instructionPath, writeInstruction } from "./instruction.ts";
import { instructionsSince, linesChangedNote } from "./instructed.ts";
import { restartCutNote, StepsAtWork, type RestartCuts } from "./restart-cuts.ts";
import { askPermission, lentToolOf } from "./permission.ts";
import { failedInPrompt, promptFailed, signedOut, unavailableReason, type CliConnection } from "./connection.ts";
import { levelOf, modelsToKeep, offeredEfforts, pickedNote, type OfferedModels } from "./models.ts";
import { settleSession, type KeptOwnModels } from "./session-model.ts";
import { folderReady } from "./launch.ts";
import { newSessionOpens } from "./earlier-talk.ts";
import { lookForHeld } from "./held.ts";
import type { PromptLeft } from "./left-running.ts";
import { TELL_WHAT_CAME, type MovedSessions } from "./moved-sessions.ts";
import { TurnSoFar } from "./turn-so-far.ts";
import { UpdateReader } from "./updates.ts";
import { situationOf, untold, type Situation } from "./situation.ts";
import { ownKey, type OwnChat, type OwnWords } from "./own-words.ts";
import type { CliProcess } from "./processes.ts";
import { isMissionChat, MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { RESTARTING } from "@/modules/pipeline/active-turns.ts";
import { CLI_ENDED } from "@/modules/pipeline/brain.ts";
import { ownFolderOf } from "@/modules/missions/worktree.ts";
import { homeOf } from "@/modules/tools/credential-files.ts";
import { othersBeside, sharedUserFolders } from "@/modules/tools/shared-user.ts";
import { missionDeleteScope } from "./inside-delete.ts";
import { promptOf, promptTakes } from "./prompt.ts";
import { ACCOUNTS_SPENT, OWN_MODEL, type AccountRotation } from "./rotation.ts";
import type { AccountUse } from "./use.ts";
import { cliUsage, type CliContexts, type CliSpending } from "./usage.ts";
import { midPromptInto, untilSaid, type MidPrompt } from "./steering.ts";

/** A conversation's CLI session, kept and found by this: the chat it is in. */
export const cliSessionKey = (gatewayId: string, chatId: string) => `${gatewayId}|${chatId}`;

/**
 * The session another agent's asks of this one in a chat go on in: one of their own, beside the agent's own there. A CLI
 * lists its MCP tools when a session opens, so an ask that went on in the chat's session, opened by a turn of the
 * agent's own, had that turn's tools: no `tell_asker`. Asked to send a later word, an agent on Codex said the tool was
 * not there, and stopped.
 */
export const askedSessionKey = (gatewayId: string, chatId: string) => `${cliSessionKey(gatewayId, chatId)}|asked`;

/** The CLI a turn prompts on, held for it until released, and the variables its shell does not have yet. */
export interface TurnCli {
  cli: CliConnection;
  /** The account that CLI is on: what a refusal of its is the limit of. None where its host moves no agent. */
  account?: string;
  notYet: string[];
  release: () => void;
}

/** What a wait for a CLI is told of the turn that waits: when it is over, and which conversation it is of. */
export type TurnThatWaits = Partial<Pick<TurnRequest, "signal" | "pause" | "gatewayId" | "chatId">>;

/** What the runner needs of the service that holds the agents' CLIs. */
export interface RunnerHost {
  /** The agent's CLI; with the turn's model, on the account that is not at a limit for it (`rotation.ts`). */
  connection(agent: LoadedAgent, model?: string): Promise<CliConnection>;
  /**
   * The CLI a turn prompts on (`ExternalAgents.forTurn`, 0.8.15). `waits` is told why where the turn waits for its
   * agent's other work to end first; without it, the turn is refused instead. Null: the turn was over before it had one.
   */
  forTurn?(agent: LoadedAgent, turn?: TurnThatWaits, model?: string, waits?: (account: string, words: string) => Promise<void>): Promise<TurnCli | null>;
  /** The agent's CLI as this install knows it, and the accounts at a limit: a refused message may move the agent (`rotation.ts`). */
  row?(id: string): CliRow | undefined;
  rotation?: Pick<AccountRotation, "refused" | "refusedAt" | "marked" | "early" | "used" | "freeAt" | "limited">;
  /** An account's use, asked of its maker now, for a message just refused on it. */
  useNow?(row: CliRow, account: string): Promise<CliUse | null>;
  /** The same as last read, asking nothing: what says whether a turn's end is worth a read (`spentAsAnswer`). */
  useKnownOf?(row: CliRow, account: string): CliUse | null;
  /** The use of the account a CLI is on as it last said it; null where it said none (`use.ts`). */
  accountUse?(cli: CliConnection): AccountUse | null;
  /** After a turn: what the CLI changed of its account's sign-in (a refreshed token) kept as the account's (`account-sign-in.ts`). */
  keepSignIn?(agentId: string): Promise<void>;
  /** Whether the agent's account has had its sign-in renewed by another agent's CLI since this one's started. */
  signInRenewed?(agentId: string): boolean;
  /**
   * The session a conversation kept from before, for a CLI that reopens sessions; and keeping a new one, with the
   * fingerprint of the instructions it opened on (`writeInstruction`) — null where they could not be written.
   */
  keptSession(agentId: string, key: string): string | undefined;
  keepSession(agentId: string, key: string, sessionId: string, instructions: string | null): void;
  /** The fingerprint of the instructions the conversation's session opened on; none where it is not known (0.8.8). */
  instructedWith(agentId: string, key: string): string | undefined;
  /** A conversation's session let go, open or kept, so its next one is new: by its key (`cliSessionKey`, or a helper's own). */
  forgetKey(agentId: string, key: string): void;
  /** Told whether the conversation is let go while this turn is on it (`key-watch.ts`). */
  watchKey?(agentId: string, key: string): KeyWatch;
  /** The agent's steps in a conversation that wrote a file, as its turn records name them, newest first (`earlier-talk.ts`). */
  wrote?(agentId: string, gatewayId: string, chatId: string): string[];
  /** The sessions a restart stopped at work: marked as it stops one, told at that session's next prompt (`restart-cuts.ts`). */
  readonly cuts?: Pick<RestartCuts, "mark" | "of" | "told">;
  /** Told the processes the CLI started for a session opened here, where the conversation's work is followed. */
  born?(agentId: string, gatewayId: string, chatId: string): ((pids: number[] | null) => void) | undefined;
  /** Whether a conversation's session still owes its chat words it said by itself, or a command it left running. */
  owes(agentId: string, key: string): boolean;
  /** The sessions a conversation left in the process its agent moved out of (`moved-sessions.ts`). */
  readonly moved?: Pick<MovedSessions, "into" | "opening" | "spoke">;
  /** The models the CLI offers, as a session that opened said them — the Brain tab suggests them — and the one it opened on. */
  models?: Pick<OfferedModels, "keep" | "of" | "runsOn">;
  /** The efforts the CLI offers for the model its last session is on, for the Brain tab to show beside the model. */
  efforts?: Pick<OfferedModels, "keep">;
  /** The model a conversation's turn named that its session could not be set to (`KeptOwnModels`). */
  readonly keptOwn?: Pick<KeptOwnModels, "set" | "of">;
  /** How long a CLI asked to stop has before it is stopped. Absent: `STOP_GRACE_MS`. */
  readonly stopGraceMs?: number;
  /** How long a message for a running prompt waits for an open tool call. Absent: `STEER_HOLD_MS`. */
  readonly steerHoldMs?: number;
  /** How long after a CLI's own turn ended, with only its helpers at work, a chat's turn ends. Absent: `held.ts`'s. */
  readonly heldQuietMs?: number;
  /** The agent's status from now on: why it cannot answer, or null when it can. `signedOut`: its CLI said it is, in a turn. */
  setUnavailable(agentId: string, reason: string | null, signedOut?: boolean): void;
  /** Why its CLI refused the last message it took, or null once one is answered: said where its account is shown. */
  setRefused?(agentId: string, reason: string | null): void;
  /** The CLI's plan, as the conversation's plan beside the chat — a mission's checklist. */
  keepPlan?(key: { agentId: string; gatewayId: string; chatId: string }, steps: PlanStep[]): Promise<void>;
  /** Lend the CLI Nouride's tools for this turn, over MCP; returns the turn's end. */
  lend?(agentId: string, key: string, req: TurnRequest, deps: ExecutorDeps): () => void;
  /** What the conversation's lent calls made that a page follows, handed over once (`LentTools.takeMade`). */
  made?(agentId: string, key: string): { page?: string; liveEdit?: string } | null;
  /** Whether this tool of Nouride's is lent to the conversation's turn now. */
  lends?(agentId: string, key: string, tool: string): boolean;
  /** The lent calls' own, told what the CLI read of the web with a tool of its own: outside content to them (`LentTools.readOutside`). */
  readonly lent?: { readOutside(agentId: string, key: string, what: string): void };
  /** Nouride's MCP server as this conversation's session is given it, or none. */
  mcpServers?(agentId: string, key: string, connection: CliConnection): McpServer[];
  /** This host refuses the CLI's own sandbox, as the scan read it (`ScannedCli.sandboxRefused`). */
  ownSandboxRefused?(row: CliRow): Promise<boolean>;
  /** The agent's skills copied where its CLI reads them; returns those it could not read. */
  syncSkills(agent: LoadedAgent, row: CliRow, own?: (names: string[]) => void): Promise<string[]>;
  /** Whether those skills reach its CLI at all (`CliSkills.reach`): it is told what they are for where they do. */
  skillsReach?(agent: LoadedAgent): { reach: boolean };
  /**
   * The preset the CLI runs in: the pack's, or `folder` where it says none — and never `folder` where agents are not
   * their own users. The orchestrator's too; what its CLI does ask is an admin's to answer (`asksAdmin`).
   */
  preset(chosen?: ExternalPermissions): ExternalPermissions;
  asksAdmin?(agentId: string): boolean;
  /** What each CLI session was last told of who is here (`situation.ts`), by its id. Kept in memory: told again after a restart. */
  readonly told?: Map<string, Situation>;
  /** What each CLI session said between turns, by itself (`own-words.ts`). */
  readonly ownWords?: Pick<OwnWords, "answers" | "take" | "follow" | "forget">;
  /** How many commands the CLI's process runs now; and that a session's prompt ended, for what it left running (0.8.6). */
  commandsOf?(cli: CliConnection): number;
  leftRunning?(agentId: string, key: string, left: PromptLeft & { cli: CliConnection }): void;
  /** When a session's prompt runs, and in which conversation: whose a command begun then is (`left-running.ts`). */
  promptRuns?(cli: CliConnection, key: string, at: number, ended: boolean, place?: Pick<OwnChat, "gatewayId" | "chatId">): void;
  /** What each conversation's CLI session last said of its context, for `/status` (0.8.8). */
  readonly contexts?: Pick<CliContexts, "keep" | "of">;
  /** Every credential the agent's CLI could have met: what it says is masked of them before it is kept (`kept-masked.ts`). */
  known?(agentId: string): Record<string, string>;
  /** What each conversation's running turn has spent so far, estimated, for a mission's limit (0.8.8). */
  readonly spending?: Pick<CliSpending, "set" | "clear">;
  /** A conversation's running turn has spent more, by its estimate: a mission's limits are read as it does (0.8.8). */
  spent?(agentId: string, gatewayId: string, chatId: string): void;
}

/** How long a CLI asked to stop may take: Claude Code and Codex end a cancelled prompt in seconds. */
const STOP_GRACE_MS = 30_000;

const log = createLogger("external-agents");

/** The chat a turn's session answers, where it is the agent's own: none for another agent's ask or a mission. */
const ownChatOf = (agentId: string, req: TurnRequest): OwnChat | null => (req.asked || isMissionChat(req) ? null : { agentId, gatewayId: req.gatewayId, chatId: req.chatId });

/** The whole turn's work and nothing a compaction could shorten: the CLI keeps its own context. */
const NO_COMPACTION = { threshold: Number.MAX_SAFE_INTEGER, limit: Number.MAX_SAFE_INTEGER, totalLimit: Number.MAX_SAFE_INTEGER, source: "external agent", summaryModel: "", summarizerWindow: 0 };

export class ExternalTurnRunner {
  private readonly deps: ExecutorDeps;
  /** What the CLI says, masked of the credentials it could have met before any of it is kept. */
  private readonly kept: KeptMasked;
  /** The reply's pieces as the turn's deps take them, for what the mask held back to a prompt's end. */
  private readonly sayRaw: ExecutorDeps["onText"];
  /**
   * What the session this turn works in is owed of what happened to it (`open`): Nouride's own lines changed under it,
   * a restart stopped it at work. What its first prompt opens with, and what is done once the CLI answered that prompt.
   */
  private owed: { text: string; answered: () => void } | null = null;
  /** The agent's own steps at work: what a restart that stops the turn cuts off (`run`). */
  private readonly atWork = new StepsAtWork();
  /** Whether the conversation was let go since the turn began (`/new`): its session is then this turn's alone. */
  private watch: KeyWatch | undefined;
  /** How the turn's last prompt ended, as its CLI said, and the steps that ended with it. */
  private ended: { how: AcpStopReason; cut: string[] } = { how: "end_turn", cut: [] };

  constructor(
    private readonly agent: LoadedAgent,
    deps: ExecutorDeps,
    private readonly host: RunnerHost,
  ) {
    const kept = new KeptMasked(() => host.known?.(agent.config.id) ?? {});
    const said: NonNullable<ExecutorDeps["onActivity"]> = (kind, text, detail) => {
      const callId = typeof detail?.callId === "string" ? detail.callId : undefined;
      if (kind === "tool" && callId) this.atWork.began(callId, kept.whole(text));
      if (kind === "tool_done" && callId) this.atWork.ended(callId, detail?.error === true);
      const about = kind === "tool" && typeof detail?.about === "string" ? kept.whole(detail.about) : undefined;
      return deps.onActivity?.(kind, kept.whole(text), about !== undefined ? { ...detail, about } : detail);
    };
    const { onText, onPreamble } = deps;
    this.kept = kept;
    this.sayRaw = onText;
    this.deps = {
      ...deps,
      onActivity: said,
      // A piece that ends inside a value is held until the next one, or the prompt's end (`take`).
      ...(onText ? { onText: (delta: string) => ((delta = kept.delta(delta)), delta ? onText(delta) : undefined) } : {}),
      ...(onPreamble ? { onPreamble: (words: string, from?: { own?: boolean }) => onPreamble(kept.whole(words), from) } : {}),
    };
  }

  /**
   * The turn; and where its message is refused for a limit of the account and the agent has another, the turn again on
   * that one (`account-moves.ts`), in its session as it stands.
   */
  async run(req: TurnRequest): Promise<TurnResult> {
    // A restart stops it at work: written down as the stop comes, before the CLI is asked to end its prompt and closes
    // its steps in its own words, and its session is told at its next prompt (`restart-cuts.ts`). Not a helper's
    // session, which ends with its turn.
    const cutOff = contained(log, "could not write down what a restart cut off", (at: Event | "prompt") => {
      if (req.cliSession || (at !== "prompt" && req.signal?.reason !== RESTARTING)) return;
      const steps = at === "prompt" ? this.ended.cut : this.atWork.open();
      this.host.cuts?.mark(this.agent.config.id, keyOf(req), steps);
      log.info("a restart stopped a session at work: its next prompt says so", { agent_id: this.agent.config.id, steps: steps.length });
    });
    req.signal?.addEventListener("abort", cutOff, { once: true });
    this.watch = this.host.watchKey?.(this.agent.config.id, keyOf(req));
    try {
      const result = await this.onAccounts(req);
      // A stop that reaches the CLI with the daemon (one sent to every process of the service) ends its prompt before
      // the turn's own stop comes: the same cut, read from how the prompt ended.
      if (req.restarting?.() && !req.signal?.aborted && this.ended.how === "cancelled") cutOff("prompt");
      return result;
    } finally {
      req.signal?.removeEventListener("abort", cutOff);
      this.watch?.done();
      // A helper's conversation ends with its turn, on whichever account that ended: kept, each would be a session nobody
      // comes back to.
      if (req.cliSession) this.host.forgetKey(this.agent.config.id, keyOf(req));
      // A refreshed token is the account's newest whatever came of the turn; failing to keep it fails nothing here.
      await this.host.keepSignIn?.(this.agent.config.id).catch((err: unknown) => log.warn("could not keep what an agent's CLI changed of its account's sign-in", { agent_id: this.agent.config.id, error: String(err) }));
    }
  }

  /** The turn on its agent's accounts; one woken for what its CLI said by itself, first where that was said. */
  private async onAccounts(req: TurnRequest): Promise<TurnResult> {
    const model = this.modelOf(req);
    const so = new TurnSoFar(req.userMessage);
    const moves = new AccountMoves(this.agent, this.host, model, so, {
      note: (words) => {
        this.deps.onActivity?.("note", words);
        this.deps.onText?.(asNote(words));
      },
      post: async (words) => (await this.deps.onPreamble?.(asNote(words).trim(), { own: true })) === true,
    });
    let instead: string | undefined;
    let spoke: CliProcess | undefined;
    if (req.ownWords && this.host.moved) {
      const spent = (at: CliProcess) => (this.agent.config.external?.accounts?.length ?? 1) > 1 && this.host.rotation?.limited(at.cli.row.id, at.account, model) != null;
      const where = await this.host.moved.spoke(this.agent.config.id, keyOf(req), spent, req.signal);
      // Read by a prompt meanwhile, or its CLI gone with it: there is nothing to say.
      if (where === null) return this.result(req, so, "stop", false);
      if (where === "told") instead = TELL_WHAT_CAME;
      else spoke = where;
    }
    const attempt = (ran: Attempt) => {
      const within = spoke;
      spoke = undefined;
      return this.attempt(req, so, ran, moves, within);
    };
    return await moves.run(req, attempt, instead);
  }

  /** Whether a CLI's question is about a tool of Nouride's own that this turn is lent: Nouride's gate decides that call. */
  private asksOfLent(request: RequestPermissionParams, agentId: string, key: string): boolean {
    const own = lentToolOf(request.toolCall);
    return own !== null && this.host.lends?.(agentId, key, own) === true;
  }

  /** The model a turn runs on, by the word its CLI takes: this chat's, else the pack's, else the CLI's own. */
  private modelOf(req: TurnRequest): string {
    return req.model ?? this.agent.config.external?.model ?? OWN_MODEL;
  }

  /** `within`: the process whose CLI went on by itself, for the turn that follows it there; else the agent's own now. */
  private async attempt(req: TurnRequest, so: TurnSoFar, ran: Attempt, moves: AccountMoves, within?: CliProcess): Promise<TurnResult> {
    const external = this.agent.config.external;
    if (!external) throw new NourideError("external_agent", `${this.agent.config.id} is not an external agent`);
    const agentId = this.agent.config.id;
    const key = keyOf(req);

    const on = await this.cliFor(req, moves, within).catch((err: unknown) => {
      throw this.unavailable(err, undefined);
    });
    if (!on) return this.result(req, so, "stop", req.pause?.() === true);
    // `notYet`: secrets kept since the CLI started that its shell does not have this turn, named in the first prompt.
    // `release`: held from here to the turn's end, a CLI still opening this turn's session is stopped by no idle sweep, and
    // for no other account.
    const { cli, notYet, release } = on;
    ran.cli = cli;
    moves.goesOn((ran.account = on.account));

    let sessionId: string | undefined;
    let deaf: ReturnType<typeof setTimeout> | undefined;
    // Listened for before its session opens: a stop while it did was lost, and the prompt then ran in full (0.8.1). One
    // that came before finds nothing sent. A CLI that does not stop when asked is stopped: its prompt held the chat — a
    // mission's slot — for good.
    const cancel = contained(log, "could not stop an external agent's turn", () => {
      try {
        if (sessionId) cli.cancel(sessionId);
      } catch {
        // A CLI already gone has nothing to cancel; the prompt has failed or will.
      }
      deaf = setTimeout(contained(log, "could not stop a CLI that did not stop when asked", () => cli.close("it did not stop when asked")), this.host.stopGraceMs ?? STOP_GRACE_MS);
    });
    req.signal?.addEventListener("abort", cancel, { once: true });

    /** Its CLI was sent nothing in this session yet: its first prompt opens with who is here, and the turn's notes. */
    let first = true;
    /** How its last prompt ended (`endedAs`). */
    let last: AcpStopReason = "end_turn";
    let reader: UpdateReader | undefined;
    /** What the prompt read said, into the turn: at its end, or where the CLI was closed under it. */
    const take = (read: UpdateReader) => {
      read.end();
      const held = this.kept.rest();
      if (held) this.sayRaw?.(held);
      // Masked as the pieces were (`kept-masked.ts`): this is what the conversation keeps.
      so.reads(read, (words) => this.kept.whole(words));
    };
    /**
     * The chat's lines in the order the CLI said them: an opening line is posted before the step after it reaches the
     * bubble, as a model's turn awaits it (`ExecutorDeps.onPreamble`) — otherwise the bubble lands above the words.
     */
    let order: Promise<unknown> = Promise.resolve();
    const inOrder = <T>(fn: () => T | Promise<T>): Promise<T> => {
      const next = order.then(fn);
      order = next.catch(() => undefined);
      return next;
    };
    const permit = this.permits(req, cli, so, key, inOrder);
    // Before the session opens: a CLI lists its MCP tools when it does, from this turn's toolset. A turn that follows
    // the CLI going on by itself lends them too: what it calls of Nouride's then is this turn's.
    const endLending = this.host.lend?.(agentId, key, req, this.deps);
    // A turn the daemon started for what the CLI said by itself reads it in the session it was said in. One gone since —
    // the CLI stopped, the conversation ended — has nothing to read, and the turn says nothing. Not once a message that
    // came meanwhile was refused: that one is what goes on to the next account. Nor where it is told what was said (`instead`).
    const follow = req.ownWords === true && ran.sends === req.userMessage;
    // The session this turn works in, held from when it has one to its end (0.8.8): a `/new` that lands between its
    // prompts lets the conversation go, and the session is closed once the turn is done with it rather than under it.
    let letSession: (() => void) | undefined;
    const hold = (id: string) => void (letSession ??= cli.use(id));
    try {
      if (follow) {
        sessionId = cli.sessionOf(key);
        if (sessionId) hold(sessionId);
      } else sessionId = await this.open(cli, req, key, hold);
      ran.session = sessionId;
      let message: ChatMessage | null = ran.sends;
      const situation = await this.situation(cli, req, sessionId);
      /** Its context fell by half or more: the CLI compacted it, and what its session was told went with it. */
      let compacted = false;
      // Nothing is sent once it is stopped: what ends such a prompt is its CLI closed, under every conversation at work there.
      for (let alone = follow; message && sessionId && !req.signal?.aborted; alone = false) {
        /** This prompt's held messages (`steering.ts`), told the moment its last tool call ends. */
        let held: MidPrompt | null = null;
        const read = new UpdateReader({
          idle: () => held?.wake(),
          text: (delta) => this.deps.onText?.(delta),
          activity: (kind, said, detail) => void inOrder(() => this.deps.onActivity?.(kind, said, detail)).catch(() => undefined),
          preamble: (words) => (this.deps.onPreamble ? inOrder(async () => (await this.deps.onPreamble!(words, { own: true })) === true).catch(() => false) : Promise.resolve(false)),
          plan: (entries) => void this.host.keepPlan?.({ agentId, gatewayId: req.gatewayId, chatId: req.chatId }, entries.map((entry) => planStep({ ...entry, content: this.kept.whole(entry.content) }))).catch(() => {}),
          context: (used, size) => {
            compacted = this.contextSaid(key, sessionId!, used, size) || compacted;
            this.host.spending?.set(agentId, key, so.spent + read.spent);
            this.host.spent?.(agentId, req.gatewayId, req.chatId);
          },
        }, undefined, { ...(cli.row.helper ? { helper: cli.row.helper } : {}), ...(cli.row.ended ? { ended: cli.row.ended } : {}), ...(cli.row.notice ? { notice: cli.row.notice } : {}), fetches: cli.row.fetches ?? [], made: () => this.host.made?.(agentId, key) ?? null, outside: (what) => this.host.lent?.readOutside(agentId, key, what), worksAt: (path) => this.deps.projects?.stepped(req, path) ?? null, madeSince: (since) => this.deps.projects?.madeSince(req, since) ?? null, masked: () => this.kept.printed() });
        reader = read;
        let reason: AcpStopReason = "end_turn";
        const over = new AbortController();
        if (alone) {
          const end = cli.follow(sessionId, permit(read, over.signal));
          const ended = this.atPrompt(cli, req, sessionId);
          try {
            await this.host.ownWords?.follow(ownKey(agentId, sessionId), read, { ...(req.signal ? { signal: req.signal } : {}), gone: () => cli.closed !== null });
          } finally {
            ended();
            end();
            if (cli.closed) over.abort();
          }
        } else {
          // What the CLI said by itself that no turn read yet comes first, in the order it was said, as its own message.
          const kept = this.host.ownWords?.take(ownKey(agentId, sessionId)) ?? [];
          for (const update of kept) read.read(update);
          if (kept.length > 0) await read.apart(cli.refused.get(sessionId)?.said);
          // What it says by itself from now on wakes this chat — where the chat is the agent's own.
          const chat = ownChatOf(agentId, req);
          this.host.ownWords?.answers(ownKey(agentId, sessionId), chat);
          const opening = first && notYet.length > 0 ? { ...req, reminders: [...(req.reminders ?? []), notYetNote(notYet)] } : req;
          const clock = first ? clockNote(this.deps.now?.() ?? new Date(), this.deps.timezone) : undefined;
          // A session that began new in a conversation with turns is told the newest of them first (`earlier-talk.ts`).
          const earlier = newSessionOpens(cli, sessionId, req.history, lent(req, "memory"), () => ({ folder: req.workdir ?? req.privateDir ?? cli.launch.cwd, wrote: this.host.wrote?.(agentId, req.gatewayId, req.chatId) ?? [] }));
          const owed = first ? this.owed : null;
          const blocks = await promptOf(message, first ? opening : undefined, (earlier?.text ?? "") + (owed?.text ?? "") + (first ? untold(situation, this.host.told?.get(sessionId)) + ((await this.deps.projects?.opening(req, sessionId)) ?? "") : ""), promptTakes(cli.info), this.deps.maxImageBytes, clock);
          // Stopped as it was put together: not sent either, and a project's note read for it was not told.
          if (req.signal?.aborted) {
            this.deps.projects?.forget(req.sessionId);
            take(read);
            break;
          }
          // The time and the turn's notes, read by the CLI in this prompt, are kept with the message as a model's are
          // (`reminders.ts`, "Kept as sent"). Kept without them, the conversation never held a note the turn had read,
          // and each note said "where the conversation does not hold it yet" was said again on every message.
          if (clock && so.messages[0] === req.userMessage) so.messages[0] = withReminders(req.userMessage, [clock, ...(req.reminders ?? [])]);
          // A message for the turn while the prompt runs goes into it (0.8.10, `steering.ts`) — where the CLI takes one.
          const mid = req.steer && req.steerListen && cli.steers ? midPromptInto({ req, cli, sessionId, read, ran, so, agentId, maxImageBytes: this.deps.maxImageBytes, holdMs: this.host.steerHoldMs }) : null;
          held = mid;
          const unlisten = mid ? req.steerListen!(() => mid.poke()) : undefined;
          // One that came while the session opened goes in now, not after the prompt.
          mid?.poke();
          // In the agent's own chat the turn ends where the agent's own work did, its CLI's helpers going on (`held.ts`).
          // Looked for only where the CLI's connector says when its own turn ends: no other is ever let go of.
          const lookout = chat && cli.row.ended ? lookForHeld(read, this.host.heldQuietMs) : null;
          let answered: (PromptAnswer & { held?: true }) | undefined;
          const ended = this.atPrompt(cli, req, sessionId);
          try {
            answered = await cli.prompt(sessionId, blocks, (update) => read.read(update), permit(read, over.signal), lookout?.ended, this.answeredLate(cli, sessionId, req, key, over));
            earlier?.answered(agentId, (line) => void inOrder(() => this.deps.onActivity?.("note", line)));
            owed?.answered();
          } finally {
            // Not one let go of for its CLI's helpers: what they ask is still the turn's to answer.
            if (!answered?.held) over.abort();
            ended();
            lookout?.stop();
            unlisten?.();
            ran.left = (await mid?.end()) ?? null;
            ran.worked = read.worked;
          }
          if (answered.held) log.info("a turn ended where its agent's own work did: helpers its CLI started work on", { agent_id: agentId, cli: cli.row.id });
          reason = (this.ended = { how: answered.stopReason, cut: this.atWork.cutWithItsCli() }).how;
          // What the CLI says the prompt spent, where it says (ACP's unstable `usage`): a mission counts it (0.8.7), and
          // the conversation's usage records it as the CLI's, outside the daily caps (0.8.8) — `/status` said 0 after
          // hours of work. Recorded here and counted from the turn's result, so no prompt is either twice.
          so.spends(answered.usage?.totalTokens, read.spent);
          // With the level the session was at as the prompt ended, in the CLI's own word for it (`llm_usage.effort`).
          if (answered.usage) this.records(cli, req, key, answered.usage, levelOf(cli.optionsOf(sessionId)));
          // How far the estimate was from what the CLI then reported: the measure of the running count a limit reads.
          log.info("a CLI prompt ended", { agent_id: agentId, estimated: read.spent, ...(answered.usage ? { reported: answered.usage.totalTokens } : {}) });
          if (first && !compacted) this.host.told?.set(sessionId, situation);
          first = false;
          so.prompts += 1;
        }
        reader = undefined;
        await read.settled();
        last = reason;
        // Asked at each wait from here: a stop may come in any of them.
        const stopped = () => reason === "cancelled" || req.signal?.aborted === true;
        // The line in the agent's own words, said before the next prompt reads what it answers — as mid-prompt.
        await untilSaid(() => !stopped() && req.steerReplying?.() === true, this.host.steerHoldMs);
        // A message that came while the CLI worked is its next prompt, here, as a steer is a model's next round — with
        // one the CLI did not take mid-prompt in front of it.
        const next = await moves.follows(ran, alone, req, stopped);
        // This prompt's answer said now, where the next one's follows: the two went out as one message (0.8.5).
        if (next) await read.sayRest();
        take(read);
        message = next;
        // Kept as it is sent, not once it is answered: one whose prompt was stopped, or refused, went missing.
        if (next) so.messages.push((ran.sends = next));
      }
      this.host.setUnavailable(agentId, null);
      this.host.setRefused?.(agentId, null);
    } catch (err) {
      release();
      // A session the CLI has dropped is let go, so the conversation's next turn opens a fresh one: by who knows whether
      // it failed on a limit, where the turn ends with its failure.
      const letGo = (ran.letGo = () => this.letGoOf(cli, key, sessionId));
      // Stopped — and the CLI closed for not stopping: the turn ends as a stopped one with what it said, and the agent is
      // not unavailable. The same where the CLI is gone as the daemon stops: it was stopped with it, and a killed one
      // says nothing of how its prompt ended.
      if (req.restarting?.() && cli.closed) this.ended = { how: "cancelled", cut: this.atWork.cutWithItsCli() };
      else if (!req.signal?.aborted) {
        // What it said before it failed stays in the turn as it is written, what follows apart from it; and what it did.
        if (reader?.text) this.deps.onText?.("\n\n");
        if (reader) await so.failed(reader, (words) => this.kept.whole(words), !ran.worked, String(err));
        throw this.unavailable(err, cli, failedInPrompt(err) ? { model: req.model } : undefined);
      }
      letGo();
      if (reader) take(reader);
    } finally {
      clearTimeout(deaf);
      release();
      this.host.spending?.clear(agentId, key);
      letSession?.();
      endLending?.();
      req.signal?.removeEventListener("abort", cancel);
    }
    // Stopped with something its CLI had not taken: the next turn's question, as what waits at a stopped turn's end is. One
    // that moves takes it along.
    if (ran.left && !ran.cut) req.unsteer?.(ran.untaken);
    return {
      ...this.result(req, so, "stop", req.pause?.() === true), ...endedAs(last),
      externalTokens: so.tokens,
      answeredBy: [cli.row.name, this.answering(req.model, key)].filter(Boolean).join(" · "),
    };
  }

  /**
   * What a CLI asks permission for in this turn, asked as the turn's approval. `over`: the prompt it asks in has ended,
   * and the question is withdrawn as it is when the turn is stopped.
   */
  private permits(req: TurnRequest, cli: CliConnection, so: TurnSoFar, key: string, inOrder: <T>(fn: () => T | Promise<T>) => Promise<T>) {
    const agentId = this.agent.config.id;
    /**
     * A mission's turn: the folder the daemon made for it, where a delete needs nobody (`inside-delete.ts`). Its worktree
     * and the folder itself are kept — deleting those is the person's call.
     */
    const deleteScope = req.gatewayId === MISSION_GATEWAY_ID && req.privateDir ? missionDeleteScope(ownFolderOf(req.privateDir, req.chatId), req.workdir) : null;
    const preset = this.host.preset(this.agent.config.external!.permissions);
    const free = preset === "folder";
    const admin = this.host.asksAdmin?.(agentId) === true;
    /** What the CLI asks permission for, asked as the turn's approval, its step announced above the question. */
    return (read: UpdateReader, over: AbortSignal) => async (asked: RequestPermissionParams) => {
      const request = read.asked(asked);
      const lent = preset !== "all" && this.asksOfLent(request, agentId, key);
      const outcome = await askPermission({
        cli: cli.row.id,
        cliName: cli.row.name,
        request,
        approvals: this.deps.approvals,
        asked: {
          agentId,
          chatId: req.chatId,
          gateway: req.gateway,
          gatewayId: req.gatewayId,
          senderId: req.senderId,
          ...(req.turnId ? { turnId: req.turnId } : {}),
          // Withdrawn when its prompt is over too: a CLI that died left its question up, and an Allow ran nothing.
          signal: req.signal ? AbortSignal.any([req.signal, over]) : over,
          ...(req.parkApprovalsMs !== undefined ? { waitMs: 0, answerableMs: req.parkApprovalsMs } : {}),
        },
        waiting: (approvalId, tool) => inOrder(() => this.deps.onActivity?.("waiting", `waiting for approval: ${tool}`, { callId: request.toolCall.toolCallId, name: tool, approvalId })),
        free, lent, admin, folder: req.workdir ?? req.privateDir ?? cli.launch.cwd, folders: this.agent.config.workspaceRoots, home: homeOf(req),
        ...sharedUserFolders({ ...(req.privateDir ? { privateDir: req.privateDir } : {}), ownFolders: this.agent.config.workspaceRoots }),
        ...(deleteScope ? { deleteScope } : {}),
        allowedAlone: (tool, command, targets) => {
          log.info("a delete inside the mission's folder allowed without asking", { agent_id: agentId, mission: req.chatId, tool, command, targets });
          void inOrder(() => this.deps.onActivity?.("note", `allowed without asking (${command} inside the mission's folder): ${targets.join(", ")}`));
        },
      });
      if (outcome.outcome !== "selected" || !request.options.find((option) => option.optionId === outcome.optionId)?.kind.startsWith("allow")) so.refused += 1;
      return outcome;
    };
  }

  /** What a prompt spent, as its CLI reported it, kept with the conversation's usage. */
  private records(cli: CliConnection, req: TurnRequest, key: string, usage: PromptUsage, level: string | undefined): void {
    this.deps.onUsage?.({ ...cliUsage(usage, level), model: this.answering(req.model, key) ?? cli.row.name, agentId: this.agent.config.id, provider: cli.row.id });
  }

  /**
   * How a prompt let go of for its CLI's helpers ended. What it spent is recorded for the turn that started it, whose own
   * count is closed: nothing of it was on any page. One that ended without an answer has nobody left to ask for.
   */
  private answeredLate(cli: CliConnection, sessionId: string, req: TurnRequest, key: string, over: AbortController): (answer: PromptAnswer | null) => void {
    const level = levelOf(cli.optionsOf(sessionId));
    return (answer) => {
      if (!answer) over.abort();
      else if (answer.usage) this.records(cli, req, key, answer.usage, level);
    };
  }

  /** A conversation's session let go, with what its CLI said there that no turn read. */
  private letGoOf(cli: CliConnection, key: string, sessionId: string | undefined): void {
    if (sessionId) this.host.ownWords?.forget(ownKey(cli.agentId, sessionId));
    cli.forget(key);
  }

  /**
   * The CLI an attempt prompts on, held for it: `within`, where the turn follows what that one said by itself; else the
   * agent's own now. Null for a turn that is over before it has one: stopped, or its agent put to sleep.
   */
  private async cliFor(req: TurnRequest, moves: AccountMoves, within: CliProcess | undefined): Promise<TurnCli | null> {
    if (req.pause?.()) return null;
    if (within) return { cli: within.cli, account: within.account, notYet: [], release: within.cli.hold() };
    // A helper's turn, and another agent's ask, may be what the work it would wait for is waiting on.
    const waits = req.cliSession || req.asked ? undefined : (account: string, words: string) => moves.waits(account, words);
    if (this.host.forTurn) return await this.host.forTurn(this.agent, req, this.modelOf(req), waits);
    const cli = await this.host.connection(this.agent, this.modelOf(req));
    return { cli, notYet: [], release: cli.hold() };
  }

  /**
   * A session at work from here, at a prompt or following what its CLI goes on with by itself, until the call returned:
   * whose a command begun meanwhile is, and what the CLI runs past its end, a row while it runs, its chat told if a stop
   * cuts it off (`left-running.ts`).
   */
  private atPrompt(cli: CliConnection, req: TurnRequest, sessionId: string): () => void {
    const agentId = this.agent.config.id;
    const key = ownKey(agentId, sessionId);
    const before = this.host.commandsOf?.(cli) ?? 0;
    this.host.promptRuns?.(cli, key, Date.now(), false, req);
    return () => {
      this.host.promptRuns?.(cli, key, Date.now(), true);
      this.host.leftRunning?.(agentId, key, { cli, chat: ownChatOf(agentId, req), before });
    };
  }

  /**
   * The context its CLI says now, kept for `/status`. Fallen by half or more, the CLI compacted it: told once, the other
   * agents and who is here were gone from a Claude Code session after its summary, so its next turn tells them again.
   */
  private contextSaid(key: string, sessionId: string, used: number, size: number): boolean {
    const was = this.host.contexts?.of(this.agent.config.id, key);
    this.host.contexts?.keep(this.agent.config.id, key, { used, size });
    if (!was || used >= was.used / 2) return false;
    this.host.told?.delete(sessionId);
    return true;
  }

  /** This turn's situation beside what its session was told: who is here, how its CLI's commands run on the agent's level, and its credentials. */
  private async situation(cli: CliConnection, req: TurnRequest, sessionId: string | undefined): Promise<Situation> {
    const sandboxed = sandboxSaid(cli.row, this.host.preset(this.agent.config.external!.permissions), (await this.host.ownSandboxRefused?.(cli.row)) === true);
    // Its credentials by where each is: read by the command its CLI was started as, as its start reads them (`launchFor`).
    const credentials = credentialsSaid({ bindings: this.agent.config.execSecrets ?? [], argv: [cli.row.command, ...cli.row.args], exec: lent(req, "exec"), asks: (this.deps.approvalLevel?.() ?? "careful") !== "trusted" });
    return situationOf(req, sessionId ? this.host.told?.get(sessionId) : undefined, sandboxed, credentials);
  }

  /**
   * The conversation's session, ready for a prompt: its instruction file and skills where the CLI reads them, opened or
   * reopened, and set to the preset, model and effort the pack names now.
   */
  private async open(cli: CliConnection, req: TurnRequest, key: string, hold: (sessionId: string) => void): Promise<string> {
    const external = this.agent.config.external!;
    const agentId = this.agent.config.id;
    const preset = this.host.preset(external.permissions);
    const own = req.privateDir ?? cli.launch.cwd;
    // A mission's session works in the mission's folder, one session the mission long (its chat is the mission's).
    const folder = req.workdir ?? own;
    if (folder !== own) await folderReady(agentId, folder);
    // Before the session: a CLI reads its instruction file when one opens. In the agent's own folder or the CLI's
    // profile, never a mission's — that may be a person's repository, whose files are theirs. A file it cannot write
    // leaves the CLI as it was, and the turn goes on — said, not fatal.
    const instructions = await writeInstruction(this.agent, cli, own, { missions: lent(req, "mission"), work: lent(req, "work"), memory: lent(req, "memory_write"), recall: lent(req, "memory"), skills: this.host.skillsReach?.(this.agent).reach === true, links: lent(req, "work") || lent(req, "mission") || lent(req, "schedule"), admin: this.host.asksAdmin?.(agentId) === true && lent(req, "nouride"), nouride: lent(req, "nouride"), delegate: lent(req, "delegate"), ask: lent(req, "ask_agent"), notes: lent(req, "notes"), schedule: lent(req, "schedule"), attachments: lent(req, "attachment_read"), exec: lent(req, "exec"), session: lent(req, "session"), search: lent(req, "web_search"), folder: lent(req, "folder") && { shared: req.workspaceDir } }).catch((err: unknown) => {
      this.deps.onActivity?.("note", `could not write ${cli.row.instructionFile}: ${String(err)}`);
      return null;
    });
    /**
     * A session opened as another agent is let go, and this turn opens a new one, which reads who it is now (0.8.8). A session
     * keeps what it read when it opened: a SOUL.md saved on the Files tab never reached a chat already going, and
     * `agent reload` set the model in it and nothing else. Reopening is not relied on — claude-agent-acp answers a load of
     * a session still live with that session as it was — so what the CLI held of the conversation goes; Nouride keeps the
     * transcript, and the person changed who the agent is. A conversation's turns run one at a time, so nothing is
     * prompting in it; another conversation's turn, in a session of its own, goes on until its own next turn. One that
     * still owes its chat what it said by itself, or a command it left running, is kept for this turn: closing it lost
     * the words and ended the command. Its fingerprint stays the old one, so a later turn lets it go.
     *
     * Nouride's own lines alone, changed by an update, cost no session (`instructed.ts`): the one kept is told in this
     * turn's first prompt that they changed and where they are, and what it opened on is kept as the new once the CLI
     * answered that prompt. One that began new instead read them as it opened.
     */
    const kept = cli.sessionOf(key) ?? this.host.keptSession(agentId, key);
    const since = instructions !== null && kept ? instructionsSince(this.host.instructedWith(agentId, key), instructions) : "same";
    if (since === "own" && !this.host.owes(agentId, key)) this.letGoForInstructions(agentId, key);
    // Its Nouride skills, where its CLI reads its own — in any folder, a mission's too.
    await this.host.syncSkills(this.agent, cli.row, (names) => this.deps.onActivity?.("note", `did not give ${cli.row.name} the skills ${names.join(", ")}: its skills folder has its own of the same name`))
      .then((skipped) => skipped.length > 0 && this.deps.onActivity?.("note", `could not read the skills ${skipped.join(", ")} to give ${cli.row.name}`))
      .catch((err: unknown) => this.deps.onActivity?.("note", String(err)));
    const copy = this.host.moved?.into(cli, key) ?? false;
    if (this.watch) this.watch.opening = true;
    const sessionId = await cli.session(key, folder, this.host.keptSession(agentId, key), this.host.mcpServers?.(agentId, key, cli) ?? [], async (id, opened) => {
      // Held from before anything is awaited: let go of meanwhile, it is closed once the turn is done with it.
      hold(id);
      // One reopened under other lines of Nouride's has not read them: what it opened on stays until it is told (`toldLines`).
      if (!this.watch?.forgotten) this.host.keepSession(agentId, key, id, opened === null && since === "lines" ? (this.host.instructedWith(agentId, key) ?? instructions) : instructions);
      const offered = await modelsToKeep(cli, id, opened, this.host.models?.of(agentId) ?? []);
      if (offered) this.host.models?.keep(agentId, offered);
    }, this.host.born?.(agentId, req.gatewayId, req.chatId), othersBeside(own), copy);
    hold(sessionId);
    // A copy was told who is here as the one it was made of was.
    const situation = copy && kept ? this.host.told?.get(kept) : undefined;
    if (situation) this.host.told?.set(sessionId, situation);
    // One that began new read the lines as it opened; what a restart cut off it is told all the same.
    const held = !cli.beganNew(sessionId);
    const lines = since === "lines" && instructions !== null && held ? { text: linesChangedNote(instructionPath(cli, own)), answered: () => this.toldLines(agentId, key, sessionId, instructions) } : null;
    const cut = this.host.cuts?.of(agentId, key);
    const stopped = cut !== undefined ? { text: restartCutNote(cut, held), answered: () => this.host.cuts?.told(agentId, key) } : null;
    const behind = this.host.moved?.opening(agentId, key, (said) => this.kept.whole(said)) ?? null;
    const owed = [stopped, lines, behind].filter((one) => one !== null);
    this.owed = owed.length > 0 ? { text: owed.map((one) => one.text).join(""), answered: () => owed.forEach((one) => one.answered()) } : null;
    // Set each turn (`settleSession`), and the conversation marked where its session kept the agent's own model.
    const keptOwn = await settleSession(cli, sessionId, {
      // Not a mode whose commands run in its own sandbox where this host refuses it: each would fail once (`ownSandboxModes`).
      mode: modesOf(cli.row, preset, (await this.host.ownSandboxRefused?.(cli.row)) === true),
      // This chat's choice (`/model`, the page's picker) or a mission's stronger model, else the agent's own.
      named: req.model,
      own: external.model,
      offered: this.host.models?.of(agentId) ?? [],
      // `/effort` in this chat, else the one effort an API agent's model thinks with too: `[llm] effort`, else
      // `[llm.defaults] effort`. None at all puts back the CLI's own, where this chat had set another.
      // A level the CLI names itself, this chat's or the pack's, is the CLI's alone and comes first.
      effort: req.cliEffort ?? req.effort ?? effortOnCli(this.agent.config),
      note: (line) => this.deps.onActivity?.("note", line),
    });
    if (!this.watch?.forgotten) this.host.keptOwn?.set(agentId, key, keptOwn);
    this.host.efforts?.keep(agentId, offeredEfforts(cli.optionsOf(sessionId)));
    if (this.watch) this.watch.opening = false;
    if (this.watch?.forgotten) this.letGoOf(cli, key, sessionId);
    return sessionId;
  }

  /** Its session let go for what it opened on: by the turn itself, which is no end of the conversation. */
  private letGoForInstructions(agentId: string, key: string): void {
    const ended = this.watch?.forgotten ?? false;
    this.host.forgetKey(agentId, key);
    if (this.watch) this.watch.forgotten = ended;
  }

  /** A kept session answered the prompt that said Nouride's own lines changed: they are what it goes by now. */
  private toldLines(agentId: string, key: string, sessionId: string, instructions: string): void {
    if (!this.watch?.forgotten) this.host.keepSession(agentId, key, sessionId, instructions);
    log.info("a kept session was told that Nouride's own instructions changed", { agent_id: agentId, session: sessionId });
    this.deps.onActivity?.("note", "Nouride's own instructions changed since its session opened: the session was kept, and told where to read them");
  }

  /**
   * The model a turn was answered by: the one its turn named (its chat's choice, a mission's stronger model) where the
   * session took it, else the agent's own. A turn on a model its chat picked was recorded, and its usage counted,
   * under the agent's own; and one whose CLI stayed on its own was recorded under the model it was asked on. By the id
   * its CLI takes, as the agent's own is recorded: a usage row under a display name would be a second model in every count.
   */
  private answering(chosen: string | undefined, key: string): string | undefined {
    const taken = chosen !== undefined && this.host.keptOwn?.of(this.agent.config.id, key) === chosen ? undefined : chosen;
    return taken ?? this.agent.config.external?.model ?? this.host.models?.runsOn(this.agent.config.id) ?? undefined;
  }

  /**
   * A failure as the person reads it, and as the agent's status where it is the CLI's state rather than this turn's.
   * `sent`: the CLI had taken a message, with the model this chat picked for it where it did: said as the message
   * refused, and what the chat is on with the way back, since a picked model is the first thing a person changed.
   */
  private unavailable(err: unknown, connection: CliConnection | undefined, sent?: { model: string | undefined }): NourideError {
    const row = connection?.row;
    // Every account at its limit for this turn's model: said as it is, and the agent is not one that cannot answer.
    if (err instanceof NourideError && err.code === ACCOUNTS_SPENT) return err;
    if (!row) {
      const message = err instanceof Error ? err.message : String(err);
      this.host.setUnavailable(this.agent.config.id, message);
      // With what its CLI itself said, where a start failed: whether that was a sign-in refused is read from it, not
      // from the sentence made of it.
      return new NourideError("external_agent", message, message, { cause: err instanceof NourideError && err.cause !== undefined ? err.cause : err });
    }
    // Its stderr says "not installed" only of a CLI that never answered: an old "server not found" line in a running
    // CLI's tail turned a later failure into "not installed here" (0.8.1).
    if (sent && !signedOut(row, err)) {
      const failed = promptFailed(row, err, Boolean(connection.closed));
      if (connection.closed) this.host.setUnavailable(this.agent.config.id, failed);
      else this.host.setRefused?.(this.agent.config.id, failed);
      const reason = sent.model === undefined ? failed : `${failed}${/[.!?]$/.test(failed) ? "" : "."} ${pickedNote(sent.model, row.name, this.host.models?.of(this.agent.config.id) ?? [])}`;
      return new NourideError(connection.closed ? CLI_ENDED : "external_agent", reason, reason, { cause: err });
    }
    const reason = unavailableReason(row, err, connection.info ? [] : connection.stderrTail);
    if (signedOut(row, err) || /not installed/.test(reason) || connection.closed) this.host.setUnavailable(this.agent.config.id, reason, signedOut(row, err));
    return new NourideError("external_agent", reason, reason, { cause: err });
  }

  /** The turn as it ends, with what it has said and done; one that ended before its CLI was sent anything, too. */
  private result(req: TurnRequest, so: TurnSoFar, stop: StopReason, paused: boolean): TurnResult {
    const said: ChatMessage[] = so.own ? [...so.messages, { role: "assistant", content: so.own, timestamp: Date.now() }] : so.messages;
    return {
      ...so.reply,
      messages: [...req.history, ...said],
      turnMessages: said,
      // None of the daemon's models: what the CLI reported is recorded as its own, prompt by prompt (`run`), and charged
      // to no cap — the CLI's tokens are its plan's.
      usage: { inputTokens: 0, outputTokens: 0 },
      toolCalls: so.calls,
      ...(so.prompts > 0 ? { externalTokens: so.tokens } : {}),
      iterations: so.prompts,
      approvalsRefused: so.refused,
      toolSteps: so.steps,
      stopReason: stop,
      contextTokens: 0,
      truncated: false,
      compaction: NO_COMPACTION,
      tokenScale: 1,
      ...(paused ? { paused: true } : {}),
    };
  }
}

/**
 * Variables kept since the CLI started that this turn's shell does not have (`ExternalAgents.forTurn`): said, so the
 * agent neither reads an empty one as missing nor asks the person for a credential already kept — a mission asked for
 * three keys the chat had kept two minutes before it (2026-11-02).
 */
function notYetNote(names: readonly string[]): string {
  const listed = names.map((name) => `$${name}`).join(", ");
  return (
    `[Kept since your CLI started, and not in your shell this turn: ${listed}. They are kept, so do not ask the person for ` +
    "them again; your shell has them from your next turn. Do now what does not need them, and say what waits for them.]"
  );
}

/**
 * How a CLI's last prompt ended, as the turn's result says it: whoever asked for the work is not told it was done when
 * the CLI ran out of requests or its provider declined (`classify`, `outcomeOf`). Each prompt ends for itself.
 */
function endedAs(how: AcpStopReason): Pick<TurnResult, "stopReason" | "wrappedUp"> {
  if (how === "max_turn_requests") return { stopReason: "stop", wrappedUp: OUT_OF_ROUNDS };
  if (how === "refusal") return { stopReason: "stop", wrappedUp: DECLINED };
  return { stopReason: how === "max_tokens" ? "max_tokens" : "stop" };
}

/**
 * The session a turn works in, by its key. A helper's turn has a conversation of its own in the CLI: its parent's prompt
 * is waiting in the chat's. So has an asked turn, whose tools are not the ones the chat's session was opened with.
 */
function keyOf(req: TurnRequest): string {
  return req.cliSession ?? (req.asked ? askedSessionKey : cliSessionKey)(req.gatewayId, req.chatId);
}

/** An ACP plan entry as a step of the plan beside the chat. */
function planStep(entry: PlanEntry): PlanStep {
  return { text: entry.content, state: entry.status === "completed" ? "done" : entry.status === "in_progress" ? "active" : "pending" };
}

/** Whether the turn holds this tool: what the instruction file names only where the agent has it. */
function lent(req: TurnRequest, name: string): boolean {
  return req.toolset.definitions.some((tool) => tool.name === name);
}
