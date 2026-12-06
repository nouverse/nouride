/**
 * The external agents, put together (0.8.1, `modules/external-agents/`): made before the agents load, which read the
 * CLIs it knows, with what it needs of the daemon — the secrets bound to a command, the sessions kept in the database, the plan
 * beside a chat. Nothing runs until an external agent's first turn; the idle sweep is a minute's look at an empty map.
 */

import type { ProjectSkills } from "@nouride/persona";
import type { GlobalConfig } from "@nouride/shared";
import { dirname, join, type CommandIsolation, type MachineSpec } from "@nouride/runtime";
import type { SecretStore } from "@nouride/secrets";
import { cliAccountsState, cliLeftRunningState, cliLimitsState, cliNewestState, cliSignInChecksState, externalEffortsState, externalInstructionsState, externalModelsState, externalSessionsState, externalVersionsState } from "@/commons/daemon-state.ts";
import type { StateRows } from "@/commons/daemon-state.store.ts";
import type { AuditPort } from "@/commons/audit.store.ts";
import { cliRows } from "@/modules/config/global/external-clis.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { lentToolsKey } from "@/modules/external-agents/lent-tools.ts";
import { NewestVersions } from "@/modules/external-agents/newest.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { NotesStore } from "@/modules/notes/store.ts";
import { runShared } from "@/modules/toolchain/run-shared.ts";
import type { ChildEnv } from "@/modules/tools/exec-secrets.ts";

export function startExternalAgents(params: { config: GlobalConfig; state: StateRows; childEnv: ChildEnv; notes: () => NotesStore; port?: () => number | undefined; commands: CommandIsolation; machine: Pick<MachineSpec, "memoryBytes">; secrets: SecretStore; audit: AuditPort; projectSkills: ProjectSkills; agentsOn: (cliId: string) => string[]; knownSecrets?: () => Record<string, string> }): ExternalAgents {
  let lentKey: Uint8Array | undefined;
  const externalAgents = new ExternalAgents({
    // Read at each use, so a reload that adds a row is seen by the next agent load and turn.
    rows: () => cliRows(params.config.externalClis),
    agentsOn: params.agentsOn,
    workspaceDir: () => params.config.daemon.workspaceDir,
    // Read at each use: the orchestrator is changed while the daemon runs.
    orchestrator: () => params.config.daemon.orchestrator || undefined,
    // An account's sign-in of a CLI that has no token to share: in the data folder, which no agent reads.
    signInsDir: () => join(params.config.daemon.dataDir, "cli-accounts"),
    // Kept, so a conversation's lent tools keep their names across a restart (`lent-tools.ts`). Read once, at first use.
    lentKey: () => (lentKey ??= lentToolsKey(params.config.daemon.dataDir)),
    secretsFor: (agentId, argv) => params.childEnv.forCommand(agentId, argv).env,
    // What its CLI says is masked of before it is kept: the values its commands are handed, and every one the daemon holds.
    knownSecrets: (agentId) => ({ ...params.childEnv(agentId), ...params.knownSecrets?.() }),
    sessions: externalSessionsState(params.state),
    instructions: externalInstructionsState(params.state),
    versions: externalVersionsState(params.state),
    models: externalModelsState(params.state),
    efforts: externalEffortsState(params.state),
    leftRunning: cliLeftRunningState(params.state),
    // A mission's session: what its commands leave running ends with the mission (`session-groups.ts`). A chat's is not followed.
    followed: (gatewayId, chatId) => (gatewayId === MISSION_GATEWAY_ID ? `m-${chatId.replace(/[^A-Za-z0-9_-]/g, "")}` : null),
    limits: cliLimitsState(params.state),
    signInChecks: cliSignInChecksState(params.state),
    // A shared account's token is a secret like a provider's key: in the store, never in a file of ours.
    accounts: {
      file: cliAccountsState(params.state),
      tokens: { get: (name) => params.secrets.resolve(name), set: (name, value) => params.secrets.set(name, value), delete: (name) => params.secrets.delete(name) },
    },
    audit: params.audit,
    // A CLI installed or updated from its card, as `nouride tools run` installs: the install's shared folders, the
    // daemon's proxy settings passed on (`run-shared.ts`).
    installShared: (command, onOutput) => runShared(dirname(params.config.daemon.dataDir), command, { onOutput: (_stream, text) => onOutput(text) }),
    keepPlan: (key, task, steps) => params.notes().keepPlan(key, task, steps),
    mcpUrl: () => agentMcpUrl(params.config.dashboard.host, params.port?.()),
    // The machine as boot read it, the daemon's own cgroup limit among it: the machine's whole memory said a CLI fitted
    // in a unit capped at 96 MiB.
    room: () => params.commands.commandsMaxBytes ?? params.machine.memoryBytes,
    newest: new NewestVersions({ kept: cliNewestState(params.state) }),
    projectSkills: (agent) => params.projectSkills.forAgent(agent),
  });
  externalAgents.start();
  return externalAgents;
}

/**
 * Where a CLI on this box reaches `/mcp/agent`: the daemon's own port on loopback, which that path alone answers. A
 * daemon bound to one address that is not loopback is not reachable there, and lends nothing.
 */
function agentMcpUrl(host: string, port: number | undefined): string | undefined {
  if (!port) return undefined;
  if (!["0.0.0.0", "::", "127.0.0.1", "localhost", "::1", ""].includes(host)) return undefined;
  return `http://127.0.0.1:${port}/mcp/agent`;
}
