/**
 * What the dashboard changes about an agent after it exists: which tools it has, whether it takes new
 * senders, and whether it is the orchestrator.
 *
 * Tools are `[tools] enabled` in the agent's own `config.toml`, the same line a preset wrote when it
 * was created — so a switch on the dashboard and an edit in the file editor are one mechanism. The
 * orchestrator is `daemon.orchestrator`: the agent a message reaches when nothing
 * names another, a room's front desk, and the one listed first. Both are written to the file and then applied, so a restart keeps them.
 */

import { join } from "@nouride/runtime";
import type { CliRow } from "@nouride/acp";
import { createLogger, type AgentAccess } from "@nouride/shared";
import { cliRows } from "@/modules/config/global/external-clis.ts";
import { upsertTomlTable } from "@/modules/config/edit.ts";
import { editDaemonConfig, editPackFile } from "@/modules/config/config-file.ts";
import type { SetupDeps } from "./service.ts";

const log = createLogger("setup");

/** `field`: refused for the coding CLI the agent works through, which a page says in its own words. */
type Result = { ok: true } | { ok: false; error: string; field?: "cli" };

export async function setAgentTools(
  deps: Pick<SetupDeps, "registry" | "audit">,
  input: { agentId: string; tools: readonly string[]; available: readonly string[]; actor: string },
): Promise<Result> {
  const agent = deps.registry.get(input.agentId);
  if (!agent) return { ok: false, error: `no agent "${input.agentId}"` };
  // `"*"` is the page's Every tool: this release's tools and a later one's. Alone, as the file holds it; a list is a list,
  // every tool of today's included, so a person who unticked Every tool gets what they ticked and no more.
  const every = input.tools.includes("*");
  if (every && input.tools.length > 1) return { ok: false, error: '"*" is every tool: send it alone' };
  const unknown = every ? [] : input.tools.filter((name) => !input.available.includes(name));
  if (unknown.length) return { ok: false, error: `no such tool on this daemon: ${unknown.join(", ")}` };

  // In the daemon's order whatever order the switches were clicked in, so the file does not churn.
  const tools = every ? ["*"] : input.available.filter((name) => input.tools.includes(name));
  const saved = await editPackFile({
    path: join(agent.dir, "config.toml"),
    reload: () => deps.registry.reload(input.agentId),
    edit: (source) => upsertTomlTable(source, "tools", { enabled: tools }),
  });
  if (!saved.ok) return saved;
  log.info("agent tools changed", { agent: input.agentId, tools, actor: input.actor });
  deps.audit?.record({ action: "agent_tools_changed", agentId: input.agentId, actor: input.actor, details: { tools } });
  return { ok: true };
}

/** `[daemon] orchestrator` set. */
export function namingOrchestrator(source: string, agentId: string): string {
  return upsertTomlTable(source, "daemon", { orchestrator: agentId });
}

/**
 * Why an agent on a coding CLI cannot be the orchestrator, or null where it can. The orchestrator is the agent
 * anyone in a room reaches, and Nouride's approval level and fixed list do not read a coding CLI's own commands. What
 * stands in for them is the CLI's own mode that asks before a command, set by Nouride on every session whatever the
 * pack says (`ExternalAgents.preset`), its questions answered by an admin (`external-agents/permission.ts`). So the CLI
 * must have such a mode Nouride can set: one with none (a person's own row that names no modes, Grok Build) runs as
 * its own settings say, and is refused. Every CLI was once: a person with a subscription and no API
 * key could not start at all.
 */
export function orchestratorOnCliRefusal(agentId: string, cli: string, rows: readonly CliRow[]): string | null {
  const row = rows.find((one) => one.id === cli);
  if (row?.modes?.risky) return null;
  const asking = rows.filter((one) => one.modes?.risky).map((one) => one.name);
  return `${agentId} works through ${row?.name ?? cli}, which Nouride cannot set to ask before it runs a command, and the orchestrator is the agent anyone in a room reaches. Make an agent on a model the orchestrator${asking.length > 0 ? `, or one on a coding CLI that asks (${asking.join(", ")})` : ""}.`;
}

/**
 * The orchestrator is never open to everyone, whichever is asked for second: it is the agent that holds the install,
 * and what it knows of the household is in what its model reads, whatever tools it is left with.
 */
export function openOrchestratorRefusal(agentId: string): string {
  return `${agentId} is the orchestrator, the agent that holds this install, so it is never open to everyone. Make another agent for the public and open that one.`;
}

function orchestratorOpenRefusal(agentId: string): string {
  return `${agentId} is open to everyone, so it cannot be the orchestrator, the agent that holds this install. Close it first, or make another agent the orchestrator.`;
}

/**
 * Nor is an agent on a coding CLI, whichever is asked for second: what makes an open agent safe is that the daemon
 * decides its tools, and a CLI brings its own.
 */
export function openOnCliRefusal(agentId: string): string {
  return `${agentId} works through a coding CLI, which brings tools of its own that Nouride cannot take away, so it is never open to everyone. Open an agent that answers on a model instead.`;
}

export function cliOnOpenRefusal(agentId: string): string {
  return `${agentId} is open to everyone, so it cannot work through a coding CLI, which brings tools of its own that Nouride cannot take away. Close it first.`;
}

export async function setOrchestrator(
  deps: Pick<SetupDeps, "registry" | "audit" | "config" | "configPath">,
  input: { agentId: string; actor: string },
): Promise<Result> {
  const agent = deps.registry.get(input.agentId);
  if (!agent) return { ok: false, error: `no agent "${input.agentId}"` };
  const onCli = agent.config.external ? orchestratorOnCliRefusal(input.agentId, agent.config.external.cli, cliRows(deps.config.externalClis)) : null;
  if (onCli) return { ok: false, error: onCli, field: "cli" };
  if (agent.config.access === "open") return { ok: false, error: orchestratorOpenRefusal(input.agentId) };
  const saved = await editDaemonConfig(deps.configPath, deps.config, (source) => namingOrchestrator(source, input.agentId));
  if (!saved.ok) return saved;
  log.info("orchestrator changed", { agent: input.agentId, actor: input.actor });
  deps.audit?.record({ action: "orchestrator_changed", agentId: input.agentId, actor: input.actor, details: {} });
  return { ok: true };
}

/**
 * Whether this agent's connections pair a stranger or drop them, or follow the daemon — `[agent]
 * access` in its own config.toml. `follow` is written rather than the key removed, the way `approvals`
 * writes `per-person`: the file then says it follows, instead of saying nothing. Not `open`: an agent is
 * opened with its limits, in one edit (`open-agent.ts`).
 */
export async function setAgentAccess(
  deps: Pick<SetupDeps, "registry" | "audit">,
  input: { agentId: string; access: Exclude<AgentAccess, "open">; actor: string },
): Promise<Result> {
  const agent = deps.registry.get(input.agentId);
  if (!agent) return { ok: false, error: `no agent "${input.agentId}"` };
  const saved = await editPackFile({
    path: join(agent.dir, "config.toml"),
    reload: () => deps.registry.reload(input.agentId),
    edit: (source) => upsertTomlTable(source, "agent", { access: input.access }),
  });
  if (!saved.ok) return saved;
  log.info("agent sender access changed", { agent: input.agentId, access: input.access, actor: input.actor });
  deps.audit?.record({ action: "agent_access_changed", agentId: input.agentId, actor: input.actor, details: { access: input.access } });
  return { ok: true };
}
