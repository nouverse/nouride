/**
 * What is on the road: every mission at work as a road (`MissionRoad`), the first one whole, with its name, who is on
 * it, how long so far, the step it is at and the stops its checklist names, and the rest smaller under it. Each name
 * opens its mission; the Missions tab has all of them.
 */

import { Link } from "@tanstack/react-router";
import type { MissionView } from "@nouride/wire";
import { MissionRoad } from "@/commons/components/work/MissionRoad";
import { roadLine, type RoadStop } from "@/commons/lib/mission-road";
import { missionName } from "@/commons/lib/mission-name";
import { cn } from "@/commons/lib/utils";
import { OverviewSection } from "./OverviewSection";

/** How many roads are drawn: more would be the list this page is not. */
const ROADS = 4;

function Road({ mission, name, stops, compact = false }: { mission: MissionView; name: string; stops?: readonly RoadStop[] | null; compact?: boolean }) {
  const list = mission.checklist;
  const counted = list && list.total > 0;
  return (
    <article data-mission={mission.id} className={cn("min-w-0 space-y-1", compact && "border-t border-base-content/[0.06] pt-4")}>
      <h3 className={cn("leading-snug text-base-content [overflow-wrap:anywhere]", compact ? "font-sans text-sm font-semibold tracking-normal" : "text-lg")}>
        <Link to="/missions/$missionId" params={{ missionId: mission.id }} className="link link-hover line-clamp-2" title={mission.goal}>
          {missionName(mission)}
        </Link>
      </h3>
      <p className="text-sm text-base-content/70 [overflow-wrap:anywhere]">{roadLine(mission, name)}</p>
      <MissionRoad
        done={counted ? list.done : 0}
        total={counted ? list.total : 0}
        label={counted ? `${name}: ${list.done} of ${list.total} steps done` : `${name} has not listed its steps yet`}
        stops={stops}
        compact={compact}
      />
    </article>
  );
}

export function OnTheRoad({ missions, nameOf, stops }: { missions: readonly MissionView[]; nameOf: (agentId: string) => string; /** The first mission's stops, once its checklist is read. */ stops: readonly RoadStop[] | null }) {
  const [first, ...rest] = missions;
  if (!first) return null;
  const more = missions.length - ROADS;
  return (
    <OverviewSection name="road" tone="moving" title="On the road" all={{ to: "/missions", label: "All missions" }}>
      <Road mission={first} name={nameOf(first.agentId)} stops={stops} />
      {rest.slice(0, ROADS - 1).map((mission) => (
        <Road key={mission.id} mission={mission} name={nameOf(mission.agentId)} compact />
      ))}
      {more > 0 ? (
        <Link to="/missions" className="link link-hover block text-sm text-base-content/70">
          and {more} more
        </Link>
      ) : null}
    </OverviewSection>
  );
}
