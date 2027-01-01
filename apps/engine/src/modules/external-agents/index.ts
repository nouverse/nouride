/**
 * External agents (0.8.1): a Nouride agent whose turns a coding CLI answers over the Agent Client
 * Protocol — Claude Code, Codex, or a CLI the person adds.
 *
 * From the outside it is any agent: its channel, rooms, schedules, missions, status, `ask_agent`. Inside, the CLI as it
 * is, on its own model and sign-in, run as the agent's own user. This holds the CLIs that are running — one process an
 * agent, started at its first turn, stopped after five quiet minutes with no command of its own still running, and a
 * second beside it while the agent moves to another account — the sessions they keep by conversation, and why an agent
 * cannot answer when its CLI will not. With no external agent configured, nothing here runs.
 *
 * - `launch.ts` — the command, environment and profile folder an agent's CLI starts with.
 * - `connection.ts` — one running CLI: its ACP client, its sessions, its stderr.
 * - `processes.ts` — each agent's running CLIs, and the one its turns go to.
 * - `runner.ts` — one turn, prompted to the CLI and returned as the executor's `TurnResult`.
 * - `account-moves.ts` — that turn sent again on the agent's next account where the one it ran on is at a limit.
 * - `moved-sessions.ts` — the sessions a conversation leaves in the CLI its agent moved out of, and what came of them.
 * - `updates.ts` — what the CLI says while it works, read as the turn's steps and reply.
 * - `own-words.ts` — what it says between turns, by itself, kept for a turn that reads it.
 * - `left-running.ts` — the commands it leaves running in the background, which a restart waits for or reports.
 * - `permission.ts` — what the CLI asks permission for, asked as a Nouride approval.
 * - `instruction.ts` — the block it reads about itself, in its own instruction file.
 * - `instructed.ts` — what each session opened on, so one opened on another persona is let go (0.8.8), and one opened
 *   on other lines of Nouride's own is told to read them again.
 * - `skills.ts` — its Nouride skills, copied where the CLI reads a project's.
 * - `login.ts` — a sign-in, run in a terminal as the agent, answered a line at a time.
 * - `profiles.ts` — the agent's sign-ins of its CLI, and whether each is signed in.
 * - `accounts.ts` — the accounts on the Models page: shared ones signed in once, the others once per agent.
 * - `scan.ts` — which CLIs this box has, and their versions.
 * - `newest.ts` — the newest version of each CLI's package, as the npm registry says, once a day.
 * - `cli-update.ts` — a CLI updated: held, installed, its new version's handshake checked, and the way back.
 * - `lent-tools.ts` — Nouride's tools, lent to the CLI over MCP while its turn runs.
 * - `usage.ts` — what it says it spent, and of its context, as Nouride records and shows them.
 */

import { BUILT_IN_CLIS, helpersUpdate, type CliRow, type CliUse, type McpServer } from "@nouride/acp";
import { clip, contained, createLogger, NourideError, type ExternalAgentConfig, type ExternalPermissions, type LoadedAgent, type Skill } from "@nouride/shared";
import { agentCommandsHaveOwnUsers, commandsListedUnder, commandsRunningUnder, type CommandUnder, join, removePath, runCommand, sha256Text, spawnInteractive, spawnLongLived } from "@nouride/runtime";
import { privateWorkspace } from "@nouride/persona";
import type { ExecutorDeps, TurnBrain, TurnRequest } from "@/modules/llm/executor/types.ts";
import type { PlanStep } from "@/modules/notes/store.ts";
import type { CliModel } from "@/commons/daemon-state.ts";
import type { AuditPort } from "@/commons/audit.store.ts";
import { CliConnection, signedOut, unavailableReason, type ChildrenOf, type Spawn } from "./connection.ts";
import { OfferedModels, offeredModels, renewLists } from "./models.ts";
import { KeptOwnModels } from "./session-model.ts";
import { accountLaunch, launchFor, ownFolder, profileDirOf } from "./launch.ts";
import { useSources } from "./use-sources.ts";
import { AccountSignIns, signInFiles, signInRoot, signsInOver, type GivenSignIn } from "./account-sign-in.ts";
import { FRESH_POLL_MS, FRESH_WAIT_MS, hashedEach, notStartedWith, pause } from "./fresh-secrets.ts";
import { CliAccounts, type AccountsDeps, type CliAccountsView } from "./accounts.ts";
import { KeyWatches, type KeyWatch } from "./key-watch.ts";
import { LentTools } from "./lent-tools.ts";
import { CliLogin, type LoginView, type SignIn } from "./login.ts";
import { openOnBox, returnAddress } from "./callback.ts";
import { KeptParts } from "./parts.ts";
import { AccountRotation, ACCOUNTS_SPENT, accountsOf, type LimitsFile } from "./rotation.ts";
import { SignInChecks, type SignInChecksDeps } from "./sign-in-checks.ts";
import { AccountUses, type UseSeen } from "./account-use.ts";
import { fullest, type AccountUse } from "./use.ts";
import { profileNames, type CliProfile } from "./profiles.ts";
import { askedSessionKey, cliSessionKey, ExternalTurnRunner, type RunnerHost, type TurnCli, type TurnThatWaits } from "./runner.ts";
import { Instructed, type InstructedFile } from "./instructed.ts";
import { promptTakes, type PromptTakes } from "./prompt.ts";
import { KeptScan, scanCli, withStanding, type ScannedCli } from "./scan.ts";
import { CliUpdates } from "./cli-update.ts";
import { CliJobs, type InstallShared } from "./cli-jobs.ts";
import type { NewestVersions } from "./newest.ts";
import type { Situation } from "./situation.ts";
import { OwnWords, ownKey, type OwnChat } from "./own-words.ts";
import { KeptMasked } from "./kept-masked.ts";
import { waitedFor, type CommandLeft, type LeftRunningFile, type PromptLeft } from "./left-running.ts";
import { MovedSessions } from "./moved-sessions.ts";
import { CliProcesses, type CliProcess } from "./processes.ts";
import { RestartCuts, type RestartCutsFile } from "./restart-cuts.ts";
import { MACHINE_GROUPS, ownChildren, SessionGroups, type GroupOs, type SessionLeft } from "./session-groups.ts";
import { CliSkills } from "./skills.ts";
import { answeringOf, CliContexts, CliSpending } from "./usage.ts";
import type { CliAnswering } from "@/modules/pipeline/brain.ts";

const log = createLogger("external-agents");

/** A sign-in nobody finished is stopped after this long: a device code is good for about fifteen minutes. */
const LOGIN_MS = 15 * 60_000;
/** How long a scan's answer stands: a CLI is installed or updated by hand, minutes apart, not seconds. */
const SCAN_MS = 60_000;
/** How long a profile's sign-in check stands: the Brain tab asks when it opens; a sign-in or a refused turn asks again. */
const CHECK_STANDS_MS = 10 * 60_000;
/** A session a CLI has not opened in this long will not open: the check says so rather than spin. */
const PROBE_MS = 60_000;
/**
 * What one CLI holds with a session open, before it has done any work — measured 2026-10-26 on macOS arm64, signed
 * out, the process and all it started: Claude Code 324 MB, Codex 187 MB (and omp, no longer built in, 493 MB). A
 * working session holds more, so this is a floor rather than a fit: with less room than this for the agents' commands,
 * not one session opens, and external agents are not offered. Rounded up from the largest.
 */
const CLI_SESSION_BYTES = 512 * 1024 * 1024;
/** The most of a command's line a chat's row shows: a line, not the script. */
const LEFT_LINE = 200;

/** A sign-in as it stands, and the profile it signs in. */
type ProfileLogin = LoginView & { profile: string };

/** Whether this box has room for a coding CLI, and the numbers that say so. */
export interface CliRoom {
  enough: boolean;
  /** What the agents' commands may hold together: their cgroup's limit, or the machine's memory. */
  bytes: number;
  needs: number;
}

export interface ExternalAgentsDeps {
  /** The CLIs this install knows: the built-in rows and the person's own. */
  rows?: () => readonly CliRow[];
  /** The agents a CLI answers, by id: whose model lists a new version of it lets go. Absent: the one it was checked for. */
  agentsOn?: (cliId: string) => string[];
  /** The accounts at a limit, kept across a restart (`rotation.ts`). Absent: in this process alone. */
  limits?: LimitsFile;
  workspaceDir: () => string;
  /**
   * Where an account of a CLI that has no token to share keeps its sign-in, signed in on the Models page
   * (`account-sign-in.ts`): a folder no agent reads. Absent: beside the agents' folders (a test's service).
   */
  signInsDir?: () => string;
  /** The secrets bound to a command of the agent's (`[security.exec_secrets]`), as variables. */
  secretsFor: (agentId: string, argv: readonly string[]) => Record<string, string>;
  /** Every credential an agent's CLI could have met, by name: its commands' and the daemon's own (`kept-masked.ts`). */
  knownSecrets?: (agentId: string) => Record<string, string>;
  /** How long a turn waits for a busy CLI to start again with changed secrets (`forTurn`). Absent: two minutes. */
  freshWaitMs?: number;
  sessions: { load(): Record<string, string>; save(sessions: Record<string, string>): void };
  /** What each kept session opened on (`instructed.ts`), by the same key (0.8.8). Absent: held for the process alone. */
  instructions?: InstructedFile;
  /** The agent's steps in a conversation that wrote a file, as its turn records name them, newest first. Absent: none is known. */
  wrote?: (agentId: string, gatewayId: string, chatId: string) => string[];
  /** The version of each CLI that last passed the check, by CLI id. Absent: no CLI is checked (a test's service). */
  versions?: { load(): Record<string, string>; save(versions: Record<string, string>): void };
  /** The models each agent's CLI offered when its last session opened, by agent id. Absent: none is kept. */
  models?: { load(): Record<string, CliModel[]>; save(models: Record<string, CliModel[]>): void };
  /** The efforts each agent's CLI offered for the model its last session was on, by agent id. Absent: none is kept. */
  efforts?: { load(): Record<string, CliModel[]>; save(efforts: Record<string, CliModel[]>): void };
  keepPlan?: (key: { agentId: string; gatewayId: string; chatId: string }, task: string, steps: PlanStep[]) => Promise<void>;
  /** The memory the agents' commands may hold together, in bytes: their cgroup's limit, else the machine's. */
  room?: () => number;
  /** The skills the folders in an agent's `skill_roots` bring, switched on for it. Absent: none. */
  projectSkills?: (agent: LoadedAgent) => Promise<Skill[]>;
  /** Where a CLI reaches Nouride's tools (`/mcp/agent`) on this box; absent where nothing serves HTTP. */
  mcpUrl?: () => string | undefined;
  /** The install's key the lent tools' tokens come from (`lentToolsKey`). Absent, a test's: random tokens. */
  lentKey?: () => Uint8Array;
  spawn?: Spawn;
  interactive?: typeof spawnInteractive;
  /** The coding-CLI accounts added, and the secret store a shared one's token is kept in. */
  accounts?: AccountsDeps;
  /** What the sign-in checks last found, kept across a restart (`sign-in-checks.ts`). Absent: in this process alone. */
  signInChecks?: NonNullable<SignInChecksDeps["file"]>;
  /** Where a shared account's sign-in that kept a token is written down, with who started it. */
  audit?: Pick<AuditPort, "record">;
  /** A program installed for every agent, as `nouride tools run` does: a CLI's install and update run it (`cli-jobs.ts`). */
  installShared?: InstallShared;
  /** Opens the page a sign-in sent the browser to, on this box. */
  openOnBox?: (url: URL) => Promise<string>;
  /** Runs a CLI's status words as the agent. */
  run?: typeof runCommand;
  /** How an account's use is asked of its maker (`account-use.ts`). Absent: the runtime's. */
  fetch?: typeof fetch;
  /** How long a CLI is given to take the sign-in method it is told (`connection.ts`). Absent: fifteen seconds. */
  authenticateMs?: number;
  scan?: (row: CliRow) => Promise<ScannedCli>;
  /** The newest version of each CLI's package, as the npm registry says (0.8.24). Absent: nothing is said of it. */
  newest?: Pick<NewestVersions, "of">;
  /** The orchestrator's id, where this install names one: what its CLI asks is an admin's alone to answer (`asksAdmin`). */
  orchestrator?: () => string | undefined;
  now?: () => number;
  idleMs?: number;
  /** How many commands a CLI's process still runs (`commandsRunningUnder`). */
  commandsUnder?: (pid: number) => number;
  /** What those commands are, each with its line and start (`commandsListedUnder`). */
  commandsListed?: (pid: number) => readonly CommandUnder[];
  /** The chats whose CLI was left running a command, by session (`left-running.ts`). */
  leftRunning?: LeftRunningFile;
  /** The sessions a restart stopped at work (`restart-cuts.ts`). Absent: held for the process alone. */
  restartCuts?: RestartCutsFile;
  /**
   * The name of the work a conversation's session is, where what that session's commands leave running is somebody's
   * to end when the work does (a mission's); null for a chat, which ends nothing (`session-groups.ts`).
   */
  followed?: (gatewayId: string, chatId: string) => string | null;
  /** The machine as `session-groups.ts` reads it, and a CLI's children. Absent: the runtime's. */
  groupOs?: GroupOs;
  childrenOf?: ChildrenOf;
  /** How long a CLI going on by itself is quiet before what it said is its answer (`own-words.ts`). */
  quietMs?: number;
  /** How long a CLI asked to stop has before it is stopped (`runner.ts`). */
  stopGraceMs?: number;
  /** How long a message for a running prompt waits for an open tool call (`steering.ts`). */
  steerHoldMs?: number;
  /** How long after a CLI's own turn ended, with only its helpers at work, a chat's turn ends (`runner.ts`). */
  heldQuietMs?: number;
}

export class ExternalAgents implements RunnerHost {
  /** The CLIs that run, each with what it was started with and what it left running (`processes.ts`). */
  readonly processes: CliProcesses;
  /** The sessions conversations left in a CLI their agent moved out of (`moved-sessions.ts`). */
  readonly moved: MovedSessions;
  /** The one being started for an agent, what with, and the turns that take it the moment it is there. */
  private readonly starting = new Map<string, { cli: string; stamp: string; takers: ((process: CliProcess) => void)[]; process: Promise<CliProcess> }>();
  private readonly reasons = new Map<string, string>();
  /**
   * Why an agent's CLI refused the last message it had taken, until one is answered: an account in a mode the maker does
   * not serve refused every message (Grok Build in Legacy), while its card said signed in and only the chat said why.
   * Not `reasons`: the agent can answer, on its own model, and other agents are not told it cannot.
   */
  private readonly refusals = new Map<string, string>();
  private readonly logins = new Map<string, { login: SignIn; profile: string }>();
  /** What each profile's sign-in check last found, and the asking (`sign-in-checks.ts`). */
  private readonly checks: SignInChecks;
  private readonly skills: CliSkills;
  /** The models each agent's CLI offered when its last session opened, and the one it opened on. */
  readonly models: OfferedModels;
  /** The efforts each agent's CLI offered for the model its last session was on, the one it is set to marked. */
  readonly efforts: OfferedModels;
  /** Agents whose CLI was asked for its models and offered none: not asked again until another CLI or version answers. */
  private readonly noneOffered = new Set<string>();
  /** Nouride's tools as the CLIs reach them, for `/mcp/agent`. */
  // Asked at each new token, not here: a field is set before the constructor's `deps` is.
  readonly lent = new LentTools(() => this.deps.lentKey?.(), (agentId) => this.known(agentId));
  /** What each CLI session was last told of who is here (`situation.ts`). */
  readonly told = new Map<string, Situation>();
  /** What the CLIs say between turns, by themselves, and the chat each wakes for it. */
  readonly ownWords: OwnWords;
  /** The sessions a restart stopped at work, each told at its next prompt (`restart-cuts.ts`). */
  readonly cuts: RestartCuts;
  /** Wakes an agent's chat for what its CLI said by itself: a turn there reads it. Set once the pipeline is up. */
  onOwnWords?: (chat: OwnChat) => void;
  /** The scan of what is installed, kept and read again behind the answer before (`scan.ts`). */
  private readonly scanned: KeptScan;
  /** What each CLI runs on, as last read (`parts.ts`): `/status` names the CLI's own version from it. */
  private readonly parts = new KeptParts();
  private readonly watches = new KeyWatches();
  /** Which account each agent is on, and the accounts at a limit: an agent moved to its next (`rotation.ts`). */
  readonly rotation: AccountRotation;
  /** Each account's use, asked of its maker or said by its CLI (`account-use.ts`). */
  private readonly uses: AccountUses;
  /** What a followed session's commands started, kept together to be sorted at its work's end. */
  private readonly groups: SessionGroups;
  /** A CLI being updated, held while its new version installs, and checked after (`cli-update.ts`, 0.8.24). */
  readonly updates: CliUpdates;
  /** A CLI installed or updated from its card or the command, a job at a time (`cli-jobs.ts`). */
  readonly jobs: CliJobs;
  /** What each conversation's CLI session last said of its context (`usage.ts`). */
  readonly contexts = new CliContexts();
  /** What each conversation's running CLI turn has spent so far, estimated (`usage.ts` `PromptSpend`). */
  readonly spending = new CliSpending();
  /** The model each conversation's turn named that its session could not be set to (`session-model.ts`). */
  readonly keptOwn = new KeptOwnModels();
  /** Told when a conversation's running CLI turn has spent more: a mission reads its limits then. Set once missions exist. */
  onSpent?: (agentId: string, gatewayId: string, chatId: string) => void;
  private kept: Record<string, string>;
  private readonly instructed: Instructed;

  readonly accounts: CliAccounts;
  /** The accounts signed in on the Models page whose sign-in is files: copied into each agent's folder on them. */
  private readonly signIns: AccountSignIns;
  /** What an agent's running CLI was given of its account's sign-in, to copy back what it changed after each turn. */
  private readonly given = new Map<string, GivenSignIn>();

  get steerHoldMs(): number | undefined {
    return this.deps.steerHoldMs;
  }

  get heldQuietMs(): number | undefined {
    return this.deps.heldQuietMs;
  }

  get stopGraceMs(): number | undefined {
    return this.deps.stopGraceMs;
  }

  constructor(private readonly deps: ExternalAgentsDeps) {
    this.kept = deps.sessions.load();
    this.instructed = new Instructed(deps.instructions);
    this.models = new OfferedModels(deps.models);
    this.scanned = new KeptScan({ rows: () => this.rows(), scan: deps.scan ?? ((row: CliRow) => scanCli(row)), standsMs: SCAN_MS, now: () => (deps.now ?? Date.now)() });
    this.checks = new SignInChecks({ probe: (agent, profile) => this.probe(agent, profile), standsMs: CHECK_STANDS_MS, now: () => (deps.now ?? Date.now)(), ...(deps.signInChecks ? { file: deps.signInChecks } : {}) });
    this.efforts = new OfferedModels(deps.efforts);
    this.signIns = new AccountSignIns({ dir: deps.signInsDir ?? (() => join(deps.workspaceDir(), ".cli-accounts")), ...(deps.run ? { run: deps.run } : {}) });
    this.accounts = new CliAccounts({ ...(deps.accounts ?? {}), signedIn: (row, account) => this.signIns.signedIn(row, account), forget: (cli, account) => this.signIns.forget(cli, account) });
    this.rotation = new AccountRotation({ usable: (row, account) => this.accounts.token(row, account) !== undefined || (!row.sharedLogin && this.signIns.signedIn(row, account)), signedOut: (agentId, account) => this.checks.foundOut(agentId, account), record: (action, details) => deps.audit?.record({ action, actor: "nouride:system", details }), ...(deps.limits ? { file: deps.limits } : {}), ...(deps.now ? { now: deps.now } : {}) });
    this.skills = new CliSkills({ privateDir: (agentId) => this.privateDir(agentId), given: (agent, row) => this.signInGiven(agent, row), projectSkills: deps.projectSkills });
    this.uses = new AccountUses({
      sharedToken: (row, account) => this.accounts.token(row, account),
      folderOf: (row, agentId, account) => (row.profileEnv ? profileDirOf(this.privateDir(agentId), row.id, account) : this.privateDir(agentId)),
      readAs: async (agentId, path) => {
        const out = await (deps.run ?? runCommand)(["cat", "--", path], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs: 10_000, maxOutputBytes: 256 * 1024, agent: agentId });
        return out.exitCode === 0 ? out.stdout : undefined;
      },
      ...useSources({ signIns: this.signIns, privateDir: (agentId) => this.privateDir(agentId), secretsFor: deps.secretsFor, ...(deps.run ? { run: deps.run } : {}) }),
      running: (cli, account, agent) => this.processes.running(agent).filter((one) => one.cli.row.id === cli && one.account === account).map((one) => one.cli),
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
      ...(deps.now ? { now: deps.now } : {}),
    });
    this.ownWords = new OwnWords((chat) => this.onOwnWords?.(chat), deps.quietMs);
    this.processes = new CliProcesses({ ...(deps.leftRunning ? { file: deps.leftRunning } : {}), commandsUnder: deps.commandsUnder ?? commandsRunningUnder, commandsListed: deps.commandsListed ?? commandsListedUnder, words: this.ownWords, ...(deps.idleMs !== undefined ? { idleMs: deps.idleMs } : {}) });
    this.moved = new MovedSessions(this.processes, this.ownWords, deps.now);
    this.cuts = new RestartCuts(deps.restartCuts);
    this.groups = new SessionGroups(deps.groupOs ?? MACHINE_GROUPS);
    this.updates = new CliUpdates({
      runningEntries: () => this.processes.running().map((one) => [one.cli.agentId, one.cli]),
      startingOf: (cliId) => [...this.starting.values()].filter((one) => one.cli === cliId).length,
      occupied: (cli) => cli.busy || cli.held || this.processes.commandsOf(cli) > 0,
      stopAgent: (agentId) => this.stop(agentId),
      connection: (agent) => this.connection(agent),
      setUnavailable: (agentId, reason) => this.setUnavailable(agentId, reason),
      unavailable: (agentId) => this.unavailable(agentId),
      forgetScan: () => void (this.scanned.forget(), this.parts.clear()),
      newVersion: (cliId, agentId, opened) => {
        for (const on of deps.agentsOn?.(cliId) ?? []) this.noneOffered.delete(on);
        this.noneOffered.delete(agentId);
        renewLists(this, agentId, opened, deps.agentsOn?.(cliId) ?? []);
      },
      ...(deps.versions ? { versions: deps.versions } : {}),
    });
    this.jobs = new CliJobs({ row: (id) => this.row(id), scan: (fresh) => this.scan(fresh), updates: this.updates, there: (cliId, there) => this.updates.there(this.row(cliId), there, deps.agentsOn?.(cliId) ?? []), ...(deps.installShared ? { install: deps.installShared } : {}), ...(deps.audit ? { audit: deps.audit } : {}) });
  }

  /** Every CLI this install knows, built-in first. */
  rows(): readonly CliRow[] {
    return this.deps.rows?.() ?? BUILT_IN_CLIS;
  }

  /** The fullest limit of the account a CLI is on, as it last said it (`use.ts`): what a turn's end reads to move on early. */
  accountUse(cli: CliConnection): AccountUse | null {
    return fullest(cli.accountUse?.use ?? null, (this.deps.now ?? Date.now)());
  }

  row(id: string): CliRow | undefined {
    return this.rows().find((row) => row.id === id);
  }

  /**
   * An account's use as last read or said (`account-use.ts`), as it is signed in. Signed in once for all its agents,
   * by a kept token or by the files its sign-in wrote: read with that sign-in, and a window of it used up is marked,
   * so no agent sends a message there to be refused until it starts again (`rotation.ts`). Where each agent signs in
   * by itself: each agent's own, marking nothing, as an agent on its own sign-in has no other account to move to.
   */
  async useOf(row: CliRow, account: string, agents: readonly LoadedAgent[]): Promise<{ seen: UseSeen | null; agents?: { id: string; seen: UseSeen | null }[] }> {
    if (this.sharedSignIn(row, account)) {
      const seen = await this.uses.of(row, account);
      this.rotation.seen(row, account, seen?.use ?? null);
      return { seen };
    }
    const own = agents.filter((agent) => agent.config.external?.cli === row.id && (agent.config.external.profile ?? "default") === account);
    return { seen: null, agents: await Promise.all(own.map(async (agent) => ({ id: agent.config.id, seen: await this.uses.of(row, account, agent.config.id) }))) };
  }

  /**
   * An account's use, asked of its maker now: a message was refused on it (`rotation.refusedAt`). Only of an account
   * signed in once for its agents: an agent on its own sign-in has no other to move to.
   */
  async useNow(row: CliRow, account: string): Promise<CliUse | null> {
    if (!row.readUse || !this.sharedSignIn(row, account)) return null;
    return (await this.uses.of(row, account, undefined, true))?.use ?? null;
  }

  /** The same as last read, with nothing asked (`RunnerHost.useKnownOf`). */
  useKnownOf(row: CliRow, account: string): CliUse | null {
    return row.readUse ? (this.uses.known(row, account)?.use ?? null) : null;
  }

  private sharedSignIn(row: CliRow, account: string): boolean {
    return row.sharedLogin ? this.accounts.token(row, account) !== undefined : this.signIns.signedIn(row, account);
  }

  /**
   * What is known of a shared account's use, marked at once; a read that is due runs beside the turn, never before it,
   * and is marked when it lands.
   */
  private useKnown(row: CliRow, account: string): void {
    if (!row.readUse || !this.sharedSignIn(row, account)) return;
    this.rotation.seen(row, account, this.uses.known(row, account)?.use ?? null);
    void this.uses.of(row, account).then((seen) => this.rotation.seen(row, account, seen?.use ?? null), () => undefined);
  }

  known(agentId: string): Record<string, string> {
    return this.deps.knownSecrets?.(agentId) ?? {};
  }

  /** The turn's brain for an external agent; null for any other, which the executor answers. */
  runnerFor(agent: LoadedAgent, deps: ExecutorDeps): TurnBrain | null {
    return agent.config.external ? new ExternalTurnRunner(agent, deps, this) : null;
  }

  /** The efforts the agent's CLI offered for the model its last session opened on (`ExternalBrains.offeredEfforts`). */
  offeredEfforts(agentId: string): string[] {
    return this.efforts.of(agentId).map((effort) => effort.value);
  }

  /** Whether the agent's CLI takes a message mid-prompt, as its handshake or its row says (`ExternalBrains.steersMidPrompt`). */
  steersMidPrompt(agentId: string): boolean {
    return this.processes.running(agentId).some((one) => one.cli.steers);
  }

  /** What answers the agent in a conversation, for `/status` (0.8.8) — never the pack's `[llm]`; null for an agent no CLI answers. */
  answering(agent: LoadedAgent, gatewayId: string, chatId: string): CliAnswering | null {
    const external = agent.config.external;
    if (!external) return null;
    const key = cliSessionKey(gatewayId, chatId);
    // A turn at work ends on the account it is on, whichever the agent has moved to meanwhile.
    const at = this.processes.running(agent.config.id).find((one) => one.cli.worksOn(key));
    const handshake = (at ?? this.processes.running(agent.config.id)[0])?.cli.info?.agentInfo;
    return answeringOf(this.row(external.cli)?.name ?? external.cli, external.model, handshake, this.models.runsOn(agent.config.id), this.contexts.of(agent.config.id, key), this.parts.ownVersion(external.cli), external.accounts ? (at?.account ?? this.rotation.accountOf(agent.config.id) ?? external.accounts[0]) : undefined);
  }

  /**
   * The CLI as a conversation of the agent's meets it, for what says which model that conversation works on (a
   * mission's page): its name, the model its last session opened on, and the model the conversation's turn named that
   * its session could not be set to, so that it works on the agent's own. Null for an agent no CLI answers.
   */
  worksOn(agent: LoadedAgent | undefined, gatewayId: string, chatId: string): { name: string; runsOn: string | null; kept: string | null } | null {
    return agent?.config.external ? { name: this.cliName(agent) ?? agent.config.external.cli, runsOn: this.models.runsOn(agent.config.id), kept: this.keptOwn.of(agent.config.id, cliSessionKey(gatewayId, chatId)) } : null;
  }

  /**
   * What the agent's CLI turn running in a conversation has spent so far, estimated — 0 where none runs (0.8.8): what a
   * mission's token limit reads before the CLI says what the prompt spent, at its end.
   */
  spentNow(agentId: string, gatewayId: string, chatId: string): number {
    return this.spending.of(agentId, cliSessionKey(gatewayId, chatId));
  }

  spent(agentId: string, gatewayId: string, chatId: string): void {
    this.onSpent?.(agentId, gatewayId, chatId);
  }

  /** Why an agent cannot answer now — its CLI missing, signed out, failing to start — or null. */
  unavailable(agentId: string): string | null {
    return this.reasons.get(agentId) ?? null;
  }

  /** Why the agent's CLI refused its last message, or null: said on its Brain tab and its account's card. */
  refused(agentId: string): string | null {
    return this.refusals.get(agentId) ?? null;
  }

  setRefused(agentId: string, reason: string | null): void {
    if (reason === null) this.refusals.delete(agentId);
    else {
      if (this.refusals.get(agentId) !== reason) log.warn("an external agent's CLI refused a message", { agent_id: agentId, reason });
      this.refusals.set(agentId, reason);
    }
  }

  /** The name of the CLI that answers the agent, as people read it: "Grok Build", not `grok`. */
  cliName(agent: LoadedAgent): string | null {
    const cli = agent.config.external?.cli;
    return cli ? (this.row(cli)?.name ?? cli) : null;
  }

  setUnavailable(agentId: string, reason: string | null, out = false): void {
    // A turn that found the CLI signed out, or answering again, is newer than what a check said.
    if ((this.reasons.get(agentId) ?? null) !== reason) this.checks.forget((agent) => agent === agentId);
    // Kept of the account it was: a restart starts the agent on its first account unless that is known to be signed out.
    if (reason && out) this.checks.outInTurn(agentId, this.rotation.accountOf(agentId), reason);
    this.noteUnavailable(agentId, reason);
  }

  private noteUnavailable(agentId: string, reason: string | null): void {
    if (reason) {
      if (this.reasons.get(agentId) !== reason) log.warn("an external agent cannot answer", { agent_id: agentId, reason });
      this.reasons.set(agentId, reason);
    } else this.reasons.delete(agentId);
  }

  /**
   * What an agent's CLI offered, let go: another answers it now, or none. Kept, the agent's page and its chats went on
   * naming the models and the efforts of the CLI before, until the new one had answered once. And what was last found
   * of its sign-in, which was the CLI before's on a profile of the same name: kept, the new CLI was not asked again
   * for some minutes, and its list of models stayed empty until its first message.
   */
  letGoOffered(agentId: string): void {
    this.noneOffered.delete(agentId);
    this.models.forget(agentId);
    this.efforts.forget(agentId);
    this.checks.forget((agent) => agent === agentId);
  }

  preset(chosen?: ExternalPermissions): ExternalPermissions {
    // Where the CLI is the agent's own user, Free in its folder is the default: the user's rights are the wall. Where
    // the agents share the daemon's user (a Mac, a container without theirs) there is no wall, the CLI reads the
    // database and the secret store, and the default is to ask before what is risky. A person who picks Free there
    // gets it: it asked as Risky did whatever was picked, a choice the page showed as taken and did not keep. The
    // page says what it means on such a server (`sharesUser`).
    // The orchestrator's is its pack's too, Free in its folder by default as any agent's on a coding CLI: a person who
    // set theirs up on a subscription was asked before every command of their own orchestrator and could not turn
    // that off. What it does ask is still an admin's alone to answer (`asksAdmin`).
    return chosen ?? (agentCommandsHaveOwnUsers() ? "folder" : "risky");
  }

  /** Whether the agents' CLIs run as the daemon's own user here: nothing holds one to its folder then. */
  sharesUser(): boolean {
    return !agentCommandsHaveOwnUsers();
  }

  /**
   * Whether an agent is the orchestrator: what its CLI asks is then an admin's alone to answer (`permission.ts`), and
   * it is told of the programs every agent runs, which are its to install (`instruction.ts`).
   */
  asksAdmin(agentId: string | undefined): boolean {
    return agentId !== undefined && this.deps.orchestrator?.() === agentId;
  }

  /**
   * Whether nothing asks before the agent deletes (0.8.8): its CLI in `folder`, where its user's rights are the limit,
   * and what the CLI still asks there the preset answers (`permission.ts`), a CLI with no mode for it too.
   */
  freeToDelete(agent: LoadedAgent | undefined): boolean {
    const external = agent?.config.external;
    return external !== undefined && this.preset(external.permissions) === "folder";
  }

  keptSession(agentId: string, key: string): string | undefined {
    return this.kept[`${agentId}|${key}`];
  }

  keepSession(agentId: string, key: string, sessionId: string, instructions: string | null): void {
    this.kept = { ...this.kept, [`${agentId}|${key}`]: sessionId };
    this.deps.sessions.save(this.kept);
    this.instructed.keep(`${agentId}|${key}`, instructions);
  }

  instructedWith(agentId: string, key: string): string | undefined {
    return this.instructed.of(`${agentId}|${key}`);
  }

  wrote(agentId: string, gatewayId: string, chatId: string): string[] {
    return this.deps.wrote?.(agentId, gatewayId, chatId) ?? [];
  }

  /**
   * Each of the agent's sessions let go at its conversation's next turn, none cut off (0.8.8): what they opened on is
   * no longer known. `agent reload` — config and instructions both — and a person's save of its MEMORY.md, which the
   * fingerprint leaves out (`writeInstruction`).
   */
  renew(agentId: string): void {
    this.instructed.forget((at) => at.startsWith(`${agentId}|`));
  }

  owes(agentId: string, key: string): boolean {
    return this.moved.owes(agentId, key);
  }

  /** A conversation ended — `/new`, `/reset`, a rollover, a delete — and its CLI sessions with it, kept or open: the asks' too. */
  forgetSession(agentId: string, gatewayId: string, chatId: string): void {
    for (const key of [cliSessionKey, askedSessionKey].map((of) => of(gatewayId, chatId))) {
      this.forgetKey(agentId, key);
      this.cuts.told(agentId, key);
    }
  }

  watchKey(agentId: string, key: string): KeyWatch {
    return this.watches.watch(`${agentId}|${key}`);
  }

  /** The same by the session's key: a chat's, or a helper's own (`TurnRequest.cliSession`). */
  forgetKey(agentId: string, key: string): void {
    this.contexts.forget(agentId, key);
    this.keptOwn.set(agentId, key, null);
    this.lent.forget(agentId, key);
    this.moved.forget(agentId, key);
    const open = this.watches.forgot(`${agentId}|${key}`) ? undefined : this.processes.holding(agentId, key)?.cli;
    const sessionId = open?.sessionOf(key);
    if (sessionId) this.ownWords.forget(ownKey(agentId, sessionId));
    open?.forget(key);
    this.instructed.forget((at) => at === `${agentId}|${key}`);
    if (!(`${agentId}|${key}` in this.kept)) return;
    this.kept = Object.fromEntries(Object.entries(this.kept).filter(([kept]) => kept !== `${agentId}|${key}`));
    this.deps.sessions.save(this.kept);
  }

  /** Told the processes a CLI started for a session it opened, where the conversation's work is followed (`session-groups.ts`). */
  born(agentId: string, gatewayId: string, chatId: string): ((pids: number[] | null) => void) | undefined {
    const name = this.deps.followed?.(gatewayId, chatId);
    return name ? (pids) => this.groups.follow(`${agentId}|${cliSessionKey(gatewayId, chatId)}`, name, pids) : undefined;
  }

  /** What a followed conversation's session left running, its work over and its session let go; null where it was not followed. */
  leftBy(agentId: string, gatewayId: string, chatId: string): Promise<SessionLeft | null> {
    return this.groups.left(`${agentId}|${cliSessionKey(gatewayId, chatId)}`);
  }

  lend(agentId: string, key: string, req: TurnRequest, deps: ExecutorDeps): () => void {
    // A CLI that sends every lent schema with each request is listed them folded (`CliRow.mcpEverySchema`).
    return this.lent.begin(agentId, key, req, deps, this.processes.current(agentId)?.cli.row.mcpEverySchema === true);
  }

  made(agentId: string, key: string): { page?: string; liveEdit?: string } | null {
    return this.lent.takeMade(agentId, key);
  }

  lends(agentId: string, key: string, tool: string): boolean {
    return this.lent.lendsCall({ agentId, key }, tool);
  }

  /**
   * Nouride's MCP server, as a session of this conversation is given it: only to a CLI that speaks MCP over HTTP, by
   * its handshake's word or its row's (`mcpHttp`), and only where this box serves HTTP — without either, the CLI works
   * without Nouride's tools.
   */
  mcpServers(agentId: string, key: string, connection: CliConnection): McpServer[] {
    const url = this.deps.mcpUrl?.();
    if (!url || !(connection.row.mcpHttp || connection.info?.agentCapabilities?.mcpCapabilities?.http)) return [];
    return [{ type: "http", name: this.lent.serverName(agentId, key, connection.row.mcpSharedServers === true), url, headers: this.lent.headers(agentId, key, connection.row.mcpEnvHeaders === true) }];
  }

  async keepPlan(key: { agentId: string; gatewayId: string; chatId: string }, steps: PlanStep[]): Promise<void> {
    await this.deps.keepPlan?.(key, "Current work", steps);
  }

  /** The agent's skills copied where its CLI reads them (`skills.ts`), one copy at a time per agent. */
  syncSkills(agent: LoadedAgent, row: CliRow, own?: (names: string[]) => void): Promise<string[]> {
    return this.skills.sync(agent, row, own);
  }

  /** Whether the agent's Nouride skills reach its CLI, and whether an account would bring them where they do not. */
  skillsReach(agent: LoadedAgent): { reach: boolean; account?: true } {
    return this.skills.reach(agent, agent.config.external ? this.row(agent.config.external.cli) : undefined);
  }

  /** A pack reloaded, a skill switched on or off on the Skills tab too: its skills copied now, where its CLI is there. */
  reloaded(agent: LoadedAgent): void {
    this.skills.reloaded(agent, agent.config.external ? this.row(agent.config.external.cli) : undefined);
  }

  /**
   * What the agent's CLI takes in a prompt besides text, as it said at its handshake — null for an agent no CLI
   * answers. Started for the asking: what a message's pictures are told depends on it, before the turn prompts. One
   * that will not start takes nothing; its turn says why.
   */
  async takes(agent: LoadedAgent): Promise<PromptTakes | null> {
    if (!agent.config.external) return null;
    return promptTakes(await this.connection(agent).then((cli) => cli.info, () => null));
  }

  /**
   * The agent's CLI, running: started on first use, started again when it exited or its pack changed what it runs — and
   * (0.8.11, RFC Part C §C.6) when the secrets it starts with changed, at a turn where nothing else of the agent is at
   * work. Its shell's environment is the one its process started with: a credential kept with `secret_save`, or set on
   * the Secrets page, reached it only when the process happened to start again. Its sessions reopen where the CLI keeps
   * them. Not while another turn works in one of its sessions, a session goes on by itself, or a command it left running
   * would end with it: a later turn starts it again. For another account it does not wait for that, where its CLI can run
   * on two at once: it starts one beside the first (`processes.ts`).
   */
  async connection(agent: LoadedAgent, model?: string): Promise<CliConnection> {
    return (await this.process(agent, model)).cli;
  }

  /**
   * The same, as the process it is. `take` is called with it in the step that decides on it: until a turn holds it,
   * another of the agent's turns could stop it for a process of its own.
   */
  private async process(agent: LoadedAgent, model?: string, take?: (process: CliProcess) => void): Promise<CliProcess> {
    const external = agent.config.external;
    if (!external) throw new Error(`${agent.config.id} is not an external agent`);
    const agentId = agent.config.id;
    const row = this.row(external.cli);
    if (!row) throw new Error(`${agentId}'s CLI "${external.cli}" is not one this install knows`);
    const held = this.updates.heldFor(row);
    if (held) throw new NourideError("external_agent", held, held);
    const who = { id: agentId, name: agent.config.displayName, external };
    const folder = launchFor({ row, profile: external.profile ?? "default", privateDir: this.privateDir(agentId), secrets: {} }).profileDir;
    for (;;) {
      const secrets = this.deps.secretsFor(agentId, [row.command, ...row.args]);
      // The account this turn runs on: the one it is on, or its next where that is at a limit for the turn's model. The
      // folder stays `profile`, the first; a CLI on another account is started again as one whose secrets changed is.
      // An agent with accounts to move between acts on what is known of the one it is on, and has it read again beside
      // the turn: a window used up since, elsewhere too, moves it before a message is refused there.
      if (model !== undefined && accountsOf(external).length > 1) this.useKnown(row, this.rotation.accountOf(agentId) ?? accountsOf(external)[0]!);
      const account = this.rotation.accountFor(row, who, model);
      // Its account's sign-in where it was signed in on the Models page: a newer one there starts its CLI again with it.
      // And the machine's groups its pack gives its user: a process keeps the groups it started with. The sign-in stays
      // last, where `keepSignIn` replaces it.
      const stamp = `${(agent.config.machineGroups ?? []).join(",")}|${secretsStamp(secrets)}|${account}|${row.sharedLogin ? "" : this.signIns.stamp(row, account)}`;
      // One of another CLI, or on another folder, is no longer the agent's.
      for (const one of this.processes.running(agentId)) if (one.cli.row.id !== row.id || one.cli.launch.profileDir !== folder) void one.cli.close();
      const running = this.processes.running(agentId);
      const current = running.find((one) => one === this.processes.current(agentId));
      // Not stopped with something at work in it; nor for another account while its CLI may have more to say of what ended.
      const stays = current !== undefined && (this.processes.inUse(current) || (current.account !== account && this.processes.owes(current, (this.deps.now ?? Date.now)())));
      const there = running.find((one) => one.stamp === stamp) ?? (stays && (current.account === account || !row.sharedLogin) ? current : undefined);
      if (there) {
        this.processes.turnsTo(there);
        this.rotation.goesTo(row, who, there.account, model);
        take?.(there);
        return there;
      }
      let starting = this.starting.get(agentId);
      if (starting && starting.stamp !== stamp) {
        // Another turn's, on what this one does not want: this one decides again once that is there.
        await starting.process.catch(() => undefined);
        continue;
      }
      if (!starting) {
        if (current && stays) log.info("an agent's CLI is started on another account, beside the one it ran on: something is at work in that one", { agent_id: agentId, cli: row.id, from: current.account, to: account });
        else if (current) {
          log.info("an external agent's CLI is started again: what it starts with changed (its secrets, its account, its sign-in or its user's groups)", { agent_id: agentId, cli: row.id });
          if (current.account !== account) this.moved.stops(current);
          void current.cli.close();
        }
        const takers: ((process: CliProcess) => void)[] = [];
        starting = { cli: row.id, stamp, takers, process: this.begin(row, who, model, { account, stamp, secrets }, takers) };
        this.starting.set(agentId, starting);
        const over = () => void this.starting.delete(agentId);
        starting.process.then(over, over);
      }
      if (take) starting.takers.push(take);
      return await starting.process;
    }
  }

  /** An agent's CLI started on an account, for its turns to go to from here: `takers` are given it before any other can. */
  private async begin(row: CliRow, agent: { id: string; external: ExternalAgentConfig }, model: string | undefined, { account, stamp, secrets }: { account: string; stamp: string; secrets: Record<string, string> }, takers: readonly ((process: CliProcess) => void)[]): Promise<CliProcess> {
    const agentId = agent.id;
    const profile = agent.external.profile ?? "default";
    // An account signed in on the Models page gives the agent its sign-in, written into its folder before the CLI
    // starts; one that was not leaves the agent's own, from its Brain tab (`account-sign-in.ts`).
    const target = row.profileEnv ? profileDirOf(ownFolder(this.privateDir(agentId)), row.id, profile) : ownFolder(this.privateDir(agentId));
    // The next account's sign-in goes over the last one's in that folder: what its CLI renewed there is taken first.
    if (this.given.get(agentId)?.account !== account) await this.keepSignIn(agentId).catch((err: unknown) => log.warn("could not keep the sign-in an agent's CLI renewed before it moved to another account", { agent_id: agentId, error: String(err) }));
    const given = row.sharedLogin ? [] : await this.signIns.copyIn(row, account, agentId, target);
    const lent = row.mcpEnvHeaders && this.deps.mcpUrl?.() ? this.lent.env(agentId) : {};
    const launch = launchFor({ row, profile, privateDir: ownFolder(this.privateDir(agentId)), secrets: { ...secrets, ...this.tokenEnv(row, account), ...lent }, given: given.length > 0 });
    const connection = new CliConnection(row, launch, agentId, this.deps.spawn ?? spawnLongLived, this.deps.now, this.deps.childrenOf ?? ownChildren);
    const left = this.processes.record();
    if (this.deps.authenticateMs !== undefined) connection.authenticateMs = this.deps.authenticateMs;
    connection.onOwnWords = (sessionId, update) => {
      // What a helper the CLI started does behind a turn is not the agent's word: it wakes no chat and is in no
      // turn. The agent's own, once the helper has ended, is.
      if (helpersUpdate(row.helper, update)) return;
      const key = ownKey(agentId, sessionId);
      const at = (this.deps.now ?? Date.now)();
      this.ownWords.heard(key, update);
      if (this.ownWords.unread(key)) left.wentOn(agentId, key, at);
      // It says what came of it: a stop from here cuts nothing of that session's off.
      if (update.sessionUpdate === "agent_message_chunk") left.reported(key, connection, at);
    };
    try {
      await connection.open();
    } catch (err) {
      await connection.close();
      // Said as the person reads it — not installed, not signed in, what it printed — and kept as the agent's status.
      const reason = unavailableReason(row, err, connection.stderrTail);
      this.setUnavailable(agentId, reason);
      throw new NourideError("external_agent", reason, reason, { cause: err });
    }
    const failed = await this.updates.checkVersion(row, connection);
    if (failed) {
      await connection.close();
      this.setUnavailable(agentId, failed);
      throw new NourideError("external_agent", failed, failed);
    }
    connection.parts = this.parts.started(row, launch.env, runCommand);
    const process: CliProcess = { cli: connection, account, stamp, secrets: hashedEach(secrets), left };
    this.processes.turnsTo(process);
    this.rotation.goesTo(row, agent, account, model);
    if (given.length > 0) this.given.set(agentId, { row, account, target, paths: given });
    else this.given.delete(agentId);
    for (const take of takers) take(process);
    return process;
  }

  /**
   * The CLI a turn prompts on (0.8.15, `fresh-secrets.ts`): where a secret changed since it started and another turn
   * still works in it, the turn waits for that one, so that the CLI starts again with it — up to `freshWaitMs` — and past
   * that goes on, told which variables its shell does not have yet. Not for a command the CLI left running: that may go
   * on for hours, and the turn is told at once instead.
   *
   * And where it is on an account at its limit, with another to go on with, that it cannot leave: its CLI has one account
   * at a time, whose sign-in is in the agent's folder, and something is at work in it. Sent there the message would only be
   * refused, so the turn waits however long that takes, and `waits` is told for what; one that may not wait is refused.
   *
   * Null for a turn that was stopped, or whose agent was put to sleep, before it had one: no CLI is started for it.
   */
  async forTurn(agent: LoadedAgent, turn: TurnThatWaits = {}, model?: string, waits?: (account: string, words: string) => Promise<void>): Promise<TurnCli | null> {
    const now = this.deps.now ?? Date.now;
    const deadline = now() + (this.deps.freshWaitMs ?? FRESH_WAIT_MS);
    const over = () => turn.signal?.aborted === true || turn.pause?.() === true;
    let told = false;
    while (!over()) {
      let blocked = false;
      let spent = null as string | null;
      let release = () => {};
      const { cli, account, secrets } = await this.process(agent, model, (at) => {
        blocked = at.cli.busy || at.cli.held;
        spent = model === undefined ? null : this.rotation.spentFor(at.cli.row, { external: agent.config.external! }, at.account, model);
        // One that is to wait holds nothing: another that waits beside it would take that for work.
        if (!spent) release = at.cli.hold();
      });
      const notYet = notStartedWith(secrets, this.deps.secretsFor(agent.config.id, [cli.row.command, ...cli.row.args]));
      if (!over() && !spent && (notYet.length === 0 || !blocked || this.processes.commandsOf(cli) > 0 || now() >= deadline)) return { cli, account, notYet, release };
      release();
      if (spent && !told && !over()) {
        told = true;
        // What was left running is read only while it runs: read once it has ended, it is let go of before its CLI has said what came of it.
        const left = this.processes.commandsOf(cli) > 0 ? this.leftNow(agent.config.id) : [];
        const words = `${spent} ${agent.config.displayName} moves to its next account once ${waitedFor(left, blocked, turn)}: ${cli.row.name} runs on one account at a time.`;
        if (!waits) throw new NourideError(ACCOUNTS_SPENT, words, words);
        await waits(account, `${words} This message waits until then.`);
      }
      await pause(FRESH_POLL_MS, turn.signal);
    }
    return null;
  }

  /** Whether this box can hold a CLI's session — what Agents → Add → External and `nouride agents scan` ask first. */
  room(): CliRoom {
    const bytes = this.deps.room?.() ?? 0;
    // A box that will not say what it has is not refused on a number it never gave.
    return { enough: bytes === 0 || bytes >= CLI_SESSION_BYTES, bytes, needs: CLI_SESSION_BYTES };
  }

  /**
   * Every CLI this install knows, as this box has it: installed or not, which version, and where that version stands
   * against the ones this Nouride was tested with and the newest out (0.8.24). `check` asks the registry now, where it is
   * otherwise asked once a day (`newest.ts`); only about the CLIs installed here.
   * A look takes what was last read, and it is read again behind that (`KeptScan`); `fresh` waits for the new read.
   */
  async scan(fresh = false, check = false): Promise<ScannedCli[]> {
    const clis = await this.scanned.read(fresh);
    this.parts.note(clis);
    return withStanding(clis, this.deps.newest, check, this.rows());
  }

  /** This host refuses the CLI's own sandbox, as the last scan read it (`ScannedCli.sandboxRefused`). */
  async ownSandboxRefused(row: CliRow): Promise<boolean> {
    return (await this.scanned.read()).some((cli) => cli.id === row.id && cli.sandboxRefused !== undefined);
  }

  /**
   * Start a sign-in of the agent's CLI on one of its profiles — the one it answers with unless another is named — or
   * show the one running. When it ends signed in, that profile's check is asked again; on the profile in use, the CLI
   * that was running is stopped so the next turn starts it with the new sign-in.
   */
  startLogin(agent: LoadedAgent, profile?: string): ProfileLogin {
    const agentId = agent.config.id;
    const running = this.logins.get(agentId);
    if (running?.login.running) return { ...running.login.view(), profile: running.profile };
    const external = agent.config.external;
    if (!external) throw new NourideError("external_agent", `${agentId} is not an external agent`);
    const row = this.row(external.cli);
    if (!row) throw new NourideError("external_agent", `${agentId}'s CLI "${external.cli}" is not one this install knows`);
    if (!row.login?.length) {
      const why = `${row.name} has no sign-in Nouride can run${row.loginNote ? `. ${row.loginNote}` : ""}`;
      throw new NourideError("external_agent", why, why);
    }
    const inUse = external.profile ?? "default";
    const on = profile ?? inUse;
    const launch = launchFor({ row, profile: on, privateDir: ownFolder(this.privateDir(agentId)), secrets: this.deps.secretsFor(agentId, [row.command, ...row.login]), args: row.login });
    const login = new CliLogin((this.deps.interactive ?? spawnInteractive)(launch.cmd, { cwd: launch.cwd, env: launch.env, agent: agentId }));
    this.logins.set(agentId, { login, profile: on });
    log.info("an external agent's sign-in started", { agent_id: agentId, cli: row.id, profile: on });
    const giveUp = setTimeout(contained(log, "could not stop a sign-in nobody finished", () => login.stop()), LOGIN_MS);
    void login.exited.then(
      async (code) => {
        clearTimeout(giveUp);
        log.info("an external agent's sign-in ended", { agent_id: agentId, cli: row.id, code, signed_in: login.signedIn });
        if (!login.signedIn) return;
        this.checks.forget((agent, profile) => agent === agentId && profile === on);
        await this.signIns.signedInItself(this.given.get(agentId), agentId, on);
        if (on !== inUse) return;
        this.setUnavailable(agentId, null);
        await this.processes.stop(agentId, on);
      },
      () => clearTimeout(giveUp),
    ).catch((err: unknown) => log.warn("could not restart a CLI after its sign-in", { agent_id: agentId, error: String(err) }));
    return { ...login.view(), profile: on };
  }

  /** The agent's sign-in as it stands, or null where none was started since the daemon did. */
  login(agentId: string): ProfileLogin | null {
    const kept = this.logins.get(agentId);
    return kept ? { ...kept.login.view(), profile: kept.profile } : null;
  }

  /**
   * What the person sent back: a line for the sign-in — or, where it is the address of a page on this box the sign-in
   * sent the browser to (`callback.ts`), that page opened here, where the CLI is waiting for it.
   */
  async answerLogin(agentId: string, text: string): Promise<ProfileLogin> {
    const kept = this.logins.get(agentId);
    if (!kept) throw new NourideError("external_agent", `${agentId} has no sign-in running`, "No sign-in is running.");
    if (!kept.login.running) throw new NourideError("external_agent", "the sign-in has ended", "The sign-in has ended.");
    const address = returnAddress(text, kept.login.view().output);
    if (address) kept.login.say(await (this.deps.openOnBox ?? openOnBox)(address));
    else kept.login.answer(text);
    return { ...kept.login.view(), profile: kept.profile };
  }

  stopLogin(agentId: string): void {
    this.logins.get(agentId)?.login.stop();
  }

  /** Whether the account an agent's CLI runs on has had its sign-in renewed by another agent's since that CLI started. */
  signInRenewed(agentId: string): boolean {
    const given = this.given.get(agentId);
    return given !== undefined && this.signIns.renewedSince(given.row, given.account, agentId);
  }

  /**
   * After a turn: what the agent's CLI changed of its account's sign-in in its folder (a token it refreshed), kept as the
   * account's, so the next CLI to start on it takes the newest. This CLI's own start moves with it: it is not started
   * again for a refresh of its own.
   */
  async keepSignIn(agentId: string): Promise<void> {
    const given = this.given.get(agentId);
    if (!given || signsInOver(given, this.logins.get(agentId))) return;
    const changed = await this.signIns.copyBack(given.row, given.account, agentId, given.target, given.paths);
    if (changed.length === 0) return;
    log.info("an account's sign-in, changed by an agent's CLI, kept as the account's", { agent_id: agentId, cli: given.row.id, account: given.account, files: changed.length });
    const at = this.processes.current(agentId);
    if (at) at.stamp = `${at.stamp.slice(0, at.stamp.lastIndexOf("|"))}|${this.signIns.stamp(given.row, given.account)}`;
  }

  /** A shared account's token, as the variable its CLI reads — for an agent on that account; none for any other. */
  private tokenEnv(row: CliRow, account: string): Record<string, string> {
    const token = this.accounts.token(row, account);
    return token && row.sharedLogin ? { [row.sharedLogin.env]: token } : {};
  }

  /**
   * Every CLI with its accounts and the agents on each, for the Models page, answered at once: each agent's sign-in as
   * last found on the account it answers with, asked again behind where that no longer stands. `fresh` (Check again)
   * asks every one again, and the registry too.
   */
  async accountList(agents: readonly LoadedAgent[], fresh = false): Promise<CliAccountsView[]> {
    const views = this.accounts.list(this.rows(), await this.scan(fresh, fresh), agents, (agent) => this.checks.glance(agent, agent.config.external?.profile ?? "default", fresh), this.rotation, (agentId) => this.refused(agentId));
    // A version that failed its check, with the one before offered back on its card.
    return views.map((view) => ({ ...view, ...(this.updates.wayBack(view.id) ? { wayBack: this.updates.wayBack(view.id)! } : {}) }));
  }

  /**
   * Sign a shared account in, or show the sign-in running: the CLI's `sharedLogin` words in a terminal, keyed
   * `@<cli>/<account>` beside the agents' own. Its token never reaches the page; once it ends signed in the token is
   * kept, and the CLIs of the agents on the account start again with it — and audited, with `actor`, who started it:
   * the CLI and the account, never the token or any part of it.
   */
  startAccountLogin(cli: string, account: string, actor: string): ProfileLogin {
    const key = `@${cli}/${account}`;
    const running = this.logins.get(key);
    if (running?.login.running) return { ...running.login.view(), profile: account };
    const row = this.row(cli);
    if (!row?.sharedLogin && !row?.login?.length) {
      const why = `${row?.name ?? cli} has no sign-in Nouride can run${row?.loginNote ? `. ${row.loginNote}` : ""}`;
      throw new NourideError("external_agent", why, why);
    }
    if (!row.sharedLogin) return this.startFilesLogin(row, account, actor);
    const home = join(this.deps.workspaceDir(), ".cli-sign-in", `${cli}-${account}`);
    const launch = accountLaunch(row, home);
    const login = new CliLogin((this.deps.interactive ?? spawnInteractive)(launch.cmd, { cwd: launch.cwd, env: launch.env }), row.sharedLogin.tokenPrefix);
    this.logins.set(key, { login, profile: account });
    log.info("a coding-CLI account's sign-in started", { cli, account });
    const giveUp = setTimeout(contained(log, "could not stop a sign-in nobody finished", () => login.stop()), LOGIN_MS);
    void login.exited
      .then(async (code) => {
        clearTimeout(giveUp);
        const token = login.token();
        log.info("a coding-CLI account's sign-in ended", { cli, account, code, token_kept: Boolean(token && login.signedIn) });
        removePath(home);
        if (!login.signedIn || !token) return;
        await this.accounts.keepToken(row, account, token);
        this.deps.audit?.record({ action: "cli_account_signed_in", actor, details: { cli, account } });
        // Every check of this account is older than its sign-in, and its agents' CLIs started without it.
        this.checks.forget((_agent, profile) => profile === account);
        for (const one of this.processes.running()) if (one.cli.row.id === cli && one.account === account) await one.cli.close();
      })
      .catch((err: unknown) => log.warn("could not keep an account's sign-in", { cli, account, error: String(err) }));
    return { ...login.view(), profile: account };
  }

  /**
   * An account of a CLI whose sign-in is files, signed in here (`account-sign-in.ts`): its `login` words as the daemon's
   * user, in a HOME made for this sign-in. Once it ends signed in, with something written there, that HOME is the
   * account's, over the one before, and the agents on it take it at their CLI's next start. One that does not leaves the
   * account as it was.
   */
  private startFilesLogin(row: CliRow, account: string, actor: string): ProfileLogin {
    const key = `@${row.id}/${account}`;
    const signing = `${this.signIns.home(row.id, account)}.signing`;
    removePath(signing);
    const launch = accountLaunch(row, signing, row.login ?? []);
    const login = new CliLogin((this.deps.interactive ?? spawnInteractive)(launch.cmd, { cwd: launch.cwd, env: launch.env }));
    this.logins.set(key, { login, profile: account });
    log.info("a coding-CLI account's sign-in started", { cli: row.id, account });
    const giveUp = setTimeout(contained(log, "could not stop a sign-in nobody finished", () => login.stop()), LOGIN_MS);
    void login.exited
      .then(async (code) => {
        clearTimeout(giveUp);
        const signedIn = login.signedIn && signInFiles(row, signInRoot(row, signing)).length > 0;
        log.info("a coding-CLI account's sign-in ended", { cli: row.id, account, code, signed_in: signedIn });
        if (!signedIn) return removePath(signing);
        this.signIns.replace(row.id, account, signing);
        this.accounts.add(row.id, account);
        this.deps.audit?.record({ action: "cli_account_signed_in", actor, details: { cli: row.id, account } });
        this.checks.forget((_agent, profile) => profile === account);
      })
      .catch((err: unknown) => log.warn("could not keep an account's sign-in", { cli: row.id, account, error: String(err) }));
    return { ...login.view(), profile: account };
  }

  /**
   * The agent's profiles for its CLI, the one in use first, each with whether it is signed in, each answer waited
   * for. One at a time: each check starts the CLI on its profile, a few hundred MB. A CLI whose profile is its HOME
   * has the one.
   */
  async profiles(agent: LoadedAgent, fresh = false): Promise<CliProfile[]> {
    const profiles: CliProfile[] = [];
    for (const profile of this.profileNames(agent)) profiles.push({ ...profile, ...(await this.checks.ask(agent, profile.name, fresh)) });
    return profiles;
  }

  /**
   * What the agent's CLI offers, asked of it where nothing is listed yet: the sign-in check on the profile in use opens a
   * session, calls no model, and keeps what it offers, as a CLI set on an agent is asked at once (`answered-by.ts`).
   * After `agents update` the lists are let go until a session lists them again, and a mission's model was taken as
   * written meanwhile. Waited for at most `waitMs`; then what is there. A CLI that offers none is asked once, not every
   * ten minutes for good, until another CLI or another version of it answers.
   */
  async offeredNow(agent: LoadedAgent, waitMs: number): Promise<CliModel[]> {
    const listed = this.models.of(agent.config.id);
    if (listed.length > 0 || !agent.config.external || this.noneOffered.has(agent.config.id)) return listed;
    const asked = this.checks.ask(agent, agent.config.external.profile ?? "default", false);
    const stop = AbortSignal.timeout(waitMs);
    // Remembered only where the CLI answered signed in: signed out, held by an update or not installed, it is asked
    // again once that is put right, not left with an empty picker until its first message.
    const answered = await new Promise<boolean>((resolve) => {
      stop.addEventListener("abort", () => resolve(false), { once: true });
      asked.then((found) => resolve(found.signedIn === true), () => resolve(false));
    });
    const now = this.models.of(agent.config.id);
    if (answered && now.length === 0) this.noneOffered.add(agent.config.id);
    return now;
  }

  /**
   * The same list at once, for a page: each as last found, and one whose answer no longer stands asked again behind
   * it (`SignInChecks.glance`), saying `checking` until that lands.
   */
  profilesNow(agent: LoadedAgent, fresh = false): CliProfile[] {
    return this.profileNames(agent).map((profile) => ({ ...profile, ...this.checks.glance(agent, profile.name, fresh) }));
  }

  private profileNames(agent: LoadedAgent): Pick<CliProfile, "name" | "inUse">[] {
    const external = agent.config.external;
    if (!external) throw new NourideError("external_agent", `${agent.config.id} is not an external agent`);
    const inUse = external.profile ?? "default";
    const row = this.row(external.cli);
    // Its own sign-in folders, and the accounts added on the Models page — any of which it may pick.
    const names = row?.profileEnv ? [...new Set([...profileNames(this.privateDir(agent.config.id), row.id, inUse), ...this.accounts.names(row.id)])] : [inUse];
    return names.map((name) => ({ name, inUse: name === inUse }));
  }

  /**
   * Whether the CLI is signed in on a profile: its status words where its row has them, run as the agent on that
   * profile; then a session opened in the agent's folder, which a signed-out CLI refuses — no model is called. On the
   * profile in use it is the agent's own CLI, kept running as after a turn, and what it offers is kept for the model
   * field; another profile's is started for the check and stopped after it.
   */
  private async probe(agent: LoadedAgent, profile: string): Promise<Pick<CliProfile, "signedIn" | "reason">> {
    const agentId = agent.config.id;
    const row = this.row(agent.config.external?.cli ?? "");
    if (!row) return { signedIn: null, reason: `${agentId}'s CLI is not one this install knows` };
    const inUse = profile === (agent.config.external?.profile ?? "default");
    if (row.status?.length) {
      const said = await this.status(row, agentId, profile);
      if (said.signedIn !== true) {
        if (inUse && said.signedIn === false) this.noteUnavailable(agentId, said.reason);
        return said;
      }
      if (!inUse) return said;
    }
    let connection: CliConnection | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      connection = inUse ? await this.connection(agent) : await this.started(row, agentId, profile);
      const late = new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new Error(`it did not open a session in ${PROBE_MS / 1000} s`)), PROBE_MS);
      });
      const opened = await Promise.race([connection.probe(this.privateDir(agentId)), late]);
      const offered = inUse ? offeredModels(opened) : null;
      if (offered) this.models.keep(agentId, offered);
      if (inUse) this.noteUnavailable(agentId, null);
      return { signedIn: true, reason: null };
    } catch (err) {
      // `connection()` says why in its own words, the CLI's refusal its cause.
      const cause = err instanceof NourideError && err.cause !== undefined ? err.cause : err;
      const out = signedOut(row, cause);
      const reason = err instanceof NourideError ? err.message : unavailableReason(row, err, connection?.stderrTail ?? []);
      if (inUse && out) this.noteUnavailable(agentId, reason);
      return { signedIn: out ? false : null, reason };
    } finally {
      clearTimeout(timer);
      if (!inUse) await connection?.close();
    }
  }

  /** The row's status words, run as the agent on the profile: exit 0 signed in, a missing program not installed. */
  private async status(row: CliRow, agentId: string, profile: string): Promise<Pick<CliProfile, "signedIn" | "reason">> {
    const launch = launchFor({ row, profile, privateDir: ownFolder(this.privateDir(agentId)), secrets: { ...this.deps.secretsFor(agentId, [row.command, ...(row.status ?? [])]), ...this.tokenEnv(row, profile) }, args: row.status ?? [] , given: this.signIns.signedIn(row, profile) });
    try {
      // What it prints may name the account: only the exit is read.
      const out = await (this.deps.run ?? runCommand)(launch.cmd, { cwd: launch.cwd, env: launch.env, timeoutMs: PROBE_MS, maxOutputBytes: 4096, agent: agentId });
      if (out.exitCode === 0) return { signedIn: true, reason: null };
      if (out.exitCode === 127) return { signedIn: null, reason: unavailableReason(row, new Error("exit code 127"), []) };
      return { signedIn: false, reason: `${row.name} is not signed in. Sign in on the agent's Brain tab` };
    } catch (err) {
      return { signedIn: null, reason: unavailableReason(row, err, []) };
    }
  }

  /** The CLI on a profile the agent does not answer with, started for a check. */
  private async started(row: CliRow, agentId: string, profile: string): Promise<CliConnection> {
    const launch = launchFor({ row, profile, privateDir: ownFolder(this.privateDir(agentId)), secrets: { ...this.deps.secretsFor(agentId, [row.command, ...row.args]), ...this.tokenEnv(row, profile) } , given: this.signIns.signedIn(row, profile) });
    const connection = new CliConnection(row, launch, agentId, this.deps.spawn ?? spawnLongLived, this.deps.now);
    try {
      await connection.open();
      return connection;
    } catch (err) {
      await connection.close();
      throw new NourideError("external_agent", unavailableReason(row, err, connection.stderrTail), undefined, { cause: err });
    }
  }

  /** Stop the CLIs no prompt has used for the idle time, and those no turn goes to any more once nothing is at work in them. */
  async stopIdle(now = (this.deps.now ?? Date.now)()): Promise<number> {
    return await this.processes.stopIdle(now);
  }

  /** The CLIs a restart waits for, as for a background job (0.8.6): stopped, a CLI takes its commands with it. */
  working(now = (this.deps.now ?? Date.now)()): { id: string; command: string; startedAt: number }[] {
    return this.processes.working(now);
  }

  commandsOf(connection: CliConnection): number {
    return this.processes.commandsOf(connection);
  }

  leftRunning(agentId: string, key: string, left: PromptLeft & { cli: CliConnection }): void {
    this.processes.of(left.cli)?.left.note(agentId, key, left);
  }

  promptRuns(cli: CliConnection, key: string, at: number, ended: boolean, place?: Pick<OwnChat, "gatewayId" | "chatId">): void {
    const left = this.processes.of(cli)?.left;
    if (ended) left?.promptEnded(cli.agentId, key, at);
    else left?.promptStarted(cli.agentId, key, at, place);
  }

  /**
   * The commands a chat's CLI sessions left running that still run, each a row for the chat (`left-running.ts`), and
   * the helpers of the CLI's own at work in them (`own-helpers.ts`).
   */
  leftIn(gatewayId: string, chatId: string): CommandLeft[] {
    return this.processes.leftIn(gatewayId, chatId, (this.deps.now ?? Date.now)(), (key) => this.ownWords.chatOf(key)).map((left) => this.shownLeft(left));
  }

  /** The same of every conversation, for one agent or all: what Helpers lists and an agent's status counts. */
  leftNow(agentId?: string): CommandLeft[] {
    return this.processes.leftNow(agentId, (this.deps.now ?? Date.now)()).map((left) => this.shownLeft(left));
  }

  /** A row of what was left running as a page may show it: its line masked of every credential the CLI could have met, as what the CLI says is, and cut to a line. */
  private shownLeft(left: CommandLeft): CommandLeft {
    return { ...left, line: clip(new KeptMasked(() => this.known(left.agentId)).whole(left.line), LEFT_LINE) };
  }

  /** The chats whose CLI's command the last process was stopped with — taken at the start, to be told. */
  interrupted(): OwnChat[] {
    return this.processes.interrupted();
  }

  /**
   * One agent's CLI stopped where nothing of the agent is at work in it, as a quiet one is, to start again at its next
   * message as its user is now: a group of the machine's given or taken away reaches a process only when it starts. At
   * work, it is left, and `connection` starts it again at the agent's first turn where it is not.
   */
  async restartIdle(agentId: string): Promise<"now" | "next-turn" | "none"> {
    const current = this.processes.current(agentId);
    if (!current || current.cli.closed) return "none";
    if (this.processes.inUse(current)) return "next-turn";
    await this.processes.end(current);
    log.info("an external agent's CLI was stopped: its user's groups changed", { agent_id: agentId, cli: current.cli.row.id });
    return "now";
  }

  /** Stop one agent's CLI — its pack changed, it was put to sleep. */
  async stop(agentId: string): Promise<void> {
    await this.processes.stop(agentId);
  }

  async stopAll(): Promise<void> {
    for (const { login } of this.logins.values()) login.stop();
    await Promise.all(this.processes.running().map((one) => one.cli.close()));
  }

  /** The idle sweep, every minute. */
  start(): ReturnType<typeof setInterval> {
    // What is installed, read as the daemon starts and not at the first look at a page that lists it. Not where no CLI
    // fits: each is asked its version at once, a Node process of 60 to 75 MiB under the daemon's own limit, and at 96
    // and 112 MiB with two CLIs installed that took the daemon down seconds after it was ready, for CLIs never offered.
    if (this.room().enough) void this.scan().catch((err: unknown) => log.warn("could not read which coding CLIs are installed", { error: String(err) }));
    return setInterval(contained(log, "could not stop the idle external agents' CLIs", () => this.stopIdle()), 60_000);
  }

  private privateDir(agentId: string): string {
    return privateWorkspace(this.deps.workspaceDir(), agentId);
  }

  /**
   * The agent's CLI starts with the agent's folder as its HOME because its account's sign-in is given to it: the
   * account it is on, or will start on, was signed in on the Models page (`connection`, `launchFor`).
   */
  private signInGiven(agent: LoadedAgent, row: CliRow): boolean {
    const external = agent.config.external;
    const account = this.rotation.accountOf(agent.config.id) ?? (external ? accountsOf(external)[0] : undefined);
    return account !== undefined && !row.sharedLogin && this.signIns.signedIn(row, account);
  }
}

/** The secrets a CLI starts with, as one hash of their names and values: compared, never kept as they are (0.8.11). */
function secretsStamp(secrets: Record<string, string>): string {
  return sha256Text(JSON.stringify(Object.entries(secrets).sort(([a], [b]) => a.localeCompare(b))));
}
