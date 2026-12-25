/**
 * What a mission was set up with, apart from the work and the talk: each limit it is held to and how much of it is used,
 * its brief, the folder it works in and what decides it is done. On a phone what it is to do and its model are here too.
 */

import { FolderOpen, GitBranch } from "lucide-react";
import type { MissionDetail } from "@nouride/wire";
import { FilePath } from "@/commons/components/ui/FilePath";
import { Card } from "@/commons/components/ui/ui";
import { branchSaid, briefShown, goalSaid, meters } from "../lib/mission";
import { BriefCard } from "./BriefCard";
import { DoneWhenCard } from "./DoneWhenCard";
import { Meters } from "./Meters";
import { AboutMission } from "./MissionHeader";

export function MissionDetails({ detail, writable, about }: { detail: MissionDetail; writable: boolean; /** Its goal and its model are said here, not in the header. */ about: boolean }) {
  const { mission } = detail;
  const branch = branchSaid(mission);
  return (
    <div className="space-y-[18px]" data-details>
      {about && (goalSaid(mission) || mission.worksOn) && (
        <Card title={goalSaid(mission) ? "Goal" : "Model"}>
          <div className="space-y-2">
            <AboutMission mission={mission} writable={writable} />
          </div>
        </Card>
      )}
      <Meters meters={meters(mission, detail.plan, detail.steps)} />
      {detail.brief && <BriefCard brief={detail.brief} shown={briefShown(detail.briefPath, mission.id)} />}
      <div className="grid items-start gap-[18px] @2xl/mission:grid-cols-2">
        {/* The folder it works in, named as the cards beside it are: a bare path read as nothing in particular. For an
            admin it is a way to it in Files. */}
        <Card title="Folder" description="Where it works, and where what it writes is kept." className="min-w-0">
          <p className="flex items-start gap-1.5 font-mono text-xs text-base-content/70 break-all" data-folder>
            <FolderOpen size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              <FilePath text={mission.workdir} link="text-primary hover:underline" />
            </span>
          </p>
          {branch && (
            <p className="mt-2 flex items-start gap-1.5 font-mono text-xs text-base-content/70 break-all" title="The branch its work is on" data-branch>
              <GitBranch size={13} className="mt-0.5 shrink-0" aria-label="Branch" />
              <span className="min-w-0">{branch}</span>
            </p>
          )}
        </Card>
        <DoneWhenCard mission={mission} />
      </div>
    </div>
  );
}
