/**
 * A setting by its key, the install's or one agent's, from `nouride config get`: its value now, its default and what it
 * does (`config/by-key`). Read by anyone signed in, as the whole file is on the Config page.
 */

import type { SettingsReadAnswer } from "@nouride/wire";
import type { ControlApp, ControlDeps } from "../types.ts";
import { NOT_RUNNING } from "../plain.ts";

/** A refusal's status and its words for a page, by what was not there. */
const REFUSED = {
  key: { status: 404, plain: "Nouride has no setting of that name." },
  agent: { status: 404, plain: "That agent is not there any more." },
  file: { status: 409, plain: "The settings file cannot be read as it is. Open it on the Config page to see what is wrong." },
} as const;

export function registerSettingKeyRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/config/settings", (c) => {
    if (!deps.settingKeys) return c.json({ error: "settings by key are not available on this daemon", plain: NOT_RUNNING }, 501);
    const agent = c.req.query("agent");
    const read = deps.settingKeys.read({ key: c.req.query("key") ?? "", ...(agent ? { agent } : {}) });
    if (read.ok) return c.json({ settings: read.settings } satisfies SettingsReadAnswer);
    return c.json({ error: read.error, ...(read.hint ? { note: read.hint } : {}), plain: REFUSED[read.refused].plain }, REFUSED[read.refused].status);
  });
}
