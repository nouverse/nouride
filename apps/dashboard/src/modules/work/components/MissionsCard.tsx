/**
 * Work's overview's missions, as its mockup draws them: a count for each state, each opening the Missions board on its
 * column; then what needs the person, what is on the road (up to three, each with its road, the held-up one marked),
 * the one finished last today, and the backlog (two drafts). Every row is one link to its mission, with no button in
 * it: a question is answered on the mission's page, a draft started there. Nothing here starts or stops a mission.
 */

import { Link } from "@tanstack/react-router";
import type { MissionView } from "@nouride/wire";
import type { ReactNode } from "react";
import { MissionRoad } from "@/commons/components/work/MissionRoad";
import { Tag, type TagTone } from "@/commons/components/ui/Tag";
import { missionName } from "@/commons/lib/mission-name";
import { isHeldUp } from "@/commons/lib/mission-road";
import { cn } from "@/commons/lib/utils";
import { backlogLine, finishedLine, needsLine, overviewCounts, roadRowLine, type OverviewMissions } from "../lib/overview-missions";
import { OverviewSection } from "./OverviewSection";

/** How many of each are drawn: the rest are a press away on the board. */
const ROADS = 3;
const DRAFTS = 2;

const COUNT_TONE: Record<string, string> = { needs: "border-accent/40 text-accent", held: "text-warning", road: "text-success" };
const MORE = "link link-hover block text-sm text-secondary";

export function MissionsCard({ groups, nameOf, now, aside }: { groups: OverviewMissions; nameOf: (agentId: string) => string; now: number; /** At the card's head: the notices' button. */ aside?: ReactNode }) {
  const counts = overviewCounts(groups);
  if (counts.length === 0) return null;
  const [last] = groups.finished;
  return (
    <OverviewSection name="missions" tone="moving" title="Missions" heading="words" aside={aside} all={{ to: "/missions", label: "All missions" }}>
      <nav aria-label="Missions by state" className="flex flex-wrap gap-2">
        {counts.map((one) => (
          <Link key={one.key} to="/missions" search={{ tab: one.tab }} data-count={one.key} className={cn("inline-flex items-baseline gap-1.5 rounded-full border border-base-content/10 px-3 py-1.5 text-sm text-base-content/75 transition-colors hover:border-base-content/25", COUNT_TONE[one.key])}>
            <b className="font-display">{one.count}</b> {one.words}
          </Link>
        ))}
      </nav>
      {groups.needs.length > 0 ? (
        <Group name="needs" tone="needs" title="Needs you">
          {groups.needs.map((mission) => (
            <Row key={mission.id} mission={mission} go="Answer" needs line={needsLine(mission, nameOf(mission.agentId), now)} />
          ))}
        </Group>
      ) : null}
      {groups.road.length > 0 ? (
        <Group name="road" tone="moving" title="On the road">
          {groups.road.slice(0, ROADS).map((mission) => (
            <Row key={mission.id} mission={mission} line={roadRowLine(mission, nameOf(mission.agentId))} road />
          ))}
          {groups.road.length > ROADS ? (
            <Link to="/missions" search={{ tab: "working" }} className={MORE}>
              and {groups.road.length - ROADS} more on the road
            </Link>
          ) : null}
        </Group>
      ) : null}
      {last || groups.backlog.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 *:min-w-0 md:grid-cols-2">
          {last ? (
            <Group name="finished" tone="moving" title="Just finished">
              <Row mission={last} line={finishedLine(last, nameOf(last.agentId))} />
              {groups.finished.length > 1 ? (
                <Link to="/missions" search={{ tab: "finished" }} className={MORE}>
                  {groups.finished.length - 1} more finished today
                </Link>
              ) : null}
            </Group>
          ) : null}
          {groups.backlog.length > 0 ? (
            <Group name="backlog" tone="plain" title="Backlog">
              {groups.backlog.slice(0, DRAFTS).map((mission) => (
                <Row key={mission.id} mission={mission} line={backlogLine(mission, nameOf(mission.agentId), now)} />
              ))}
              {groups.backlog.length > DRAFTS ? (
                <Link to="/missions" search={{ tab: "backlog" }} className={MORE}>
                  and {groups.backlog.length - DRAFTS} more in the backlog
                </Link>
              ) : null}
            </Group>
          ) : null}
        </div>
      ) : null}
    </OverviewSection>
  );
}

function Group({ name, tone, title, children }: { name: string; tone: TagTone; title: string; children: ReactNode }) {
  return (
    <div data-group={name} className="min-w-0 space-y-2">
      <Tag tone={tone} className="font-mono uppercase tracking-wide">
        {title}
      </Tag>
      {children}
    </div>
  );
}

/** One mission, the whole row its link: its name, where it goes, its line, and its road where it is on one. */
function Row({ mission, line, go = "Open", needs = false, road = false }: { mission: MissionView; line: string; go?: string; needs?: boolean; road?: boolean }) {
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
      className={cn(
        "block min-w-0 rounded-2xl border px-4 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-secondary/50",
        needs ? "border-accent/40 bg-accent/[0.06] hover:border-accent/60" : "border-base-content/[0.08] bg-base-200/40 hover:border-base-content/20",
      )}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="line-clamp-2 min-w-0 font-semibold leading-snug text-base-content [overflow-wrap:anywhere]">{missionName(mission)}</span>
        <span aria-hidden="true" className={cn("shrink-0 text-xs font-medium", needs ? "text-accent" : "text-base-content/65")}>
          {go} →
        </span>
      </span>
      <span data-line className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-base-content/70 [overflow-wrap:anywhere]">
        {held ? <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">Held up</span> : null}
        {line}
      </span>
      {road ? <MissionRoad done={counted ? list.done : 0} total={counted ? list.total : 0} label={counted ? `${list.done} of ${list.total} steps done` : "no steps listed yet"} /> : null}
    </Link>
  );
}
