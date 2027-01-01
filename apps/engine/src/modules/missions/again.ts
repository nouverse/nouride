/**
 * A mission that has ended, opened again by a person with what is still missing.
 *
 * Its checks passed and the work is short of what was meant; or it failed or was stopped, and is wanted after all. It goes
 * on where it left off, in its own folder and on its own branch, rather than as a new mission that has to read its way
 * into the work first. So it can only while that folder is kept (`KEEP_MS` after its end, less on a disk that is low):
 * with the folder gone, what it would go on from is gone.
 *
 * What is missing is a note, as any words of a person's to a mission are, and here it is required: with nothing said, its
 * agent would find everything done. It is queued as a mission that starts is, for a slot and its folder, and its first turn
 * is told how it stands (`againWhy`). Nothing of its earlier turns is remembered then: a coding CLI's session went with
 * the mission's end.
 */

import { clip, createLogger } from "@nouride/shared";
import { closeQuestion } from "./asking.ts";
import { carryOn } from "./carry.ts";
import { limitsNear, raisedLimits } from "./decide.ts";
import type { MissionsDeps } from "./deps.ts";
import type { Missions } from "./missions.ts";
import type { Acted, Refused } from "./person.ts";
import type { Mission, OpenedAgain, SaidBy } from "./types.ts";

const log = createLogger("missions");

/** How much of what it last said it did goes in its first turn's reason: the whole of its report is a call away. */
const SUMMARY_CHARS = 1_500;

const named = (mission: Pick<Mission, "id">): string => mission.id.slice(0, 10);

/** Why an ended mission cannot be opened again, or null. `said`: whether what is missing was said with it. */
export function againRefusal(missions: Pick<Missions, "folderKept">, mission: Mission, said: boolean): Refused | null {
  if (mission.startedAt === null) return { refused: `Mission ${named(mission)} was dropped before it started, so there is nothing to go on with.`, why: "ended" };
  if (!missions.folderKept(mission)) return { refused: `Mission ${named(mission)} has ended and its folder is gone, so there is nothing to go on from. Start a new one: /mission <goal>.`, why: "folder-gone" };
  return said ? null : { refused: `Mission ${named(mission)} has ended. Say what is still missing, and it goes on from there: /mission continue ${named(mission)} <what is missing>.`, why: "what-missing" };
}

/** Opened again: its end undone on its record, the note kept, and the mission queued. `note` keeps the person's words. */
export function openAgain(missions: Missions, deps: MissionsDeps, mission: Mission, who: SaidBy, note: (mission: Mission) => unknown): Acted {
  const now = missions.now();
  const was = mission.status as OpenedAgain["was"];
  log.info("an ended mission opened again", { mission: mission.id, by: who.name, was });
  // Who stopped it says nothing of the work; why it failed, or who took it unchecked, does.
  mission.again = { by: who.name, was, ...(was !== "stopped" && mission.reason ? { why: mission.reason } : {}) };
  // It has waited since its end, and does until its turn comes: its hours go on from where they stood.
  mission.waitingSince = mission.endedAt ?? now;
  closeQuestion(mission);
  Object.assign(mission, { status: "queued", reason: null, endedAt: null, wordOwedAt: null, reviewed: false, after: null, resumes: 0, warnedAt: null, nudgedAt: null, progressAt: now, updatedAt: now });
  mission.limits = raisedLimits(mission, limitsNear(mission, now, missions.inForce(mission)), deps.settings(), now);
  note(mission);
  deps.store.save(mission);
  deps.changed?.(mission);
  if (deps.notes) void carryOn(deps.notes, mission).catch((err: unknown) => log.warn("a chat's line for its mission could not be updated", { mission: mission.id, error: String(err) }));
  followersWait(missions, deps, mission);
  missions.schedule();
  return { mission: deps.store.get(mission.id) ?? mission };
}

/** Those held back because it had not ended done: it is open again, so each waits for it as it did at first. */
function followersWait(missions: Missions, deps: MissionsDeps, first: Mission): void {
  for (const follower of deps.store.open()) {
    if (follower.after !== first.id || follower.waitKind !== "after") continue;
    // Before it started is not time it waited while working (as for a proposal's yes, `acceptMission`).
    follower.waitingSince = null;
    missions.resume(follower);
    follower.status = "queued";
    deps.store.save(follower);
    deps.changed?.(follower);
  }
}

/** Why its first turn runs: who opened it and how it had ended, what of it is still there and what is not. */
export function againWhy(again: OpenedAgain, mission: Pick<Mission, "id" | "summary">): string {
  const said = mission.summary?.trim();
  return [
    `${again.by} opened this mission again after it had ended (${again.was}${again.why ? `: ${clip(again.why, 400)}` : ""}), and left you a note, marked NEW on this page: follow it.`,
    `What it did is in its folder. You remember none of your earlier turns, so read what is there, the checklist and the last report (\`mission\` action "show", id ${named(mission)}) before you change anything. Its background jobs ended with it, and so did any worktree you had made yourself.`,
    'Put what is missing on the checklist, do it, then call `mission` done again: its summary and its report are of the whole work, and take the place of the last ones.',
    ...(said ? [`The last summary: "${clip(said, SUMMARY_CHARS)}"`] : []),
  ].join(" ");
}
