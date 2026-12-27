/**
 * Helpers: the work agents handed to each other or left running, and what came of it. Everything that ran in the
 * background is here, a helper, another agent asked, a command: who did what for whom, in the words a person would use,
 * and the technical side of each folded at its end.
 *
 * Two columns where the page is wide enough: the list, and beside it the one that is open. Where it is not, the open
 * one stands in the list's place with a way back. One page under both addresses, so the list stays as it was while
 * another is opened.
 *
 * Three ways to narrow the list: what runs now, what somebody should look at (the daemon says which), and one agent's.
 * The first two and the agent are in the address, so a number on another page can link to what it counted. Asked again
 * every few seconds while anything runs, and slowly once nothing does; a hidden tab asks for nothing.
 */

import { useMemo, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { BackgroundJob } from "@nouride/wire";
import { AgentFilter } from "@/commons/components/agents/AgentFilter";
import { useAgentIds } from "@/commons/components/agents/AgentName";
import { SearchInput } from "@/commons/components/ui/SearchInput";
import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { ROW_SEARCH, StickyBar } from "@/commons/components/ui/StickyBar";
import { EmptyState, ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { useAgentFaces } from "@/commons/hooks/use-agent-face";
import { useNow } from "@/commons/hooks/use-now";
import { usePageTitle } from "@/commons/hooks/use-page-subject";
import { useRoomBeside } from "@/commons/hooks/use-room-beside";
import { api } from "@/commons/lib/api";
import { plural } from "@/commons/lib/format";
import { anyRunning } from "@/commons/lib/job-words";
import { LIST_BESIDE } from "@/commons/lib/panel-room";
import { useTextFilter } from "@/commons/lib/use-text-filter";
import { JobList } from "./components/JobList";
import { JobPanel } from "./components/JobPanel";
import { useOpenJob } from "./hooks/use-open-job";
import { byDay, inTab, searchedIn, type JobsSearch, type JobTab } from "./lib/job";

const RUNNING_MS = 5_000;
const SETTLED_MS = 30_000;
/** How often "2 min ago" and "2 min so far" are said again. */
const CLOCK_MS = 15_000;

const TABS: { value: JobTab; label: string; none: string }[] = [
  { value: "all", label: "All", none: "Nothing has run in the background yet" },
  { value: "running", label: "Running", none: "Nothing is running." },
  { value: "look", label: "Needs a look", none: "Nothing needs a look." },
];

/** Nothing under a tab, or nothing that matches what was typed, where the list would be. */
const None = ({ children }: { children: ReactNode }) => <p className="rounded-[22px] bg-base-100 px-5 py-10 text-center text-[15px] text-base-content/65">{children}</p>;

/** How long they are kept, as the daemon sweeps them: set on Logs, said here because a list that ends should say why. */
function Kept() {
  const windows = useQuery({ queryKey: ["retention"], queryFn: api.retention, retry: false });
  const days = windows.data?.windows.jobLogs;
  return days ? <p className="mt-4 ml-1 text-[13px] text-base-content/65">Kept for {plural(days, "day")}.</p> : null;
}

export default function JobsPage({ jobId, search }: { jobId?: string; search: JobsSearch }) {
  const page = useRef<HTMLDivElement>(null);
  const beside = useRoomBeside(page, LIST_BESIDE);
  const alone = jobId !== undefined && !beside;
  const navigate = useNavigate();
  const now = useNow(CLOCK_MS);
  const faceOf = useAgentFaces();
  const agents = useAgentIds();
  const [typed, setTyped] = useState("");
  usePageTitle("Helpers");

  const { agent, tab = "all" } = search;
  const list = useQuery({
    queryKey: ["jobs", "list", agent ?? ""],
    // The agent it was asked for, with the answer: while another agent's is on its way, this one's is still drawn.
    queryFn: async () => ({ of: agent ?? "", jobs: (await api.jobs(agent)).jobs }),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (anyRunning(query.state.data?.jobs ?? []) ? RUNNING_MS : SETTLED_MS),
    retry: false,
  });
  const jobs = useMemo(() => list.data?.jobs ?? [], [list.data]);
  const nameOf = (id: string) => faceOf(id).name;
  const listed = useMemo(() => jobs.filter((job) => inTab(job, tab)), [jobs, tab]);
  const found = useTextFilter(listed, typed, (job) => searchedIn(job, nameOf));
  const shown = new Set(found);
  const inOrder = byDay(found, (job) => job, now).flatMap(({ rows }) => rows);
  const open = useOpenJob({ jobId, beside, listed: inOrder, search });

  /** Another tab or another agent: the same visit, so Back leads out of the page and not through them. */
  const narrow = (next: JobsSearch) => {
    const to = { tab: "tab" in next ? next.tab : search.tab, agent: "agent" in next ? next.agent : agent };
    const kept: JobsSearch = { ...(to.tab ? { tab: to.tab } : {}), ...(to.agent ? { agent: to.agent } : {}) };
    void navigate(jobId ? { to: "/jobs/$jobId", params: { jobId }, search: kept, replace: true } : { to: "/jobs", search: kept, replace: true });
  };

  const countOf = (which: JobTab) => jobs.filter((job) => inTab(job, which)).length;
  const none = TABS.find((entry) => entry.value === tab)!.none;
  const nothing =
    typed.trim() !== "" && listed.length > 0 ? (
      <None>Nothing here matches.</None>
    ) : tab !== "all" ? (
      <None>{none}</None>
    ) : (
      <div className="rounded-[22px] border border-base-content/[0.08] bg-base-100">
        <EmptyState pose="sleeping" title={agent ? `${nameOf(agent)} has nothing here yet` : none} description="What your agents hand to each other or leave running is listed here, with what came of it." />
      </div>
    );

  return (
    <div ref={page} className="space-y-5 *:animate-fade" data-beside={beside ? "" : undefined} data-alone={alone ? "" : undefined}>
      {alone ? null : (
        <>
          <PageHeader title="Helpers" description="What your agents handed to each other or left running, and what came of it." className="pb-0" />
          <StickyBar label="Which helpers">
            <SegmentedTabs<JobTab>
              label="Which ones"
              tabs={TABS.map(({ value, label }) => ({ value, label, ...(list.data ? { after: <Count n={countOf(value)} highlight={value === "look" && countOf(value) > 0} /> } : {}) }))}
              value={tab}
              onChange={(next) => narrow({ tab: next === "all" ? undefined : next })}
            />
            <SearchInput value={typed} onChange={setTyped} placeholder="Search" label="Search helpers" className={ROW_SEARCH} />
            {agents.length > 1 || agent ? <AgentFilter agents={agents} value={agent} every="All agents" onChange={(next) => narrow({ agent: next })} /> : null}
          </StickyBar>
        </>
      )}
      <div className="beside:grid beside:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] beside:items-start beside:gap-5">
        {alone ? null : (
          <div className="min-w-0">
            {list.isPending ? (
              <ListLoading />
            ) : list.error && !list.data ? (
              <ErrorNote error={list.error} />
            ) : (
              // Keyed by what it lists, so another tab or another agent is drawn anew and moves nothing in it.
              <JobList key={`${tab} ${list.data?.of}`} jobs={listed} shown={(job: BackgroundJob) => shown.has(job)} openId={open.id} linkTo={open.linkTo} faceOf={faceOf} now={now} empty={nothing} />
            )}
            {jobs.length > 0 ? <Kept /> : null}
          </div>
        )}
        {open.id ? <JobPanel id={open.id} row={jobs.find((job) => job.id === open.id)} open={open} alone={alone} faceOf={faceOf} now={now} /> : null}
      </div>
    </div>
  );
}
