/**
 * What the pane of a mission draws (`mission.pane.tsx`): the mission's page, under the pane's bar. It is the page itself,
 * so all that is said and pressed there is said and pressed here; only what would leave the chat does not: a mission
 * deleted puts the pane away, and Ask leads to the chat it stands beside where that chat is with the mission's own agent.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Maximize2 } from "lucide-react";
import { PANE_ROUND, PaneFrame, usePane } from "@/commons/components/pane/Pane";
import { api } from "@/commons/lib/api";
import { missionName } from "@/commons/lib/mission-name";
import { noSuchMission, useMission } from "../hooks/use-mission";
import MissionPage from "../mission.page";
import { useCalled } from "./MissionFace";

export default function MissionBeside({ id }: { id: string }) {
  const pane = usePane();
  const called = useCalled();
  const found = useMission(id);
  const mission = found.data?.mission;
  // The conversation it was opened from, as that holds it: whose it is, and whether anything is written there.
  const session = useQuery({ queryKey: ["transcript", pane.from], queryFn: () => api.transcript(pane.from), staleTime: 30_000 }).data?.session;
  const withItsAgent = session?.writable === true && session.agentId === mission?.agentId;
  return (
    <PaneFrame
      title={mission ? missionName(mission) : found.isPending ? "Opening…" : noSuchMission(found.error) ? "Not here any more" : "Not opened"}
      line={mission ? `Mission · ${called(mission.agentId).name}` : undefined}
      buttons={
        mission && pane.mode === "beside" ? (
          <Link to="/missions/$missionId" params={{ missionId: id }} className={PANE_ROUND} aria-label="Open its own page" title="Open its own page" data-mission-page>
            <Maximize2 size={14} aria-hidden="true" />
          </Link>
        ) : null
      }
      {...(session ? { chat: { agentId: session.agentId, who: called(session.agentId).name } } : {})}
      tag={{ "data-mission-pane": id }}
    >
      <Body id={id} asksHere={withItsAgent} />
    </PaneFrame>
  );
}

/** The page in the pane's body, drawn inside the frame: over a phone's whole screen, the way to the chat is the frame's to give. */
function Body({ id, asksHere }: { id: string; asksHere: boolean }) {
  const pane = usePane();
  return (
    <div className="bg-app min-h-0 flex-1 overflow-y-auto overscroll-contain" data-mission-body>
      {/* The page's own gutters, which its tabs run across as they stop at the top: on the box that scrolls, the room over
          them would hold the tabs that far below the bar, and what passes under them would show in it. */}
      <div className="px-4 pt-4 pb-8 sm:px-6 lg:px-8">
        <MissionPage missionId={id} pane={{ onGone: pane.onClose, ...(asksHere && pane.toChat ? { ask: pane.toChat } : {}) }} />
      </div>
    </div>
  );
}
