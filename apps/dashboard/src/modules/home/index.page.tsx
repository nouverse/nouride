/**
 * Home: the greeting, three cards, and the agents. The greeting says in a line what is going on, with the box's state
 * in its corner and its warnings under it. The cards say what Work's overview says, each in a third of the page: what
 * waits for the person (who asked, and how many answers and memory facts), the first mission on the road, and the
 * day's automations as the last one, now and the next. Each keeps its place whatever it holds and opens where its
 * subject is answered or listed whole: Home answers nothing itself. Then the Office's picture with each agent as a
 * chip, and today's use at the foot.
 */

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/commons/lib/api";
import type { HealthPayload } from "@nouride/wire";
import { orchestratorFirst } from "@/commons/lib/agents";
import { useMe } from "@/commons/lib/session";
import { useNow } from "@/commons/hooks/use-now";
import { useWaitingSteps } from "@/commons/hooks/use-waiting-steps";
import { MOVING_MISSIONS, missionsWaiting, useNeedsYou } from "@/commons/hooks/use-needs-you";
import { dayBeats } from "@/commons/lib/automation-day";
import { anyRunning, runningNow } from "@/commons/lib/job-words";
import { onTheRoad } from "@/commons/lib/mission-road";
import { EmptyState } from "@/commons/components/ui/ui";
import { Hero } from "./components/Hero";
import { HomeLoading } from "./components/HomeLoading";
import { WaitingForYou } from "./components/WaitingForYou";
import { RoadCard } from "./components/RoadCard";
import { DayCard } from "./components/DayCard";
import { OfficeTeaser } from "./components/OfficeTeaser";
import { BoxLine, BoxWarnings } from "./components/BoxStatus";
import { UsageCard } from "./components/UsageCard";
import { SetupNotes } from "./components/SetupNotes";
import { summaryLine, waitsElsewhere } from "./lib/home-words";
import { QUIET, pickMoment } from "./moments";

const RUNNING_MS = 5_000;
const SETTLED_MS = 30_000;

export default function HomePage() {
  const health = useQuery<HealthPayload>({ queryKey: ["health"], queryFn: api.health, refetchInterval: 10_000 });
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, refetchInterval: 10_000 });
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, refetchInterval: 5_000, retry: false });
  const missions = useQuery({ queryKey: MOVING_MISSIONS, queryFn: () => api.missions(), refetchInterval: 15_000, retry: false });
  // Work's overview's own keys and reads: what is answered or stopped there is gone from here too.
  const jobs = useQuery({ queryKey: ["jobs", "list", ""], queryFn: () => api.jobs(), refetchInterval: (query) => (anyRunning(query.state.data?.jobs ?? []) ? RUNNING_MS : SETTLED_MS), retry: false });
  const automations = useQuery({ queryKey: ["automations", "list", "mine"], queryFn: () => api.automations(), refetchInterval: SETTLED_MS, retry: false });
  const runs = useQuery({ queryKey: ["cron", "recent-runs"], queryFn: () => api.cronRuns(200), refetchInterval: SETTLED_MS, retry: false });
  const needs = useNeedsYou();
  const waitingSteps = useWaitingSteps();
  const me = useMe();
  const now = useNow(SETTLED_MS);
  // This visit's quiet cat, picked once: the page polls, and it does not change under the person's eyes.
  const [resting] = useState(() => QUIET[pickMoment("quiet", QUIET.length)] ?? QUIET[0]!);

  const agents = orchestratorFirst(status.data?.agents ?? [], status.data?.orchestrator);
  const nameOf = (id: string) => agents.find((agent) => agent.id === id)?.displayName || id;

  if (health.isPending) return <HomeLoading />;

  if (health.error || !health.data) {
    return (
      <EmptyState pose="offline" title="Nouride is not answering" description="Whoever runs this server can check that Nouride is running." />
    );
  }

  const all = missions.data?.missions ?? [];
  const roads = onTheRoad(all);
  const awake = agents.filter((agent) => agent.enabled && agent.state === "running" && agent.activity?.activity !== "asleep").length;
  const name = me.data?.user?.displayName?.trim() || "";
  // What waits, by its kind: the facts Memory proposes, and everything else, which is answered on Work and its pages.
  const answers = needs.total - needs.facts;
  const askers = [...(approvals.data?.pending ?? []), ...missionsWaiting(all), ...(waitingSteps.data?.waiting ?? [])].map((one) => nameOf(one.agentId));
  const timezone = automations.data?.timezone ?? runs.data?.timezone ?? "UTC";
  // The last one that ran, now, and the next one: the whole day is Work's.
  const beats = dayBeats({ runs: runs.data?.runs ?? [], automations: automations.data?.automations ?? [], timezone, now, ran: 1, next: 1 });

  return (
    <div className="space-y-6">
      <Hero name={name} line={summaryLine(awake, roads.length, answers, needs.facts)} aside={<BoxLine health={health.data} agents={status.data?.agents ?? []} />} />
      <BoxWarnings health={health.data} />

      {/* A grid's column is as wide as its widest word unless its cards may be narrower: a path in one card pushed the next. */}
      <div className="grid grid-cols-1 gap-4 *:min-w-0 lg:grid-cols-3">
        <WaitingForYou askers={askers} answers={answers} facts={needs.facts} elsewhere={waitsElsewhere(needs)} resting={resting} />
        <RoadCard missions={roads} helpers={runningNow(jobs.data?.jobs ?? []).length} nameOf={nameOf} />
        <DayCard beats={beats} nameOf={nameOf} />
      </div>

      <OfficeTeaser agents={status.data?.agents ?? []} orchestrator={status.data?.orchestrator ?? null} />

      <UsageCard />
      <SetupNotes />
    </div>
  );
}
