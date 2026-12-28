/**
 * The agents as the missions ask of them (`MissionsDeps.agents`), read from their packs and the config as they are now, so
 * a save on an agent's page counts at the next turn. One wiring for boot and for the tests of a mission's turn.
 */

import { privateWorkspace, type AgentRegistry } from "@nouride/persona";
import type { GlobalConfig } from "@nouride/shared";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import { missionOffFor } from "@/modules/missions/start.ts";
import { holdsAskAgent, peersFrom } from "@/modules/tools/builtins/ask-agent.ts";

export function missionAgents(params: { registry: Pick<AgentRegistry, "get" | "enabled" | "isPaused">; config: () => GlobalConfig }): Required<MissionsDeps["agents"]> {
  const { registry, config } = params;
  const { peers } = peersFrom(registry, () => config().agents.mentionsEnabled);
  return {
    exists: (agentId) => registry.get(agentId)?.config.enabled === true,
    asleep: (agentId) => registry.isPaused(agentId),
    privateDir: (agentId) => privateWorkspace(config().daemon.workspaceDir, agentId),
    nameOf: (agentId) => registry.get(agentId)?.config.displayName ?? agentId,
    missionOff: (agentId) => missionOffFor(registry.get(agentId)),
    asksOthers: (agentId) => holdsAskAgent(registry.get(agentId), peers(agentId)),
  };
}
