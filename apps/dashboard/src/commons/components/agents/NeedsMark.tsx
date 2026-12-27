/**
 * "1 needs you", beside an agent's pill while it is in another state than waiting: an approval, a question or a result
 * of its waits for a person while it works, sleeps or cannot work. Pressed, it goes to what waits: the mission where
 * that is the one thing, the agent's missions where they are several, and otherwise Work, which opens on them.
 *
 * Where the pill is part of something pressed whole (a row, a picker), the mark is drawn there with no press of its own.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { AgentSummary } from "@nouride/wire";
import { needsWords, type Needs } from "@/commons/components/agents/agent-status-badge";
import { MOVING_MISSIONS, missionsWaiting } from "@/commons/hooks/use-needs-you";
import { api } from "@/commons/lib/api";
import { cn } from "@/commons/lib/utils";

const MARK = "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full text-xs font-semibold text-warning";

/** The mark with no press of its own. */
export function NeedsSaid({ needs, className }: { needs: Needs; className?: string | undefined }) {
  return (
    <span className={cn(MARK, className)} title={`${needs.said} waiting for you`} data-needs-you={needs.count}>
      <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
      {needsWords(needs)}
    </span>
  );
}

type Of = Pick<AgentSummary, "id" | "activity">;

/** Where what waits is answered. */
function useWhere({ id, activity }: Of) {
  // Read for the menu's count already, on every page: asked for nothing here, only looked at.
  const missions = useQuery({ queryKey: MOVING_MISSIONS, queryFn: () => api.missions(), enabled: false });
  if ((activity?.waiting ?? 0) > 0) return { to: "/work" } as const;
  const [first, ...more] = missionsWaiting(missions.data?.missions ?? []).filter((mission) => mission.agentId === id);
  return first && more.length === 0 ? ({ to: "/missions/$missionId", params: { missionId: first.id } } as const) : ({ to: "/missions", search: { agent: id } } as const);
}

/** `whole`: which things wait, in place of how many, where the line has room for it. */
export function NeedsMark({ agent, needs, whole = false, className, onGo }: { agent: Of; needs: Needs; whole?: boolean; className?: string | undefined; onGo?: () => void }) {
  const where = useWhere(agent);
  return (
    <Link
      {...where}
      className={cn(MARK, "relative underline-offset-2 before:absolute before:-inset-x-1 before:-inset-y-3.5 before:content-[''] hover:underline", className)}
      title={`${needs.said} waiting for you`}
      data-needs-you={needs.count}
      {...(onGo ? { onClick: onGo } : {})}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
      {whole ? `${needs.said} waiting for you` : needsWords(needs)}
    </Link>
  );
}
