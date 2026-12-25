/**
 * What follows a mission's end, once its record says it has ended and its chat is being told: its chat's line and its
 * checklist closed, what it did remembered, the mission that handed it out told, and the worktrees it made itself tidied.
 */

import { createLogger } from "@nouride/shared";
import { carryBack, closePlan } from "./carry.ts";
import type { MissionsDeps } from "./deps.ts";
import type { Missions } from "./missions.ts";
import { shortId } from "./page.ts";
import type { Mission } from "./types.ts";

const log = createLogger("missions");

export function afterEnd(missions: Missions, deps: MissionsDeps, mission: Mission): void {
  if (deps.notes) void carryBack(deps.notes, mission).catch((err: unknown) => log.warn("a chat's line for its mission could not be updated", { mission: mission.id, error: String(err) }));
  if (deps.notes) void closePlan(deps.notes, mission).catch((err: unknown) => log.warn("a done mission's checklist could not be closed", { mission: mission.id, error: String(err) }));
  // One that never started did no work to remember: a draft dropped or deleted left "Mission stopped" in its person's
  // memory, for a mission that never ran.
  if (mission.startedAt !== null) void deps.remember?.(mission).catch((err: unknown) => log.warn("a mission's episode could not be filed", { mission: mission.id, error: String(err) }));
  // Only work that ended done: what stopped or failed found no method to write down.
  if (mission.status === "done" && mission.startedAt !== null) deps.learn?.(mission);
  deps.helped?.(mission);
  tellParent(missions, deps, mission);
  tidy(deps, mission);
}

/** A mission handed out from inside another tells that one how it ended — its next turn starts from that. */
function tellParent(missions: Missions, deps: MissionsDeps, child: Mission): void {
  const parent = child.parentId ? deps.store.get(child.parentId) : null;
  if (!parent || parent.status !== "running") return;
  const what = child.status === "done" ? `is done: ${child.report ?? "no report"}` : `ended (${child.status}): ${child.reason ?? ""}`;
  missions.queueTurn(parent, `the mission you handed to ${child.agentId}, ${shortId(child.id)}, ${what}`, true);
}

/** The worktrees it made itself, removed now it has ended (`worktree.ts` `removeExtraWorktrees`). */
function tidy(deps: MissionsDeps, mission: Mission): void {
  void deps
    .tidy?.(mission)
    .then(({ removed, kept }) => {
      if (removed.length > 0 || kept.length > 0) log.info("a mission's own extra worktrees tidied", { mission: mission.id, removed, kept_uncommitted: kept });
    })
    .catch((err: unknown) => log.warn("a mission's extra worktrees could not be tidied", { mission: mission.id, error: String(err) }));
}
