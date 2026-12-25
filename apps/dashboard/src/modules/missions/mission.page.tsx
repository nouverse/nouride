/**
 * One mission: whose it is and what can be said to it, what it does this moment and how far it is, then three tabs.
 * Progress is its checklist and its turns; Follow-up what its agent asks, what it is told and all that was said; Details
 * what it was set up with. A finished one shows its result first. A draft has no tabs: nothing of it has run, and what it
 * will do is changed here before it starts.
 *
 * Two sources. The record (`/missions/:id`), asked again every few seconds while it can change and as a slow net once it
 * cannot — a hidden tab asks for none of it, the query client's rule for an interval. And its conversation, read
 * exactly as the chat reads one (`useConversation`): the same live loop and event stream, so the "now" line and the
 * turns are what the chat would draw, and a turn ending reads the record again at once.
 *
 * Laid out by the page's own width (`@container/mission`) and not the window's: it stands in a panel beside a chat too.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { MissionDetail } from "@nouride/wire";
import { Mascot } from "@/commons/components/brand/Mascot";
import { partProps } from "@/commons/components/ui/SegmentedTabs";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { Card, EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { useConversation } from "@/commons/hooks/use-conversation";
import { useMissionAct } from "@/commons/hooks/use-mission-act";
import { useOwnWidth } from "@/commons/hooks/use-own-width";
import { usePageSubject } from "@/commons/hooks/use-page-subject";
import { useWide } from "@/commons/hooks/use-wide";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import { readsOnly } from "@/commons/lib/by-person";
import { missionName } from "@/commons/lib/mission-name";
import { isDraft } from "@/commons/lib/mission-waits";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { BriefCard } from "./components/BriefCard";
import { Checklist } from "./components/Checklist";
import { DraftForm } from "./components/DraftForm";
import { FollowUp, reads } from "./components/FollowUp";
import { MissionActions } from "./components/MissionActions";
import { MissionDetails } from "./components/MissionDetails";
import { useCalled } from "./components/MissionFace";
import { MissionHeader } from "./components/MissionHeader";
import { MissionResult } from "./components/MissionResult";
import { MissionTabs, PARTS } from "./components/MissionTabs";
import { MissionTimeline } from "./components/MissionTimeline";
import { NowLine } from "./components/NowLine";
import { OtherWait } from "./components/OtherWait";
import { ProgressLine } from "./components/ProgressLine";
import { WaitStrip } from "./components/WaitStrip";
import { useMissionDelete } from "./hooks/use-mission-delete";
import { useMissionTab } from "./hooks/use-mission-tab";
import { waitsOf, type MissionTab } from "./lib/follow-up";
import { briefShown, capitalised, doneSaid, progressOf } from "./lib/mission";

const OPEN_MS = 5_000;
const SETTLED_MS = 60_000;
/** The page's own width, in rems, from which its goal and its model stand in its header: `@2xl`, as its classes ask. */
const ROOMY = 42;

const noSession = () => {};

export interface MissionPageProps {
  missionId: string;
  /** The tab the address names, and how it is told of another: absent where the page stands in a panel, which has none. */
  tab?: MissionTab;
  onTab?: (tab: MissionTab, stay: boolean) => void;
}

export default function MissionPage({ missionId, ...address }: MissionPageProps) {
  const found = useQuery({
    queryKey: ["missions", "detail", missionId],
    queryFn: () => api.mission(missionId),
    refetchInterval: (query) => {
      const seen = query.state.data?.mission.seen;
      return seen === "working" || seen === "needs_you" ? OPEN_MS : SETTLED_MS;
    },
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  if (found.isLoading) return <DetailLoading cards={3} />;
  if (found.data) return <Mission detail={found.data} current={found.isFetchedAfterMount} {...address} />;
  if (found.error instanceof ApiError && found.error.status === 404) {
    return (
      <Card>
        <EmptyState pose="lost" title="No such mission" description={`There is no mission called ${missionId} here.`} action={<Link to="/missions" className="btn btn-sm btn-ghost">All missions</Link>} />
      </Card>
    );
  }
  return <ErrorNote error={found.error} />;
}

function Mission({ detail, current, tab, onTab }: Omit<MissionPageProps, "missionId"> & { detail: MissionDetail; /** What is drawn was read since the page opened, not kept from before. */ current: boolean }) {
  const { mission, plan } = detail;
  const me = useMe();
  const queryClient = useQueryClient();
  // What this page is about, for an agent asked from the chat that floats over it.
  usePageSubject(missionName(mission));
  // Nothing is sent from here, so the conversation is never a new one to move to.
  const conversation = useConversation({ sessionId: detail.sessionId, agentId: mission.agentId, onSession: noSession });
  const act = useMissionAct(mission.id);
  const remove = useMissionDelete(mission.id);
  const agent = useCalled()(mission.agentId).name;

  /** A turn ending moves the checklist and the meters: read the record again then, not on the next interval. */
  const readAgain = () => void queryClient.invalidateQueries({ queryKey: ["missions", "detail", mission.id] });
  const finished = conversation.turns.length;
  useEffect(() => {
    if (finished > 0) readAgain();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each turn that ended
  }, [finished]);

  // One the reader only reads, since it reports to a chat of theirs: nothing on the page changes it or answers it.
  const writable = canWrite(me.data ?? null) && !readsOnly(mission);
  const draft = isDraft(mission);
  const waits = waitsOf(detail, writable);
  const { shown, choose } = useMissionTab({ waits, settled: current && !me.isPending, ...(tab ? { tab } : {}), ...(onTab ? { onTab } : {}) });

  const page = useRef<HTMLDivElement>(null);
  const byWindow = useWide();
  const roomy = useOwnWidth(page, (width, rem) => width >= ROOMY * rem) ?? byWindow;

  const [telling, setTelling] = useState(false);
  /** What a press aims at in Follow-up, given the focus once that tab is on the screen. */
  const [aim, setAim] = useState<"question" | "yes" | "tell" | null>(null);
  useLayoutEffect(() => {
    if (aim === null || shown !== "follow-up") return;
    page.current?.querySelector<HTMLElement>(`[data-aim="${aim}"]`)?.focus();
    setAim(null);
  }, [aim, shown]);
  const lead = (to: NonNullable<typeof aim>) => {
    choose("follow-up", true);
    if (to === "tell") setTelling(true);
    setAim(to);
  };

  const live = conversation.liveTurns[0];
  const over = mission.seen === "done" || mission.seen === "ended";
  // Its result comes first once there is nothing left to do but read it: it ended, or waits to be accepted.
  const resultFirst = over || mission.waitKind === "accept";
  const handedBack = mission.report !== null || mission.files.length > 0;
  const result = handedBack && (
    <Card
      title="Result"
      description={resultFirst ? "What it handed back." : "What it handed back so far."}
      {...(mission.seen === "done" ? { actions: <Mascot pose="trophy" decorative className="-my-3 w-16" /> } : {})}
    >
      <MissionResult missionId={mission.id} report={mission.report} files={mission.files} workdir={mission.workdir} endedAt={mission.endedAt} />
      {mission.seen === "done" && <p className="mt-3 text-[13px] text-base-content/65 [overflow-wrap:anywhere]">{doneSaid(mission)}</p>}
    </Card>
  );

  return (
    <div ref={page} className="@container/mission mx-auto w-full max-w-[57.5rem] space-y-[18px]">
      <Link to="/missions" className="btn btn-ghost btn-xs -ml-2 gap-1.5 rounded-lg text-base-content/70">
        <ArrowLeft size={13} aria-hidden="true" /> Missions
      </Link>

      <MissionHeader mission={mission} yeses={waits.approvals.length} writable={writable} about={roomy || draft} {...(detail.jobName ? { jobName: detail.jobName } : {})}>
        <MissionActions
          mission={mission}
          agent={agent}
          writable={writable}
          pending={act.isPending || remove.isPending}
          onAct={(verb) => act.mutate({ verb })}
          onDelete={(force) => remove.mutateAsync(force)}
          onTell={reads(mission, draft) ? () => lead("tell") : undefined}
          onAgain={detail.reopens ? () => lead("tell") : undefined}
        />
      </MissionHeader>

      {/* Not over a draft: it waits to be started, which its own card says, and asks nothing of anybody. */}
      {mission.seen === "needs_you" && !draft && waits.n === 0 && !readsOnly(mission) && <OtherWait mission={mission} />}

      {draft ? (
        <>
          <Card title="Draft" description="Nothing has run. Change it here, then start it, or delete it.">
            <DraftForm key={mission.updatedAt} mission={mission} brief={detail.brief ?? null} ownFolder={mission.workdir.endsWith(`/missions/${mission.id}`)} writable={writable} inputs={detail.inputs ?? []} />
          </Card>
          {detail.brief && <BriefCard brief={detail.brief} shown={briefShown(detail.briefPath, mission.id)} />}
        </>
      ) : (
        <>
          {mission.seen === "working" && <NowLine mission={mission} live={live?.status === "running" ? live : undefined} jobs={conversation.jobs} {...(detail.reviewing ? { reviewing: detail.reviewing } : {})} />}
          <ProgressLine progress={progressOf(mission, plan)} />
          {mission.seen === "ended" && mission.reason && (
            <Card title="Why it ended">
              <p className="flex items-center gap-3 text-sm text-base-content/80 [overflow-wrap:anywhere]">
                <Mascot pose="stuck" decorative className="w-14" />
                <span className="min-w-0">{capitalised(mission.reason)}</span>
              </p>
            </Card>
          )}
          {resultFirst && result}
          <div className="-mt-2 space-y-2">
            <MissionTabs shown={shown} waiting={waits.n} onChoose={(next) => choose(next, false)} />
            <div {...partProps(PARTS, "progress", shown)} className="animate-fade space-y-[18px]">
              {shown === "progress" && (
                <>
                  <WaitStrip mission={mission} waits={waits} agent={agent} onLook={() => lead(waits.question ? "question" : "yes")} />
                  {!resultFirst && result}
                  <Card title="Checklist" description="Kept by the agent; every turn starts from it.">
                    <Checklist plan={plan} />
                  </Card>
                  <Card title="Turns" description="Newest first. Open a turn's steps to see what it did." className="min-w-0">
                    <MissionTimeline turns={conversation.turns} live={live} />
                  </Card>
                </>
              )}
            </div>
            {/* Kept while another tab is read: what is being written in it is not lost. */}
            <div {...partProps(PARTS, "follow-up", shown)} className="animate-fade">
              <FollowUp detail={detail} waits={waits} agent={agent} writable={writable} places={isAdmin(me.data ?? null)} telling={telling} onTelling={setTelling} onSaid={readAgain} />
            </div>
            <div {...partProps(PARTS, "details", shown)} className="animate-fade">
              {shown === "details" && <MissionDetails detail={detail} writable={writable} about={!roomy} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
