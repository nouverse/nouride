/**
 * One external agent's coding CLI, running (0.8.1): the process, its ACP client, and the sessions it holds — one per
 * conversation, so a Discord thread keeps its context across messages.
 *
 * One process an agent, not one a conversation: a CLI is a few hundred MB, and ACP serves many sessions on one
 * connection. A permission the CLI asks for names its session, and goes to whoever is prompting that session now.
 * What the CLI writes on stderr is kept, its last lines, for the reason an agent shows when its CLI will not start.
 */

import { VERSION } from "@/commons/version.ts";
import { AcpClient, AcpError, AUTH_REQUIRED, endsTurn, helpersUpdate, INTERNAL_ERROR, modeIn, sessionMeta, steeringOffered, steersByPrompt, type CliPart, type CliRow, type CliUse, type ContentBlock, type InitializeResult, type McpServer, type NewSessionResult, type OthersFolders, type PermissionOutcome, type RequestPermissionParams, type SessionConfigOption, type SessionUpdate, type PromptAnswer, type SteerOutcome } from "@nouride/acp";
import { createLogger } from "@nouride/shared";
import type { LongLivedProcess } from "@nouride/runtime";
import type { Launch } from "./launch.ts";
import { thoughtLevel } from "./models.ts";
import { OwnHelpers } from "./own-helpers.ts";

const log = createLogger("external-agents");
/** How long a message sent as a second prompt waits for the running prompt's first update. */
const FIRST_UPDATE_MS = 10_000;

export type Spawn = (cmd: string[], opts: { agent: string; cwd: string; env: Record<string, string> }) => LongLivedProcess;

/** The processes the CLI's own process has started and that still run, by the pid the daemon holds for it. */
export type ChildrenOf = (pid: number) => number[];

/** How many of the CLI's last stderr lines are kept. */
const STDERR_KEPT = 30;
/**
 * How long a CLI is given to take the sign-in method it is told: one with a sign-in kept answers at once. A choice of
 * this code, not something a CLI said.
 */
const AUTHENTICATE_MS = 15_000;

/**
 * That an agent's CLI is not on this server, with how it is put there: one sentence, wherever it is said from. One
 * Nouride installs itself (its package, or its maker's script) is put there by a button, and the sentence names the
 * page: said in a chat after an Uninstall, "npm i -g @agentclientprotocol/codex-acp" was a command for nobody there.
 */
export const notInstalled = (row: Pick<CliRow, "name" | "install" | "package" | "script">): string =>
  row.package || row.script ? `${row.name} is not installed on this server. An admin can install it on the Models page, under Coding CLIs` : `${row.name} is not installed here: ${row.install}`;

/**
 * Why an agent's CLI cannot answer, in words for wherever its status is shown: not installed, not signed in, or what
 * it said when it failed.
 */
export function unavailableReason(row: CliRow, error: unknown, stderr: readonly string[]): string {
  const said = [error instanceof Error ? error.message : String(error ?? ""), ...stderr].join("\n");
  if (/not found|No such file|ENOENT|exit(ed with)? code 127/i.test(said)) return notInstalled(row);
  if (signedOut(row, error)) return `${row.name} is not signed in. Sign in on the agent's Brain tab`;
  const line = (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
  return `${row.name} did not start: ${line.slice(0, 200)}`;
}

/** The failures a message's own call ended with, marked where the call is made: the error itself stays what it was. */
const inPrompt = new WeakSet<object>();

/** Whether the CLI had taken a message when this failed: the message's failure, not the CLI's start. */
export const failedInPrompt = (error: unknown): boolean => typeof error === "object" && error !== null && inPrompt.has(error);

/**
 * Why a message the CLI was sent got no answer, in words for the chat: refused, with what the CLI said, or the CLI gone
 * while it worked. Never "did not start": it had started, opened its session and taken the message. A turn an account's
 * limit refused read "Claude Code did not start: session/prompt: Internal error: You've reached your Fable limit", and
 * the person went looking for a CLI that would not start.
 *
 * What the CLI said is kept as it said it. Two things of the protocol's own are taken off the front: the call's name,
 * which is ours, and JSON-RPC's standard phrase for its internal-error code, which says nothing the code does not.
 * Where that phrase is all the message holds, the words are in the error's `data`: Grok Build refused with "Internal
 * error" alone, and its account's setting to change was in `data.message`, so the chat said only "Internal error".
 */
export function promptFailed(row: CliRow, error: unknown, closed: boolean): string {
  const line = (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
  const named = line.replace(/^session\/prompt:\s*/, "");
  const internal = error instanceof AcpError && error.code === INTERNAL_ERROR;
  const stripped = internal ? named.replace(/^Internal error:?\s*/, "") : named;
  const data = error instanceof AcpError && typeof error.data === "object" && error.data !== null ? (error.data as { message?: unknown }).message : undefined;
  const said = (stripped === "" && typeof data === "string" && data.trim() !== "" ? data.trim().split("\n")[0]! : stripped || named).slice(0, 300);
  if (closed) return `${row.name} stopped while it answered: ${said}`;
  // A CLI that names itself first ("Grok Build refused …") is said as it said it: the chat read its name twice.
  return said.startsWith(row.name) ? said : `${row.name} refused the message: ${said}`;
}

/** The protocol's sign-in refusal, or the words a CLI uses for being signed out or not set up. */
export function signedOut(row: CliRow, error: unknown): boolean {
  if (error instanceof AcpError && error.code === AUTH_REQUIRED) return true;
  const text = error instanceof AcpError ? `${error.message} ${JSON.stringify(error.data ?? "")}` : String(error ?? "");
  return (row.signedOut ?? []).some((words) => text.includes(words));
}

type PermissionHandler = (request: RequestPermissionParams) => Promise<PermissionOutcome>;

export class CliConnection {
  private child: LongLivedProcess | null = null;
  private client: AcpClient | null = null;
  private handshake: InitializeResult | null = null;
  /** The sign-in method this process was told (`CliRow.authenticate`), once: a CLI keeps it for its later sessions. */
  private told: string | null = null;
  /** How long a CLI told its sign-in method is given to take it (`signedIn`). */
  authenticateMs = AUTHENTICATE_MS;
  private readonly stderr: string[] = [];
  /** The session each conversation has open here, by the conversation's key. */
  readonly sessions = new Map<string, string>();
  /**
   * Sessions begun new here that were not yet told what their conversation said before them (`earlier-talk.ts`): until
   * a prompt of one is answered. Not cleared when a session is let go: one whose first prompt the CLI refused is let
   * go, and reopened from what was kept at the conversation's next turn, and a CLI need not keep a prompt it refused.
   * So the set holds only sessions no prompt of which was ever answered, a few a process at most.
   */
  private readonly anew = new Set<string>();
  /**
   * What Nouride last set each session to, by session id: a change on the Brain tab is set again where it differs. A
   * null model: the session was reopened, and what an earlier process had set it to is not known here (`settle`).
   */
  private readonly settings = new Map<string, { mode?: string; model?: string | null; effort?: string; ownEffort?: string }>();
  /** Each session's options as the CLI last said them — opened, reopened, or after one was set. */
  private readonly options = new Map<string, SessionConfigOption[]>();
  /** The modes its sessions offer, as the last one opened said: what a preset's mode is picked from (`modeIn`). */
  private offeredModes: readonly string[] | undefined;
  private readonly permissions = new Map<string, PermissionHandler>();
  /** Each running prompt's first update, by session: a message sent into it as a second prompt waits for that. */
  private readonly begun = new Map<string, Promise<void>>();
  /** The sessions turns are working in, with how many; and those let go under one, closed once it is done (0.8.8). */
  private readonly inUse = new Map<string, number>();
  private readonly closeWhenDone = new Set<string>();
  private running = 0;
  private gone: string | null = null;
  /** Sessions being reopened: what the CLI sends for one then is its history replayed, not something it says now. */
  private readonly loading = new Set<string>();
  /** Sessions being opened now, and how many were ever begun: what tells an open that ran alone from one that did not. */
  private opening = 0;
  private opened = 0;
  lastUsed: number;
  /** What a session says with no prompt running — the CLI going on by itself (`own-words.ts`). */
  onOwnWords?: (sessionId: string, update: SessionUpdate) => void;
  /** The helpers the CLI started itself that are at work in its background, as its connector says them. */
  readonly helpers = new OwnHelpers(() => this.now());
  /** What this CLI runs on, read from the files installed as it started (`parts.ts`); none until then, or for a row that names no package. */
  parts: Promise<CliPart[]> = Promise.resolve([]);
  /** The account's use as this CLI last said it, in a prompt or by itself (`CliRow.use`), and when; null before it said any. */
  accountUse: { use: CliUse; at: number } | null = null;
  /**
   * The sessions with a request refused for a limit, as the CLI said it beside the account's use: when that ends
   * (`CliUse.refusedUntil`), and whether it has said anything since. Until one of the session's own is answered (`hears`).
   */
  readonly refused = new Map<string, { until: number; said: boolean }>();

  constructor(
    readonly row: CliRow,
    readonly launch: Launch,
    readonly agentId: string,
    private readonly spawn: Spawn,
    private readonly now: () => number = Date.now,
    private readonly childrenOf: ChildrenOf = () => [],
  ) {
    this.lastUsed = now();
  }

  get info(): InitializeResult | null {
    return this.handshake;
  }

  /** Whether it takes a message into a running prompt: by `_session/steering`, or as a second prompt (`steerByPrompt`). */
  get steers(): boolean {
    return steeringOffered(this.handshake) || this.byPrompt;
  }

  private get byPrompt(): boolean {
    return steersByPrompt(this.row, this.handshake?.agentInfo?.version);
  }

  get closed(): string | null {
    return this.gone;
  }

  get busy(): boolean {
    return this.running > 0;
  }

  /** A turn is working in one of its sessions — held from when it has one to its end (`use`). */
  get held(): boolean {
    return this.inUse.size > 0;
  }

  /** The CLI's process, while it runs. */
  get pid(): number | undefined {
    return this.gone ? undefined : this.child?.pid;
  }

  get stderrTail(): readonly string[] {
    return this.stderr;
  }

  /**
   * What an update says of the account's use, and of a request refused for a limit. That may be one of a helper the CLI
   * started itself, on another model: the session's own are answered all the same, and it counts its context anew for
   * each that is, beside no use and ending no turn (claude-agent-acp 0.119.2, a real run).
   */
  private hears(sessionId: string, update: SessionUpdate): void {
    const use = this.row.use?.(update, this.now()) ?? null;
    if (use) this.accountUse = { use, at: this.now() };
    const refused = this.refused.get(sessionId);
    if (use?.refusedUntil) this.refused.set(sessionId, { until: use.refusedUntil, said: refused?.said ?? false });
    else if (refused && update.sessionUpdate === "agent_message_chunk" && !helpersUpdate(this.row.helper, update)) refused.said = true;
    else if (!use && update.sessionUpdate === "usage_update" && !endsTurn(this.row.ended, update)) this.refused.delete(sessionId);
  }

  /** Start the CLI and shake hands. Fails with what the CLI said, its stderr kept. */
  async open(): Promise<InitializeResult> {
    if (this.handshake) return this.handshake;
    const child = this.spawn(this.launch.cmd, { agent: this.agentId, cwd: this.launch.cwd, env: this.launch.env });
    this.child = child;
    const client = new AcpClient({
      transport: { send: (line) => child.writeLine(line) },
      permission: (request) => {
        const handler = this.permissions.get(request.sessionId);
        return handler ? handler(request) : Promise.resolve({ outcome: "cancelled" });
      },
      stray: (line) => this.keep(line),
      unclaimed: (sessionId, update) => {
        if (this.loading.has(sessionId)) return;
        // Working, though nobody prompted it: the idle sweep counts from its last word.
        this.lastUsed = this.now();
        this.hears(sessionId, update);
        this.onOwnWords?.(sessionId, update);
      },
      other: (method, params) => this.helpers.said(this.row.background?.read(method, params) ?? null),
      failed: (method, err) => log.warn("an external agent's CLI sent what Nouride could not read; it reads on", { agent_id: this.agentId, cli: this.row.id, method, error: String(err) }),
      clientInfo: { name: "nouride", version: VERSION },
    });
    this.client = client;
    void (async () => {
      try {
        for await (const line of child.lines()) client.receive(line);
      } catch {
        // The process ended mid-read: `exited` says so below.
      }
    })();
    void (async () => {
      try {
        for await (const line of child.stderrLines()) this.keep(line);
      } catch {
        // A closed stderr is never the interesting failure.
      }
    })();
    void child.exited.then((code) => {
      this.gone = `exited with code ${code}`;
      client.closed(this.gone);
      log.info("an external agent's CLI exited", { agent_id: this.agentId, cli: this.row.id, code });
    });
    this.handshake = await client.initialize();
    log.info("an external agent's CLI started", { agent_id: this.agentId, cli: this.row.id, agent: this.handshake.agentInfo?.name, version: this.handshake.agentInfo?.version });
    return this.handshake;
  }

  /**
   * What the CLI's process started while a session was opened and that still runs: where a CLI serves each session
   * from a process of its own (Claude Code does, started as the session opens, with no prompt: measured), that
   * process. Null where it cannot be told: another session was opened at the same time, and a child born then is
   * either's. Nothing names a session on its process's command line, so the time it was born is what there is.
   * Every open is counted; the children are read only for one that is `asked` for them.
   */
  private async bornWhile<T>(open: () => Promise<T>, asked = false): Promise<{ value: T; born: number[] | null }> {
    const pid = this.pid;
    const alone = this.opening === 0;
    const begun = (this.opened += 1);
    this.opening += 1;
    const before = new Set(asked && pid !== undefined ? this.childrenOf(pid) : []);
    try {
      const value = await open();
      const clean = asked && alone && this.opened === begun && pid !== undefined && pid === this.pid;
      return { value, born: clean ? this.childrenOf(pid).filter((child) => !before.has(child)) : null };
    } finally {
      this.opening -= 1;
    }
  }

  /**
   * The conversation's session: the one this process opened for it, else the one it kept from before (where the CLI
   * reopens sessions), else a new one — `setUp` runs on a session this process has not used yet (its mode, its model).
   * `born` is told the processes the CLI started for a session opened here, or null where that cannot be told
   * (`bornWhile`); not for a session already open. `others`: the folders its CLI is told to ask about (`CliRow.asksAbout`).
   * `copy`: the one kept stays open in another process of the agent's (`moved-sessions.ts`), and goes on here in a copy,
   * with a CLI that copies sessions.
   */
  async session(key: string, cwd: string, kept: string | undefined, mcpServers: McpServer[], setUp: (sessionId: string, opened: NewSessionResult | null) => Promise<void>, born?: (pids: number[] | null) => void, others?: OthersFolders, copy = false): Promise<string> {
    const client = this.need();
    const known = this.sessions.get(key);
    if (known) return known;
    const can = this.handshake?.agentCapabilities;
    if (kept && can?.loadSession) {
      const copies = copy && can.sessionCapabilities?.fork !== undefined;
      this.loading.add(kept);
      try {
        const meta = sessionMeta(this.row, others);
        const { value: loaded, born: started } = await this.bornWhile<Partial<NewSessionResult>>(() => (copies ? client.forkSession(kept, cwd, mcpServers, undefined, meta) : client.loadSession(kept, cwd, mcpServers, undefined, meta)), born !== undefined);
        born?.(started);
        this.loading.delete(kept);
        const id = copies ? loaded.sessionId! : kept;
        this.offers(id, loaded.configOptions);
        this.settings.set(id, { model: null });
        this.offersModes(loaded.modes);
        this.sessions.set(key, id);
        await setUp(id, null);
        return id;
      } catch (err) {
        this.loading.delete(kept);
        // A session the CLI no longer has is not a failure: the conversation starts a new one.
        log.info("an external agent's kept session could not be reopened; starting a new one", { agent_id: this.agentId, error: String(err) });
      }
    }
    const { value: opened, born: started } = await this.bornWhile(() => this.signedIn(() => client.newSession(cwd, mcpServers, undefined, sessionMeta(this.row, others))), born !== undefined);
    born?.(started);
    this.sessions.set(key, opened.sessionId);
    this.anew.add(opened.sessionId);
    this.offers(opened.sessionId, opened.configOptions);
    this.offersModes(opened.modes);
    await setUp(opened.sessionId, opened);
    return opened.sessionId;
  }

  /**
   * A session asked for, and where the CLI refuses it as signed out, told the sign-in method its row names that its
   * handshake offers (`CliRow.authenticate`) and asked once more. Cursor's and Grok Build's CLIs open no session until
   * told how their kept sign-in is to be read, signed in or not: refused, a CLI that has a sign-in kept answered as one
   * that had none. Told once a process; a refusal after it is the CLI's answer, said as signed out.
   *
   * Told with a short wait: signed out, Grok Build's CLI never answered `cached_token` (40 seconds and more, in a
   * container with no account), and Antigravity's and Cursor's answered with an error. Either way the CLI is not signed
   * in, and the turn is told so at once, to sign it in on its card, not after the protocol's minute and a half.
   */
  private async signedIn<T>(open: () => Promise<T>): Promise<T> {
    try {
      return await open();
    } catch (err) {
      const offered = new Set((this.handshake?.authMethods ?? []).map((method) => method.id));
      const method = this.told === null && err instanceof AcpError && err.code === AUTH_REQUIRED ? this.row.authenticate?.find((id) => offered.has(id)) : undefined;
      if (!method) throw err;
      this.told = method;
      try {
        await this.need().authenticate(method, this.authenticateMs);
      } catch (refused) {
        log.info("an external agent's CLI did not take its sign-in method: it is signed out", { agent_id: this.agentId, cli: this.row.id, method, code: refused instanceof AcpError ? refused.code : null });
        throw err;
      }
      log.info("an external agent's CLI was told its sign-in method", { agent_id: this.agentId, cli: this.row.id, method });
      return await open();
    }
  }

  /** The model Nouride last set a session to (`settle`); none where it set none, or the CLI refused the one it named. */
  modelSet(sessionId: string): string | undefined {
    return this.settings.get(sessionId)?.model ?? undefined;
  }

  /** A session's options as the CLI last said them; empty before it said any. */
  optionsOf(sessionId: string): readonly SessionConfigOption[] {
    return this.options.get(sessionId) ?? [];
  }

  /** The session this process has open for a conversation, if it has one. */
  sessionOf(key: string): string | undefined {
    return this.sessions.get(key);
  }

  /** Whether a turn is working in a conversation's session here. */
  worksOn(key: string): boolean {
    return this.inUse.has(this.sessions.get(key) ?? "");
  }

  /**
   * Whether a session began new here, not reopened, and its first prompt has not been answered yet: it holds nothing
   * of its conversation, and is told what was said before. `toldEarlier` once a prompt of it was answered.
   */
  beganNew(sessionId: string): boolean {
    return this.anew.has(sessionId);
  }

  toldEarlier(sessionId: string): void {
    this.anew.delete(sessionId);
  }

  /**
   * The conversation's session let go, so its next message opens a new one: a turn failed in it, or the conversation
   * ended — `/new` and the rest (`conversation-end.ts`) — and the new one lists the skills switched on now, as a CLI
   * does when a session opens. Closed in the CLI where it closes one: at once where no turn is working in it, else when
   * the turn is done with it (`use`) — a `/new` between a turn's prompts closed it under the turn, and its next prompt
   * failed. By that session, not the whole CLI (0.8.8): a turn lets its own conversation's session go as it opens
   * another, on other instructions, while it holds the CLI — and with Claude Code each session is a process of its own,
   * a few hundred MB, which was kept until the idle stop.
   */
  forget(key: string): void {
    const sessionId = this.part(key);
    if (sessionId) this.end(sessionId);
  }

  /** The conversation goes on in another process: its session stays open here, for what it left running, until `end`. */
  part(key: string): string | undefined {
    const sessionId = this.sessions.get(key);
    this.sessions.delete(key);
    return sessionId;
  }

  /** A session closed, once no turn is working in it. */
  end(sessionId: string): void {
    this.settings.delete(sessionId);
    this.options.delete(sessionId);
    this.refused.delete(sessionId);
    this.helpers.forget(sessionId);
    if (this.inUse.has(sessionId)) this.closeWhenDone.add(sessionId);
    else this.letGo(sessionId);
  }

  /** A turn's hold on the session it works in, from when it has one to its end; released once (0.8.8). */
  use(sessionId: string): () => void {
    this.inUse.set(sessionId, (this.inUse.get(sessionId) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (this.inUse.get(sessionId) ?? 1) - 1;
      if (left > 0) return void this.inUse.set(sessionId, left);
      this.inUse.delete(sessionId);
      if (this.closeWhenDone.delete(sessionId)) this.letGo(sessionId);
    };
  }

  /**
   * A session closed in the CLI, where it closes them. Not in one that has exited — asking it threw, out of a failed
   * turn's handling and out of `/new` (0.8.1).
   */
  private letGo(sessionId: string): void {
    if (this.gone || !this.handshake?.agentCapabilities?.sessionCapabilities?.close) return;
    this.need()
      .closeSession(sessionId)
      .catch((err: unknown) => log.info("an external agent's CLI did not close a session", { agent_id: this.agentId, error: String(err) }));
  }

  /**
   * A session opened in `cwd` and left unprompted: a CLI that is not signed in refuses it, and one that opens it says
   * what it offers. What the Brain tab's sign-in check asks, and a new version's handshake check reads its modes from
   * (`cli-update.ts`); no model is called.
   */
  async probe(cwd: string): Promise<NewSessionResult> {
    // Counted as an open: what it starts is not a session's that opens beside it.
    const { value: opened } = await this.bornWhile(() => this.signedIn(() => this.need().newSession(cwd)));
    this.lastUsed = this.now();
    // Let go at once: each check left a session open in the agent's live CLI, and a session holds memory there.
    this.letGo(opened.sessionId);
    return opened;
  }

  /** A method of the CLI's own, asked on this connection: how its row reads its account's use (`readUse`). */
  ask(method: string, timeoutMs: number): Promise<unknown> {
    // Not a use of the CLI: a page that asks keeps no idle CLI running.
    return this.need().extension(method, {}, timeoutMs);
  }

  /**
   * The session set to the mode, model and effort the pack names now, each where it differs from what it was last set
   * to: set only when a session opened, a preset changed on the Brain tab never reached a chat already going — one moved
   * off "Free in its folder" ran unasked until the CLI went quiet (0.8.1). `own`: the model is the CLI's own default, set
   * back only where Nouride had set another, or may have (`model: null`): a session reopened is on the model its
   * transcript ends on, one picked in its chat before a restart or the default of the version before an update, while
   * the chat is said to be on the default there is now.
   *
   * The effort after the model, as the session's `thought_level` option offers it then: a CLI whose efforts follow its
   * model offers another list once the model changes. One it does not offer leaves the CLI's own, said once a session
   * and model rather than mapped to a near one.
   */
  async settle(sessionId: string, want: { mode?: string | readonly string[] | undefined; model?: string | undefined; own?: boolean; effort?: string | undefined; note: (line: string) => void }): Promise<void> {
    const was = this.settings.get(sessionId) ?? {};
    this.settings.set(sessionId, was);
    // A preset's modes in the row's order: the first its sessions offer (`CliRow.modes`).
    const mode = modeIn(typeof want.mode === "string" ? [want.mode] : (want.mode ?? []), this.offeredModes);
    if (mode && was.mode !== mode) {
      await this.need().setMode(sessionId, mode).then(() => void (was.mode = mode), (err: unknown) => want.note(`${this.row.name} kept its own mode: ${String(err)}`));
    }
    if (want.model && was.model !== want.model && (!want.own || was.model !== undefined)) {
      await this.need().setConfigOption(sessionId, "model", want.model).then(
        (set) => {
          if (want.own) delete was.model;
          else was.model = want.model;
          this.offers(sessionId, set.configOptions);
          // Its levels follow its model, so the level is read again below. Not where the CLI kept the level Nouride
          // had set over the change (Codex does): that level is still Nouride's doing and the CLI's own still known.
          // Forgotten here, a chat's model and level taken back together left the session at the level picked.
          if (was.effort === undefined || thoughtLevel(this.options.get(sessionId))?.currentValue !== was.effort) {
            delete was.effort;
            delete was.ownEffort;
          }
        },
        (err: unknown) => {
          // Asked once: a reopened session that cannot be put on the default stays where its CLI has it.
          if (want.own && was.model === null) delete was.model;
          want.note(`${this.row.name} kept its own model: ${String(err)}`);
        },
      );
    }
    if (want.effort && was.effort !== want.effort) {
      const option = thoughtLevel(this.options.get(sessionId));
      if (!option?.options?.some((entry) => entry.value === want.effort)) {
        was.effort = want.effort;
        want.note(`${this.row.name} kept its own effort: ${want.effort} not offered`);
      } else if (option.currentValue === want.effort) {
        was.effort = want.effort;
      } else {
        const own = option.currentValue;
        await this.need().setConfigOption(sessionId, option.id, want.effort).then(
          (set) => {
            // What the CLI thought at before Nouride set one, for when nothing names one again.
            if (was.ownEffort === undefined && typeof own === "string") was.ownEffort = own;
            was.effort = want.effort;
            this.offers(sessionId, set.configOptions);
          },
          (err: unknown) => want.note(`${this.row.name} kept its own effort: ${String(err)}`),
        );
      }
    } else if (!want.effort && was.effort !== undefined) {
      // Nothing names one any more (`/effort default` in a chat whose pack sets none): the CLI's own back, rather than
      // the chat's last level kept for the rest of the session.
      const option = thoughtLevel(this.options.get(sessionId));
      const own = was.ownEffort;
      delete was.effort;
      delete was.ownEffort;
      if (option && own && option.currentValue !== own && option.options?.some((entry) => entry.value === own)) {
        await this.need().setConfigOption(sessionId, option.id, own).then(
          (set) => this.offers(sessionId, set.configOptions),
          (err: unknown) => want.note(`${this.row.name} kept the effort it was set to: ${String(err)}`),
        );
      }
    }
  }

  /** A turn's hold on the CLI, from its start to its end: the idle sweep stops none that is held. Released once. */
  hold(): () => void {
    this.running += 1;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.running -= 1;
      this.lastUsed = this.now();
    };
  }

  /**
   * A session going on by itself, followed by a turn: busy, as a prompt is, and what it asks permission for goes to
   * that turn. Returns the follow's end; released once.
   */
  follow(sessionId: string, onPermission: PermissionHandler): () => void {
    this.running += 1;
    this.permissions.set(sessionId, onPermission);
    let following = true;
    return () => {
      if (!following) return;
      following = false;
      if (this.permissions.get(sessionId) === onPermission) this.permissions.delete(sessionId);
      this.running -= 1;
      this.lastUsed = this.now();
    };
  }

  /**
   * `held`: the turn's word that the CLI's own work has ended while its connector keeps the prompt open for helpers it
   * started (`UpdateReader.heldFor`). The prompt is then let go of, unanswered: it reads as ended, the session takes
   * its next prompt, and what the CLI says there from now on is said with no prompt running. What a helper asks
   * permission for still goes to the turn that started it, until the session's next prompt. `late` is told how a prompt
   * let go of ended after all: its answer, or null where none came.
   */
  async prompt(sessionId: string, blocks: ContentBlock[], onUpdate: (update: SessionUpdate) => void, onPermission: PermissionHandler, held?: Promise<unknown>, late?: (answer: PromptAnswer | null) => void): Promise<PromptAnswer & { held?: true }> {
    const client = this.need();
    this.running += 1;
    this.permissions.set(sessionId, onPermission);
    let letGo = false;
    let begin = () => {};
    const begun = new Promise<void>((resolve) => (begin = resolve));
    this.begun.set(sessionId, begun);
    try {
      const answering = client.promptAnswer(sessionId, blocks, (update) => {
        begin();
        this.hears(sessionId, update);
        onUpdate(update);
      });
      if (!held) return await answering;
      const answered = await Promise.race([answering, held.then(() => null)]);
      if (answered) return answered;
      letGo = true;
      client.letGo(sessionId);
      // It answers when its helpers have ended, or when the session's next prompt comes: nothing waits for it now.
      answering.then(
        (answer) => {
          log.info("a prompt let go of for its CLI's helpers has answered", { agent_id: this.agentId, cli: this.row.id });
          late?.(answer);
        },
        (err: unknown) => {
          log.info("a prompt let go of for its CLI's helpers ended without an answer", { agent_id: this.agentId, cli: this.row.id, error: String(err) });
          late?.(null);
        },
      );
      return { stopReason: "end_turn", usage: null, held: true };
    } catch (err) {
      if (typeof err === "object" && err !== null) inPrompt.add(err);
      throw err;
    } finally {
      // A message waiting for its first update goes on now, and finds no prompt to go into.
      begin();
      if (this.begun.get(sessionId) === begun) this.begun.delete(sessionId);
      if (!letGo && this.permissions.get(sessionId) === onPermission) this.permissions.delete(sessionId);
      this.running -= 1;
      this.lastUsed = this.now();
    }
  }

  /**
   * Words for the prompt running in a session (`AcpClient.steer`); `failed` where the CLI is gone. As a second prompt
   * only once the running one has said something: sent before that, it races the CLI's taking up of its own prompt, so
   * it waits for its first update (or its end), `FIRST_UPDATE_MS` at most, then is the turn's next prompt.
   */
  async steer(sessionId: string, blocks: ContentBlock[]): Promise<SteerOutcome> {
    if (!this.client || this.gone) return "failed";
    if (!this.byPrompt) return await this.client.steer(sessionId, blocks);
    const begun = this.begun.get(sessionId);
    if (!begun) return "promptRequired";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ready = await Promise.race([begun.then(() => true), new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), FIRST_UPDATE_MS)))]);
    clearTimeout(timer);
    if (!ready || !this.client || this.gone) return "failed";
    return await this.client.steerByPrompt(sessionId, blocks);
  }

  cancel(sessionId: string): void {
    this.client?.cancel(sessionId);
  }

  /** Stop the CLI: its input ended, then a signal, as an MCP server is stopped. `why` is what its calls in flight fail with. */
  async close(why = "stopped"): Promise<void> {
    const child = this.child;
    if (!child || this.gone) return;
    this.gone = why;
    this.client?.closed(why);
    child.endInput();
    const quit = await Promise.race([child.exited.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3_000))]);
    if (!quit) child.kill("SIGTERM");
  }

  /** The modes a session said it offers; one that says none leaves the last said. */
  private offersModes(modes: NewSessionResult["modes"]): void {
    if (modes?.availableModes?.length) this.offeredModes = modes.availableModes.map((mode) => mode.id);
  }

  /** A session's options as the CLI said them; an answer without them leaves the last it said. */
  private offers(sessionId: string, options: SessionConfigOption[] | null | undefined): void {
    if (options) this.options.set(sessionId, options);
  }

  private need(): AcpClient {
    if (!this.client || this.gone) throw new AcpError(-32099, `${this.row.name} is not running${this.gone ? ` (${this.gone})` : ""}`);
    return this.client;
  }

  private keep(line: string): void {
    this.stderr.push(line.slice(0, 500));
    if (this.stderr.length > STDERR_KEPT) this.stderr.shift();
  }
}
