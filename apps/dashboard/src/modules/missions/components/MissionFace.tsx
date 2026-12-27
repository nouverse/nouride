/**
 * The face of the agent a mission belongs to, wherever its page draws it: the agent's own. Until the agents are known a
 * plain tile stands there, so that nobody is said to be gone while they are still being asked for. One that was deleted
 * has no face left: the cat that wonders where it went, once, at the head of the page, and a plain tile in a row.
 */

import { useQuery } from "@tanstack/react-query";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { Mascot } from "@/commons/components/brand/Mascot";
import { useAgentFace } from "@/commons/hooks/use-agent-face";
import { api } from "@/commons/lib/api";
import { cn } from "@/commons/lib/utils";

const TILE = {
  head: "size-14 rounded-[16px] @max-2xl/mission:size-11 @max-2xl/mission:rounded-[13px]",
  sm: "size-10 rounded-[12px]",
  xs: "size-8 rounded-[10px]",
} as const;

export function MissionFace({ agentId, size, className }: { agentId: string; size: keyof typeof TILE; className?: string }) {
  const face = useAgentFace(agentId);
  const known = useQuery({ queryKey: ["status"], queryFn: api.status }).data !== undefined;
  // Its name always stands beside it, so the picture is for the eye alone.
  if (face?.look) return <AgentAvatar look={face.look} name="" size={size} className={className} />;
  if (known && size === "head") return <Mascot pose="confused" decorative className={cn("w-14 @max-2xl/mission:w-11", className)} />;
  return <span aria-hidden="true" data-no-face={known ? "gone" : "asked"} className={cn("block shrink-0 bg-base-content/[0.08]", !known && "animate-pulse", TILE[size], className)} />;
}

/** The name an agent goes by, for words about it: its id where it is not known, or was deleted. */
export function useCalled(): (agentId: string) => { name: string; here: boolean } {
  const agents = useQuery({ queryKey: ["status"], queryFn: api.status }).data?.agents;
  return (agentId) => {
    const agent = agents?.find((one) => one.id === agentId);
    return { name: agent?.displayName || agentId, here: agent !== undefined };
  };
}
