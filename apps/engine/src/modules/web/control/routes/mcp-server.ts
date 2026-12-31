/**
 * Nouride as an MCP server (`modules/mcp-server`, served at `/mcp`): switched on and off, and its
 * tokens made, listed, changed, given a new key and revoked; and an app that signs in by itself let in or not.
 *
 * An admin's, all of it: a token is a new way into what is kept about a person. It is made for a
 * person with a key, for agents that exist, with the scopes it names, and its value is in the answer
 * once and nowhere else.
 */

import type { McpKeyMade, McpServerView, McpSessionKeyMade, McpSessions, McpSignInAsked, McpTokenView } from "@nouride/wire";
import { HOOK_APPS, type HookApp } from "@nouride/session-hook";
import { atLeast } from "@/modules/users/auth.ts";
import { cleanAppName, labelOf } from "@/modules/mcp-server/app-name.ts";
import { adminScopes, DEFAULT_SCOPES, parseScopes } from "@/modules/mcp-server/scopes.ts";
import type { Access, McpToken, NewToken } from "@/modules/mcp-server/tokens.store.ts";
import { onThisNetwork } from "../../hook-reach.ts";
import { publicBase } from "../../links.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { INCOMPLETE, NOT_RUNNING, NOT_SAVED, NO_SETTINGS } from "../plain.ts";
import { adminsHere, standingOf } from "../whose.ts";

/** What a client is called in its notes' source — `mcp:zed` — and a card of the dashboard's: a path segment, so a slug. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * What a new token gets where its request does not say: its agents to ask, for ninety days. Whose it is and which agents
 * have no default: they have to be said.
 *
 * A token used to last until somebody revoked it — a credential pasted into an editor's settings, good for as long
 * as nobody remembered it was there. Ninety days is a quarter: long enough that a client is not set up again every
 * week, short enough that a forgotten one stops. Never (`ttl_days` 0) is still there, asked for by name.
 */
const UNSAID = { person: null, agents: null, scopes: [...DEFAULT_SCOPES], ttl_days: 90 };
const LONGEST_DAYS = 3650;

type Refused = { error: string; plain: string };

/** What a request says of a token's access, each part only where it says it; or why not, in the CLI's words and the page's. */
function accessAsked(deps: ControlDeps, { person, agents, scopes, ttl_days: days }: Record<string, unknown>): Partial<Access> | Refused {
  const asked: Partial<Access> = {};
  if (person !== undefined) {
    const known = deps.ctx.config.people.find((entry) => entry.key === person);
    if (!known) return { error: "person must be someone in [[people]] with a key, by key", plain: "Pick someone from the list of people." };
    asked.person = known.key;
  }
  if (agents !== undefined) {
    const ids = Array.isArray(agents) ? agents.filter((id): id is string => typeof id === "string") : [];
    if (ids.length === 0 || ids.some((id) => !deps.registry.get(id))) {
      return { error: "agents must name at least one agent, each one that exists", plain: "Pick at least one agent." };
    }
    asked.agents = [...new Set(ids)];
  }
  if (scopes !== undefined) {
    const parsed = parseScopes(Array.isArray(scopes) ? scopes.map(String) : []);
    if ("error" in parsed) return { error: parsed.error, plain: INCOMPLETE };
    asked.scopes = parsed;
  }
  if (days !== undefined) {
    if (typeof days !== "number" || !Number.isInteger(days) || days < 0 || days > LONGEST_DAYS) {
      return { error: `ttl_days is a whole number of days from 0 (never expires) to ${LONGEST_DAYS}`, plain: `How long a key lasts is a whole number of days: 0 for always, up to ${LONGEST_DAYS}.` };
    }
    asked.lastsDays = days === 0 ? null : days;
  }
  return asked;
}

/**
 * Why a connection may not be given these scopes for this person, or null: some are an admin's to do here
 * (`adminScopes`), so they are given to an app of an admin's alone. Asked again at each call, since who is an admin
 * changes (`person-tools.ts`). The page is told all that is an admin's here, as its switches say it.
 */
function adminsAlone(deps: ControlDeps, { person, scopes }: Pick<Access, "person" | "scopes">): Refused | null {
  const here = adminScopes();
  const theirs = here.filter((scope) => scopes.includes(scope));
  if (theirs.length === 0 || adminsHere(deps.users, deps.ctx.config.people).includes(person)) return null;
  return {
    error: `${theirs.join(" and ")}: only for an app that acts for an admin, and ${person} has no admin's account here`,
    plain: `Only an admin's app may ${here.includes("exec") ? "run commands, " : ""}change settings or use saved secrets here. Turn those off, or pick an admin.`,
  };
}

/** The app a connection is of, where its sessions can be saved automatically: by its card, or by what it calls itself. */
const sessionApp = ({ app = null, label }: Pick<NewToken, "app" | "label">): HookApp | undefined => HOOK_APPS.find(({ id, labels }) => id === app || labels.includes(label));

/** Why a connection may not have its sessions saved automatically, or null: its app runs no hook of ours. */
function savesNone(connection: Pick<NewToken, "app" | "label" | "scopes">): Refused | null {
  if (!connection.scopes.includes("sessions") || sessionApp(connection)) return null;
  const [ids, names] = [HOOK_APPS.map(({ id }) => id), HOOK_APPS.map(({ name }) => name)];
  return { error: `sessions: only for ${ids.join(" and ")}, as its app or its label`, plain: `Only the sessions of ${names.join(" and ")} can be saved automatically.` };
}

/**
 * A connection as a request asks for it. Named by the card it is connected from, or by the label of a key made on the
 * command line. With neither it takes the name its app gives at its first call, or gave as it asked to be let in
 * (`called`).
 */
function connectionAsked(deps: ControlDeps, body: Record<string, unknown> | null, called = ""): Omit<NewToken, "now"> | Refused {
  const access = accessAsked(deps, { ...UNSAID, ...body });
  if ("error" in access) return access;
  const given = typeof body?.label === "string" ? body.label : null;
  const name = (typeof body?.name === "string" ? cleanAppName(body.name) : "") || given;
  const app = typeof body?.app === "string" ? body.app : null;
  if (app !== null && !SLUG.test(app)) return { error: "app is the card it is connected from, as a slug", plain: INCOMPLETE };
  const label = given ?? labelOf(name ?? called);
  if (!SLUG.test(label)) return { error: "label is the client's name as a slug: zed, codex, claude_code", plain: "The app's name takes small letters, digits and underscores, like zed or codex." };
  // Every part of it was said: by the request, or for it (`UNSAID`).
  const whole = { ...(access as Access), label, app, name };
  return adminsAlone(deps, whole) ?? savesNone(whole) ?? whole;
}

const notThere = (id: string): Refused => ({ error: `no live token ${id}`, plain: "This app is not connected any more. Reload the page." });
/** It was answered already, waited too long, or the daemon started anew since. */
const OVER: Refused = { error: "no sign-in waits under that id", plain: "This is over. Go back to the app and start again there." };

/**
 * This install's site for an app that comes in from the internet, as ChatGPT and Claude do: `[dashboard] public_url`'s,
 * where that is one the internet can reach and an app may sign in to. Null where it is not.
 */
function fromOutside(dashboard: { publicUrl: string }): string | null {
  const url = URL.parse(publicBase(dashboard));
  return url?.protocol === "https:" && !onThisNetwork(url.hostname) ? url.origin : null;
}

/** How the saving of a connection's sessions goes; null for one whose app has none to save so. */
function sessionsOf(deps: ControlDeps, token: McpToken): McpSessions | null {
  const app = sessionApp(token);
  return app && deps.sessionKeys ? { app: app.id, ...deps.sessionKeys.heard(token.id) } : null;
}

/** A connection as its page has it: how it stands by its person's account, and not which account that is. */
const viewOf = (deps: ControlDeps, { account, ...token }: McpToken): McpTokenView => ({ ...token, standing: standingOf(deps, { person: token.person, account }), sessions: sessionsOf(deps, { account, ...token }) });

/** A token's access as the audit log keeps it: whole, so one row says what it could do from then on. */
const accessOf = ({ id, person, agents, scopes, label, expiresAt }: McpToken) => ({ id, person, agents, scopes, label, expires_at: expiresAt });

export function registerMcpServerRoutes(control: ControlApp, deps: ControlDeps): void {
  /** The CLI's words, the status, and the page's (0.8.20). */
  function refusal(principal: Parameters<typeof atLeast>[0]): [string, 403 | 501, string] | null {
    if (!atLeast(principal, "admin")) return ["admin only: a token is a new way into someone's memory", 403, "Only an admin can let other apps in, or take a key back."];
    if (!deps.mcpTokens) return ["the MCP server is not wired in this process", 501, NOT_RUNNING];
    return null;
  }

  control.get("/mcp-server", (c) => {
    const no = refusal(c.get("principal"));
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const { mcpServer, dashboard, people } = deps.ctx.config;
    const tokens = deps.mcpTokens!;
    // Whose app would do less than it is given: the page says so before one is made.
    const standing = people.map(({ key }) => [key, standingOf(deps, { person: key, account: tokens.accountOf(key) })] as const);
    return c.json({
      enabled: mcpServer.enabled,
      tokens: tokens.list().map((token) => viewOf(deps, token)),
      admins: adminsHere(deps.users, people),
      adminScopes: [...adminScopes()],
      stands: Object.fromEntries(standing.filter(([, how]) => how !== "acts")),
      outside: fromOutside(dashboard),
      sessionApps: HOOK_APPS.map(({ id, name, folder, variable, then }) => ({ id, name, folder, variable, then: [...then] })),
    } satisfies McpServerView);
  });

  control.put("/mcp-server", async (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const body = (await jsonBody(c)) as Record<string, unknown> | null;
    if (typeof body?.enabled !== "boolean") return c.json({ error: "enabled must be true or false" }, 400);
    const result = await deps.settings.setMcpServerEnabled({ enabled: body.enabled, actor: principal.actor });
    if (!result.ok) return c.json({ error: result.error, plain: NOT_SAVED }, 400);
    return c.json({ enabled: deps.ctx.config.mcpServer.enabled } satisfies { enabled: boolean });
  });

  control.post("/mcp-server/tokens", async (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const body = await jsonBody(c);
    const asked = connectionAsked(deps, body);
    if ("error" in asked) return c.json(asked, 400);
    const input = { ...asked, now: Date.now() };
    // For an app that signs in by itself it is made before the app asks, so what an admin says yes to then is settled.
    const made = body?.signs_in === true ? { token: deps.mcpTokens!.awaiting(input), value: null } : deps.mcpTokens!.create(input);
    deps.audit?.record({ action: "mcp_token_created", actor: principal.actor, details: accessOf(made.token) });
    return c.json({ token: viewOf(deps, made.token), value: made.value, enabled: deps.ctx.config.mcpServer.enabled } satisfies McpKeyMade, 201);
  });

  /** What an app asks that signs in by itself, for the page where an admin says yes or no. */
  control.get("/mcp-server/sign-ins/:id", (c) => {
    const no = refusal(c.get("principal"));
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const asked = deps.appSignIn?.asked(c.req.param("id"));
    if (!asked) return c.json(OVER, 404);
    return c.json(asked satisfies McpSignInAsked);
  });

  /** The answer, and where the browser takes it. A yes says all of what the app may do, as a key's making does. */
  control.post("/mcp-server/sign-ins/:id", async (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const id = c.req.param("id");
    const asking = deps.appSignIn?.asked(id);
    if (!asking) return c.json(OVER, 404);
    const body = await jsonBody(c);
    if (typeof body?.allow !== "boolean") return c.json({ error: "allow must be true or false", plain: INCOMPLETE }, 400);
    if (!body.allow) {
      const refused = deps.appSignIn?.answer(id, null, principal.actor);
      return refused ? c.json(refused satisfies { to: string }) : c.json(OVER, 404);
    }
    const asked = connectionAsked(deps, body, asking.name);
    if ("error" in asked) return c.json(asked, 400);
    const { person, agents, scopes, lastsDays, app = null, name = null } = asked;
    const connection = typeof body.connection === "string" ? body.connection : undefined;
    // One with a key of its own is not signed in to: whoever holds that key would lose it for another app's.
    if (connection && !deps.mcpTokens!.list().some((one) => one.id === connection && one.signsIn)) return c.json(notThere(connection), 404);
    const allowed = deps.appSignIn?.answer(id, { access: { person, agents, scopes, lastsDays }, ...(connection ? { connection } : {}), app, name, by: principal.actor }, principal.actor);
    return allowed ? c.json(allowed satisfies { to: string }) : c.json(OVER, 404);
  });

  /** What a connection may do, changed where it stands: the app keeps its key, and its next call is held to it. */
  control.patch("/mcp-server/tokens/:id", async (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const access = accessAsked(deps, (await jsonBody(c)) ?? {});
    if ("error" in access) return c.json(access, 400);
    if (Object.keys(access).length === 0) return c.json({ error: "nothing to change: person, agents, scopes or ttl_days", plain: INCOMPLETE }, 400);
    const id = c.req.param("id");
    const was = deps.mcpTokens!.list().find((one) => one.id === id);
    if (!was) return c.json(notThere(id), 404);
    // Whom it acts for and what it may do are held to each other, whichever of the two is changed.
    const next = { ...was, ...access };
    const not = access.person || access.scopes ? (adminsAlone(deps, next) ?? savesNone(next)) : null;
    if (not) return c.json(not, 400);
    const token = deps.mcpTokens!.change(id, access, Date.now())!;
    deps.audit?.record({ action: "mcp_token_changed", actor: principal.actor, details: accessOf(token) });
    return c.json({ token: viewOf(deps, token) } satisfies { token: McpTokenView });
  });

  /** Set up again, with a new key where it has one. What its app holds works until that is first used (`McpTokenStore.renew`). */
  control.post("/mcp-server/tokens/:id/key", (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const made = deps.mcpTokens!.renew(c.req.param("id"), Date.now());
    if (!made) return c.json(notThere(c.req.param("id")), 404);
    deps.audit?.record({ action: "mcp_token_renewed", actor: principal.actor, details: accessOf(made.token) });
    return c.json({ token: viewOf(deps, made.token), value: made.value, enabled: deps.ctx.config.mcpServer.enabled } satisfies McpKeyMade, 201);
  });

  /** A key for the command that has one more computer save its app's sessions: what is there already goes on. */
  control.post("/mcp-server/tokens/:id/session-key", (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const id = c.req.param("id");
    const token = deps.mcpTokens!.live(id);
    if (!token) return c.json(notThere(id), 404);
    if (!token.scopes.includes("sessions") || !deps.sessionKeys) return c.json({ error: "the scope `sessions` is off for this connection", plain: "Saving sessions automatically is off for this app. Turn it on first." }, 409);
    const value = deps.sessionKeys.create(id, Date.now());
    deps.audit?.record({ action: "mcp_session_key_created", actor: principal.actor, details: { id, person: token.person, label: token.label } });
    return c.json({ value } satisfies McpSessionKeyMade, 201);
  });

  control.delete("/mcp-server/tokens/:id", (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0], plain: no[2] }, no[1]);
    const id = c.req.param("id");
    if (!deps.mcpTokens!.revoke(id, Date.now())) return c.json(notThere(id), 404);
    deps.audit?.record({ action: "mcp_token_revoked", actor: principal.actor, details: { id } });
    return c.json({ id, revoked: true } satisfies { id: string; revoked: boolean });
  });
}
