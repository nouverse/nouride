/**
 * How much of a coding-CLI account's plan is used, as its maker or its CLI last said: each limit, the share of it used
 * and when it starts again. Asked on its own once the accounts are listed, so a maker slow to answer holds up nothing.
 * Where each agent on the account signs in by itself, each agent's own, under its name.
 */

import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { useAgentOrder } from "@/commons/components/agents/AgentName";
import { UseLines } from "@/commons/components/models/UseLines";
import { showsError } from "@/commons/lib/held-read";

export function AccountUse({ cli, account, names }: { cli: string; account: string; names: Readonly<Record<string, string>> }) {
  const query = useQuery({ queryKey: ["cli-account-use", cli, account], queryFn: () => api.cliAccountUse(cli, account), staleTime: 5 * 60_000, retry: false });
  const agents = useAgentOrder(query.data?.agents ?? [], (agent) => agent.id);
  if (query.isPending || showsError(query) || !query.data) return null;
  if (!query.data.agents) return <UseLines seen={query.data} />;
  return (
    <div className="space-y-2" data-account-use-each>
      {agents.map((agent) => (
        <div key={agent.id} className="space-y-1">
          <p className="text-xs font-semibold">{names[agent.id] ?? agent.id}'s own sign-in</p>
          <UseLines seen={agent} />
        </div>
      ))}
    </div>
  );
}
