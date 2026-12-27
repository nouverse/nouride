/**
 * The head of a mission's page: whose it is, with its face, what a person sees it as, what it is called, and what can be
 * said to it now. What it is to do and the model it works on stand here too where the page is wide enough, or while it
 * is a draft; on a phone they are in Details, so that a question is on the screen without a scroll.
 */

import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { MissionView } from "@nouride/wire";
import { ReadOnlyNote } from "@/commons/components/people/ReadOnlyNote";
import { Clamped } from "@/commons/components/ui/Clamped";
import { readsOnly } from "@/commons/lib/by-person";
import { missionName } from "@/commons/lib/mission-name";
import { goalSaid, shortId } from "../lib/mission";
import { AfterLine } from "./AfterLine";
import { MissionFace, useCalled } from "./MissionFace";
import { MissionModel } from "./MissionModel";
import { SeenBadge } from "./SeenBadge";
import { WhenLine } from "./WhenLine";

export function MissionHeader({ mission, jobName, yeses, writable, about, children }: { mission: MissionView; jobName?: string; /** How many yeses of its agent's wait for the reader. */ yeses: number; writable: boolean; /** Its goal and its model are said here, not in Details. */ about: boolean; /** What can be said to it now. */ children: ReactNode }) {
  const called = useCalled();
  const agent = called(mission.agentId);
  const toAgent = { to: "/agents/$agentId", params: { agentId: mission.agentId } } as const;
  return (
    <header className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-1 @2xl/mission:gap-x-4 @4xl/mission:grid-cols-[auto_minmax(0,1fr)_auto]">
      {agent.here ? (
        // The name beside it is the same link, and the one a keyboard and a screen reader are given.
        <Link {...toAgent} tabIndex={-1} aria-hidden="true" className="self-start @2xl/mission:self-center">
          <MissionFace agentId={mission.agentId} size="head" />
        </Link>
      ) : (
        <MissionFace agentId={mission.agentId} size="head" className="self-start @2xl/mission:self-center" />
      )}
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          {agent.here ? (
            <Link {...toAgent} className="font-bold text-base-content hover:underline" data-whose>
              {agent.name}
            </Link>
          ) : (
            <b className="font-bold text-base-content" data-whose>
              {agent.name}
            </b>
          )}
          <SeenBadge mission={mission} yeses={yeses} className="px-[11px] py-[3px] text-xs" />
          <span className="font-mono text-[13px] text-base-content/65">
            {shortId(mission.id)}
            {mission.byAgent ? ` · by ${called(mission.byAgent).name}` : ""}
            {mission.byApp ? ` · from ${mission.byApp}` : ""}
            {mission.jobId ? ` · a run of job ${jobName ?? mission.jobId}` : ""} · {/* The day and the minute are a hover away: a draft never "started". */}
            <WhenLine mission={mission} side="under" className="text-[13px]" head />
          </span>
        </div>
        <h1 className="text-xl leading-[1.3] text-base-content [overflow-wrap:anywhere] @2xl/mission:text-2xl">{missionName(mission)}</h1>
      </div>
      <div className="col-span-2 mt-1 @2xl/mission:col-span-1 @2xl/mission:col-start-2 @4xl/mission:col-start-3 @4xl/mission:mt-0">{children}</div>
      {/* Under the buttons too where they stand beside the title: five of them leave the title's column a third of the row. */}
      <div className="col-span-2 mt-1.5 space-y-1.5 empty:hidden @2xl/mission:col-span-1 @2xl/mission:col-start-2 @4xl/mission:col-span-2 @4xl/mission:col-start-2 @4xl/mission:mt-0">
        {about && <AboutMission mission={mission} writable={writable} />}
        {/* The mission it starts after, a tap away: what it waits for, or what it followed. */}
        <AfterLine mission={mission} />
        {readsOnly(mission) && <ReadOnlyNote thing={mission} />}
      </div>
    </header>
  );
}

/** What it is to do, said once where that is what it is called, and the model it works on while it is open. */
export function AboutMission({ mission, writable }: { mission: MissionView; writable: boolean }) {
  const goal = goalSaid(mission);
  return (
    <>
      {goal && <Clamped text={goal} more="Show the whole goal" className="max-w-[47.5rem] text-sm leading-relaxed text-base-content/70" />}
      {/* A stronger model costs more, and this is where a person reads it. */}
      <MissionModel mission={mission} writable={writable} />
    </>
  );
}
