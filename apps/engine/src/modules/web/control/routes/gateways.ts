/**
 * Chat connections: where messages arrive.
 *
 * A different question from `access.ts`, which is whose messages are answered.
 */

import type { Gateway } from "@nouride/shared";
import type { GatewayInstance } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import type { GatewayField } from "@/modules/config/settings/gateways.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { NO_CONNECTION, NOT_CHANGED, NO_SETTINGS, notSaved } from "../plain.ts";

/** Each field a connection's save can be refused for, as its form on an agent's page names it. */
const GATEWAY_FIELDS: Record<GatewayField, string> = {
  platform: "the chat app",
  name: "the connection's name",
  token: "the key",
  tokenSecret: "the saved key's name",
  groupContextMessages: "the group context",
};

/** A name another connection has, in the words of the form that adds one. */
const takenWords = (heldBy?: string) => `${heldBy ? `${heldBy} already has a connection with this name` : "There is a connection with this name already"}. Give this one another name.`;

export function registerGatewayRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/gateways", (c) => {
    if (!deps.settings) return c.json({ gateways: [], editable: false } satisfies { gateways: GatewayInstance[]; editable: boolean; groupContextDefault?: number });
    // Whether there is a bot's profile to change is told only to whoever may change it (`gateway-profile.ts`).
    const card = atLeast(c.get("principal"), "admin") ? (id: string) => deps.profiles?.card(id) : () => null;
    return c.json({
      gateways: deps.settings.gateways().map((gateway) => {
        const profile = card(gateway.id);
        return profile ? { ...gateway, profile } : gateway;
      }),
      editable: true,
      // What a connection with no override of its own inherits, so the form can show it instead of
      // hard-coding a placeholder that drifts from `defaults.ts`.
      groupContextDefault: deps.settings.groupContextDefault(),
    } satisfies { gateways: GatewayInstance[]; editable: boolean; groupContextDefault?: number });
  });

  control.post("/gateways", async (c) => {
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    // Adding a gateway hands a chat platform a route into this daemon's agents. That is the same
    // class of change as editing the daemon config by hand, and it is gated the same way.
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const result = await deps.settings.saveGateway({
      platform: String(body.platform ?? ""),
      name: String(body.name ?? ""),
      ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
      actor: principal.actor,
      ...(typeof body.token === "string" ? { token: body.token } : {}),
      ...(typeof body.tokenSecret === "string" ? { tokenSecret: body.tokenSecret } : {}),
      ...(typeof body.agent === "string" ? { agent: body.agent } : {}),
      ...(typeof body.sessionDir === "string" ? { sessionDir: body.sessionDir } : {}),
      ...(body.adding === true ? { adding: true } : {}),
      // Passed through as-is rather than coerced: `Number("")` is 0, which is the off position, so a
      // form field that arrived empty would silently switch group context off for this connection.
      // `saveGateway` refuses anything that is not a whole number in range.
      ...(typeof body.groupContextMessages === "number"
        ? { groupContextMessages: body.groupContextMessages }
        : {}),
    });
    return result.ok ? c.json(result satisfies { ok: true; restartRequired: boolean }) : c.json({ error: result.error, plain: result.taken ? takenWords(result.heldBy) : notSaved(result.field && GATEWAY_FIELDS[result.field]) }, 400);
  });

  control.delete("/gateways/:id", async (c) => {
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const result = await deps.settings.removeGateway(c.req.param("id"), principal.actor);
    return result.ok ? c.json(result satisfies { ok: true; restartRequired?: boolean; stillOnThePhone?: boolean; stillNamed?: string[] }) : c.json({ error: result.error, plain: NOT_CHANGED }, 400);
  });

  /**
   * The pairing code for a gateway that has one.
   *
   * WhatsApp has no bot token: linking is a phone scanning a QR, and the person holding the phone is
   * not the person reading `journalctl`. So the code is served here and rendered in the dashboard.
   *
   * Detected by capability rather than by platform id — asking "does this gateway have a pairing
   * code" keeps the rule that nothing outside an adapter branches on which platform it is, and it
   * means a future platform that pairs the same way needs no edit here.
   */
  control.get("/gateways/:id/pairing", (c) => {
    const gateway = deps.ctx.gateways.get(c.req.param("id"));
    if (!gateway) return c.json({ error: "no such gateway", plain: NO_CONNECTION }, 404);

    const pairable = gateway as unknown as {
      pairingCode?: () => { qr: string; at: number } | null;
      isLinked?: () => boolean;
      isLoggedOut?: () => boolean;
      isTryingAgain?: () => boolean;
    };
    if (typeof pairable.pairingCode !== "function") {
      return c.json({ error: "this gateway does not pair with a code", plain: "This chat connection does not pair with a code." }, 400);
    }

    // Whoever scans it links the number, so it is an admin's, as linking again is.
    const code = atLeast(c.get("principal"), "admin") ? pairable.pairingCode() : null;
    return c.json({
      status: gateway.status,
      linked: pairable.isLinked?.() ?? false,
      // Logged out from its phone: no code comes until it is linked again, so the page says that instead of waiting.
      loggedOut: pairable.isLoggedOut?.() ?? false,
      // WhatsApp ended the link once, and its old login is being tried again: no code comes for that either.
      tryingAgain: pairable.isTryingAgain?.() ?? false,
      // Null while connecting and once linked. The dashboard shows those as states of their own
      // rather than as an empty QR.
      ...(code ? { qr: code.qr, at: code.at } : { qr: null }),
    } satisfies { status: string; linked: boolean; loggedOut: boolean; tryingAgain: boolean; qr: string | null; at?: number });
  });

  /**
   * A number logged out from its phone, linked again: its old login removed and a new code to scan (`linkAgain`). An
   * admin's, as adding a connection is, since it removes a login. Refused for one still linked, pairing or being checked;
   * a login that could not be removed leaves the number started again as it was, said as that.
   */
  control.post("/gateways/:id/link-again", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);
    const id = c.req.param("id");
    const gateway = deps.ctx.gateways.get(id) as (Gateway & { linkAgain?: () => Promise<{ ok: true } | { ok: false; refused: boolean; reason: string }> }) | undefined;
    if (!gateway) return c.json({ error: "no such gateway", plain: NO_CONNECTION }, 404);
    if (typeof gateway.linkAgain !== "function") {
      return c.json({ error: "this gateway does not pair with a code", plain: "This chat connection does not pair with a code." }, 400);
    }
    const result = await gateway.linkAgain();
    if (!result.ok && result.refused) return c.json({ error: result.reason, plain: "This number is not logged out, so there is nothing to link again. Reload the page." }, 409);
    if (!result.ok) return c.json({ error: result.reason, plain: "Its old link could not be removed, so it was not linked again. The log says why." }, 500);
    deps.audit.record({ action: "gateway_link_again", actor: principal.actor, gatewayId: id });
    return c.json({ ok: true, id, status: gateway.status } satisfies { ok: true; id: string; status: string });
  });

  control.post("/gateways/:id/restart", async (c) => {
    const id = c.req.param("id");
    const gateway = deps.ctx.gateways.get(id);
    if (!gateway) return c.json({ error: `no gateway "${id}"` }, 404);

    deps.audit.record({ action: "gateway_restart", actor: "cli", gatewayId: id });
    await gateway.stop();
    await gateway.start();
    return c.json({ ok: true, id, status: gateway.status });
  });
}
