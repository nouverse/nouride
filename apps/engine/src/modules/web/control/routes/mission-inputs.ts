/**
 * Files given to a draft from its page (`missions/inputs.ts`): the new mission form's and a draft's upload.
 *
 *   POST   /missions/:id/inputs          multipart `files`: added to it, kept in its folder, named in its brief
 *   DELETE /missions/:id/inputs/:name    one taken away again
 *
 * Whoever may change the mission, while it is a draft: a started mission's files are fixed. Held to the limits a chat's
 * files are (`[attachments] max_size_mb`), and to a draft's count (`INPUTS_MAX`).
 */

import type { MissionInputs } from "@nouride/wire";
import type { KeptInput } from "@/modules/missions/inputs.ts";
import { INPUTS_MAX } from "@/modules/missions/inputs.ts";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { thingOfMission, thingsFor } from "../whose.ts";

/** What a draft's form shows of one: its name and its size. Never its path on this server. */
const shown = (inputs: readonly KeptInput[]) => inputs.map(({ name, size }) => ({ name, size }));

/** Registered before `/missions/:id/:verb`, which would take `inputs` for a verb it does not know. */
export function registerMissionInputRoutes(control: ControlApp, deps: ControlDeps): void {
  const missing = { error: "no such mission", plain: "This mission is not there any more. Reload the list." };

  control.post("/missions/:id/inputs", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json({ error: "missions are not run in this process" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const mission = missions.find(c.req.param("id"));
    if (!mission || !thingsFor(deps, principal).changes(thingOfMission(mission))) return c.json(missing, 404);
    let form: Record<string, unknown>;
    try {
      form = (await c.req.parseBody({ all: true })) as Record<string, unknown>;
    } catch {
      return c.json({ error: "expected a multipart form" }, 400);
    }
    const raw = form.files ?? form.file;
    const files = (Array.isArray(raw) ? raw : [raw]).filter((entry): entry is File => entry instanceof File);
    if (files.length === 0) return c.json({ error: "no files in the request", plain: "Pick a file first." }, 400);
    if (files.length > INPUTS_MAX) return c.json({ error: `${files.length} files at once, over the limit of ${INPUTS_MAX}`, plain: `A mission is given ${INPUTS_MAX} files at most.` }, 413);
    const maxBytes = deps.ctx.config.attachments.maxSizeMb * 1024 * 1024;
    const big = files.find((file) => file.size > maxBytes);
    if (big) return c.json({ error: `${big.name} is larger than ${deps.ctx.config.attachments.maxSizeMb} MB`, plain: `${big.name} is too large: ${deps.ctx.config.attachments.maxSizeMb} MB at most.` }, 413);
    const add = await Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
    const changed = await missions.changeInputs(mission.id, { add });
    if ("refused" in changed) return c.json({ error: changed.refused, plain: "The files were not added. Check what you picked, and try again." }, 409);
    deps.audit.record({ action: "mission_inputs", actor: principal.actor, agentId: mission.agentId, details: { mission: mission.id, added: add.map((file) => file.name) } });
    return c.json({ inputs: shown(changed.inputs), note: `${add.length} kept in its folder and named in its brief`, plain: "Added. Its brief names them." } satisfies MissionInputs);
  });

  control.delete("/missions/:id/inputs/:name", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json({ error: "missions are not run in this process" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const mission = missions.find(c.req.param("id"));
    if (!mission || !thingsFor(deps, principal).changes(thingOfMission(mission))) return c.json(missing, 404);
    const name = c.req.param("name");
    const changed = await missions.changeInputs(mission.id, { drop: name });
    if ("refused" in changed) return c.json({ error: changed.refused, plain: "It was not taken away. Reload the draft and try again." }, 409);
    deps.audit.record({ action: "mission_inputs", actor: principal.actor, agentId: mission.agentId, details: { mission: mission.id, removed: name } });
    return c.json({ inputs: shown(changed.inputs), note: `${name} taken away`, plain: "Taken away. Its brief no longer names it." } satisfies MissionInputs);
  });
}

export { shown as inputsShown };
