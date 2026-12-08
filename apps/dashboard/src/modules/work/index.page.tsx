/**
 * Work's first tab, the overview: what waits for the person and what is moving without them, on one page that reads
 * top to bottom. A greeting that says both in a sentence; a card for each thing that waits, answered here as in its
 * chat; the missions on the road; the helpers, background jobs and services running; and the day's automations on one
 * line. Automations, missions and helpers are the section's other tabs (`SectionTabs`), each with all of its own; this
 * tab carries the count of what waits, as the menu's badge does, and the section opens on it.
 *
 * It was the list of what waits and nothing else: with nothing waiting it said so, however much was going on. That
 * empty page stays for when nothing waits and nothing moves at all. Every part is read from the route its own tab
 * reads, under the same key, so what is answered or stopped there is gone from here too. A part whose route is not on
 * (no background jobs, no scheduler) is not drawn.
 */

import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { PAGE_ASKS } from "@/commons/components/agents/page-asks";
import { EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { DayLine } from "@/commons/components/work/DayLine";
import { useAnswerApproval } from "@/commons/hooks/use-answer-approval";
import { useKnownChats } from "@/commons/hooks/use-known-chats";
import { useNow } from "@/commons/hooks/use-now";
import { MOVING_MISSIONS, missionsWaiting } from "@/commons/hooks/use-needs-you";
import { usePageTitle } from "@/commons/hooks/use-page-subject";
import { useWaitingSteps } from "@/commons/hooks/use-waiting-steps";
import { comingNext, dayBeats, whenNextRuns } from "@/commons/lib/automation-day";
import { anyRunning } from "@/commons/lib/job-words";
import { onTheRoad, roadStops } from "@/commons/lib/mission-road";
import { canWrite, useMe } from "@/commons/lib/session";
import { AskTask, Greeting } from "./components/Greeting";
import { HelpingOut } from "./components/HelpingOut";
import { OnTheRoad } from "./components/OnTheRoad";
import { OverviewSection } from "./components/OverviewSection";
import { WaitingCards } from "./components/WaitingCards";
import { busyLine } from "./lib/greeting";
import { helpingOut } from "./lib/helping";

const RUNNING_MS = 5_000;
const SETTLED_MS = 30_000;

export default function WorkPage() {
  // What the page is called, for the chat that floats over it: the greeting stands where a header would.
  usePageTitle("Work");
  const me = useMe();
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, refetchInterval: 5_000, retry: false });
  // Its outcome is a toast (the hook says why): an error inside a card went with the card on the next poll.
  const answer = useAnswerApproval();
  const missions = useQuery({ queryKey: MOVING_MISSIONS, queryFn: () => api.missions(), refetchInterval: 15_000, retry: false });
  const steps = useWaitingSteps();
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, staleTime: 30_000 });
  // The Helpers tab's, the Automations tab's and the Logs page's own keys and reads.
  const jobs = useQuery({ queryKey: ["jobs", "list", ""], queryFn: () => api.jobs(), refetchInterval: (query) => (anyRunning(query.state.data?.jobs ?? []) ? RUNNING_MS : SETTLED_MS), retry: false });
  const automations = useQuery({ queryKey: ["automations", "list", "mine"], queryFn: () => api.automations(), refetchInterval: SETTLED_MS, retry: false });
  const runs = useQuery({ queryKey: ["cron", "recent-runs"], queryFn: () => api.cronRuns(200), refetchInterval: SETTLED_MS, retry: false });
  const chats = useKnownChats();
  const now = useNow(SETTLED_MS);

  const all = missions.data?.missions ?? [];
  const roads = onTheRoad(all);
  const first = roads[0];
  // The first road's stops are its checklist's steps by name, which only the mission's own answer carries.
  const stated = Boolean(first?.checklist && first.checklist.total > 0);
  const detail = useQuery({ queryKey: ["missions", "detail", first?.id ?? ""], queryFn: () => api.mission(first!.id), enabled: stated, refetchInterval: 15_000, retry: false });

  const pending = approvals.data?.pending ?? [];
  const asking = missionsWaiting(all);
  const waiting = steps.data?.waiting ?? [];
  const count = pending.length + asking.length + waiting.length;
  const nameOf = (id: string) => status.data?.agents.find((agent) => agent.id === id)?.displayName || id;
  const helping = helpingOut(jobs.data?.jobs ?? [], { nameOf, missions: all, chats: chats.chats, now });
  const timezone = automations.data?.timezone ?? runs.data?.timezone ?? "UTC";
  const scheduled = automations.data?.automations ?? [];
  const beats = dayBeats({ runs: runs.data?.runs ?? [], automations: scheduled, timezone, now });
  const next = comingNext(scheduled, now)[0];

  if (approvals.error) return <ErrorNote error={approvals.error} />;
  // No part says it is empty before its answer does: the whole page waits for the five it is made of.
  if (approvals.isPending || missions.isPending || jobs.isPending || automations.isPending || runs.isPending) return <ListLoading shape="cards" count={2} />;
  if (count === 0 && roads.length === 0 && helping.length === 0 && beats.length === 0) {
    return <EmptyState pose="approved" title="Nothing is waiting for you" description="When an agent needs your yes before it goes on, it shows here and in its chat." action={<AskTask ask={PAGE_ASKS.work} />} />;
  }
  return (
    <div className="space-y-5 *:animate-fade">
      <h1 className="sr-only">Work</h1>
      <Greeting
        waiting={count}
        line={busyLine({ waiting: count, missions: roads.length, helpers: helping.length, next: next?.nextRunAt ? whenNextRuns(next.nextRunAt, now, timezone) : null })}
        ask={<AskTask ask={PAGE_ASKS.work} />}
      />
      <WaitingCards approvals={pending} steps={waiting} missions={asking} nameOf={nameOf} canAnswer={canWrite(me.data ?? null)} answering={answer.isPending} onAnswer={(request, decision) => answer.mutate({ request, decision })} />
      <OnTheRoad missions={roads} nameOf={nameOf} stops={stated && detail.data?.mission?.id === first?.id ? roadStops(detail.data?.plan?.steps) : null} />
      <HelpingOut helping={helping} />
      {beats.length > 0 ? (
        <OverviewSection name="day" tone="plain" title="Automations today" all={{ to: "/automations", label: "All automations" }}>
          <DayLine beats={beats} nameOf={nameOf} />
        </OverviewSection>
      ) : null}
    </div>
  );
}
