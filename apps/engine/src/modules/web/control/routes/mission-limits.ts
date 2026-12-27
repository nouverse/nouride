/**
 * The limits of a mission under way, changed by a person on its page:
 *
 *   POST /missions/:id/limits   { hours?, turns?, tokens? }   the ones that change; the others stay
 *
 * Held to the settings' own bounds, and to what the mission has spent (`missions/change-limits.ts`). Whoever may tell
 * it something, stop it or let it go on may change them, since each of those decides what it costs. The bounds are the
 * person's as they type: one that is refused is answered with what its field can hold, and nothing is changed.
 */

import type { MissionLimitsAnswer } from "@nouride/wire";
import { MISSION_LIMIT_BOUNDS } from "@nouride/shared";
import type { LimitsChanged, LimitsRefused } from "@/modules/missions/change-limits.ts";
import type { MissionLimit } from "@/modules/missions/decide.ts";
import { atLeast } from "@/modules/users/auth.ts";
import { jsonBody } from "../payloads.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { actorOf, mayNotAct } from "../whose.ts";

/** Each limit as a sentence starts with it, in the words the settings' own refusals have. */
const FIELD = { hours: "The hours", turns: "The turns", tokens: "The limit on model use" } as const satisfies Record<MissionLimit, string>;

/** A number as that field takes it: tokens in millions. */
function typed(limit: MissionLimit, value: number): string {
  return limit === "tokens" ? `${value / 1_000_000}M` : `${value}`;
}

/** Why nothing was changed, in the page's words: what the field can hold from here. */
function refusedPlain(refused: LimitsRefused): string {
  switch (refused.why) {
    case "missing":
      return "This mission is not there any more. Reload the list.";
    case "ended":
      return "This mission has already ended, so its limits are not changed.";
    case "draft":
      return "This mission has not started. Change its limits with the rest of the draft.";
    case "nothing":
      return "Nothing was changed: these are its limits already.";
    case "not-held":
      return "This mission is not held to a number of turns. Change its hours instead.";
    case "bounds": {
      const { min, max }: { min: number; max?: number } = MISSION_LIMIT_BOUNDS[refused.limit];
      return `Nothing was changed. ${FIELD[refused.limit]} can be ${max === undefined ? `${typed(refused.limit, min)} or more` : `from ${typed(refused.limit, min)} to ${typed(refused.limit, max)}`}${refused.limit === "turns" ? ", a whole number" : ""}.`;
    }
    case "spent":
      if (refused.least === null) return `Nothing was changed. The mission is past the most this limit can be set to. Once it stops at its limit, Continue gives it more.`;
      return `Nothing was changed. The mission has used that much already: ${FIELD[refused.limit]} can be ${typed(refused.limit, refused.least)} at least.`;
  }
}

/** What the change means for the mission as it stands. */
function changedPlain({ mission, goesOn, still }: LimitsChanged): string {
  if (goesOn) return "Saved. It goes on now.";
  if (still) return `Saved. It still waits for you, since it has reached ${still}.`;
  if (mission.status === "running") return "Saved. It holds from now on, and what it is doing goes on.";
  if (mission.waitKind === "paused") return "Saved. It stays paused until you press Resume.";
  return "Saved. It holds from now on.";
}

const STATUS = { missing: 404, ended: 409, draft: 409, nothing: 400, "not-held": 400, bounds: 400, spent: 409 } as const satisfies Record<LimitsRefused["why"], number>;

/** Registered before `/missions/:id/:verb`, which would take `limits` for a verb it does not know. */
export function registerMissionLimitsRoute(control: ControlApp, deps: ControlDeps): void {
  control.post("/missions/:id/limits", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json({ error: "missions are not run in this process" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const mission = missions.find(c.req.param("id"));
    if (!mission || mayNotAct(deps, actorOf(principal, deps.ctx.config.people), mission)) return c.json({ error: "no such mission", plain: "This mission is not there any more. Reload the list." }, 404);
    const body = await jsonBody(c);
    if (!body) return c.json({ error: "send { hours, turns, tokens }: the ones to change, each a number", plain: "Nothing was changed. A limit is a number: 12, or 0.5 for half an hour." }, 400);
    const changed = missions.changeLimits(mission.id, body, principal.user?.displayName?.trim() || principal.actor);
    if ("refused" in changed) return c.json({ error: changed.refused, plain: refusedPlain(changed) }, STATUS[changed.why]);
    // Both numbers of each, since what a mission may cost was decided here.
    deps.audit.record({ action: "mission_limits", actor: principal.actor, agentId: mission.agentId, details: { mission: mission.id, from: changed.from, to: changed.mission.limits, ...(changed.goesOn ? { goesOn: true } : {}) } });
    return c.json({ limits: changed.mission.limits, goesOn: changed.goesOn, note: changed.goesOn ? "Its limits are changed, and it goes on." : "Its limits are changed.", plain: changedPlain(changed) } satisfies MissionLimitsAnswer);
  });
}
