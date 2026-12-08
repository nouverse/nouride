/**
 * Home's second card: the first mission on the road, as Work's overview draws it (`MissionRoad`), with the step it is
 * at and how many helpers run alongside. Its name opens its own page; the rest of them are on Work.
 */

import { Link } from "@tanstack/react-router";
import type { MissionView } from "@nouride/wire";
import { Mascot } from "@/commons/components/brand/Mascot";
import { MissionRoad } from "@/commons/components/work/MissionRoad";
import { missionName } from "@/commons/lib/mission-name";
import { roadCardLine } from "../lib/home-words";
import { cn } from "@/commons/lib/utils";
import { ABOVE, HomeCard, QuietCard } from "./HomeCard";

export function RoadCard({ missions, helpers, nameOf }: { /** The missions on the road, the ones at work first. */ missions: readonly MissionView[]; /** What runs in the background now. */ helpers: number; nameOf: (agentId: string) => string }) {
  const first = missions[0];
  const list = first?.checklist;
  const counted = list && list.total > 0;
  return (
    <HomeCard name="road" tone="moving" title="On the road">
      {first ? (
        <div data-mission={first.id} className="min-w-0 space-y-2">
          <p className="font-display text-lg leading-snug font-medium text-base-content [overflow-wrap:anywhere]">
            <Link to="/missions/$missionId" params={{ missionId: first.id }} className={cn(ABOVE, "link link-hover line-clamp-2")} title={first.goal}>
              {missionName(first)}
            </Link>
          </p>
          <MissionRoad done={counted ? list.done : 0} total={counted ? list.total : 0} label={counted ? `${nameOf(first.agentId)}: ${list.done} of ${list.total} steps done` : `${nameOf(first.agentId)} has not listed its steps yet`} />
          <p data-road-line className="text-sm text-base-content/70 [overflow-wrap:anywhere]">
            {roadCardLine(first, nameOf(first.agentId), helpers, missions.length - 1)}
          </p>
        </div>
      ) : (
        <QuietCard title="Nothing is on the road" line="A mission you give an agent shows here as it moves." pose={<Mascot pose="ready" decorative className="w-20 shrink-0 sm:w-24" />} />
      )}
    </HomeCard>
  );
}
