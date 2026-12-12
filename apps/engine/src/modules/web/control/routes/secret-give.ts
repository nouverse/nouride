/**
 * Who a stored secret is handed to: an agent's commands are given it, or it is taken from them
 * (`settings.giveSecret`, `takeSecret`). An admin's, as every write to the store is. No value is read or said: what
 * changes is a name in the agent's pack.
 *
 * `POST /secrets/:name/give` `{ agent, commands? }`: that agent's commands are handed the secret, the ones named or,
 * with none, every one; the answer says the variable a command reads it as, and from when. `DELETE /secrets/:name/give?agent=`: they are handed it no more.
 */

import { atLeast } from "@/modules/users/auth.ts";
import type { GiveRefusal } from "@/modules/config/settings/secrets.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { INCOMPLETE, NO_SETTINGS } from "../plain.ts";

/** Each refusal in the dashboard's words: what happened, and what the person can do. */
const PLAIN: Record<GiveRefusal["why"], string> = {
  secret: "That secret is not set, so there is nothing to give. Add it first.",
  agent: "That agent is not there any more. Reload the page.",
  command: "A command is the program's own name, such as curl: no spaces, and nothing after it.",
  "runs-anything": "That program runs whatever it is given, so it is the same as every command. Choose every command, or name the program that needs it.",
  pack: "That agent's settings could not be saved. Nothing was changed.",
};

export function registerSecretGiveRoutes(control: ControlApp, deps: ControlDeps): void {
  control.post("/secrets/:name/give", async (c) => {
    if (!deps.settings) return c.json({ error: "the secret store is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const agent = typeof body.agent === "string" ? body.agent.trim() : "";
    const commands = body.commands === undefined ? [] : Array.isArray(body.commands) && body.commands.every((one) => typeof one === "string") ? (body.commands as string[]) : null;
    if (!agent || commands === null) return c.json({ error: "`agent` is required, and `commands` is a list of names", plain: INCOMPLETE }, 400);
    const name = c.req.param("name");
    const result = await deps.settings.giveSecret({ name, agentId: agent, commands, actor: principal.user?.username ?? principal.kind });
    if (!result.ok) return c.json({ error: result.error, plain: PLAIN[result.why] }, result.why === "pack" ? 500 : 400);
    const { commands: given, variable, reaches, changed, others } = result;
    return c.json({ ok: true, name, agent, commands: given, variable, reaches, changed, others } satisfies { ok: true; name: string; agent: string; commands: string[]; variable: string; reaches: "command" | "turn"; changed: boolean; others: string[] });
  });

  control.delete("/secrets/:name/give", async (c) => {
    if (!deps.settings) return c.json({ error: "the secret store is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);
    const agent = (c.req.query("agent") ?? "").trim();
    if (!agent) return c.json({ error: "an agent is required (?agent=…)", plain: INCOMPLETE }, 400);
    const result = await deps.settings.takeSecret({ name: c.req.param("name"), agentId: agent, actor: principal.user?.username ?? principal.kind });
    if (!result.ok) return c.json({ error: result.error, plain: PLAIN[result.why] }, result.why === "pack" ? 500 : 400);
    return c.json({ ok: true, taken: result.taken } satisfies { ok: true; taken: boolean });
  });
}
