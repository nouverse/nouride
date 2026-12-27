/**
 * The limits of a mission under way, changed by a person on its page: its hours, its turns, its tokens. The settings
 * reach only the missions made after them, and a draft's form ends at its start, so a person who saw a mission would
 * run past its hours could only wait for it to stop and press Continue.
 *
 * A person's alone, as raising one by Continue is: no agent has a tool that comes here, its own mission included.
 *
 * The new number is read where every limit is read, at the next check of them, so nothing at work is cut or started
 * over. One that is waiting at a limit goes on once it is at none any more: the change was the yes it waited for.
 */

import { createLogger, MISSION_LIMIT_BOUNDS, missionLimitRefusal } from "@nouride/shared";
import { limitReached, type MissionLimit } from "./decide.ts";
import type { MissionsDeps } from "./deps.ts";
import { isDraft } from "./drafts.ts";
import type { Missions } from "./missions.ts";
import { workedMs } from "./page.ts";
import { LIMIT_KEYS } from "./start.ts";
import { isFinal, type Mission } from "./types.ts";

const log = createLogger("missions");

/** What each limit is typed in on a page: the least step past what is spent that its field can say. */
const STEP: Record<MissionLimit, number> = { hours: 0.01, turns: 1, tokens: 100_000 };

/** Why a change was refused, for the page to word (`web/control/routes/mission-limits.ts`). */
export type LimitsRefused = { refused: string } & (
  | { why: "missing" | "ended" | "draft" | "nothing" | "not-held" }
  | { why: "bounds"; limit: MissionLimit }
  /** Spent already: `least`, what the limit can be from here, or null where that is past the most a limit can be. */
  | { why: "spent"; limit: MissionLimit; least: number | null }
);

/** Changed: `goesOn`, it waited at a limit and works again; `still`, the limit it goes on waiting at, in its notice's words. */
export type LimitsChanged = { mission: Mission; from: Mission["limits"]; goesOn: boolean; still: string | null };

/** What a mission has spent of each limit, with what is in no count yet: its helpers' tokens and its CLI's turn at work. */
function spentOf(missions: Missions, mission: Mission): Record<MissionLimit, number> {
  const { helpers, running } = missions.unsettled(mission);
  return { hours: workedMs(mission, missions.now()) / 3_600_000, turns: mission.turnsUsed, tokens: mission.tokensUsed + helpers + running };
}

/** The least a limit can be with `spent` gone, in its field's step: the first above it, and within the limit's bounds. */
function leastAbove(limit: MissionLimit, spent: number): number | null {
  const bounds: { min: number; max?: number } = MISSION_LIMIT_BOUNDS[limit];
  const least = Math.max(bounds.min, Number(((Math.floor(spent / STEP[limit] + 1e-9) + 1) * STEP[limit]).toFixed(2)));
  return bounds.max !== undefined && least > bounds.max ? null : least;
}

/** Why one limit cannot be this, or null. At what is spent it is refused too: a limit is reached there, not past it. */
function refusal(limit: MissionLimit, value: unknown, spent: number, held: boolean): LimitsRefused | null {
  if (!held) return { refused: "This mission is held to no turn limit: a coding CLI does its work.", why: "not-held" };
  const outside = missionLimitRefusal(limit, value, `Its ${limit} limit`);
  if (outside) return { refused: outside, why: "bounds", limit };
  if ((value as number) > spent) return null;
  const least = leastAbove(limit, spent);
  return { refused: `Its ${limit} limit cannot be ${value}: it has spent that already.${least === null ? "" : ` From here it can be ${least} at least.`}`, why: "spent", limit, least };
}

/** Changes the limits named, all or none: one that is refused leaves every one as it was. */
export function changeLimits(missions: Missions, deps: MissionsDeps, id: string, asked: Readonly<Record<string, unknown>>, by: string): LimitsChanged | LimitsRefused {
  const mission = missions.find(id);
  if (!mission) return { refused: `No mission ${id}.`, why: "missing" };
  if (isFinal(mission.status)) return { refused: `Mission ${mission.id} has already ended (${mission.status}).`, why: "ended" };
  // Its form has them with the rest of it, and says again in its chat what is to be started.
  if (isDraft(mission)) return { refused: `Mission ${mission.id} is a draft: its limits are changed with the draft.`, why: "draft" };
  const from = mission.limits;
  // One sent as it is changes nothing, and is judged by nothing: Continue may have left it past what can be typed.
  const changed = LIMIT_KEYS.filter((limit) => asked[limit] !== undefined && asked[limit] !== from[limit]);
  if (changed.length === 0) return { refused: "None of its limits changes.", why: "nothing" };
  const spent = spentOf(missions, mission);
  const inForce = missions.inForce(mission);
  for (const limit of changed) {
    const refused = refusal(limit, asked[limit], spent[limit], limit !== "turns" || inForce.turns);
    if (refused) return refused;
  }
  mission.limits = { ...from, ...Object.fromEntries(changed.map((limit) => [limit, asked[limit] as number])) };
  // Its chat is told again at 80%: what it was told is of a number that no longer holds.
  mission.warnedAt = null;
  mission.updatedAt = missions.now();
  log.info("a mission's limits changed", { mission: mission.id, by, ...Object.fromEntries(changed.map((limit) => [limit, mission.limits[limit]])) });
  if (mission.waitKind !== "limit") {
    deps.store.save(mission);
    deps.changed?.(mission);
    return { mission, from, goesOn: false, still: null };
  }
  const still = limitReached(mission, missions.now(), inForce, missions.unsettled(mission));
  if (still) {
    // The one left, named: the one it stopped at may be the one just raised.
    mission.reason = still;
    deps.store.save(mission);
    deps.changed?.(mission);
    return { mission, from, goesOn: false, still };
  }
  missions.freshStart(mission.id);
  missions.resume(mission);
  deps.store.save(mission);
  deps.changed?.(mission);
  // Behind a turn still ending, as a person's Continue is (`person.ts` `goesOn`).
  missions.queueTurn(mission, `${by} raised your limits. Go on from your checklist.`, true);
  return { mission, from, goesOn: true, still: null };
}
