/**
 * One mission: whose it is and what can be said to it, then three tabs right under it, with the way to its limits at the
 * end of their row while it is under way. Progress is how far it is against its limits, what it does this moment or why
 * it does nothing, what it handed back, its checklist and its turns; Follow-up what its agent asks, what it is told and
 * all that was said; Details what it was set up with. A draft has no tabs (`DraftParts`).
 *
 * Two sources. The record (`useMission`). And its conversation, read exactly as the chat reads one
 * (`useConversation`): the same live loop and event stream, so the "now" line and the turns are what the chat would
 * draw, and a turn ending reads the record again at once.
 *
 * Laid out by the page's own width (`@container/mission`) and not the window's: it stands in a panel beside a chat too
 * (`mission.pane.tsx`).
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { MissionDetail } from "@nouride/wire";
import { Mascot } from "@/commons/components/brand/Mascot";
import { missionAsk } from "@/commons/components/agents/page-asks";
import { OlderLine } from "@/commons/components/chat/OlderLine";
import { partProps } from "@/commons/components/ui/SegmentedTabs";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { Card, EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { useChatAgents } from "@/commons/hooks/use-chat-agents";
import { useConversation } from "@/commons/hooks/use-conversation";
import { useMissionAct } from "@/commons/hooks/use-mission-act";
import { useOwnWidth } from "@/commons/hooks/use-own-width";
import { usePageSubject } from "@/commons/hooks/use-page-subject";
import { useWide } from "@/commons/hooks/use-wide";
import { readsOnly } from "@/commons/lib/by-person";
import { openFloatingChat } from "@/commons/lib/floating-chat";
import { missionName } from "@/commons/lib/mission-name";
import { isDraft } from "@/commons/lib/mission-waits";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { ChangeLimits } from "./components/ChangeLimits";
import { Checklist } from "./components/Checklist";
import { DraftParts } from "./components/DraftParts";
import { FollowUp, reads } from "./components/FollowUp";
import { MissionActions } from "./components/MissionActions";
import { MissionDetails } from "./components/MissionDetails";
import { Meters } from "./components/Meters";
import { useCalled } from "./components/MissionFace";
import { MissionHeader } from "./components/MissionHeader";
import { MissionResult } from "./components/MissionResult";
import { MissionTabs, PARTS } from "./components/MissionTabs";
import { MissionTimeline } from "./components/MissionTimeline";
import { NowLine } from "./components/NowLine";
import { OtherWait } from "./components/OtherWait";
import { StandsBox } from "./components/StandsBox";
import { WaitStrip } from "./components/WaitStrip";
import { noSuchMission, useMission, useReadMissionAgain } from "./hooks/use-mission";
import { useMissionDelete } from "./hooks/use-mission-delete";
import { useMissionTab } from "./hooks/use-mission-tab";
import { useTabsInPlace } from "./hooks/use-tabs-in-place";
import { waitsOf, type MissionTab } from "./lib/follow-up";
import { capitalised, doneSaid, meters } from "./lib/mission";
import { haltedAt } from "./lib/stands";

/** The page's own width, in rems, from which its goal and its model stand in its header: `@2xl`, as its classes ask. */
const ROOMY = 42;
/** The one under which its tabs, with a count, and the button beside them do not stand in one row as wide as they are. */
const TIGHT = 22;

const noSession = () => {};

export interface MissionPageProps {
  missionId: string;
  /** The tab the address names, and how it is told of another: absent where the page stands in a panel, which has none. */
  tab?: MissionTab;
  onTab?: (tab: MissionTab) => void;
  /**
   * It stands in a panel beside a chat: what becomes of the panel once the mission is deleted, and `ask` where a
   * question to its agent goes in that chat's own box. Nothing leads back to the list, which is not where it was
   * opened from.
   */
  pane?: { onGone: () => void; ask?: () => void };
}

export default function MissionPage({ missionId, ...at }: MissionPageProps) {
  const found = useMission(missionId);
  if (found.isLoading) return <DetailLoading cards={3} />;
  if (found.data) return <Mission detail={found.data} current={found.isFetchedAfterMount} {...at} />;
  if (noSuchMission(found.error)) {
    return (
      <Card>
        <EmptyState pose="lost" title="No such mission" description={`There is no mission called ${missionId} here.`} {...(at.pane ? {} : { action: <Link to="/missions" className="btn btn-sm btn-ghost">All missions</Link> })} />
      </Card>
    );
  }
  return <ErrorNote error={found.error} />;
}

function Mission({ detail, current, tab, onTab, pane }: Omit<MissionPageProps, "missionId"> & { detail: MissionDetail; /** What is drawn was read since the page opened, not kept from before. */ current: boolean }) {
  const { mission, plan } = detail;
  const me = useMe();
  // What this page is about, for an agent asked from the chat that floats over it.
  usePageSubject(missionName(mission));
  // Nothing is sent from here, so the conversation is never a new one to move to.
  const conversation = useConversation({ sessionId: detail.sessionId, agentId: mission.agentId, onSession: noSession, whole: true });
  const act = useMissionAct(mission.id);
  const remove = useMissionDelete(mission.id, detail.sessionId, pane?.onGone);
  const agent = useCalled()(mission.agentId).name;

  /** A turn ending moves the checklist and the meters: read the record again then, not on the next interval. */
  const readAgain = useReadMissionAgain(mission.id);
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

  const tabs = useTabsInPlace();
  const page = useRef<HTMLDivElement>(null);
  const byWindow = useWide();
  const roomy = useOwnWidth(page, (width, rem) => width >= ROOMY * rem) ?? byWindow;
  const tight = useOwnWidth(page, (width, rem) => width < TIGHT * rem) ?? false;

  const [telling, setTelling] = useState(false);
  const [limiting, setLimiting] = useState(false);
  /** What a press aims at in Follow-up, given the focus once that tab is on the screen. */
  const [aim, setAim] = useState<"question" | "yes" | "tell" | null>(null);
  useLayoutEffect(() => {
    if (aim === null || shown !== "follow-up") return;
    page.current?.querySelector<HTMLElement>(`[data-aim="${aim}"]`)?.focus();
    setAim(null);
  }, [aim, shown]);
  const lead = (to: NonNullable<typeof aim>) => {
    choose("follow-up");
    if (to === "tell") setTelling(true);
    setAim(to);
  };

  // One that is switched off answers nobody, and one open to everyone is told nothing of the household's work.
  const answers = useChatAgents().agents.some((one) => one.id === mission.agentId && one.enabled && one.access !== "open");
  /** To the chat it stands beside where that is its agent's, else to the one that floats over the page: Chats has none. */
  const ask = pane ? pane.ask : () => openFloatingChat({ agent: mission.agentId, draft: missionAsk(missionName(mission)) });

  const live = conversation.liveTurns[0];
  const over = mission.seen === "done" || mission.seen === "ended";
  // All of it, once there is nothing left to do but read it: it ended, or waits to be accepted.
  const whole = over || mission.waitKind === "accept";
  const handedBack = mission.report !== null || mission.files.length > 0;
  const result = handedBack && (
    <Card
      title="Result"
      description={whole ? "What it handed back." : "What it handed back so far."}
      {...(mission.seen === "done" ? { actions: <Mascot pose="trophy" decorative className="-my-3 w-16" /> } : {})}
    >
      <MissionResult missionId={mission.id} report={mission.report} files={mission.files} workdir={mission.workdir} endedAt={mission.endedAt} />
      {mission.seen === "done" && <p className="mt-3 text-[13px] text-base-content/65 [overflow-wrap:anywhere]">{doneSaid(mission)}</p>}
    </Card>
  );

  return (
    <div ref={page} className="@container/mission mx-auto w-full max-w-[57.5rem] space-y-[18px]">
      {!pane && (
        <Link to="/missions" className="btn btn-ghost btn-xs -ml-2 gap-1.5 rounded-lg text-base-content/70">
          <ArrowLeft size={13} aria-hidden="true" /> Missions
        </Link>
      )}

      <MissionHeader mission={mission} yeses={waits.approvals.length} writable={writable} about={roomy || draft} {...(detail.jobName ? { jobName: detail.jobName } : {})}>
        <MissionActions
          mission={mission}
          agent={agent}
          writable={writable}
          pending={act.isPending || remove.isPending}
          onAct={(verb) => act.mutate({ verb })}
          onDelete={(force) => remove.mutateAsync(force)}
          onAsk={answers && canWrite(me.data ?? null) ? ask : undefined}
          onTell={reads(mission, draft) ? () => lead("tell") : undefined}
          onAgain={detail.reopens ? () => lead("tell") : undefined}
        />
      </MissionHeader>

      {draft ? (
        <DraftParts detail={detail} writable={writable} />
      ) : (
        <div style={tabs.room ? { minHeight: tabs.room } : undefined} data-tabs>
          <div ref={tabs.mark} />
          <MissionTabs
            shown={shown}
            waiting={waits.n}
            tight={tight}
            onChoose={(next) => {
              tabs.hold();
              choose(next);
            }}
          >
            {writable && !over && <ChangeLimits mission={mission} open={limiting} onOpen={setLimiting} />}
          </MissionTabs>
          <div className="mt-2">
            <div {...partProps(PARTS, "progress", shown)} className="animate-fade space-y-[18px]">
              {shown === "progress" && (
                <>
                  <WaitStrip mission={mission} waits={waits} agent={agent} onLook={() => lead(waits.question ? "question" : "yes")} />
                  <Meters meters={meters(mission, plan, detail.steps)} />
                  {mission.seen === "working" && <NowLine mission={mission} live={live?.status === "running" ? live : undefined} jobs={conversation.jobs} {...(detail.reviewing ? { reviewing: detail.reviewing } : {})} />}
                  {mission.seen === "needs_you" && waits.n === 0 && !readsOnly(mission) && <OtherWait mission={mission} plan={plan} onLimits={writable ? () => setLimiting(true) : undefined} />}
                  {mission.seen === "ended" && mission.reason && (
                    <StandsBox tone="ended" label="Why it ended">
                      {capitalised(mission.reason)}
                    </StandsBox>
                  )}
                  {result}
                  <Card title="Checklist" description="Kept by the agent; every turn starts from it.">
                    <Checklist plan={plan} halted={haltedAt(mission)} />
                  </Card>
                  <Card title="Turns" description="Newest first. Open a turn's steps to see what it did." className="min-w-0">
                    {/* Each is called by its number, which is counted from the first. */}
                    {conversation.older.left ? <OlderLine older={conversation.older} what="turns" /> : <MissionTimeline turns={conversation.turns} live={live} />}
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
        </div>
      )}
    </div>
  );
}
