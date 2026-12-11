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

import { modesOf, sandboxSaid, type CliRow, type CliUse, type McpServer, type PlanEntry, type PromptAnswer, type RequestPermissionParams, type StopReason as AcpStopReason } from "@nouride/acp";
import { contained, createLogger, effortOnCli, NourideError, type ChatMessage, type ExternalPermissions, type LoadedAgent, type StopReason } from "@nouride/shared";
import type { ExecutorDeps, TurnRequest, TurnResult } from "@/modules/llm/executor/types.ts";
import { clockNote, withReminders } from "@/modules/llm/executor/reminders.ts";
import type { PlanStep } from "@/modules/notes/store.ts";
import { credentialsSaid } from "./credentials.ts";
import { KeptMasked } from "./kept-masked.ts";
import { writeInstruction } from "./instruction.ts";
import { askPermission, lentToolOf } from "./permission.ts";
import { failedInPrompt, promptFailed, signedOut, unavailableReason, type CliConnection } from "./connection.ts";
import { levelOf, offeredEfforts, offeredModels, pickedNote, type OfferedModels } from "./models.ts";
import { settleSession, type KeptOwnModels } from "./session-model.ts";
import { folderReady } from "./launch.ts";
import { newSessionOpens } from "./earlier-talk.ts";
import { lookForHeld } from "./held.ts";
import { UpdateReader } from "./updates.ts";
import { situationOf, untold, type Situation } from "./situation.ts";
import { ownKey, type OwnChat, type OwnWords } from "./own-words.ts";
import { isMissionChat, MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { ownFolderOf } from "@/modules/missions/worktree.ts";
import { missionDeleteScope } from "./inside-delete.ts";
import { promptOf, promptTakes } from "./prompt.ts";
import { ACCOUNTS_SPENT, accountsOf, fullestFor, limitOf, OWN_MODEL, type AccountRotation } from "./rotation.ts";
import type { AccountUse } from "./use.ts";
import { cliUsage, type CliContexts, type CliSpending } from "./usage.ts";
import { merged, MidPrompt, untilSaid } from "./steering.ts";

/** A conversation's CLI session, kept and found by this: the chat it is in. */
export const cliSessionKey = (gatewayId: string, chatId: string) => `${gatewayId}|${chatId}`;

/**
 * The session another agent's asks of this one in a chat go on in: one of their own, beside the agent's own there. A CLI
 * lists its MCP tools when a session opens, so an ask that went on in the chat's session, opened by a turn of the
 * agent's own, had that turn's tools: no `tell_asker`. Asked to send a later word, an agent on Codex said the tool was
 * not there, and stopped.
 */
export const askedSessionKey = (gatewayId: string, chatId: string) => `${cliSessionKey(gatewayId, chatId)}|asked`;

/** What the runner needs of the service that holds the agents' CLIs. */
export interface RunnerHost {
  /** The agent's CLI; with the turn's model, on the account that is not at a limit for it (`rotation.ts`). */
  connection(agent: LoadedAgent, model?: string): Promise<CliConnection>;
  /** The CLI a turn prompts on, and the variables its shell does not have yet (`ExternalAgents.forTurn`, 0.8.15). */
  forTurn?(agent: LoadedAgent, signal?: AbortSignal, model?: string): Promise<{ cli: CliConnection; notYet: string[] }>;
  /** The agent's CLI as this install knows it, and the accounts at a limit: a refused message may move the agent (`rotation.ts`). */
  row?(id: string): CliRow | undefined;
  rotation?: Pick<AccountRotation, "refused" | "refusedAt" | "early" | "used" | "freeAt">;
  /** The use of the account the agent is on, asked of its maker now, for a message just refused. */
  useNow?(row: CliRow, agentId: string): Promise<CliUse | null>;
  /** The same as last read, asking nothing: what says whether a turn's end is worth a read (`spentAsAnswer`). */
  useKnownOf?(row: CliRow, agentId: string): CliUse | null;
  /** The account's use as the agent's CLI last said it; null where it said none (`use.ts`). */
  accountUse?(agentId: string): AccountUse | null;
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
  /** Told the processes the CLI started for a session opened here, where the conversation's work is followed. */
  born?(agentId: string, gatewayId: string, chatId: string): ((pids: number[] | null) => void) | undefined;
  /** Whether an open session still owes its chat words it said by itself, or a command it left running. */
  owes(agentId: string, cli: CliConnection, sessionId: string): boolean;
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
  /** The agent's status from now on: why it cannot answer, or null when it can. */
  setUnavailable(agentId: string, reason: string | null): void;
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
  syncSkills(agent: LoadedAgent, row: CliRow): Promise<string[]>;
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
  /** How many commands the CLI's process runs now; and that a session's prompt left one running, for its chat (0.8.6). */
  commandsOf?(cli: CliConnection): number;
  leftRunning?(key: string, chat: OwnChat): void;
  /** What each conversation's CLI session last said of its context, for `/status` (0.8.8). */
  readonly contexts?: Pick<CliContexts, "keep">;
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

/** The whole turn's work and nothing a compaction could shorten: the CLI keeps its own context. */
const NO_COMPACTION = { threshold: Number.MAX_SAFE_INTEGER, limit: Number.MAX_SAFE_INTEGER, totalLimit: Number.MAX_SAFE_INTEGER, source: "external agent", summaryModel: "", summarizerWindow: 0 };

/** The share of a window, in percent, from which a turn's end asks the account's use again (`spentAsAnswer`): an estimate of "one turn from the end". */
const NEAR_ITS_END = 90;

/**
 * Said to the CLI in place of the person's message when the turn is run again on another account after it had already
 * done a step: what it did is in its session, loaded under the new account, and the same message again could have it
 * do that work twice.
 */
export const GO_ON =
  "[Nouride: the account this ran on reached its limit, and you are on another one now. Nothing else changed. What you did so far is above: go on from where you stopped, and do not do again what is already done.]";

export class ExternalTurnRunner {
  private readonly deps: ExecutorDeps;
  /** Whether the attempt running has done a step: after a limit it is told to go on, not handed the message again. */
  private worked = false;
  /** What the CLI says, masked of the credentials it could have met before any of it is kept. */
  private readonly kept: KeptMasked;
  /** The reply's pieces as the turn's deps take them, for what the mask held back to a prompt's end. */
  private readonly sayRaw: ExecutorDeps["onText"];

  constructor(
    private readonly agent: LoadedAgent,
    deps: ExecutorDeps,
    private readonly host: RunnerHost,
  ) {
    const kept = new KeptMasked(() => host.known?.(agent.config.id) ?? {});
    const said: NonNullable<ExecutorDeps["onActivity"]> = (kind, text, detail) => {
      if (kind === "tool") this.worked = true;
      return deps.onActivity?.(kind, kept.whole(text), detail);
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
   * The turn; and where its message is refused for a limit of the account and the agent has another (`rotation.ts`),
   * the turn again on that one, the chat told of the move first. The session is the same one, loaded under the other
   * account. As many times as it has accounts to move to: the last one's refusal is thrown as every account spent.
   */
  async run(req: TurnRequest): Promise<TurnResult> {
    try {
      return await this.onAccounts(req);
    } finally {
      // A refreshed token is the account's newest whatever came of the turn; failing to keep it fails nothing here.
      await this.host.keepSignIn?.(this.agent.config.id).catch((err: unknown) => log.warn("could not keep what an agent's CLI changed of its account's sign-in", { agent_id: this.agent.config.id, error: String(err) }));
    }
  }

  private async onAccounts(req: TurnRequest): Promise<TurnResult> {
    const external = this.agent.config.external;
    const model = this.modelOf(req);
    const row = external && this.host.row?.(external.cli);
    const agent = external && { id: this.agent.config.id, name: this.agent.config.displayName, external };
    let moved = "";
    const tell = (note: string) => {
      moved += `_${note}_\n\n`;
      this.deps.onActivity?.("note", note);
      this.deps.onText?.(`_${note}_\n\n`);
    };
    // The account it is on is near a limit and it asked to move on early: said first, and the turn starts on the next.
    const early = row && agent ? this.host.rotation?.early(row, agent, model) : null;
    if (early) tell(early);
    let ask = req;
    let renewed = false;
    // Each move marks an account, so the moves end by themselves; counted all the same, so nothing can move for ever.
    for (let moves = accountsOf(external ?? { cli: "" }).length; ; moves -= 1) {
      this.worked = false;
      try {
        const answered = await this.attempt(ask);
        // A CLI that says a spent account as its answer: the turn ended, and what it "answered" may be its maker's
        // sentence. Its account's use says which, and where a window is used up the turn goes again on the next.
        const spent = moves > 1 && !req.signal?.aborted ? await this.spentAsAnswer(model) : null;
        if (spent) {
          tell(spent);
          if (this.worked) ask = { ...req, userMessage: { ...req.userMessage, content: GO_ON } };
          continue;
        }
        // What its CLI said of the account's use while it worked: past the agent's own mark, its next turn moves on.
        if (row && agent) this.host.rotation?.used(row, agent, this.host.accountUse?.(agent.id) ?? null);
        return moved ? { ...answered, text: `${moved}${answered.text}` } : answered;
      } catch (err) {
        // Signed out on a sign-in its account has since renewed: another agent's CLI on the account renewed the token
        // while this one ran on the older, which its maker then refused. Its CLI is started again on the account's
        // (`connection`), and the message sent again, once: a person was asked to sign in again for it before.
        if (!renewed && !req.signal?.aborted && row && this.host.signInRenewed?.(this.agent.config.id) && signedOut(row, err instanceof NourideError && err.cause !== undefined ? err.cause : err)) {
          renewed = true;
          moves += 1;
          log.info("an agent's CLI was signed out on a sign-in its account has renewed since: started again on the newer one", { agent_id: this.agent.config.id, cli: row.id });
          if (this.worked) ask = { ...req, userMessage: { ...req.userMessage, content: GO_ON } };
          continue;
        }
        let note: string | null;
        try {
          note = req.signal?.aborted || moves <= 0 ? null : (this.movedBy(err, model) ?? (await this.movedByUse(model)));
        } catch (spent) {
          throw this.held(spent, model);
        }
        if (!note) throw this.held(err, model);
        tell(note);
        if (this.worked) ask = { ...req, userMessage: { ...req.userMessage, content: GO_ON } };
      }
    }
  }

  /**
   * A message the CLI refused: where that was a limit of its account, the account is marked; and where the agent has
   * another, what the chat is told of the move. Null for any other failure. Throws where every account is at its limit.
   */
  private movedBy(err: unknown, model: string): string | null {
    const external = this.agent.config.external;
    const row = external && this.host.row?.(external.cli);
    return row ? (this.host.rotation?.refused(row, { id: this.agent.config.id, name: this.agent.config.displayName, external }, err, model) ?? null) : null;
  }

  /**
   * A message refused by nothing the CLI's connector marks as a limit, for an agent with another account to go on
   * with: its account's use is asked of its maker then, and a window of it used up was the limit (`refusedAt`). One read
   * a failed message, and none for an agent with the one account, which has nowhere to move.
   */
  private async movedByUse(model: string): Promise<string | null> {
    const external = this.agent.config.external;
    const row = external && this.host.row?.(external.cli);
    if (!row || !external || !this.host.useNow || accountsOf(external).length < 2) return null;
    const use = await this.host.useNow(row, this.agent.config.id).catch(() => null);
    return this.host.rotation?.refusedAt(row, { id: this.agent.config.id, name: this.agent.config.displayName, external }, use, model) ?? null;
  }

  /**
   * A turn that ended on a CLI that says a spent account as its answer (`CliRow.spentAsAnswer`): the account's use,
   * asked of its maker now, and where a window of it for the model is used up, the move as a refusal makes it. Asked
   * only once the use last read was near its end, or none was read: a read is a few seconds of a program started, and
   * an account with room pays none. Null where it has room, where the agent has the one account, and where every
   * other account is spent too: the answer stands as it was said, which then is the maker's own sentence.
   */
  private async spentAsAnswer(model: string): Promise<string | null> {
    const external = this.agent.config.external;
    const row = external && this.host.row?.(external.cli);
    if (!row?.spentAsAnswer || !external || !this.host.useNow || accountsOf(external).length < 2) return null;
    // An agent whose pack names no model runs on the CLI's own pick, and a maker's limits are by its models' names:
    // the one its session said it runs on is the one whose window counts (seen live: the orchestrator named none).
    const ranOn = model === OWN_MODEL ? (this.host.models?.runsOn(this.agent.config.id) ?? model) : model;
    const known = this.host.useKnownOf?.(row, this.agent.config.id) ?? null;
    if (known && fullestFor(known, ranOn, Date.now()) < NEAR_ITS_END) return null;
    const use = await this.host.useNow(row, this.agent.config.id).catch(() => null);
    try {
      return this.host.rotation?.refusedAt(row, { id: this.agent.config.id, name: this.agent.config.displayName, external }, use, model, ranOn) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * A turn refused for its account's limit, where every account it has is at one that said its end: thrown again with
   * the first end, so the turn is held until then (`pipeline/provider-resume.ts`). Any other failure as it was.
   */
  private held(err: unknown, model: string): unknown {
    const external = this.agent.config.external;
    const row = external && this.host.row?.(external.cli);
    if (!row || !external || !(err instanceof NourideError) || err.retryAt !== undefined) return err;
    const limit = err.code === ACCOUNTS_SPENT || limitOf(row, err.cause ?? err, Date.now()) !== null;
    const at = limit ? this.host.rotation?.freeAt(row.id, accountsOf(external), model) : null;
    return at ? new NourideError(err.code, err.message, err.userMessage, { cause: err.cause, retryAt: at }) : err;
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

  private async attempt(req: TurnRequest): Promise<TurnResult> {
    const external = this.agent.config.external;
    if (!external) throw new NourideError("external_agent", `${this.agent.config.id} is not an external agent`);
    const agentId = this.agent.config.id;
    // A helper's turn has a conversation of its own in the CLI: its parent's prompt is waiting in the chat's. So has an
    // asked turn, whose tools are not the ones the chat's session was opened with (`askedSessionKey`).
    const key = req.cliSession ?? (req.asked ? askedSessionKey : cliSessionKey)(req.gatewayId, req.chatId);
    const turnMessages: ChatMessage[] = [req.userMessage];
    const empty = (paused: boolean): TurnResult => this.result(req, "", turnMessages, [], 0, 0, "stop", paused);
    if (req.pause?.()) return empty(true);

    let connection: CliConnection | undefined;
    let sessionId: string | undefined;
    let deaf: ReturnType<typeof setTimeout> | undefined;
    // Listened for from the start: a stop while the CLI starts or opens its session was lost, and the prompt then ran
    // in full (0.8.1). A CLI that does not stop when asked is stopped: its prompt held the chat — a mission's slot — for
    // good.
    const cancel = contained(log, "could not stop an external agent's turn", () => {
      const open = connection;
      if (!open) return;
      try {
        if (sessionId) open.cancel(sessionId);
      } catch {
        // A CLI already gone has nothing to cancel; the prompt has failed or will.
      }
      deaf = setTimeout(contained(log, "could not stop a CLI that did not stop when asked", () => open.close("it did not stop when asked")), this.host.stopGraceMs ?? STOP_GRACE_MS);
    });
    req.signal?.addEventListener("abort", cancel, { once: true });
    /** Secrets kept since the CLI started that its shell does not have this turn: named in the first prompt. */
    let notYet: string[] = [];
    try {
      if (this.host.forTurn) ({ cli: connection, notYet } = await this.host.forTurn(this.agent, req.signal, this.modelOf(req)));
      else connection = await this.host.connection(this.agent, this.modelOf(req));
    } catch (err) {
      req.signal?.removeEventListener("abort", cancel);
      throw this.unavailable(err, undefined);
    }
    const cli = connection;
    // Held from here to the turn's end, so the idle sweep does not stop a CLI still opening this turn's session.
    const release = cli.hold();

    const steps: TurnResult["toolSteps"] = [];
    let text = "";
    /** What the chat is answered with: the reply less what already went out as a step's opening line. */
    let answer = "";
    /** The reply's last message, the answer where all of it went out already — the chat then is not told it twice. */
    let last = "";
    /** Whether any of the reply went out before the answer: the record then keeps the whole of it (`TurnResult.told`). */
    let spoke = false;
    let calls = 0;
    let prompts = 0;
    /** The tokens the CLI reported for this turn's prompts; null while it has reported none. */
    let reported: number | null = null;
    /** What the turn's ended prompts spent — reported, else as estimated while they ran — for the running estimate. */
    let spentBefore = 0;
    let refused = 0;
    let stop: StopReason = "stop";
    let reader: UpdateReader | undefined;
    /** What the prompt read said, into the turn: at its end, or where the CLI was closed under it. */
    const take = (read: UpdateReader) => {
      read.end();
      const held = this.kept.rest();
      if (held) this.sayRaw?.(held);
      calls += read.toolCalls;
      steps.push(...read.steps);
      // Masked as the pieces were (`kept-masked.ts`): this is what the conversation keeps.
      const [said, unsaid, lastSaid] = [read.text, read.unsaid, read.last].map((words) => this.kept.whole(words));
      if (said) text = text ? `${text}\n\n${said}` : said;
      if (unsaid) answer = answer ? `${answer}\n\n${unsaid}` : unsaid;
      last = lastSaid || last;
      spoke = spoke || read.spoke;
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
    /**
     * A mission's turn: the folder the daemon made for it, where a delete needs nobody (`inside-delete.ts`). Its worktree
     * and the folder itself are kept — deleting those is the person's call.
     */
    const deleteScope = req.gatewayId === MISSION_GATEWAY_ID && req.privateDir ? missionDeleteScope(ownFolderOf(req.privateDir, req.chatId), req.workdir) : null;
    const preset = this.host.preset(this.agent.config.external!.permissions);
    const free = preset === "folder";
    const admin = this.host.asksAdmin?.(agentId) === true;
    /** What the CLI asks permission for, asked as the turn's approval, its step announced above the question. */
    const permit = (read: UpdateReader) => async (asked: RequestPermissionParams) => {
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
          ...(req.signal ? { signal: req.signal } : {}),
          ...(req.parkApprovalsMs !== undefined ? { waitMs: 0, answerableMs: req.parkApprovalsMs } : {}),
        },
        waiting: (approvalId, tool) => inOrder(() => this.deps.onActivity?.("waiting", `waiting for approval: ${tool}`, { callId: request.toolCall.toolCallId, name: tool, approvalId })),
        ...(free ? { free } : {}),
        ...(lent ? { lent } : {}),
        ...(admin ? { admin } : {}),
        ...(deleteScope ? { deleteScope } : {}),
        allowedAlone: (tool, command, targets) => {
          log.info("a delete inside the mission's folder allowed without asking", { agent_id: agentId, mission: req.chatId, tool, command, targets });
          void inOrder(() => this.deps.onActivity?.("note", `allowed without asking (${command} inside the mission's folder): ${targets.join(", ")}`));
        },
      });
      if (outcome.outcome !== "selected" || !request.options.find((option) => option.optionId === outcome.optionId)?.kind.startsWith("allow")) refused += 1;
      return outcome;
    };
    // Before the session opens: a CLI lists its MCP tools when it does, from this turn's toolset. A turn that follows
    // the CLI going on by itself lends them too: what it calls of Nouride's then is this turn's.
    const endLending = this.host.lend?.(agentId, key, req, this.deps);
    // A turn the daemon started for what the CLI said by itself reads it in the session it was said in. One gone since —
    // the CLI stopped, the conversation ended — has nothing to read, and the turn says nothing.
    let follow = req.ownWords === true;
    // The session this turn works in, held from when it has one to its end (0.8.8): a `/new` that lands between its
    // prompts lets the conversation go, and the session is closed once the turn is done with it rather than under it.
    let letSession: (() => void) | undefined;
    const hold = (id: string) => void (letSession ??= cli.use(id));
    try {
      if (follow) {
        sessionId = cli.sessionOf(key);
        if (sessionId) hold(sessionId);
      } else sessionId = await this.open(cli, req, key, hold);
      let message: ChatMessage | null = req.signal?.aborted || !sessionId ? null : req.userMessage;
      /** What the CLI did not take mid-prompt (`steering.ts`): the next prompt's, in front of what waits. */
      let left: ChatMessage | null = null;
      const situation = await this.situation(cli, req, sessionId);
      while (message && sessionId) {
        /** This prompt's held messages (`steering.ts`), told the moment its last tool call ends. */
        let held: MidPrompt | null = null;
        const read = new UpdateReader({
          idle: () => held?.wake(),
          text: (delta) => this.deps.onText?.(delta),
          activity: (kind, said, detail) => void inOrder(() => this.deps.onActivity?.(kind, said, detail)).catch(() => undefined),
          preamble: (words) => (this.deps.onPreamble ? inOrder(async () => (await this.deps.onPreamble!(words, { own: true })) === true).catch(() => false) : Promise.resolve(false)),
          plan: (entries) => void this.host.keepPlan?.({ agentId, gatewayId: req.gatewayId, chatId: req.chatId }, entries.map((entry) => planStep({ ...entry, content: this.kept.whole(entry.content) }))).catch(() => {}),
          context: (used, size) => {
            this.host.contexts?.keep(agentId, key, { used, size });
            this.host.spending?.set(agentId, key, spentBefore + read.spent);
            this.host.spent?.(agentId, req.gatewayId, req.chatId);
          },
        }, undefined, { ...(cli.row.helper ? { helper: cli.row.helper } : {}), ...(cli.row.ended ? { ended: cli.row.ended } : {}), fetches: cli.row.fetches ?? [], made: () => this.host.made?.(agentId, key) ?? null, outside: (what) => this.host.lent?.readOutside(agentId, key, what), worksAt: (path) => this.deps.projects?.stepped(req, path) ?? null, madeSince: (since) => this.deps.projects?.madeSince(req, since) ?? null });
        reader = read;
        let reason: AcpStopReason = "end_turn";
        if (follow) {
          follow = false;
          const end = cli.follow(sessionId, permit(read));
          try {
            await this.host.ownWords?.follow(ownKey(agentId, sessionId), read, { ...(req.signal ? { signal: req.signal } : {}), gone: () => cli.closed !== null });
          } finally {
            end();
          }
        } else {
          // What the CLI said by itself that no turn read yet comes first, in the order it was said, as its own message.
          const kept = this.host.ownWords?.take(ownKey(agentId, sessionId)) ?? [];
          for (const update of kept) read.read(update);
          if (kept.length > 0) await read.apart();
          // What it says by itself from now on wakes this chat — where the chat is the agent's own.
          const chat = req.asked || isMissionChat(req) ? null : { agentId, gatewayId: req.gatewayId, chatId: req.chatId };
          this.host.ownWords?.answers(ownKey(agentId, sessionId), chat);
          const first = prompts === 0;
          const opening = first && notYet.length > 0 ? { ...req, reminders: [...(req.reminders ?? []), notYetNote(notYet)] } : req;
          // The time and the turn's notes, read by the CLI in this prompt, are kept with the message as a model's are
          // (`reminders.ts`, "Kept as sent"). Kept without them, the conversation never held a note the turn had read,
          // and each note said "where the conversation does not hold it yet" was said again on every message.
          const clock = first ? clockNote(this.deps.now?.() ?? new Date(), this.deps.timezone) : undefined;
          if (clock && message === req.userMessage) turnMessages[0] = withReminders(req.userMessage, [clock, ...(req.reminders ?? [])]);
          // A session that began new in a conversation with turns is told the newest of them first (`earlier-talk.ts`).
          const earlier = newSessionOpens(cli, sessionId, req.history, lent(req, "memory_search"));
          const blocks = await promptOf(message, first ? opening : undefined, (earlier?.text ?? "") + (first ? untold(situation, this.host.told?.get(sessionId)) + ((await this.deps.projects?.opening(req, sessionId)) ?? "") : ""), promptTakes(cli.info), this.deps.maxImageBytes, clock);
          const before = chat ? (this.host.commandsOf?.(cli) ?? 0) : 0;
          // A message for the turn while the prompt runs goes into it (0.8.10, `steering.ts`) — where the CLI takes one.
          const open = sessionId;
          const mid =
            req.steer && req.steerListen && cli.steers
              ? new MidPrompt({
                  take: () => req.steer?.() ?? null,
                  send: async (said) => await cli.steer(open, await promptOf(said, undefined, "", promptTakes(cli.info), this.deps.maxImageBytes)),
                  busy: () => read.running > 0,
                  replying: () => req.steerReplying?.() === true,
                  taken: (said, outcome) => {
                    turnMessages.push(said);
                    log.info("a message went into a CLI's running prompt", { agent_id: agentId, outcome });
                  },
                  ...(this.host.steerHoldMs !== undefined ? { holdMs: this.host.steerHoldMs } : {}),
                })
              : null;
          held = mid;
          const unlisten = mid ? req.steerListen!(() => mid.poke()) : undefined;
          // One that came while the session opened goes in now, not after the prompt.
          mid?.poke();
          // In the agent's own chat the turn ends where the agent's own work did, its CLI's helpers going on (`held.ts`).
          // Looked for only where the CLI's connector says when its own turn ends: no other is ever let go of.
          const lookout = chat && cli.row.ended ? lookForHeld(read, this.host.heldQuietMs) : null;
          let answered: PromptAnswer & { held?: true };
          try {
            answered = await cli.prompt(sessionId, blocks, (update) => read.read(update), permit(read), lookout?.ended);
            earlier?.answered(agentId, (line) => void inOrder(() => this.deps.onActivity?.("note", line)));
          } finally {
            lookout?.stop();
            unlisten?.();
            left = (await mid?.end()) ?? null;
          }
          if (answered.held) log.info("a turn ended where its agent's own work did: helpers its CLI started work on", { agent_id: agentId, cli: cli.row.id });
          reason = answered.stopReason;
          // What the CLI says the prompt spent, where it says (ACP's unstable `usage`): a mission counts it (0.8.7), and
          // the conversation's usage records it as the CLI's, outside the daily caps (0.8.8) — `/status` said 0 after
          // hours of work. Recorded here and counted from the turn's result, so no prompt is either twice.
          if (answered.usage) {
            reported = (reported ?? 0) + answered.usage.totalTokens;
            // With the level the session was at as the prompt ended, in the CLI's own word for it (`llm_usage.effort`).
            this.deps.onUsage?.({ ...cliUsage(answered.usage, levelOf(cli.optionsOf(sessionId))), model: this.answering(req.model, key) ?? cli.row.name, agentId, provider: cli.row.id });
          }
          // How far the estimate was from what the CLI then reported: the measure of the running count a limit reads.
          log.info("a CLI prompt ended", { agent_id: agentId, estimated: read.spent, ...(answered.usage ? { reported: answered.usage.totalTokens } : {}) });
          spentBefore += answered.usage?.totalTokens ?? read.spent;
          // A command left running past its answer: if the daemon stops before it ends, the chat is told (0.8.6).
          if (chat && (this.host.commandsOf?.(cli) ?? 0) > before) this.host.leftRunning?.(ownKey(agentId, sessionId), chat);
          if (prompts === 0) this.host.told?.set(sessionId, situation);
          prompts += 1;
        }
        reader = undefined;
        await read.settled();
        // Before the stop below: a steer whose prompt was stopped answered too, and its message went missing.
        if (message !== req.userMessage) turnMessages.push(message);
        if (reason !== "end_turn") stop = reason === "max_tokens" ? "max_tokens" : "stop";
        // A message that came while the CLI worked is its next prompt, here, as a steer is a model's next round — with
        // one the CLI did not take mid-prompt in front of it. Stopped, that one is kept in the turn's record at least.
        const stopped = reason === "cancelled" || req.signal?.aborted === true;
        // The line in the agent's own words, said before the next prompt reads what it answers — as mid-prompt.
        if (!stopped) await untilSaid(() => req.steerReplying?.() === true, this.host.steerHoldMs);
        const waiting = stopped ? null : (req.steer?.() ?? null);
        if (stopped && left) turnMessages.push(left);
        const next = stopped ? null : left && waiting ? merged(left, waiting) : (left ?? waiting);
        left = null;
        // This prompt's answer said now, where the next one's follows: the two went out as one message (0.8.5).
        if (next) await read.sayRest();
        take(read);
        message = next;
      }
      this.host.setUnavailable(agentId, null);
      this.host.setRefused?.(agentId, null);
    } catch (err) {
      release();
      // A session the CLI has dropped is let go, so the conversation's next turn opens a fresh one.
      if (sessionId) this.host.ownWords?.forget(ownKey(agentId, sessionId));
      cli.forget(key);
      // Stopped — and the CLI closed for not stopping: the turn ends as a stopped one with what it said, and the agent is
      // not unavailable.
      if (!req.signal?.aborted) throw this.unavailable(err, cli, failedInPrompt(err) ? { model: req.model } : undefined);
      if (reader) take(reader);
    } finally {
      clearTimeout(deaf);
      release();
      this.host.spending?.clear(agentId, key);
      letSession?.();
      // A helper's conversation ends with its turn: kept, each would be a session nobody comes back to.
      if (req.cliSession) this.host.forgetKey(agentId, key);
      endLending?.();
      req.signal?.removeEventListener("abort", cancel);
    }
    return {
      ...this.result(req, text, turnMessages, steps, calls, refused, stop, req.pause?.() === true, prompts, answer || last),
      externalTokens: reported,
      answeredBy: [cli.row.name, this.answering(req.model, key)].filter(Boolean).join(" · "),
      ...(spoke ? { told: text } : {}),
    };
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
    const instructions = await writeInstruction(this.agent, cli, own, { missions: lent(req, "mission"), work: lent(req, "work"), memory: lent(req, "memory_write"), recall: lent(req, "memory_search"), skills: this.host.skillsReach?.(this.agent).reach === true, links: lent(req, "work") || lent(req, "mission") || lent(req, "schedule"), admin: this.host.asksAdmin?.(agentId) === true && lent(req, "nouride"), nouride: lent(req, "nouride"), delegate: lent(req, "delegate"), ask: lent(req, "ask_agent"), notes: lent(req, "notes"), schedule: lent(req, "schedule"), attachments: lent(req, "attachment_read"), exec: lent(req, "exec"), session: lent(req, "session"), search: lent(req, "web_search") }).catch((err: unknown) => {
      this.deps.onActivity?.("note", `could not write ${cli.row.instructionFile}: ${String(err)}`);
      return null;
    });
    /**
     * A session opened on other instructions is let go, and this turn opens a new one, which reads them (0.8.8). A session
     * keeps what it read when it opened: a SOUL.md saved on the Files tab never reached a chat already going, and
     * `agent reload` set the model in it and nothing else. Reopening is not relied on — claude-agent-acp answers a load of
     * a session still live with that session as it was — so what the CLI held of the conversation goes; Nouride keeps the
     * transcript, and the person changed who the agent is. A conversation's turns run one at a time, so nothing is
     * prompting in it; another conversation's turn, in a session of its own, goes on until its own next turn. One that
     * still owes its chat what it said by itself, or a command it left running, is kept for this turn: closing it lost
     * the words and ended the command. Its fingerprint stays the old one, so a later turn lets it go.
     */
    const open = cli.sessionOf(key);
    if (instructions !== null && (open ?? this.host.keptSession(agentId, key)) && this.host.instructedWith(agentId, key) !== instructions && !(open && this.host.owes(agentId, cli, open))) {
      this.host.forgetKey(agentId, key);
    }
    // Its Nouride skills, where its CLI reads its own — in any folder, a mission's too.
    await this.host.syncSkills(this.agent, cli.row)
      .then((skipped) => skipped.length > 0 && this.deps.onActivity?.("note", `could not read the skills ${skipped.join(", ")} to give ${cli.row.name}`))
      .catch((err: unknown) => this.deps.onActivity?.("note", String(err)));
    const sessionId = await cli.session(key, folder, this.host.keptSession(agentId, key), this.host.mcpServers?.(agentId, key, cli) ?? [], async (id, opened) => {
      this.host.keepSession(agentId, key, id, instructions);
      const offered = offeredModels(opened);
      if (offered) this.host.models?.keep(agentId, offered);
    }, this.host.born?.(agentId, req.gatewayId, req.chatId));
    hold(sessionId);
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
    this.host.keptOwn?.set(agentId, key, keptOwn);
    this.host.efforts?.keep(agentId, offeredEfforts(cli.optionsOf(sessionId)));
    return sessionId;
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
      return new NourideError("external_agent", reason, reason, { cause: err });
    }
    const reason = unavailableReason(row, err, connection.info ? [] : connection.stderrTail);
    if (signedOut(row, err) || /not installed/.test(reason) || connection.closed) this.host.setUnavailable(this.agent.config.id, reason);
    return new NourideError("external_agent", reason, reason, { cause: err });
  }

  /** `text` is the whole reply, kept in the conversation; `answer` what of it the chat still has to be told. */
  private result(req: TurnRequest, text: string, turnMessages: ChatMessage[], steps: TurnResult["toolSteps"], calls: number, refused: number, stop: StopReason, paused: boolean, iterations = 0, answer = text): TurnResult {
    const said: ChatMessage[] = text ? [...turnMessages, { role: "assistant", content: text, timestamp: Date.now() }] : turnMessages;
    return {
      text: answer,
      messages: [...req.history, ...said],
      turnMessages: said,
      // None of the daemon's models: what the CLI reported is recorded as its own, prompt by prompt (`run`), and charged
      // to no cap — the CLI's tokens are its plan's.
      usage: { inputTokens: 0, outputTokens: 0 },
      toolCalls: calls,
      iterations,
      approvalsRefused: refused,
      toolSteps: steps,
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

/** An ACP plan entry as a step of the plan beside the chat. */
function planStep(entry: PlanEntry): PlanStep {
  return { text: entry.content, state: entry.status === "completed" ? "done" : entry.status === "in_progress" ? "active" : "pending" };
}

/** Whether the turn holds this tool: what the instruction file names only where the agent has it. */
function lent(req: TurnRequest, name: string): boolean {
  return req.toolset.definitions.some((tool) => tool.name === name);
}
