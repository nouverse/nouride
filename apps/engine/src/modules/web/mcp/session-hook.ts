/**
 * `/mcp?hook=…`: what a connected app's hook on another computer asks of this one (`packages/session-hook`), at the
 * address its app has already. Whoever puts a proxy in front lets that one path through.
 *
 * - `GET ?hook=<an app>`: the script that puts the hook there. It is the same for everybody and says nothing of this
 *   Nouride, so it takes no key: the command a person copies brings one of its own (`mcp-server/session-keys.store.ts`).
 * - `GET ?hook=opening`: what a session begins with.
 * - `POST ?hook=save`: a session, or a stretch of it.
 * - `POST ?hook=end`: that another key took this one's place on its computer.
 *
 * A key whose connection is gone, or may save sessions no more, gets the one answer that has the hook take itself out.
 * What stands in the way for a time, a pause or an account that is not let in, does not: it tries again another day.
 */

import type { Context } from "hono";
import { type GlobalConfig, plural } from "@nouride/shared";
import { rateLimiter } from "@nouride/rate-limit";
import { HOOK_APPS, installScript, isSent, OVER } from "@nouride/session-hook";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { SessionKeyPort } from "@/modules/mcp-server/session-keys.store.ts";
import type { McpSurface } from "@/modules/mcp-server/surface.ts";
import { can } from "@/modules/mcp-server/tool-group.ts";
import type { McpTokenPort } from "@/modules/mcp-server/tokens.store.ts";
import { askedAt } from "../asked-at.ts";
import { bodyOf } from "../body.ts";
import { type Allowance, costOf } from "./allowance.ts";

/** A save is a few thousand words. More than this is none. */
const LONGEST_BODY = 256 * 1024;
/** Saves of one connection that come at once. What came of one is in memory until its end, which its sender may never send. */
const MOST_AT_ONCE = 4;
/**
 * New ones of a connection in a day. Each is read by a model at night, and an app a program runs for every file it comes
 * across has a session for each. What is over waits on its computer for the next day.
 */
const NEW_IN_A_DAY = 100;

export interface SessionHookDeps {
  config: Pick<GlobalConfig, "dashboard">;
  tokens: Pick<McpTokenPort, "live">;
  sessionKeys: Pick<SessionKeyPort, "use" | "saved" | "end">;
  surface: Pick<McpSurface, "opening" | "keep">;
  audit: Pick<AuditPort, "record">;
}

export function sessionHook({ config, tokens, sessionKeys, surface, audit }: SessionHookDeps, allowance: Allowance, now: () => number) {
  const news = rateLimiter([{ by: "token", limit: NEW_IN_A_DAY, window: "24h" }], { now });
  /** How many saves of each connection are still coming. */
  const coming = new Map<string, number>();
  const bodyFrom = async (connection: string, request: Request): Promise<string | null | undefined> => {
    coming.set(connection, (coming.get(connection) ?? 0) + 1);
    try {
      return await bodyOf(request, LONGEST_BODY);
    } finally {
      const left = coming.get(connection)! - 1;
      if (left > 0) coming.set(connection, left);
      else coming.delete(connection);
    }
  };
  return async (c: Context, asked: string): Promise<Response> => {
    const say = (body: object, status: 200 | 400 | 401 | 403 | 404 | 410 | 413 | 429, headers: Record<string, string> = {}) => c.json(body, status, { "cache-control": "no-store", ...headers });
    const later = (error: string, seconds: number) => say({ error }, 429, { "retry-after": String(seconds) });
    const app = HOOK_APPS.find(({ id }) => id === asked);
    // As plain text, so that a browser shows it: somebody may want to read it before they run it.
    if (app && c.req.method === "GET") return c.text(installScript(app, askedAt(c.req.raw, config.dashboard.publicUrl)), 200, { "cache-control": "no-store" });
    const [saves, ends] = (["save", "end"] as const).map((what) => asked === what && c.req.method === "POST") as [boolean, boolean];
    if (!saves && !ends && !(asked === "opening" && c.req.method === "GET")) return say({ error: "not_found" }, 404);

    const key = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (!key) return say({ error: "This takes the key of the command on the app's page in Nouride." }, 401);
    /** The connection as it stands when it is asked, while its sessions are saved. */
    const holder = () => {
      const token = tokens.live(sessionKeys.use(key, now()) ?? "");
      return token && can(token, "sessions") ? token : null;
    };
    const token = holder();
    if (!token) return say({ nouride: OVER }, 410);
    const record = (did: "opened" | "saved" | "ended") => audit.record({ action: "mcp_session", actor: `mcp:${token.label}`, details: { connection: token.id, person: token.person, did } });
    // Before all that may turn a key away for a time: one that is to open nothing any more waits for none of it.
    if (ends) {
      sessionKeys.end(key);
      record("ended");
      return say({ ended: true }, 200);
    }
    if (token.expiresAt !== null && token.expiresAt <= now()) return say({ error: "This app's time is over. Set it up again on Nouride's Connected apps page." }, 403);
    const pays = allowance.begun(token.id);
    const tooMuch = (owed: number): Response | null => {
      const seconds = pays(owed);
      return seconds === null ? null : later(`This app sent too much in a minute. Try again in ${seconds} ${plural(seconds, "second")}.`, seconds);
    };
    const over = tooMuch(1);
    if (over) return over;

    if (!saves) {
      const opening = surface.opening(token);
      if ("mayNot" in opening) return say({ error: opening.mayNot }, 403);
      record("opened");
      return say(opening, 200);
    }
    if ((coming.get(token.id) ?? 0) >= MOST_AT_ONCE) return later(`${MOST_AT_ONCE} sessions of this app are on their way already. Send this one after them.`, 5);
    const body = await bodyFrom(token.id, c.req.raw);
    if (body === null) return say({ error: "This is longer than a session that was made shorter." }, 413);
    const more = tooMuch(costOf({ bytes: 0, parts: 0 }, 1, body?.length));
    if (more) return more;
    const sent = readable(body);
    if (!sent) return say({ error: "This is no session." }, 400);
    if (news.remaining({ token: token.id }) < 1) return later("This app saved as many sessions as a day takes.", 3_600);
    // It may have been long on its way, and the switch turned off meanwhile.
    const still = holder();
    if (!still) return say({ nouride: OVER }, 410);
    const kept = await surface.keep(still, sent);
    if ("mayNot" in kept) return say({ error: kept.mayNot }, 403);
    if ("refused" in kept) return say({ error: kept.refused }, 400);
    if (!kept.replaced) news.check({ token: token.id });
    sessionKeys.saved(key, now());
    record("saved");
    return say({ saved: kept.saved }, 200);
  };
}

function readable(body: string | undefined) {
  try {
    const sent: unknown = JSON.parse(body ?? "");
    return isSent(sent) ? sent : null;
  } catch {
    return null;
  }
}
