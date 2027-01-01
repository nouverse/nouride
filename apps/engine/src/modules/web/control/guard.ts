/**
 * Who is allowed through, and what they may do once they are.
 *
 * One middleware for the whole control API rather than a check per route: a route added later is
 * authenticated and read-only-for-viewers by default, which is the safe direction for a rule nobody
 * will remember to update.
 */

import type { Context, MiddlewareHandler } from "hono";
import { atLeast, identify, readCookie, SESSION_COOKIE, type Principal } from "@/modules/users/auth.ts";
import { PRO_IS_OFF } from "@/modules/users/pro-off.ts";
import { bodyOf } from "@/modules/web/body.ts";
import { SIGN_IN_FIRST } from "@/modules/web/nouride-page.ts";
import { crossSiteWrite } from "@/modules/web/same-origin.ts";
import type { ControlDeps } from "./types.ts";

/**
 * Routes reachable without a credential: what the dashboard's first screen needs, and the other two ways in.
 *
 * The first two are that screen's: logging in, and asking whether this instance has been set up yet.
 * `/setup/state` answers with three booleans and nothing else — an unconfigured instance is not a secret, and
 * the alternative is a browser that cannot tell a fresh install from a locked one and shows a login form
 * nobody can satisfy.
 */
const PUBLIC_PATHS = new Set([
  "/auth/login",
  "/setup/state",
  /**
   * The two halves of an external sign-in, and they have to be public for the obvious reason:
   * nobody is signed in yet. `start` only redirects to the issuer, and `callback` proves nothing on
   * its own — it checks a `state` value against a cookie this daemon set, and then matches the
   * identity to an account that must already exist. Neither creates access on its own.
   */
  "/auth/oauth/start",
  "/auth/oauth/callback",
  /**
   * A device token traded for a session (`routes/devices.ts`): the Home app is not signed in when it asks, and the
   * token it presents is the credential, held to the sign-in's limit.
   */
  "/auth/device",
]);

/**
 * As much as is read of what comes to one of those, in bytes: a name with its password, or a device's token. Anybody may
 * send it, and the daemon does nothing else while it reads a long one.
 */
const LONGEST_UNSIGNED = 16 * 1024;

/**
 * What an account changes of itself alone, one that only looks included: its password and its name, that it is signed
 * in, and which agents it pinned for its own lists. Each of these acts on the caller's own account and on nothing else.
 * Shut to a viewer, the first page an account made on the Users page opens (it replaces the password it was handed)
 * refused every try, and the dashboard opens nothing before that is done.
 */
const OWN_PATHS = new Set(["/auth/password", "/auth/profile", "/auth/logout", "/agents/pins"]);

/** The path of a control route, as the sets above name it. */
export const pathOf = (c: Context): string => new URL(c.req.url).pathname.replace(/^\/api\/control/, "");

/** A person opened the address in their browser, which asks for a page; the dashboard and every program ask for data. */
const openedByHand = (c: Context): boolean => c.req.method === "GET" && /text\/html/.test(c.req.header("accept") ?? "");

/**
 * Whether the cookie this response sets should carry `Secure`.
 *
 * `x-forwarded-proto` is honoured because the intended production shape is a reverse proxy
 * terminating TLS. Trusting a header is only safe behind one — which is the same condition under
 * which it is present at all.
 */
export function secureCookies(c: Context): boolean {
  const proto = c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol.replace(":", "");
  return proto === "https";
}

export function controlGuard(deps: ControlDeps): MiddlewareHandler<{ Variables: { principal: Principal } }> {
  return async (c, next) => {
    // Before anything else, the public routes included: a sign-in posted from another site is a login CSRF.
    const crossSite = crossSiteWrite(c.req.raw);
    if (crossSite) {
      return c.json({ error: "forbidden", note: crossSite, plain: "Nouride turned this down: it came from another website. Open the dashboard at its own address, and try again." }, 403);
    }

    if (PUBLIC_PATHS.has(pathOf(c))) {
      const body = await bodyOf(c.req.raw, LONGEST_UNSIGNED);
      if (body === null) return c.json({ error: "the request is too long", plain: "That is too long to sign in with." }, 413);
      if (body) c.req.raw = new Request(c.req.raw, { body });
      return await next();
    }

    const principal = identify({
      tokenHeader: c.req.header("x-nouride-token"),
      cookieHeader: c.req.header("cookie"),
      controlToken: deps.token,
      ...(deps.users ? { users: deps.users } : {}),
    });
    if (!principal && openedByHand(c)) return c.html(SIGN_IN_FIRST, 401, { "cache-control": "no-store" });
    // Its session is good and its account kept out: the sign-in page it goes to says why, rather than nothing.
    if (!principal) return c.json(deps.users?.keptOut(readCookie(c.req.header("cookie"), SESSION_COOKIE)) ? PRO_IS_OFF : { error: "unauthorized" }, 401);

    // A viewer may look at anything and change nothing but what is their own. Enforced on the method rather than by
    // listing what is shut: a new route added later is read-only to a viewer by default, which is the safe direction
    // for a rule nobody will remember to update.
    if (c.req.method !== "GET" && !atLeast(principal, "operator") && !OWN_PATHS.has(pathOf(c))) {
      return c.json({ error: "forbidden", note: "this account is read-only" }, 403);
    }

    c.set("principal", principal);
    await next();
  };
}
