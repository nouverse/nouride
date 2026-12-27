/**
 * What narrows the Missions board, beside its search: whose they are (an admin's alone to pick, as on Chats and
 * Automations), and one agent's. How far back the finished ones go is Finished's own (`MissionBoard`).
 */

import { useNavigate } from "@tanstack/react-router";
import { AgentFilter } from "@/commons/components/agents/AgentFilter";
import { PeopleFilter } from "@/commons/components/people/PeopleFilter";
import type { Whose } from "@/commons/hooks/use-whose";
import { NOBODYS } from "@/commons/lib/by-person";

export function MissionFilters({
  picker,
  agent,
  agents,
}: {
  /** The people picker, for an admin; none for anyone else, who reads their own. */
  picker: { whose: Whose; setWhose: (next: Whose) => void } | null;
  /** The agent the address names (`?agent=`), as an agent's page links here: the daemon then sends that agent's only. */
  agent: string | undefined;
  /** Every agent's id, the orchestrator first. */
  agents: readonly string[];
}) {
  const navigate = useNavigate();
  return (
    <>
      {picker ? <PeopleFilter value={picker.whose} onChange={picker.setWhose} label="Whose missions" nobody={NOBODYS} /> : null}
      {agents.length > 1 || agent ? (
        <AgentFilter agents={agents} value={agent} onChange={(next) => void navigate({ to: "/missions", search: next ? { agent: next } : {} })} />
      ) : null}
    </>
  );
}
