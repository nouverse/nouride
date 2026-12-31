/**
 * The HTTP surface: accounts, the setup wizard, config editing, and the app the server serves.
 *
 * Last in the boot order on purpose. The port was bound at the start of boot (`bindWebServer`), but it
 * answers only "starting" until this hands it the app — and everything the app can reach must already
 * exist by then: an account created after the app went live is an account the first request could
 * arrive before.
 */

import type { StateRows } from "@/commons/daemon-state.store.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import type { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { NotesPort } from "@/modules/notes/store.ts";
import type { McpCatalog } from "@/modules/mcp-registry/index.ts";
import type { McpLogins } from "@/modules/mcp-oauth/index.ts";
import type { Licenses } from "@/modules/license/index.ts";
import { whatNamesASecret } from "@/boot/pack-secrets.ts";
import { retireGateway } from "@/boot/retire-gateway.ts";
import { requestRestart } from "@/boot/restart.ts";
import { proHere } from "@/boot/license.ts";
import { type AppDoor, mcpSurface } from "@/boot/mcp-surface.ts";
import { scriptFacts } from "@/boot/proposals.ts";
import { tryCommand } from "@/modules/cron/try-step.ts";
import { TURN_GIVEN_TOOLS } from "@/modules/tools/registry.ts";
import { heldBack } from "@/modules/transfer/held.ts";
import { createLogger, type GlobalConfig } from "@nouride/shared";
import type { Memory } from "@/modules/memory/index.ts";
import type { MemoryPass } from "@/boot/memory-pass.ts";
import type { SecretStore } from "@nouride/secrets";
import type { SqliteDb } from "@nouride/runtime";
import type { AgentRegistry } from "@nouride/persona";
import type { ProjectSkills } from "@nouride/persona";
import { defaultConfigPath } from "@/modules/config/global/index.ts";
import { dashboardLink } from "@/modules/web/links.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { DaemonContext } from "@/commons/context.ts";
import type { LogBuffer } from "@/commons/log-buffer.ts";
import type { LogsPort } from "@/commons/logs.store.ts";
import type { Notifier } from "@/commons/notify.ts";
import type { AccessPort } from "@/modules/access/access.store.ts";
import type { OpenDoorStore } from "@/modules/access/open-door.store.ts";
import type { CronScheduler } from "@/modules/cron/scheduler.ts";
import type { CronPort } from "@/modules/cron/cron.store.ts";
import { BotProfiles } from "@/modules/gateways/bot-profile.ts";
import type { LocalGateway } from "@/modules/gateways/local.ts";
import type { JobsPort } from "@/modules/jobs/jobs.store.ts";
import type { ProviderRegistry } from "@/modules/llm/providers.ts";
import type { UsagePort } from "@/modules/llm/usage.store.ts";
import type { Pipeline } from "@/modules/pipeline/index.ts";
import type { ReflectionEngine } from "@/modules/reflection/index.ts";
import { createSkillHub, type SkillsCatalog } from "@/modules/skills-hub/index.ts";
import type { Tool } from "@nouride/shared";
import type { SessionsPort } from "@/modules/sessions/sessions.store.ts";
import type { TurnsPort } from "@/modules/turns/turns.store.ts";
import type { EventsPort } from "@/modules/events/events.store.ts";
import type { ChatEventsPort } from "@/modules/chat-events/chat-events.store.ts";
import { ConversationPinStore } from "@/modules/sessions/conversation-pins.store.ts";
import { RoomPinStore } from "@/modules/rooms/room-pins.store.ts";
import type { RoomsPort } from "@/modules/rooms/rooms.store.ts";
import type { RoomMessagesPort } from "@/modules/chat-events/room-messages.store.ts";
import type { ChatAttachmentsPort } from "@/modules/attachments/chat-attachments.store.ts";
import type { UploadStore } from "@/modules/web/control/uploads.ts";
import { FileService } from "@/modules/setup/files.ts";
import type { SkillRoots } from "@/modules/setup/skill-roots.ts";
import type { AgentCopies } from "@/modules/setup/agent-copies.ts";
import type { Folders } from "@/modules/setup/folders.ts";
import type { MachineGroups } from "@/modules/setup/machine-groups.ts";
import type { SettingKeys } from "@/modules/config/by-key/index.ts";
import { SetupService } from "@/modules/setup/service.ts";
import type { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import type { AutoApprovePort } from "@/modules/tools/auto-approve.store.ts";
import type { GrantsPort } from "@/modules/tools/grants.store.ts";
import type { McpManager } from "@/modules/tools/mcp.ts";
import type { ApprovalReach } from "@/modules/tools/reachability.ts";
import type { ToolGrantsPort } from "@/modules/tools/tool-grants.store.ts";
import { ensureInitialAdmin, firstRunBanner } from "@/modules/users/bootstrap.ts";
import { personForEachAccount } from "./account-people.ts";
import type { GatewayPort } from "@/boot/gateway-switch.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { DeviceTokenStore } from "@/modules/users/devices.store.ts";
import { ensureControlToken, mountControlRoutes } from "@/modules/web/control/index.ts";
import { resolveOauthSupport } from "@/modules/users/oidc.ts";
import { mountHooks } from "@/modules/web/hooks.ts";
import { mountArtifactGuest } from "@/modules/web/artifact-guest.ts";
import { startShares } from "@/modules/web/control/artifact-share-start.ts";
import { HookTests } from "@/modules/web/hook-reach.ts";
import type { ProposalCards } from "@/modules/cron/proposal-cards.ts";
import { AppSignInStore } from "@/modules/mcp-server/sign-in.store.ts";
import { AppSignIn } from "@/modules/mcp-server/sign-in.ts";
import { mountMcp } from "@/modules/web/mcp/index.ts";
import { mountSignIn } from "@/modules/web/mcp/sign-in.ts";
import { mountAgentMcp } from "@/modules/web/mcp/agent.ts";
import type { SessionKeyPort } from "@/modules/mcp-server/session-keys.store.ts";
import type { McpTokenPort } from "@/modules/mcp-server/tokens.store.ts";
import { VERSION } from "@/commons/version.ts";
import type { WebServer } from "@/modules/web/server.ts";
import { LLM_GATEWAY_PREFIX, mountLlmGateway } from "@/modules/web/llm-gateway.ts";
import type { SupervisorInfo } from "@/service/supervisor.ts";
import { localIPv4Addresses } from "@nouride/runtime";
import { BackgroundTurns } from "@/modules/turns/background-turns.store.ts";
import { TurnInspector } from "@/modules/turns/inspection.store.ts";
import { OpenStreams } from "@/modules/web/control/streams.ts";
import type { AgentUsersBoot } from "@/boot/agent-users.ts";

const log = createLogger("daemon");

export interface ControlPlane {
  settings: SettingsService;
  server: WebServer["server"] | undefined;
  /** The event streams open on it, for the shutdown to end before it stops the server. */
  streams: OpenStreams;
}

export async function startControlPlane(deps: {
  /** The port, bound at the start of boot — absent when `[dashboard] enabled = false`. */
  web?: WebServer;
  /**
   * A first-run password already generated and lent to the bundled gateway, so this account is
   * created with the same one — see `seedSharedInitialAdmin`.
   */
  initialAdminPassword?: string;
  /**
   * The LLM gateway this build carries, on or off (`boot/gateway-switch.ts`): its dashboard is the LLM Gateway page
   * (`web/llm-gateway.ts`), the setup wizard connects the daemon to it without a typed key, and either turns it on.
   * The first-run banner says the credential reaches it too, when it came up with this boot.
   */
  gateway?: GatewayPort;
  ctx: DaemonContext;
  db: SqliteDb;
  /** Nouverse's MCP catalog, for the Explore tab and `nouride mcp search` (0.7.19). Undefined: turned off. */
  mcpCatalog?: McpCatalog | undefined;
  /** Nouverse's skills catalog, asked first by Explore on Skills and `nouride skills search`. Undefined: turned off. */
  skillsCatalog?: SkillsCatalog | undefined;
  /** Remote MCP servers' logins, for Connect on the MCP page and `nouride mcp login` (0.7.19). */
  mcpLogins?: McpLogins;
  config: GlobalConfig;
  configSource: string | null;
  secrets: SecretStore;
  registry: AgentRegistry;
  providers: ProviderRegistry;
  pipeline: Pipeline;
  approvals: SqliteApprovalGate;
  grants: GrantsPort;
  toolGrants: ToolGrantsPort;
  access: AccessPort;
  /** What strangers used of an open agent today, for its page (`web/control/agent-open.ts`). */
  openDoor: Pick<OpenDoorStore, "today" | "names">;
  /** What is remembered about people — the Memory routes (`nouride memory`). */
  memory: Memory;
  /** Memory's nightly pass: run on demand, reported on, and the model call forgetting someone needs. */
  memoryPass: Pick<MemoryPass, "run" | "status" | "ask">;
  jobs: JobsPort;
  notifier: Notifier;
  audit: AuditPort;
  logs: LogBuffer;
  /** The same lines on disk, for System Logs. */
  logStore: LogsPort;
  mcp: McpManager;
  reach: ApprovalReach;
  /** One store for the tokens: `/mcp` reads it, the MCP server routes make and revoke them. */
  mcpTokens: McpTokenPort;
  /** The keys the hooks of those apps save sessions by: made by the routes, asked for at `/mcp`. */
  sessionKeys: SessionKeyPort;
  /** The way in for the apps those tokens are held by (`mcp-surface.ts`). */
  apps: AppDoor;
  projectSkills: ProjectSkills;
  /** An agent's skill roots, for its Skills page and `nouride agent skill-root add|rm` (0.8.24). */
  skillRoots: SkillRoots;
  /** The folders an agent works in beside its own, for its Folders card and `nouride agent folder add|rm|list`. */
  folders: Folders;
  /** The sites agents are signed in to, for the Sign-ins on the Secrets page. */
  agentCopies: AgentCopies;
  /** The machine's groups an agent's user is given, for `nouride agent machine-group add|rm|list`. */
  machineGroups: MachineGroups;
  /** The install's settings and each agent's own by their key, for `nouride config get`. */
  settingKeys: SettingKeys;
  /** `skills/` beside the executable, so `/skills` lists built-in skills the same way the loader does. */
  builtinSkillsDir: string | undefined;
  autoApprove: AutoApprovePort;
  sessions: SessionsPort;
  /** Each conversation's work notes, for the chat page's Notes panel (`routes/notes.ts`). */
  notes?: NotesPort;
  /** The missions, for the Missions page and `nouride mission` (`routes/missions.ts`). */
  missions?: Missions;
  /** External agents' CLIs, for an agent's Brain tab and `nouride agents scan|login`. */
  externalAgents?: ExternalAgents;
  /** The agents' users on the machine, for deleting an agent (`web/control/agent-delete.ts`). */
  agentAccounts?: Pick<AgentUsersBoot, "remove" | "own">;
  /** The daemon's own state rows (0.8.18): what the last boot advised, which the Overview lists. */
  state?: StateRows;
  turns: TurnsPort;
  /** What turns do, as one stream — `GET /events`, followed or paged. */
  events: EventsPort;
  /** Things that happened *to* a conversation — see `ChatEventStore`. */
  chatEvents: ChatEventsPort;
  /** Who is in a room, where the daemon owns that answer — see `RoomStore`. */
  rooms: RoomsPort;
  /** What people said in a room — see `RoomMessageStore`. */
  roomMessages: RoomMessagesPort;
  attachmentIndex: ChatAttachmentsPort;
  uploads: UploadStore;
  usage: UsagePort;
  cron: CronPort;
  scheduler: CronScheduler;
  /** Proposed jobs' cards in the chats they were asked in (0.8.0): answered from the dashboard, a card follows. */
  proposals?: Pick<ProposalCards, "settled">;
  localGateway: LocalGateway | undefined;
  supervisorInfo: SupervisorInfo;
  /** The License page's service (`boot/license.ts`). */
  licenses: Licenses;
  /** Skill drafts and the two decisions on them — the dashboard's half of the RSI gate. */
  reflection: ReflectionEngine;
  /**
   * Every tool this build registered, for the first agent the setup wizard creates.
   *
   * The live map rather than a list: a tool added later is offered to the next agent created, with
   * nothing to remember. See `FALLBACK_TOOLS` in `setup/service.ts` for the path that has no
   * registry to ask.
   */
  builtinTools: Map<string, Tool>;
}): Promise<ControlPlane> {
  /**
   * Does this build carry the external sign-in flow?
   *
   * Resolved once, here, before anything can be served. `/setup/state` is a
   * synchronous handler and a dynamic import is not — so the question is
   * answered while nothing is listening, and the routes read a cached boolean.
   *
   * In every edition but `--pro` the module is externalised out of the
   * artefact and this is false. That is not a failure: it is the build.
   */
  await resolveOauthSupport();

  const {
    ctx,
    db,
    config,
    configSource,
    secrets,
    registry,
    providers,
    pipeline,
    approvals,
    grants,
    toolGrants,
    access,
    memory,
    memoryPass,
    jobs,
    notifier,
    audit,
    logs,
    logStore,
    mcp,
    reach,
    projectSkills,
    builtinSkillsDir,
    autoApprove,
    sessions,
    notes,
    turns,
    events,
    chatEvents,
    rooms,
    roomMessages,
    attachmentIndex,
    uploads,
    usage,
    cron,
    scheduler,
    proposals,
    localGateway,
    supervisorInfo,
    reflection,
    builtinTools,
    mcpTokens,
    sessionKeys,
  } = deps;
  const source = configSource;
  // The webhook tests in flight: sent from the Webhooks page through the public address, counted by the hook route.
  const hookTests = new HookTests();
  // The apps that sign in by themselves: they ask on `/mcp`'s side, and an admin answers on the dashboard's.
  const appSignIn = new AppSignIn({ store: new AppSignInStore(db), tokens: mcpTokens, audit });

  const controlToken = config.control.enabled
    ? await ensureControlToken(config.daemon.dataDir)
    : undefined;

  // Accounts exist whenever the dashboard is served: a browser cannot present the control token, so
  // without an account there is no way into the UI at all. Created before the server starts, so the
  // first request can never arrive at a half-initialised instance.
  const users = config.dashboard.enabled ? new UserStore({ db, audit, pro: proHere(ctx) }) : undefined;
  const bootstrap = users
    ? await ensureInitialAdmin(users, process.env, deps.initialAdminPassword)
    : undefined;

  /**
   * Which file is this daemon's config, answered once.
   *
   * Three consumers below need it, and the two that derived their own answer drifted apart — see the
   * note on `FileServiceDeps.configPath` for the one that read a config nobody had written.
   */
  const configPath = source ?? defaultConfigPath();

  const files = config.dashboard.enabled
    ? new FileService({
        agentsDir: config.daemon.agentsDir,
        configPath,
        registry,
        config,
        audit,
      })
    : undefined;

  const setup = users
    ? new SetupService({
        config,
        // Where it was loaded from, or where it will be created — `loadGlobalConfig` returns null
        // when running on built-in defaults, which is exactly the fresh install the wizard is for.
        configPath,
        dataDir: config.daemon.dataDir,
        agentsDir: config.daemon.agentsDir,
        secrets,
        providers,
        registry,
        audit,
        autoApprove,
        userCount: () => users.count(),
        // The live map, so the first agent created from the dashboard is offered every tool this
        // build actually has — including one added after this line was written.
        builtinToolNames: () => [...builtinTools.keys(), ...TURN_GIVEN_TOOLS],
        ...(deps.state ? { state: deps.state } : {}),
        ...(deps.gateway ? { bundledGateway: () => deps.gateway?.current() ?? null } : {}),
      })
    : undefined;

  /**
   * Gateway and provider editing.
   *
   * Shares the wizard's config path rather than deriving its own: two answers to "which file is this
   * daemon's config" is one answer too many, and the wrong one writes settings nothing ever reads.
   */
  // The event streams open on the control API, which the shutdown ends before it stops the server.
  const streams = new OpenStreams();
  const profiles = deps.state ? new BotProfiles(deps.state, ctx.gateways) : undefined;
  const settings = new SettingsService({
    config,
    configPath,
    secrets,
    providers,
    gatewayStatus: () => ctx.gateways,
    // What names a secret besides this config, and what deleting one takes it out of: each pack's `exec_secrets`.
    ...whatNamesASecret(registry, config),
    retireGateway: (id) => retireGateway(ctx.gateways, id),
    forgetGateway: (id) => profiles?.forget(id),
    // A key someone removed from People left memory or a live MCP token under: not handed to somebody new unasked.
    keyHeld: (key: string) => memory.keyHeld(key) ?? (mcpTokens.list().some((token) => token.person === key) ? "a live MCP token is still theirs" : null),
    audit,
  });

  // Each account someone in People: whose chats an account reads is read by its person (`account-people.ts`).
  if (users && source) {
    await personForEachAccount({ accounts: users.list(), people: () => config.people, link: (params) => settings.linkAccount(params) }).catch((err: unknown) =>
      log.warn("could not give each account its person", { error: String(err) }),
    );
  }
  mcpTokens.settleAccounts();

  const shares = startShares({ db, dataDir: config.daemon.dataDir }, { agentsThere: () => registry.everyId(), timers: ctx.backgroundTimers, secrets, audit });
  deps.web?.serve(ctx, {
    mountArtifactGuest: (app) => mountArtifactGuest(app, { shares, publicUrl: () => ctx.config.dashboard.publicUrl, agentThere: (agent) => registry.get(agent) !== undefined }),
    ...(controlToken
      ? {
          mountControl: (app) =>
            mountControlRoutes(app, {
              ctx,
              token: controlToken,
              ...(deps.gateway ? { llmGateway: deps.gateway } : {}),
              // Said only where it is mounted below — both need a build that carries the gateway and the users store.
              ...(deps.gateway?.carried && users ? { llmGatewayMount: LLM_GATEWAY_PREFIX } : {}),
              // For `auth/oauth/callback`, which presents a client secret to the identity
              // provider. Config names the secret; this resolves it.
              secrets,
              settings,
              pipeline,
              registry,
              providers,
              approvals,
              grants,
              toolGrants,
              access,
              openDoor: deps.openDoor,
              autoApprove,
              memory,
              memoryPass,
              jobs,
              notifier,
              audit,
              logs,
              logStore,
              mcp,
              reach,
              projectSkills,
              skillRoots: deps.skillRoots,
              folders: deps.folders,
              agentCopies: deps.agentCopies,
              machineGroups: deps.machineGroups,
              settingKeys: deps.settingKeys,
              agentAccounts: deps.agentAccounts,
              licenses: deps.licenses,
              reflection,
              skillHub: createSkillHub({ config, secrets, reflection, builtinSkillsDir, catalog: deps.skillsCatalog }),
              ...(deps.mcpCatalog ? { mcpCatalog: deps.mcpCatalog } : {}),
              ...(deps.mcpLogins ? { mcpLogins: deps.mcpLogins } : {}),
              ...(builtinSkillsDir ? { builtinSkillsDir } : {}),
              ...(config.cron.enabled
                ? { cron: { store: cron, scheduler, timezone: config.daemon.timezone, tests: hookTests, scripts: scriptFacts(registry, () => pipeline), tryCommand: (agentId, command, input) => tryCommand({ ...pipeline.cronExecutors(), ...(deps.state ? { held: () => heldBack(deps.state!) } : {}) }, config.cron, agentId, command, input), ...(proposals ? { proposals } : {}) } }
                : {}),
              ...(users ? { users, devices: new DeviceTokenStore(db) } : {}),
              ...(setup ? { setup } : {}),
              ...(files ? { files } : {}),
              sessions,
              shares,
              ...(notes ? { notes } : {}),
              ...(deps.missions ? { missions: deps.missions } : {}),
              ...(deps.externalAgents ? { externalAgents: deps.externalAgents } : {}),
              ...(deps.state ? { state: deps.state } : {}),
              ...(profiles ? { profiles } : {}),
              turns,
              turnInspector: new TurnInspector(db),
              backgroundTurns: new BackgroundTurns(db),
              events,
              streams,
              mcpTokens,
              sessionKeys,
              appSignIn,
              chatEvents,
              rooms,
              roomPins: new RoomPinStore(db),
              conversationPins: new ConversationPinStore(db),
              roomMessages,
              attachmentIndex,
              uploads,
              usage,
              ...(localGateway ? { local: localGateway } : {}),
              supervisor: () => supervisorInfo,
              // Shared with the update path, which ends the process for the same reason —
              // see `boot/restart.ts`.
              requestRestart,
              ...(pipeline.restart ? { restart: pipeline.restart } : {}),
            }),
        }
      : {}),
    // Independent of `controlToken`: a webhook authenticates with its own token and has nothing
    // to do with the dashboard session. Gated on the scheduler instead, because a webhook with
    // no job behind it is a 501 either way.
    ...(config.cron.enabled
      ? { mountHooks: (app) => mountHooks(app, { cron: { store: cron, scheduler }, tests: hookTests }) }
      : {}),
    // The bundled gateway's dashboard, as the LLM Gateway page — on or off, so turning it on needs no restart. Needs a
    // session to check, so it goes where the users store does.
    ...(deps.gateway?.carried && users
      ? { mountLlmGateway: (app) => mountLlmGateway(app, { gateway: () => deps.gateway?.current() ?? null, users }) }
      : {}),
    // Always mounted, and off until `[mcp_server] enabled` — checked per request, so turning it on
    // from the dashboard needs no restart.
    mountMcp: (app) => {
      mountMcp(app, {
        config,
        audit,
        tokens: mcpTokens,
        sessionKeys,
        streams,
        version: VERSION,
        surface: mcpSurface({ ...deps, memory: deps.memory, users, settings }),
      });
      mountSignIn(app, { config, signIn: appSignIn });
      // An external agent's CLI, during its turn: the agent's own tools, not a client's (`web/mcp/agent.ts`).
      if (deps.externalAgents) mountAgentMcp(app, { config, lent: deps.externalAgents.lent, version: VERSION });
    },
  });
  const server = deps.web?.server;

  ctx.status = "ready";

  // Printed after the server is listening, so the URL in it is one that already answers. Last, because
  // it is the only output on a first run that the operator has to act on, and anything logged after it
  // pushes it off the top of a small terminal.
  if (bootstrap?.generatedPassword && server) {
    process.stdout.write(
      firstRunBanner({
        username: bootstrap.username ?? "admin",
        password: bootstrap.generatedPassword,
        ...firstRunUrls(ctx.config.dashboard, server.port),
        ...(deps.gateway?.current() ? { gatewayUrl: deps.gateway.current()!.url } : {}),
      }),
    );
  }


  return { settings, server, streams };
}

/**
 * Where the first login is opened. Its public address when one is set; otherwise this machine, and when
 * it is bound to every interface, its LAN addresses too — found on a Pi installed with `--host 0.0.0.0`:
 * the banner said only `http://localhost:18254`, which no other device can open.
 */
function firstRunUrls(dashboard: { host: string; publicUrl: string }, port: number): { url: string; alsoAt?: string[] } {
  const overview = dashboardLink(dashboard, { kind: "overview" });
  if (overview) return { url: overview };
  const url = `http://localhost:${port}/dashboard/`;
  if (dashboard.host !== "0.0.0.0" && dashboard.host !== "::") return { url };
  const lan = localIPv4Addresses().map((address) => `http://${address}:${port}/dashboard/`);
  return lan.length ? { url, alsoAt: lan } : { url };
}

