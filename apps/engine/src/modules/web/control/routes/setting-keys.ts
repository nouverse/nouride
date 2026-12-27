/**
 * A setting by its key, the install's or one agent's, from `nouride config get`, `set` and `reset`: its value now, its
 * default and what it does, and a change to it (`config/by-key`). Read by anyone signed in, as the whole file is on the
 * Config page; changed by an admin.
 *
 * The command an agent runs carries the operator's token, as a person's in a terminal does. It says which agent runs it
 * and brings the approval a person said yes to, and the change is held to that yes.
 */

import type { SettingCommand } from "@nouride/cli-kit";
import type { SettingChangedAnswer, SettingsReadAnswer } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { INCOMPLETE, NOT_RUNNING } from "../plain.ts";

/** A refusal's status and its words for a page, by what was not there. */
const REFUSED = {
  key: { status: 404, plain: "Nouride has no setting of that name." },
  agent: { status: 404, plain: "That agent is not there any more." },
  file: { status: 409, plain: "The settings file cannot be read as it is. Open it on the Config page to see what is wrong." },
} as const;

/** And a change's, by why it was not made. */
const NOT_CHANGED = {
  change: { status: 400, plain: "Nouride does not take that change, so nothing was saved." },
  yes: { status: 403, plain: "A person has to say yes to an agent's change first, so nothing was saved." },
  after: { status: 500, plain: "Saved, but Nouride could not start using it everywhere. Its log says why." },
} as const;

/** One change as it was sent, and the agent and the approval behind it; null for a body that is not one. */
function changeIn(body: Record<string, unknown>): { command: SettingCommand; asker?: string; approval?: string } | null {
  const { action, key, value, agent, asker, approval } = body;
  const said = (one: unknown) => one === undefined || (typeof one === "string" && one !== "");
  if ((action !== "set" && action !== "reset") || typeof key !== "string" || key === "") return null;
  if (action === "set" ? typeof value !== "string" : value !== undefined) return null;
  // An approval of nobody's is no person's call.
  if (!said(agent) || !said(asker) || (approval !== undefined && (typeof approval !== "string" || asker === undefined))) return null;
  return {
    command: { action, key, ...(typeof value === "string" ? { value } : {}), ...(typeof agent === "string" ? { agent } : {}) },
    ...(typeof asker === "string" ? { asker } : {}),
    ...(approval ? { approval } : {}),
  };
}

export function registerSettingKeyRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/config/settings", (c) => {
    if (!deps.settingKeys) return c.json({ error: "settings by key are not available on this daemon", plain: NOT_RUNNING }, 501);
    const agent = c.req.query("agent");
    const read = deps.settingKeys.read({ key: c.req.query("key") ?? "", ...(agent ? { agent } : {}) });
    if (read.ok) return c.json({ settings: read.settings } satisfies SettingsReadAnswer);
    return c.json({ error: read.error, ...(read.hint ? { note: read.hint } : {}), plain: REFUSED[read.refused].plain }, REFUSED[read.refused].status);
  });

  control.post("/config/settings", async (c) => {
    if (!deps.settingKeys) return c.json({ error: "settings by key are not available on this daemon", plain: NOT_RUNNING }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);
    const sent = changeIn((await jsonBody(c)) ?? {});
    if (!sent) return c.json({ error: "send { action, key, value?, agent? }, and for an agent's { asker, approval }", plain: INCOMPLETE }, 400);
    const { command, asker, approval } = sent;
    const made = await deps.settingKeys.change(command, {
      actor: principal.actor,
      ...(asker === undefined ? {} : { asker: { agentId: asker, approval: approval ? deps.approvals.get(approval) : null } }),
    });
    if (!made.ok) return c.json({ error: made.error, plain: NOT_CHANGED[made.refused].plain }, NOT_CHANGED[made.refused].status);
    return c.json({ setting: made.setting, was: made.was, ...(made.caution ? { caution: made.caution } : {}) } satisfies SettingChangedAnswer);
  });
}
