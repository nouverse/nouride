/**
 * Building the turn machine: the pipeline that runs every turn, what it is made of, and what it is joined to.
 *
 * Two steps, at their places in the boot (`index.ts`). The parts come first — the missions, the notifier, the
 * reflection loop, the approval gate and its prompts — because the upkeep timers sweep and alert through them
 * (`boot/timers.ts`). The machine comes once the context exists: the MCP servers connected, the pipeline built from the
 * parts and the stores, then the scheduler, the toolset, and every connection's presses.
 *
 * The pipeline is built after the parts that call it, so they reach it through a getter read only when a message, a
 * press or a late answer arrives — none can before the gateways start.
 */

import { pageMadeSince, stepAtArtifact } from "@/modules/pipeline/active-artifact.ts";
import { privateWorkspace, type AgentRegistry, type ProjectSkills } from "@nouride/persona";
import { createLogger, type Gateway, type GlobalConfig, isOpenAgent } from "@nouride/shared";
import { VERSION } from "@/commons/version.ts";
import { onBox, type DaemonContext } from "@/commons/context.ts";
import { alertCooldownsState, groupsToldPeopleState, spendAlertsState } from "@/commons/daemon-state.ts";
import { Heard } from "@/commons/heard.ts";
import { Notifier } from "@/commons/notify.ts";
import type { BoxBusy } from "@/commons/box-load.ts";
import { boxFull } from "@/commons/box-full.ts";
import { commandsCgroup, commandsMemory, diskSpace } from "@nouride/runtime";
import type { Machine } from "@/commons/machine.ts";
import { buildScheduler } from "./scheduler.ts";
import { heldBack } from "@/modules/transfer/held.ts";
import type { ExternalAgents } from "@/modules/external-agents/index.ts";
import { AppGateway, askedForApp, connectionOf } from "@/modules/gateways/app.ts";
import { LOCAL_GATEWAY_ID } from "@/modules/gateways/local.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import { continuePresses } from "@/modules/pipeline/resume-ask.ts";
import { todaysVerdict } from "@/modules/llm/budget.ts";
import { ProjectNotes } from "@/modules/llm/project-notes.ts";
import { SpendAlerts } from "@/modules/llm/spend-alerts.ts";
import { McpLogins } from "@/modules/mcp-oauth/index.ts";
import { McpLoginStore } from "@/modules/mcp-oauth/logins.store.ts";
import { catalogFromEnvironment } from "@/modules/mcp-registry/index.ts";
import { learnAccounts } from "@/modules/config/settings/learn-account.ts";
import { skillsCatalogFromEnvironment } from "@/modules/skills-hub/index.ts";
import type { Memory } from "@/modules/memory/index.ts";
import { senderHasAccount, senderIsAdmin } from "@/modules/people/match.ts";
import { Pipeline } from "@/modules/pipeline/index.ts";
import { RoomMentionStore } from "@/modules/pipeline/room-mention.store.ts";
import { RoomPeople } from "@/modules/pipeline/group-people.ts";
import { ownChatOf } from "@/modules/pipeline/known-rooms.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import { NamedFilesStore } from "@/modules/pipeline/named-files.store.ts";
import { WorkDoneStore } from "@/modules/pipeline/work-done.store.ts";
import { CandidateStore, ReflectionEngine, ReviewStore, ToolMemory } from "@/modules/reflection/index.ts";
import { DraftCards } from "@/modules/reflection/draft-cards.ts";
import { PairAsks } from "@/modules/access/pair-asks.ts";
import { RoomNameStore } from "@/modules/rooms/room-names.store.ts";
import { setEffort } from "@/modules/setup/agent-effort.ts";
import { FileService } from "@/modules/setup/files.ts";
import { SkillRoots } from "@/modules/setup/skill-roots.ts";
import { buildAgentCopies } from "@/boot/agent-copies.ts";
import { buildFolders } from "@/boot/agent-folders.ts";
import { buildMachineGroups } from "@/boot/agent-machine-groups.ts";
import { buildSettingKeys } from "@/boot/setting-keys.ts";
import { createFolderTool } from "@/modules/tools/builtins/folder.ts";
import { ApprovalPrompts } from "@/modules/tools/approval-prompts.ts";
import { keptApprovalsFile } from "@/modules/tools/approvals-kept.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { createPersonaTool } from "@/modules/tools/builtins/persona.ts";
import { createSkillRootTool } from "@/modules/tools/builtins/skill-root.ts";
import { McpManager } from "@/modules/tools/mcp.ts";
import { ApprovalReach } from "@/modules/tools/reachability.ts";
import { DaemonRestart } from "@/modules/update/restart.ts";
import { busyWith, workingJobs } from "@/modules/update/self-update.ts";
import { actorInChat, mayNotAct } from "@/modules/web/control/whose.ts";
import { holdsDashboardLink, linksFor } from "@/modules/web/links.ts";
import type { BootProgress } from "@/modules/web/server.ts";
import type { SupervisorInfo } from "@/service/supervisor.ts";
import { adminChatsOf } from "./admin-chats.ts";
import { askedForApps, placeFor, placesForApps } from "./person-chat.ts";
import { fileChecksFor } from "./file-checks.ts";
import { questionOn } from "./heard-on.ts";
import { wireJobs } from "./jobs.ts";
import { buildMissions } from "./missions.ts";
import { buildProposals, scriptFacts } from "./proposals.ts";
import { automationKind } from "@/modules/cron/open-automation.ts";
import { LiveEdits } from "@/modules/live-edit/index.ts";
import { requestRestart } from "./restart.ts";
import { secretKeepingFor } from "./secret-keeping.ts";
import type { Stores } from "./stores.ts";
import { buildTools } from "./tools.ts";

const log = createLogger("daemon");

/** What the parts read of the stores. */
type PartsStores = Pick<Stores, "db" | "state" | "cron" | "notes" | "jobs" | "chatEvents" | "turns" | "usage" | "audit" | "accounts" | "drafts" | "grants" | "toolGrants" | "providers" | "sessions" | "secrets" | "childEnv" | "heldSecrets" | "ownSecrets" | "mcpTokens">;

/** The parts the turn machine is built from, and the timers sweep. */
export type TurnParts = ReturnType<typeof buildTurnParts>;

export function buildTurnParts(
  stores: PartsStores,
  input: {
    config: GlobalConfig;
    /** The context's config, read when a link is made, a preview judged or a mission reads it: the context comes later. */
    contextConfig: () => GlobalConfig;
    /** The machine as boot read it: the missions' slots follow it while none is set. */
    machine: Machine;
    registry: AgentRegistry;
    gateways: Map<string, Gateway>;
    memory: Memory;
    externalAgents: ExternalAgents;
    builtinSkillsDir: string | undefined;
    pipeline: () => Pipeline;
  },
) {
  const { config, registry, gateways, externalAgents, builtinSkillsDir } = input;
  const { db, cron, turns, usage, audit, accounts } = stores;
  // The one rule for a dashboard link in a chat (0.8.11, `web/links.ts`): a DM's person who holds an account, any group,
  // the dashboard's own chat.
  const linkFor = linksFor({
    dashboard: () => input.contextConfig().dashboard,
    hasAccount: (who) => who.gatewayId === LOCAL_GATEWAY_ID || senderHasAccount(input.contextConfig().people, who, (id) => accounts.byId(id)?.role),
    isAdmin: (who) => senderIsAdmin(input.contextConfig().people, who, (id) => accounts.byId(id)?.role),
    chatTypeOf: (gatewayId, chatId) => input.pipeline().chatTypeOf(gatewayId, chatId),
  });
  // Long work an agent finishes alone (0.8.0): built before the pipeline, which shapes their turns — `boot/missions.ts`.
  const missions = buildMissions({
    db, config: input.contextConfig, machine: input.machine, registry, notes: stores.notes, jobs: stores.jobs, approvals: () => approvals, notifier: { ask: (...asked) => notifier.ask(...asked), edit: (...edited) => notifier.edit(...edited), settle: (...settled) => notifier.settle(...settled), fitsOne: (to, text) => notifier.fitsOne(to, text), drawsButtons: (to) => notifier.drawsButtons(to) }, chatEvents: stores.chatEvents, memory: input.memory,
    jobAllowed: (jobId) => cron.get(jobId)?.allowed?.flatMap((allowance) => allowance.keys) ?? [],
    roomForCli: () => externalAgents.room().enough,
    forgetCliSession: (agentId, gatewayId, chatId) => externalAgents.forgetSession(agentId, gatewayId, chatId),
    cliLeft: (agentId, gatewayId, chatId) => externalAgents.leftBy(agentId, gatewayId, chatId),
    freeToDelete: (agent) => externalAgents.freeToDelete(agent),
    cliSpentNow: (agentId, gatewayId, chatId) => externalAgents.spentNow(agentId, gatewayId, chatId),
    cliWorksOn: (agentId, gatewayId, chatId) => externalAgents.worksOn(registry.get(agentId), gatewayId, chatId),
    cliOffered: (agentId) => ({ models: externalAgents.models.of(agentId).map((one) => one.value), efforts: externalAgents.efforts.of(agentId).map((one) => one.value) }),
    lastSaid: (gatewayId, chatId, senderId) => turns.lastSaid(gatewayId, chatId, senderId),
    turnStartedAt: (turnId) => turns.get(turnId)?.startedAt ?? null,
    fileChecks: () => fileChecksFor(input.contextConfig(), stores),
    linkFor,
    // Built below, and read when a call comes: where a draft asked for through an app is told.
    forApp: (at) => forApp(at),
    audit,
    // Built below, and read when a mission ends, which is long after: its own conversation's id is how learning tells
    // one mission's work from another's.
    learn: (mission, sessionId) =>
      void reflection.observeMission({
        agentId: mission.agentId,
        gatewayId: mission.gatewayId,
        chatId: mission.chatId,
        sessionId,
        title: mission.title || mission.goal.slice(0, 80),
        goal: mission.goal,
        report: mission.report ?? "",
      }),
  });
  gateways.set(missions.gateway.id, missions.gateway);
  // Where the apps a person connected talk to an agent (`mcp-server/conversations.ts`).
  const apps = new AppGateway();
  gateways.set(apps.id, apps);

  // After the gateways exist, because both of the daemon's outward paths need them: `canAsk` reads
  // their live status, and an approval notice has to be delivered through one. The previous order
  // put this first and reached forward to a `gateways` that was still undefined.
  const notifier = new Notifier({
    gateways,
    previewOff: (text) => holdsDashboardLink(input.contextConfig().dashboard, text),
    ...(config.alerts.gateway && config.alerts.chatId
      ? { owner: { gatewayId: config.alerts.gateway, chatId: config.alerts.chatId } }
      : {}),
    alertCooldownMs: config.alerts.cooldownMs,
    cooldowns: alertCooldownsState(stores.state),
  });
  const spendAlerts = new SpendAlerts({
    alert: (key, text) => notifier.alert(key, text),
    spenders: (from, by) => usage.spenders(from, 3, by),
    file: spendAlertsState(stores.state),
    timezone: () => config.daemon.timezone,
  });

  /**
   * The supervised self-improvement loop.
   *
   * After the notifier because a new draft is announced in the conversation that produced it, and
   * before the pipeline because the pipeline hands it every finished turn. Constructed even when
   * `[skills.learning] mode = "off"`: the drafts already in the table still have to be listable and decidable
   * after somebody switches the loop off, and a queue that becomes unreachable is a queue that
   * silently keeps whatever was in it.
   */
  // A draft's Approve, Deny and Show in a chat. Reads the engine and the pipeline, built below, only when a press comes.
  const draftCards = new DraftCards({
    notifier,
    drafts: () => reflection,
    mayAnswer: (press) => input.pipeline().isAdmin(press) || input.pipeline().takesCommandsFrom(press),
    nameOf: (agentId) => registry.get(agentId)?.config.displayName || agentId,
  });
  const reflection: ReflectionEngine = new ReflectionEngine({
    config: config.skills.learning,
    // Held by reference, as the section above: a save changes it in place (`config/follow.ts`).
    llmDefaults: config.llm.defaults,
    drafts: stores.drafts,
    toolMemory: new ToolMemory(db),
    candidates: new CandidateStore(db),
    conversation: (sessionId) => stores.sessions.byId(sessionId),
    conversationKept: (sessionId) => stores.sessions.kept(sessionId),
    reviews: new ReviewStore(db),
    lastRead: (paths) => audit.skillReads(paths),
    skillChanged: (path) => audit.skillChanged(path),
    registry,
    providers: stores.providers,
    agentsDir: config.daemon.agentsDir,
    ...(builtinSkillsDir ? { builtinSkillsDir } : {}),
    audit,
    usage,
    spend: () => todaysVerdict(usage, config),
    notifier,
    cards: draftCards,
  });

  const chats = { gateways, turns, openOn: (gatewayId: string) => isOpenAgent(registry.get(config.gateways.find((gateway) => gateway.id === gatewayId)?.agent ?? "")) };
  const appPeople = {
    ...chats,
    people: () => config.people,
    openerOfChat: (gatewayId: string, chatId: string) => stores.sessions.openerOfChat(gatewayId, chatId),
    ownChat: (gatewayId: string, account: string) => ownChatOf(stores, gatewayId, account, { of: (...at) => input.pipeline().chatTypeOf(...at) }),
  };
  const forApps = askedForApps(appPeople);
  const appNamed = (chatId: string) => stores.mcpTokens.nameOf(connectionOf(chatId) ?? "");
  const forApp = placesForApps({ ...appPeople, nameOf: appNamed });
  // Where a question asked in a conversation nobody reads goes: a mission's to the chat it reports to, an app's to its person's own.
  const askedIn = (request: { gateway: string; chatId: string }) => missions.askedIn(request) ?? forApps(request);
  // The prompt in the chat — with Approve and Deny where the connection carries buttons — its presses, and its rewrite
  // once settled. Reads the gate and the pipeline, built below, only when a question or a press comes.
  const prompts = new ApprovalPrompts({
    gateways,
    notifier,
    approvals: () => approvals,
    voice: (...asked) => questionOn(input.pipeline(), ...asked),
    nameOf: (agentId) => registry.get(agentId)?.config.displayName || agentId,
    isAdmin: (who) => input.pipeline().isAdmin(who),
    askedIn,
    // The app it is asked for, said with the question: its person reads it in a chat where they asked for nothing.
    appOf: (request) => askedForApp(request, (connection) => stores.mcpTokens.nameOf(connection)),
    missionOf: missions.missionOf,
    similar: missions.similar,
    // A question only an admin answers, in each admin's own chat too (0.8.10).
    adminChats: adminChatsOf({ ...chats, config: () => config, isAdmin: (who) => input.pipeline().isAdmin(who) }),
  });
  // A proposed job's card, with Turn on and Discard, and the `schedule` tool that posts it (0.8.0).
  // What a page holds open for an agent to change in place, and its changes held for the page: automations are the first kind.
  const liveEdits = new LiveEdits({ automation: automationKind });
  const proposals = buildProposals({ cron, notifier, registry, timezone: () => config.daemon.timezone, people: () => config.people, pipeline: input.pipeline, linkFor, forApp, scripts: scriptFacts(registry, input.pipeline), liveEdits });
  // Whether anyone could answer an approval now: a chat connected, or a client that just asked for them (`reachability.ts`).
  const reach = new ApprovalReach();
  // Who else hears that a question was put to a person: the apps that listen (`app-news.ts`).
  const questions = new Heard<{ id: string; gatewayId: string; chatId: string }>(log, "a question put to a person was not heard");
  const approvals = new SqliteApprovalGate({
    db,
    timeoutMs: config.security.approvalTimeoutMs,
    audit,
    grants: stores.grants,
    toolGrants: stores.toolGrants,
    // A job's guard answered "always" (0.8.0): on the job, a standing yes for its runs to send there.
    jobGrants: { allow: (grant, by) => void cron.allow(grant.jobId, grant, by) },
    // What 0.8.17 handed over at its last clean shutdown, for requests asked before the upgrade: read once (0.9.0 deletes).
    oldHandOver: keptApprovalsFile(config.daemon.dataDir),
    allowedBefore: missions.allowedBefore,
    // Not "is a gateway connected": the local gateway is an in-process object and reports connected
    // unconditionally, so that test was always true and nothing was ever refused for want of anyone to ask. Real chat
    // gateways count because a prompt would land in front of somebody; the local one counts only when
    // something is actually polling for approvals. See `ApprovalReach`.
    canAsk: () =>
      reach.canAsk(
        [...gateways.values()].some(
          (gateway) => gateway.platform !== "web" && gateway.status === "connected",
        ),
      ),
    // Into the conversation the turn belongs to, under the asking agent's own name — `approval-prompts.ts` says why. One
    // question at a time in the chat it is put to, a mission's and an app's as well (`askedIn`); the one shown says how many wait.
    onRequest: (notice) => {
      void prompts.post(notice);
      questions.tell({ id: notice.request.id, gatewayId: notice.gatewayId, chatId: notice.request.chatId });
    },
    onBehind: (id, behind) => prompts.behind(id, behind),
    askedIn,
    onSettled: (request, settlement) => prompts.settled(request, settlement),
    /**
     * A `yes` that arrived after the turn stopped waiting.
     *
     * The turn holds back a slice of its own deadline so the model can report and carry on rather
     * than dying mid-call — but the question stays open, and an answer to it is worth nothing unless
     * something acts on it. This puts the agent back on the job: same conversation, as a system
     * event, so a reply is optional and nothing is said if there is nothing to add.
     *
     * Denials wake it too. "They said no" is information the agent should have before it plans its
     * next move, and finding out by trying again is how an agent argues with a person who has
     * already answered.
     */
    onLateAnswer: (request, decision, by) => {
      input.pipeline().resumeAfterApproval(request, decision, by);
    },
  });
  return { linkFor, missions, apps, placeForApp: (owner: string, app: string) => placeFor(appPeople, owner, app), onQuestion: questions.on.bind(questions), notifier, spendAlerts, reflection, draftCards, prompts, proposals, reach, approvals, liveEdits };
}

/** What a room keeps of its own: who answers what tags nobody there, whether its agent is told who comes and goes, its name. */
function roomSettings(stores: Pick<MachineStores, "db" | "state">): Pick<PipelineDeps, "roomMention" | "roomPeople" | "roomNames"> {
  return { roomMention: new RoomMentionStore(stores.db), roomPeople: new RoomPeople(groupsToldPeopleState(stores.state)), roomNames: new RoomNameStore(stores.db) };
}

/** What the machine reads of the stores. */
type MachineStores = Pick<
  Stores,
  | "db" | "state" | "secrets" | "accounts" | "cron" | "watch" | "jobWakes" | "providers" | "sessions" | "turns" | "durable" | "chatEvents" | "rooms"
  | "roomMessages" | "grants" | "toolGrants" | "signIns" | "attachments" | "attachmentIndex" | "uploads" | "access" | "openDoor" | "jobs" | "spill" | "notes"
  | "usage" | "autoApprove" | "childEnv" | "heldSecrets" | "ownSecrets" | "audit" | "credentialsDir" | "agentUsers"
>;

/**
 * Every agent's MCP servers connected, and an agent's again whenever its pack is reloaded, so that its edited switches
 * (`mcp.toml`) actually take effect. `connectAgent` disconnects first: the old child is replaced, never added to.
 */
async function connectServers(mcp: McpManager, registry: AgentRegistry): Promise<void> {
  await mcp.connectAll(registry.all());
  registry.onReloaded((agent) => {
    void mcp.connectAgent(agent).catch((err: unknown) => log.error("mcp reconnect after reload failed", { agent_id: agent.config.id, error: String(err) }));
  });
}

export async function buildTurnMachine(
  stores: MachineStores,
  parts: TurnParts,
  input: {
    ctx: DaemonContext;
    config: GlobalConfig;
    /** The machine as boot read it: what an agent is told of it, and its helpers' limit where none is set. */
    machine: Machine;
    configPath: string;
    progress: BootProgress;
    registry: AgentRegistry;
    gateways: Map<string, Gateway>;
    memory: Memory;
    load: BoxBusy;
    externalAgents: ExternalAgents;
    projectSkills: ProjectSkills;
    builtinSkillsDir: string | undefined;
    supervisor: SupervisorInfo;
    startedAt: number;
  },
) {
  const { ctx, config, registry, externalAgents, builtinSkillsDir } = input;
  const { secrets, audit, jobs, usage } = stores;
  const { missions, proposals, approvals } = parts;
  // Before the pipeline, because the toolset it hands to every turn has to be able to reach these.
  // Connecting is per agent and never fatal: a server that will not start takes its own tools out of
  // circulation and leaves everything else running.
  // Remote servers' logins (0.7.19): the credential each is reached with, and the logins a person makes from the MCP page.
  const mcpLogins = new McpLogins({ store: new McpLoginStore(stores.db), secrets, registry, agentsDir: config.daemon.agentsDir, dashboard: config.dashboard, audit, notifier: parts.notifier });
  const mcp = new McpManager({
    timeoutMs: config.security.toolTimeoutMs,
    liveToolGrants: (agentId) => stores.toolGrants.liveKeys(agentId),
    // Only an HTTP server with `auth_secret` reaches for this; a stdio server never does.
    secrets,
    audit,
    logins: mcpLogins,
    privateDir: (agentId) => privateWorkspace(config.daemon.workspaceDir, agentId),
    // Read at each call, as the dashboard edits them in place.
    people: () => config.people,
  });
  input.progress.phase = "connecting MCP servers";
  await connectServers(mcp, registry);
  ctx.mcp = mcp;

  // The Files tab's one write to an agent's pack, for what writes it from elsewhere: an agent's persona change once an
  // admin approves it (0.8.8), and its skill roots from its Skills page, the CLI and its own request (0.8.24).
  const packFiles = new FileService({ agentsDir: config.daemon.agentsDir, configPath: input.configPath, registry, config, audit });
  const skillRoots = new SkillRoots({ registry, files: packFiles, credentialsDir: stores.credentialsDir, projectSkills: input.projectSkills });
  // The folders an agent works in beside its own; a restart that opens one is the pipeline's, built below.
  const { folders, folderAsks } = await buildFolders({ registry, files: packFiles, config, finding: stores.agentUsers.finding, approvals, ctx, pipeline: () => pipeline });

  // What one agent has of another's, a sign-in or a file, by a copy an admin allowed.
  const { agentCopies, agentCopyTool } = buildAgentCopies({ registry, stores, config, approvals, ctx });

  // The machine's groups an agent's user is given beside Nouride's own, from `nouride agent machine-group add|rm`.
  const machineGroups = buildMachineGroups({ registry, files: packFiles, finding: stores.agentUsers.finding, externalAgents });
  // The install's settings and each agent's own, by their key: read, and what a person is asked before one changes.
  const settingKeys = buildSettingKeys({ config, configPath: input.configPath, registry, secrets, audit, machine: input.machine, tools: () => tools.keys() });

  // Somebody waiting to be let in, answered under the alert in the owner's chat. Reads the pipeline only when a press comes.
  const pairAsks = new PairAsks({ access: stores.access, notifier: parts.notifier, isAdmin: (who) => pipeline.isAdmin(who) });
  // The pipeline is constructed before the tools that reference it: `work` (its `status`) needs
  // live session facts, and the pipeline needs the tool map. The cycle is broken by passing
  // a closure rather than the object.
  const pipeline: Pipeline = new Pipeline({
    // Read for a role only: whether a chat sender is an admin, for `/daemon-restart`.
    users: stores.accounts,
    memory: input.memory,
    load: input.load,
    // Read from the machine when a turn's message is built, and kept half a minute. The commands' memory only where
    // they have a cgroup of their own: without one there is no cap to be near, and summing every process costs.
    full: boxFull(() => ({ commands: commandsCgroup() ? commandsMemory() : null, disk: diskSpace(config.daemon.dataDir) })),
    cronJobs: stores.cron,
    jobWakes: stores.jobWakes,
    config,
    machine: input.machine,
    registry,
    providers: stores.providers,
    sessions: stores.sessions,
    turns: stores.turns,
    ...stores.durable,
    chatEvents: stores.chatEvents,
    rooms: stores.rooms,
    roomMessages: stores.roomMessages,
    approvals,
    grants: stores.grants,
    toolGrants: stores.toolGrants,
    notifier: parts.notifier,
    linkFor: parts.linkFor,
    pairAsks,
    spendAlerts: parts.spendAlerts,
    attachments: stores.attachments,
    attachmentIndex: stores.attachmentIndex,
    uploads: stores.uploads,
    namedFiles: new NamedFilesStore(stores.db),
    access: stores.access,
    learnAccount: learnAccounts({ config, configPath: input.configPath, audit }),
    openDoor: stores.openDoor,
    jobs,
    spill: stores.spill,
    notes: stores.notes,
    shaper: missions.missions,
    missionCommands: missions.missions,
    missionOpened: missions.missions.opened,
    commandLeft: missions.commandLeft,
    scheduleCommands: proposals.cards,
    liveEdits: parts.liveEdits,
    missionTools: missions.tools,
    scheduleTool: proposals.tool,
    // An agent's change to its own persona goes to an admin, and through the Files tab's one write once approved (0.8.8).
    personaTool: createPersonaTool({ files: packFiles }),
    skillRootTool: createSkillRootTool({ roots: skillRoots }),
    folderTool: createFolderTool(folderAsks),
    folderAsks,
    agentCopyTool,
    signInLeft: (agentId) => agentCopies.windows.left(agentId),
    audit,
    externalAgents,
    // `/effort … lock` writes the agent's own effort the way its Brain tab does, audited.
    agentEffort: (agentId, effort, actor) => setEffort({ registry, audit }, { agentId, effort, actor }),
    usage,
    mcp,
    autoApprove: stores.autoApprove,
    ...roomSettings(stores),
    workDone: new WorkDoneStore(stores.db),
    childEnv: stores.childEnv,
    heldSecrets: stores.heldSecrets,
    ownSecrets: stores.ownSecrets,
    secretKeeping: secretKeepingFor({ secrets, audit, registry }),
    credentialsDir: stores.credentialsDir,
    projectSkills: input.projectSkills,
    projects: new ProjectNotes(
      input.projectSkills,
      undefined,
      (req, path) => stepAtArtifact(stores.sessions, config.daemon.workspaceDir, { agentId: req.agent.config.id, sessionId: req.sessionId }, path),
      (req, since) => pageMadeSince(stores.sessions, config.daemon.workspaceDir, { agentId: req.agent.config.id, sessionId: req.sessionId }, since),
    ),
    // So `read` can open the skills this build ships with — they are advertised by path and were
    // refused by the sandbox. See `PipelineDeps.builtinSkillsDir`.
    ...(builtinSkillsDir ? { builtinSkillsDir } : {}),
    reflection: parts.reflection,
    tools: new Map(),
    gateways: input.gateways,
    startedAt: input.startedAt,
    version: VERSION,
    providerErrors: ctx.providerErrors,
    // A Box writes a partial answer less often — set once the plugin has loaded, after this is built.
    appliance: () => onBox(ctx),
  });

  // One restart for the dashboard, `nouride restart`, `/daemon-restart` and an agent's `--then`, waiting for this
  // pipeline to go idle — so built after it, and handed back to it for the chat command. `modules/update/restart.ts`.
  pipeline.restart = new DaemonRestart({ requestRestart, supervisor: () => input.supervisor, busy: busyWith(pipeline, jobs), jobs: workingJobs(jobs, pipeline), audit, ...(config.cron.enabled ? { cron: stores.cron } : {}) });

  // The job store and the pipeline, joined now that both exist: completions, and the watchdog for the
  // ones still running. The jobs the previous daemon left behind wait for the inbox. See `boot/jobs.ts`.
  ctx.backgroundTimers.push(wireJobs({ jobs, registry, config: () => ctx.config, pipeline, naming: stores, commandLeft: missions.commandLeft }));
  // What an external agent's CLI says by itself, between turns, wakes its chat as a job's end does.
  externalAgents.onOwnWords = (chat) => pipeline.wakeForOwnWords(chat);
  // What a mission's CLI turn has spent, as the CLI says it: its limits read then, not only at the minute's check.
  externalAgents.onSpent = (_agentId, gatewayId, chatId) => missions.cliSpent(gatewayId, chatId);

  // Constructed here and started much later. It needs the pipeline (to run turns) and the tool
  // registry needs it (so a job can be forced to run), which is a cycle only if construction and
  // starting are the same act. They are not: building it touches nothing.
  const { scheduler, stepAsks } = buildScheduler({ cron: stores.cron, watch: stores.watch, config: () => ctx.config, notifier: parts.notifier, pipeline, missions, audit, held: () => heldBack(stores.state) });

  // Built after the pipeline and handed back to it: the pipeline needs the tool map. See `boot/tools.ts`.
  // The MCP catalog, asked of Nouverse (`modules/mcp-registry`): the Explore tab and the CLI.
  const mcpCatalog = catalogFromEnvironment(process.env);
  // And its skills catalog (`modules/skills-hub`): Explore on Skills, the CLI, `skill_search`. One, so one kept answer.
  const skillsCatalog = skillsCatalogFromEnvironment(process.env);
  const tools = buildTools({
    config, secrets, registry, providers: stores.providers, pipeline, approvals, grants: stores.grants, toolGrants: stores.toolGrants,
    jobs, memory: input.memory, turns: stores.turns, audit, childEnv: stores.childEnv, heldSecrets: stores.heldSecrets, ownSecrets: stores.ownSecrets,
    reflection: parts.reflection, mcp, skillsCatalog, notes: stores.notes, linkFor: parts.linkFor, machineGroups, settingKeys,
    configPath: input.configPath,
    isolateHelper: missions.isolateHelper,
    commandLeft: missions.commandLeft,
    missionReportsTo: missions.reportsTo,
    cronJob: (id) => stores.cron.get(id),
    // Fresh each time: a CLI installed a minute ago is one an agent can be made on now.
    clis: () => externalAgents.scan(true),
    cliModels: (agentId, cli) => ({ name: externalAgents.row(cli)?.name ?? cli, offered: externalAgents.models.of(agentId), runsOn: externalAgents.models.runsOn(agentId) }),
    ...(builtinSkillsDir ? { builtinSkillsDir } : {}),
  });
  pipeline.setTools(tools);
  // Who may have an agent tell a mission something or answer it is asked as the mission's page asks it.
  const whose = { ctx, users: stores.accounts, rooms: stores.rooms, roomMessages: stores.roomMessages, sessions: stores.sessions, pipeline };
  missions.connect(pipeline, tools, usage, (who, mission) => mayNotAct(whose, actorInChat(whose, who), mission));
  pipeline.attach();
  // Every connection's presses: an approval's to its prompt, a proposal's to its card, and Continue under the question
  // a boot asks about a turn cut off a while ago.
  // And the ways on for work that stopped in a room: Continue under a chain at its budget, Continue and Hand to under
  // handed-over work that ended early.
  const waysOn = pipeline.waysOn();
  const carryOn = continuePresses({ turns: stores.turns, resume: (turn, why) => pipeline.resumeTurn(turn, why), isAdmin: (who) => pipeline.isAdmin(who), handedOver: waysOn.handedOver });
  routePresses(input.gateways.values(), [parts.prompts, proposals.cards, stepAsks, ...missions.presses(pipeline), carryOn, waysOn.presses, pipeline.choicePresses(), parts.draftCards, pairAsks]);
  return { mcp, mcpLogins, mcpCatalog, skillsCatalog, skillRoots, folders, agentCopies, machineGroups, settingKeys, pipeline, scheduler, tools };
}
