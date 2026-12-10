/**
 * A mission's model, picked by a person on its page:
 *
 *   POST /missions/:id/model   { model }   a name, or null for the model it takes by itself
 *
 * Kept where `/model` keeps a chat's, on the mission's own conversation, which `equip` reads before the tier its turns
 * take: so a choice is that mission's alone, counts from its next turn, goes with its conversation, and is dropped with
 * every other choice of the agent's when what answers the agent is changed. A draft has no conversation yet: the
 * choice makes its row, which its first turn takes up.
 *
 * Whoever may change the mission may pick, since a choice changes what it costs. An ended one is not changed. A coding
 * CLI's pick is held to the models it offers, once a session of it has listed them; a model's name is not checked, as
 * `/model` does not check one, and a wrong one meets its provider's answer at the next turn.
 */

import type { MissionWorksOn } from "@nouride/wire";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { isFinal } from "@/modules/missions/types.ts";
import { atLeast } from "@/modules/users/auth.ts";
import { jsonBody } from "../payloads.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { thingOfMission, thingsFor } from "../whose.ts";
import { modelChoice } from "./chat-choices.ts";

/** Registered before `/missions/:id/:verb`, which would take `model` for a verb it does not know. */
export function registerMissionModelRoute(control: ControlApp, deps: ControlDeps): void {
  control.post("/missions/:id/model", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json({ error: "missions are not run in this process" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const mission = missions.find(c.req.param("id"));
    if (!mission || !thingsFor(deps, principal).changes(thingOfMission(mission))) return c.json({ error: "no such mission", plain: "This mission is not there any more. Reload the list." }, 404);
    if (isFinal(mission.status)) return c.json({ error: "the mission has ended", plain: "This mission has ended. Its model is not changed." }, 409);
    const body = (await jsonBody(c)) ?? {};
    if (!("model" in body)) return c.json({ error: "send { model }: a model's name, or null for the model it takes by itself" }, 400);
    const read = modelChoice(body.model);
    if ("error" in read) return c.json(read, 400);
    const agent = deps.registry.get(mission.agentId);
    if (!agent) return c.json({ error: "no such agent", plain: "Its agent is not there any more." }, 404);
    // A coding CLI switches a session only to a model it offers: one it does not is refused here, with what it offers,
    // rather than met as its own model at the next turn. None listed yet (no session has opened): taken as written.
    const offered = agent.config.external ? (deps.externalAgents?.models.of(agent.config.id).map((one) => one.value) ?? []) : [];
    if (read.model !== null && offered.length > 0 && !offered.includes(read.model)) {
      return c.json({ error: `its coding CLI does not offer \`${read.model}\` (it offers: ${offered.join(", ")})`, plain: "Its coding app does not offer that model. Pick one from the list." }, 400);
    }
    deps.pipeline.chooseInChat({ agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id }, { model: read.model });
    deps.audit.record({ action: "mission_model", actor: principal.actor, agentId: mission.agentId, details: { mission: mission.id, model: read.model } });
    const worksOn = missions.worksOn(mission);
    const plain = mission.startedAt === null ? "Saved. It starts on this model." : "Saved. It works on this model from its next turn.";
    const note = read.model === null ? "Back on the model it takes by itself, from its next turn." : `Kept for this mission: \`${read.model}\` from its next turn.`;
    return c.json({ ...(worksOn ? { worksOn } : {}), note, plain } satisfies { worksOn?: MissionWorksOn; note: string; plain: string });
  });
}
