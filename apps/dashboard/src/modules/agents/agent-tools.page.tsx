/**
 * One agent's tools: which it has and, for the orchestrator, the programs every agent runs. A tab of its own: under
 * Settings, among the budgets and the name, a person looking for what an agent can do did not find them.
 */

import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { isAdmin, useMe } from "@/commons/lib/session";
import { AgentTools } from "./components/AgentTools";
import { offersSharedTools, SharedTools } from "./components/SharedTools";
import { ExternalNote } from "./components/ExternalNote";

export default function AgentToolsPage({ agentId }: { agentId: string }) {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const me = useMe();
  const agent = status.data?.agents.find((entry) => entry.id === agentId);
  if (!agent) return null;
  const admin = isAdmin(me.data ?? null);

  return (
    <div className="space-y-6">
      <ExternalNote agentId={agentId} says={({ cli }) => `${cli} has its own tools for everyday work. The ones picked here are Nouride's, lent to it beside its own: memory, asking another agent, missions, schedules, and Nouride's terminal, the one that gives a command a secret saved for it. Nouride may ask you before one of them runs.`} />
      <AgentTools agentId={agent.id} tools={agent.tools} fresh={agent.newTools ?? []} every={agent.everyTool === true} admin={admin} open={agent.access === "open"} />
      {/* The orchestrator's alone: in any other agent's pack the setting changes nothing. */}
      {offersSharedTools(status.data?.orchestrator, agent) ? <SharedTools agent={agent} editable={admin} /> : null}
    </div>
  );
}
