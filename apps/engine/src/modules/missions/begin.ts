/**
 * A mission begun, once `Missions.schedule` gave it a slot: its folder made ready, its chat told, and its first turn
 * queued. Its brief is in the folder before that turn names it. One opened again after its end goes on instead, in the
 * folder it has.
 */

import { createLogger } from "@nouride/shared";
import { againWhy } from "./again.ts";
import { sendBrief, type StartBriefs } from "./brief-sent.ts";
import type { MissionsDeps } from "./deps.ts";
import { givenPictures } from "./inputs.ts";
import type { Missions } from "./missions.ts";
import { goesOnCard, startedCard } from "./cards.ts";
import { againNotice, startedNotice } from "./notices.ts";
import { pageOpens, tellNotice } from "./telling.ts";
import { isFinal, type Mission, type OpenedAgain } from "./types.ts";

const log = createLogger("missions");

/**
 * On again after its end. Nothing is made ready: a mission that works where its person's own files are would be moved
 * into a worktree of its own now, away from the work it left there.
 */
function goOnAgain(missions: Missions, deps: MissionsDeps, mission: Mission, again: OpenedAgain): void {
  mission.again = null;
  deps.store.save(mission);
  deps.changed?.(mission);
  void tellNotice(deps, mission, { typed: againNotice(mission, again.by), card: goesOnCard(mission, `${again.by} opened it again`) });
  missions.queueTurn(mission, againWhy(again, mission), false, [], true);
}

/** `cutOff`: a restart met it before its first turn, so it is begun once more, over what that try left. */
export async function beginMission(missions: Missions, deps: MissionsDeps, briefs: StartBriefs, started: Mission, cutOff = false): Promise<void> {
  if (started.again) return goOnAgain(missions, deps, started, started.again);
  let moved: string | void = undefined;
  await briefs.written(started.id);
  try {
    moved = await deps.prepare(started, cutOff);
  } catch (err) {
    log.warn("a mission's folder could not be made: its first command will make it", { mission: started.id, error: String(err) });
  }
  // Read again: stopped or deleted while its worktree was made, the copy it began with was saved over that, and ran on.
  const mission = deps.store.get(started.id);
  if (!mission || isFinal(mission.status)) {
    log.info("a mission ended while its folder was made, so it was not begun", { mission: started.id, status: mission?.status ?? "deleted" });
    // Its row names the folder it was given, so nothing else would ever remove the worktree made for it.
    if (moved) void deps.remove?.({ ...(mission ?? started), workdir: moved }).catch((err: unknown) => log.warn("an ended mission's worktree could not be removed", { mission: started.id, error: String(err) }));
    return;
  }
  if (moved && moved !== mission.workdir) {
    mission.workdir = moved;
    mission.updatedAt = missions.now();
    deps.store.save(mission);
    deps.changed?.(mission);
  }
  // Paused meanwhile: it keeps what was made for it, and is given its turn when it is let go on.
  if (mission.status !== "running") return;
  log.info("mission started", { mission: mission.id, agent_id: mission.agentId, job: mission.jobId });
  // A job's run starts on its schedule, which its chat already knows: it is told when it is done or needs someone.
  if (!mission.jobId) {
    const [on, first, unseen] = [missions.worksOn(mission), mission.after ? deps.store.get(mission.after) : null, briefs.owes(mission.id)];
    const said = tellNotice(deps, mission, { typed: startedNotice(mission, on, first), card: startedCard(mission, on, first, unseen) });
    // A draft's brief went under its draft; one started with none is sent it here, under the notice that it started,
    // where it is not read on the page.
    if (unseen && !pageOpens(deps, mission)) void said.then(() => sendBrief(deps, mission));
  }
  missions.queueTurn(mission, "the mission starts. Write the checklist with `notes` (`steps`) first, then begin.", false, givenPictures(deps, mission));
}
