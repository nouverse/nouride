/**
 * Home's second card: the missions on the road, up to three, each a row with its name, who and where it is, and its
 * road (`MissionRoad`), the one held up for its model marked so. Each row opens its mission; "All missions" the list
 * with the rest. It was the first mission alone with "N more", and the card opened Work.
 */

import { Link } from "@tanstack/react-router";
import type { MissionView } from "@nouride/wire";
import { Mascot } from "@/commons/components/brand/Mascot";
import { ErrorNote } from "@/commons/components/ui/ui";
import { MissionRoad } from "@/commons/components/work/MissionRoad";
import { missionName } from "@/commons/lib/mission-name";
import { isHeldUp } from "@/commons/lib/mission-road";
import { roadRowLine } from "../lib/home-words";
import { HomeCard, QuietCard } from "./HomeCard";

/** How many rows the card holds: the rest are on the list "All missions" opens. */
const SHOWN = 3;

export function RoadCard({ missions, unread, nameOf }: { /** The missions on the road, the ones at work first. */ missions: readonly MissionView[]; /** Why they could not be read, where they could not. */ unread: unknown; nameOf: (agentId: string) => string }) {
  const all = (
    <Link to="/missions" data-all-missions className="link link-hover shrink-0 text-sm text-secondary">
      All missions →
    </Link>
  );
  return (
    <HomeCard name="road" tone="moving" title="On the road" all={missions.length > 0 ? all : undefined}>
      {missions.length > 0 ? (
        <ul className="space-y-2">
          {missions.slice(0, SHOWN).map((mission) => (
            <li key={mission.id}>
              <RoadRow mission={mission} name={nameOf(mission.agentId)} />
            </li>
          ))}
        </ul>
      ) : unread ? (
        <ErrorNote error={unread} />
      ) : (
        <QuietCard title="Nothing is on the road" line="A mission you give an agent shows here as it moves." pose={<Mascot pose="ready" decorative className="w-20 shrink-0 sm:w-24" />} />
      )}
    </HomeCard>
  );
}

function RoadRow({ mission, name }: { mission: MissionView; name: string }) {
  const list = mission.checklist;
  const counted = list && list.total > 0;
  const held = isHeldUp(mission);
  return (
    <Link
      to="/missions/$missionId"
      params={{ missionId: mission.id }}
      title={mission.goal}
      data-mission={mission.id}
      {...(held ? { "data-held": "" } : {})}
      className="block min-w-0 rounded-2xl border border-base-content/[0.08] bg-base-200/40 px-3 pb-2 pt-2.5 outline-none transition-colors hover:border-base-content/20 focus-visible:ring-2 focus-visible:ring-secondary/50"
    >
      <span className="line-clamp-2 font-medium leading-snug text-base-content [overflow-wrap:anywhere]">{missionName(mission)}</span>
      <span data-road-line className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-base-content/70 [overflow-wrap:anywhere]">
        {held ? <span className="rounded-full bg-warning/15 px-2 py-0.5 font-medium text-warning">Held up</span> : null}
        {roadRowLine(mission, name)}
      </span>
      <MissionRoad done={counted ? list.done : 0} total={counted ? list.total : 0} label={counted ? `${name}: ${list.done} of ${list.total} steps done` : `${name} has not listed its steps yet`} />
    </Link>
  );
}
