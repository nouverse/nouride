/**
 * What an agent is doing right now (0.7.18) — the half of 0.8.0's agent status that needs nothing stored.
 *
 * The state `/status` carried was the pack's — `running`, `paused`, `error` — so an agent mid-answer, one stuck on a
 * question only a person can answer, and one with nothing to do all read `running`. This is worked out from what the
 * daemon already holds in memory: the turns running, the jobs running, the approvals waiting. Nothing is stored and
 * nothing is polled; a caller asks when it draws.
 *
 * When more than one is true the first wins: an agent working in one chat and waiting in another shows `waiting`,
 * the one only a person can move. `unavailable` is not a status but a reason beside one — the agent could not work
 * even if asked — so a fault is never mistaken for a mode. `asleep` (0.8.0) is the pause mark, which the registry keeps.
 */

import { describeStatus, type AgentActivity, type AgentRuntimeStatus, type AgentStatus, type GatewayPresence } from "@nouride/shared";
import type { PipelineDeps } from "./deps.ts";

export { describeStatus };
export type { AgentActivity, AgentStatus };

export function agentStatus(input: {
  state: AgentRuntimeStatus;
  enabled: boolean;
  turns: readonly { gatewayId: string; chatId: string }[];
  jobs: number;
  /** Its missions at work, and those waiting for a person. */
  missions: { atWork: number; waiting: number };
  waiting: number;
  /** Whether its model's provider holds a credential; null when that is not known. */
  credential: boolean | null;
  /** An external agent's (0.8.1): why its coding CLI cannot answer — not installed, not signed in — or null. */
  cli?: string | null;
}): AgentStatus {
  const unavailable = !input.enabled
    ? "switched off in its pack"
    : input.state === "error"
      ? "its pack failed to load"
      : input.cli
        ? input.cli
        : input.credential === false
          ? "its model's provider has no credential"
          : null;
  const activity: AgentActivity =
    input.waiting > 0 || input.missions.waiting > 0
      ? "waiting"
      : input.turns.length > 0 || input.jobs > 0 || input.missions.atWork > 0
        ? "working"
        : input.state === "paused"
          ? "asleep"
          : "idle";
  // One entry per conversation: two turns in one chat — a reply and a job's wake-up — are one place.
  const working = [...new Map(input.turns.map((turn) => [`${turn.gatewayId}\u0000${turn.chatId}`, { gatewayId: turn.gatewayId, chatId: turn.chatId }])).values()];
  return { activity, working, jobs: input.jobs, missions: input.missions.atWork, missionsWaiting: input.missions.waiting, waiting: input.waiting, unavailable };
}

/** What a bot shows of its agent (0.8.0): online while it works or waits for a person, idle, or do not disturb asleep. */
export function presenceFor(activity: AgentActivity): GatewayPresence {
  return activity === "asleep" ? "dnd" : activity === "idle" ? "idle" : "online";
}

/** What an agent is doing now, read from what the pipeline holds: `/status`'s line, and how a peer stands for another. */
export function statusOf(
  deps: Pick<PipelineDeps, "registry" | "providers" | "jobs" | "externalAgents" | "missionCommands" | "approvals">,
  running: readonly { agentId: string; gatewayId: string; chatId: string }[],
  agentId: string,
): AgentStatus {
  const agent = deps.registry.get(agentId);
  const provider = agent ? deps.providers.available().find((profile) => profile.name === agent.config.llm.provider) : undefined;
  return agentStatus({
    state: deps.registry.status(agentId),
    enabled: agent?.config.enabled ?? false,
    turns: running.filter((turn) => turn.agentId === agentId),
    // A command its coding CLI left running is work too: Nix's `sleep 30` showed it idle on the sofa.
    jobs: (deps.jobs?.running(agentId).length ?? 0) + (deps.externalAgents?.working?.().filter((cli) => cli.id === `cli:${agentId}`).length ?? 0),
    missions: deps.missionCommands?.forStatus(agentId) ?? { atWork: 0, waiting: 0 },
    waiting: deps.approvals.pending(agentId).length,
    // An external agent answers on its CLI's sign-in, not its model profile's credential.
    credential: provider && !agent?.config.external ? provider.hasCredential : null,
    cli: agent?.config.external ? (deps.externalAgents?.unavailable?.(agentId) ?? null) : null,
  });
}
