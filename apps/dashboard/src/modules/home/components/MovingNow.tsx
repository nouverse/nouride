/**
 * What is moving (0.8.24): each mission at work, by the agent doing it, with how far along its checklist is when it has
 * one. A mission without a checklist says it is working, rather than drawing a bar that guesses. With a `pose`, the cat
 * on its way beside the heading: Home's second picture (`moments.ts`).
 *
 * One mission moving, the usual case, and the card is the link, as the cards beside it are: only the mission's own line
 * opened it, and a click anywhere else on the card did nothing. With more than one, each has its row, as wide as the
 * card, and the row is the link.
 */

import { Link } from "@tanstack/react-router";
import type { Look } from "@/commons/cat/look";
import type { MissionView } from "@nouride/wire";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { Mascot, type Pose } from "@/commons/components/brand/Mascot";
import { LIFTS } from "@/commons/components/ui/CardGrid";
import { ProgressBar } from "@/commons/components/ui/ProgressBar";
import { Tag } from "@/commons/components/ui/Tag";
import { missionName } from "@/commons/lib/mission-name";
import { cn } from "@/commons/lib/utils";

const MOVING = new Set<MissionView["status"]>(["queued", "running", "checking"]);

/** The missions at work: queued, running, or being checked. */
export function moving(missions: readonly MissionView[]): MissionView[] {
  return missions.filter((mission) => MOVING.has(mission.status));
}

const CARD = "space-y-3 rounded-[22px] border border-base-content/[0.08] bg-base-100 p-4 shadow-soft sm:p-5";

/** One mission's line: who works on it, what it is called, and how far along it is. */
function MissionLine({ mission, look, name }: { mission: MissionView; look: Look | undefined; name: string }) {
  const checklist = mission.checklist;
  return (
    <>
      {look && <AgentAvatar look={look} name={name} size="sm" />}
      <span className="min-w-0 flex-1 space-y-1.5">
        <span className="block truncate text-sm font-semibold text-base-content">{missionName(mission)}</span>
        {checklist && checklist.total > 0 ? (
          <ProgressBar done={checklist.done} total={checklist.total} label={`${name}: ${checklist.done} of ${checklist.total} done`} />
        ) : (
          <span className="block text-xs text-base-content/65">{mission.status === "queued" ? `${name} starts it soon` : mission.status === "checking" ? `${name} is checking the work` : `${name} is working on it`}</span>
        )}
      </span>
    </>
  );
}

export function MovingNow({ missions, looks, names, pose }: { missions: MissionView[]; looks: Map<string, Look>; names: Map<string, string>; pose?: Pose }) {
  const heading = (
    <div className="flex items-center justify-between gap-3">
      <Tag tone="moving">Moving now</Tag>
      {/* Out of the card's flow by its margins: the list under the heading starts where it did. */}
      {pose && <Mascot pose={pose} decorative className="-my-4 w-16 sm:w-20" />}
    </div>
  );
  const nameOf = (mission: MissionView) => names.get(mission.agentId) ?? mission.agentId;
  const only = missions.length === 1 ? missions[0] : undefined;
  if (only) {
    return (
      <Link to="/missions/$missionId" params={{ missionId: only.id }} className={cn("block", CARD, LIFTS)}>
        {heading}
        <span className="flex items-center gap-3">
          <MissionLine mission={only} look={looks.get(only.agentId)} name={nameOf(only)} />
        </span>
      </Link>
    );
  }
  return (
    <section className={CARD}>
      {heading}
      <ul className="space-y-1">
        {missions.slice(0, 4).map((mission) => (
          <li key={mission.id}>
            {/* As wide as the card, by the margins that take back its padding: the row is what is pressed. */}
            <Link to="/missions/$missionId" params={{ missionId: mission.id }} className="-mx-2 flex items-center gap-3 rounded-[14px] px-2 py-1.5 transition-colors duration-200 hover:bg-base-content/[0.05]">
              <MissionLine mission={mission} look={looks.get(mission.agentId)} name={nameOf(mission)} />
            </Link>
          </li>
        ))}
      </ul>
      {missions.length > 4 && (
        <Link to="/missions" className="link link-hover text-sm text-base-content/70">
          and {missions.length - 4} more
        </Link>
      )}
    </section>
  );
}
