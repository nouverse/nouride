/**
 * The addresses an app signs in to `/mcp` by (OAuth 2.1; what comes of it is `mcp-server/sign-in.ts`'s). Beside `/mcp`
 * and outside the dashboard's session as it is: these and `/mcp` are all that has to be open to an app somewhere else.
 *
 * - `/.well-known/oauth-protected-resource[/mcp]`, `/.well-known/oauth-authorization-server`: where to sign in, and how.
 * - `POST /oauth/register`: an app says who it is.
 * - `GET /oauth/authorize`: a person's browser, sent here by the app and on to the dashboard, where an admin answers.
 * - `POST /oauth/token`, `POST /oauth/revoke`: keys for that answer, new ones for old ones, and all of them given back.
 *
 * Each names the address it was asked at, since an app is held to the one it knows. Over plain http that is no address to
 * hand a key to but on the same computer, so elsewhere there is no signing in, and an app is connected with a key.
 */

import type { Context, Hono } from "hono";
import { createLogger, type GlobalConfig } from "@nouride/shared";
import { isLoopback } from "@nouride/mcp";
import { rateLimiter, retryAfterSeconds } from "@nouride/rate-limit";
import type { AppSignIn, TurnedDown } from "@/modules/mcp-server/sign-in.ts";
import { askedAt } from "../asked-at.ts";
import { dashboardLink, pagePath } from "../links.ts";
import { nouridePage } from "../nouride-page.ts";

const log = createLogger("web.mcp");

const RESOURCE = "/.well-known/oauth-protected-resource";

/** Nothing here is any longer, and an app that says who it is needs no more. */
const LONGEST_BODY = 16 * 1024;

/** The site a request came to, where an app may sign in to it: over https, or on the computer it runs on. */
function siteOf(request: Request, publicUrl: string): string | null {
  const url = URL.parse(askedAt(request, publicUrl));
  return url && (url.protocol === "https:" || isLoopback(url.hostname)) ? url.origin : null;
}

/** What a request without a key that works is told: what to come with, and where one that can sign in learns how. */
export function challenge(request: Request, publicUrl: string, came: "with none" | "with one"): string {
  const site = siteOf(request, publicUrl);
  return ['Bearer realm="nouride"', ...(came === "with one" ? ['error="invalid_token"'] : []), ...(site ? [`resource_metadata="${site}${RESOURCE}/mcp"`] : [])].join(", ");
}

export interface SignInRoutes {
  config: Pick<GlobalConfig, "mcpServer" | "dashboard">;
  signIn: Pick<AppSignIn, "register" | "ask" | "keysFor" | "giveBack">;
  now?: () => number;
}

/** A body as text; null for one that is longer than it may be, whatever it says of its length. */
async function bodyOf(request: Request): Promise<string | null> {
  const decoder = new TextDecoder();
  let text = "";
  let length = 0;
  for await (const piece of request.body ?? []) {
    length += piece.length;
    if (length > LONGEST_BODY) return null;
    text += decoder.decode(piece, { stream: true });
  }
  return text + decoder.decode();
}

const TOO_LONG: TurnedDown = { error: "invalid_request", why: "the request is too long" };

const PAUSED = "All apps are paused in this Nouride. Let them in again on its Connected apps page, then start again in the app.";
const NOT_HERE = "An app signs in over https, or on the computer Nouride runs on. At this address it connects with a key, made on Nouride's Connected apps page.";
const TOO_OFTEN = "There were too many tries from this address. Wait a few minutes, then start again in the app.";

const escaped = (words: string): string => words.replace(/[&<>"']/g, (one) => `&#${one.charCodeAt(0)};`);

/** What a person sees whose app cannot come in. `back` is written out, and theirs to press or not. */
function noWayIn(words: string, back?: string): string {
  const on = back ? `<a class="go" href="${escaped(back)}" rel="noreferrer">Back to ${escaped(new URL(back).host)}</a>` : "";
  return nouridePage({ title: "This app cannot come in", pose: "security", body: `<h1>This app cannot come in</h1><p>${words}</p>${on}` });
}

/** The same for one that asked for what it cannot have. What was wrong with it is its maker's to read: the app is told on the way back, and the log says it. */
function turnedDownPage({ error, why, back }: TurnedDown & { back?: string }): string {
  log.info("an app's sign-in was turned down", { error, why });
  return noWayIn(
    error === "invalid_client"
      ? "Nouride does not know this app any more. Take Nouride out of the app, add it there again, and sign in."
      : "It asked for something Nouride does not give. Start again in the app. If that does not help, connect it with a key.",
    back,
  );
}

export function mountSignIn(app: Hono, { config, signIn, now }: SignInRoutes): void {
  const clock = now ? { now } : {};
  // By address, since nobody here has said who they are yet. A sign-in is one of each, and a key is renewed once an hour.
  const limits = {
    register: rateLimiter([{ by: "ip", limit: 20, window: "1h" }], clock),
    ask: rateLimiter([{ by: "ip", limit: 60, window: "15m" }], clock),
    keys: rateLimiter([{ by: "ip", limit: 120, window: "1m" }], clock),
  };
  const nothing = (c: Context) => c.json({ error: "not_found", path: c.req.path }, 404, { "cache-control": "no-store" });
  const refuse = (c: Context, { error, why }: TurnedDown, status: 400 | 401 | 413 = error === "invalid_client" ? 401 : 400) => c.json({ error, error_description: why }, status, { "cache-control": "no-store" });

  /**
   * An address of the sign-in's: there only while apps are let in, and at a site one may sign in to. Programs read why it
   * is not as JSON; the person whose browser was sent here (`ask`) has a page.
   */
  const at = (paths: string[], answer: (c: Context, site: string) => Response | Promise<Response>, by?: keyof typeof limits) => {
    const away = (c: Context, status: 404 | 429, error: string, words: string, headers: Record<string, string> = {}) => {
      const said = { "cache-control": "no-store", ...headers };
      return by === "ask" ? c.html(noWayIn(words), status, said) : c.json({ error, error_description: words }, status, said);
    };
    const answers = async (c: Context) => {
      if (!config.mcpServer.enabled) return by === "ask" ? away(c, 404, "not_found", PAUSED) : nothing(c);
      const site = siteOf(c.req.raw, config.dashboard.publicUrl);
      if (!site) return away(c, 404, "not_found", NOT_HERE);
      const verdict = by && limits[by].check({ ip: (c.env as { clientAddress?: string | null } | undefined)?.clientAddress ?? "unknown" });
      if (verdict && !verdict.ok) return away(c, 429, "temporarily_unavailable", TOO_OFTEN, { "retry-after": String(retryAfterSeconds(verdict)) });
      return await answer(c, site);
    };
    for (const path of paths) {
      if (by === undefined || by === "ask") app.get(path, answers);
      else app.post(path, answers);
    }
  };

  at([RESOURCE, `${RESOURCE}/mcp`], (c, site) =>
    c.json({ resource: `${site}/mcp`, resource_name: "Nouride", authorization_servers: [site], bearer_methods_supported: ["header"] }, 200, { "cache-control": "no-store" }),
  );
  at(["/.well-known/oauth-authorization-server"], (c, site) =>
    c.json(
      {
        issuer: site,
        authorization_endpoint: `${site}/oauth/authorize`,
        token_endpoint: `${site}/oauth/token`,
        registration_endpoint: `${site}/oauth/register`,
        revocation_endpoint: `${site}/oauth/revoke`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        revocation_endpoint_auth_methods_supported: ["none"],
        authorization_response_iss_parameter_supported: true,
      },
      200,
      { "cache-control": "no-store" },
    ),
  );

  at(
    ["/oauth/register"],
    async (c) => {
      const text = await bodyOf(c.req.raw);
      if (text === null) return refuse(c, TOO_LONG, 413);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return refuse(c, { error: "invalid_client_metadata", why: "the body is not JSON" });
      }
      const client = signIn.register(body);
      if ("error" in client) return refuse(c, client);
      const { id, name, redirects } = client;
      return c.json(
        { client_id: id, ...(name ? { client_name: name } : {}), redirect_uris: redirects, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" },
        201,
        { "cache-control": "no-store" },
      );
    },
    "register",
  );

  at(
    ["/oauth/authorize"],
    (c, site) => {
      const asked = signIn.ask(new URL(c.req.url).searchParams, site);
      if ("error" in asked) return c.html(turnedDownPage(asked), 400, { "cache-control": "no-store" });
      const page = { kind: "app-sign-in", id: asked.id } as const;
      // The dashboard has an address of its own, which need not be open to wherever the app is. On this computer, by a
      // forwarded port say, the browser is where the dashboard is too.
      const link = isLoopback(new URL(site).hostname) ? null : dashboardLink(config.dashboard, page);
      return c.body(null, 303, { location: link ?? `/dashboard${pagePath(page)}`, "cache-control": "no-store" });
    },
    "ask",
  );

  at(
    ["/oauth/token"],
    async (c, site) => {
      const text = await bodyOf(c.req.raw);
      if (text === null) return refuse(c, TOO_LONG, 413);
      const keys = signIn.keysFor(new URLSearchParams(text), site);
      return "error" in keys ? refuse(c, keys) : c.json(keys, 200, { "cache-control": "no-store", pragma: "no-cache" });
    },
    "keys",
  );
  at(
    ["/oauth/revoke"],
    async (c) => {
      const text = await bodyOf(c.req.raw);
      if (text === null) return refuse(c, TOO_LONG, 413);
      // Said to have worked whatever it was: what is not known here opens nothing here (RFC 7009).
      signIn.giveBack(new URLSearchParams(text));
      return c.body(null, 200, { "cache-control": "no-store" });
    },
    "keys",
  );

  // An app looks in a few places, and one that is not there is not the dashboard's page of an address that is no page.
  app.all("/.well-known/*", (c) => nothing(c));
  app.all("/oauth/*", (c) => nothing(c));
}
