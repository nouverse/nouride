/**
 * What an agent is called and what it is for, as its Settings tab changes them: its name (`setup/identity-name.ts`) and
 * its headline (`setup/identity-headline.ts`). Each is a line of its IDENTITY.md, the name in its pack's settings too.
 *
 * Registered before the agents' own routes, whose `/agents/:id/:action` would take `name` and `headline` for actions.
 */

import { join, readTextFileIfExists, writeTextFileAtomic } from "@nouride/runtime";
import { upsertTomlTable } from "@/modules/config/edit.ts";
import { cleanHeadline, HEADLINE_MAX, withHeadline } from "@/modules/setup/identity-headline.ts";
import { cleanName, NAME_MAX, nameInIdentity } from "@/modules/setup/identity-name.ts";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";

export function registerAgentIdentityRoutes(control: ControlApp, deps: ControlDeps): void {
  /**
   * What this agent is for, said to its peers and shown on the Agents pages: the `Headline:` line of its IDENTITY.md
   * (`setup/identity-headline.ts`). One line, written into the file as it is now, and the agent reloaded — the next turn of
   * every agent reads it.
   */
  control.post("/agents/:id/headline", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const id = c.req.param("id");
    const agent = deps.registry.get(id);
    if (!agent) return c.json({ error: `no agent "${id}"` }, 404);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const headline = typeof body.headline === "string" ? cleanHeadline(body.headline) : null;
    if (!headline) return c.json({ error: `A headline is one short line, 1–${HEADLINE_MAX} characters.` }, 400);
    const path = join(agent.dir, "IDENTITY.md");
    await writeTextFileAtomic(path, withHeadline((await readTextFileIfExists(path)) ?? "# IDENTITY\n", headline));
    await deps.registry.reload(id);
    deps.audit.record({ action: "agent_headline_changed", actor: principal.actor, agentId: id, details: { headline } });
    return c.json({ ok: true, headline } satisfies { ok: true; headline: string });
  });

  /**
   * What this agent is called (`setup/identity-name.ts`): `[agent] display_name` in its pack and the `Name:` line of its
   * IDENTITY.md, both or neither said changed, then the agent reloaded. Its id stays: there is no route that changes one.
   */
  control.post("/agents/:id/name", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const id = c.req.param("id");
    const agent = deps.registry.get(id);
    if (!agent) return c.json({ error: `no agent "${id}"` }, 404);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const name = typeof body.name === "string" ? cleanName(body.name) : null;
    if (!name) return c.json({ error: `A name is one line, 1–${NAME_MAX} characters.` }, 400);
    const pack = join(agent.dir, "config.toml");
    const settings = await readTextFileIfExists(pack);
    if (settings === null) return c.json({ error: `${id} has no config.toml to write its name in`, plain: "This agent's settings file is missing, so its name cannot be saved." }, 409);
    const before = agent.config.displayName;
    await writeTextFileAtomic(pack, upsertTomlTable(settings, "agent", { display_name: name }));
    await nameInIdentity(agent.dir, name);
    await deps.registry.reload(id);
    deps.audit.record({ action: "agent_name_changed", actor: principal.actor, agentId: id, details: { name, before } });
    return c.json({ ok: true, name } satisfies { ok: true; name: string });
  });
}
