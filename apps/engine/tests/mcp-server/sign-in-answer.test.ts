/**
 * What an admin says to an app that asks to be let in, on the real control routes: who is shown it, what a yes may give,
 * and that nothing an app wrote in its request has a say in that. And a connection made for such an app beforehand.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { McpTokenView } from "@nouride/wire";
import type { Principal } from "@/modules/users/auth.ts";
import { registerMcpServerRoutes } from "@/modules/web/control/routes/mcp-server.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";
import { type AppBench, appBench } from "./app-bench.ts";
import { appAt, BACK, broughtBack, challengeOf, newVerifier } from "./sign-in-app.ts";

let b: AppBench | undefined;
afterEach(async () => {
  await b?.close();
  b = undefined;
});

type Answered = { status: number; outside?: string | null; to?: string; name?: string; host?: string | null; before?: string[]; token?: McpTokenView; enabled?: boolean; value?: string | null; error?: string; plain?: string };

/** A daemon an app asks to be let in to, and the routes of the page where that is answered. */
async function start(name = "Zed") {
  const bench = (b = await appBench());
  const routes = (role: "admin" | "operator") => {
    const control: ControlApp = new Hono();
    control.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: role === "admin" ? "mira" : "rio", role } as Principal);
      await next();
    });
    registerMcpServerRoutes(control, { mcpTokens: bench.tokens, sessionKeys: bench.sessionKeys, appSignIn: bench.signIn, audit: bench.audit, registry: bench.bench.registry, users: bench.users, ctx: { config: bench.bench.config } } as unknown as ControlDeps);
    return async (path: string, body?: unknown): Promise<Answered> => {
      const response = await control.request(`/mcp-server${path && `/${path}`}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
      return { status: response.status, ...((await response.json()) as object) };
    };
  };
  const app = appAt(bench);
  const { client_id: client } = await app.registers({ client_name: name, redirect_uris: [BACK] });
  const verifier = newVerifier();
  /** Under what id an admin finds what the app asks. */
  const asks = async (said: Record<string, string> = {}) => (await app.asks(client, { code_challenge: challengeOf(verifier), ...said })).id!;
  /** The app comes with what the browser brought it. */
  const comes = async ({ to }: Answered) => await app.comes({ grant_type: "authorization_code", client_id: client, code: broughtBack(to!).code, code_verifier: verifier, redirect_uri: BACK });
  const rows = (action: string) => (bench.audit.flush(), bench.audit.recent(500).filter((row) => row.action === action));
  return { ...bench, admin: routes("admin"), operator: routes("operator"), asks, comes, rows };
}

const YES = { allow: true, person: "mira", agents: ["nova"] };
const OVER = { status: 404, plain: "This is over. Go back to the app and start again there." };

describe("what an app asks", () => {
  test("is an admin's to see and to answer, and nobody else's", async () => {
    const a = await start();
    const id = await a.asks();
    const no = { status: 403, plain: "Only an admin can let other apps in, or take a key back." };
    expect(await a.operator(`sign-ins/${id}`)).toMatchObject(no);
    for (const body of [YES, { allow: false }]) expect(await a.operator(`sign-ins/${id}`, body)).toMatchObject(no);
    expect(await a.operator("tokens", { person: "mira", agents: ["nova"], name: "ChatGPT", signs_in: true })).toMatchObject(no);
    expect(await a.admin(`sign-ins/${id}`)).toEqual({ status: 200, name: "Zed", host: null, before: [] });
    expect(await a.admin("sign-ins/nothing")).toMatchObject(OVER);
    expect(await a.admin("sign-ins/nothing", YES)).toMatchObject(OVER);
    expect(await a.admin("sign-ins/nothing", { allow: false })).toMatchObject(OVER);
  });

  test("gets what the admin says and nothing of what the app wished for: with nothing said, its agents to ask for a quarter", async () => {
    const a = await start();
    const id = await a.asks({ scope: "admin secrets exec", person: "rio", agents: "kelana" });
    const allowed = await a.admin(`sign-ins/${id}`, YES);
    expect(allowed).toEqual({ status: 200, to: expect.stringContaining(`${BACK}?code=`) });
    const keys = await a.comes(allowed);
    expect(keys.scope).toBe("agents");
    expect(a.tokens.list()).toMatchObject([{ person: "mira", agents: ["nova"], scopes: ["agents"], lastsDays: 90, label: "zed", name: "Zed", app: null, signsIn: true }]);
    expect(await a.admin(`sign-ins/${id}`, YES)).toMatchObject(OVER);
  });

  test("gets no yes that leaves out whose it is or which agents, or that gives what is not there; and the question still stands", async () => {
    const a = await start();
    const id = await a.asks();
    const wrong = [
      [{ ...YES, person: undefined }, "Pick someone from the list of people."],
      [{ ...YES, person: "nobody" }, "Pick someone from the list of people."],
      [{ ...YES, agents: [] }, "Pick at least one agent."],
      [{ ...YES, agents: ["nova", "gone"] }, "Pick at least one agent."],
      [{ ...YES, scopes: ["everything"] }, expect.any(String)],
      [{ ...YES, ttl_days: -1 }, expect.stringContaining("whole number of days")],
      [{ ...YES, app: "../x" }, expect.any(String)],
      [{ ...YES, allow: "yes" }, expect.any(String)],
      [{ person: "mira", agents: ["nova"] }, expect.any(String)],
      // Mira's account is no admin's.
      [{ ...YES, scopes: ["agents", "exec", "secrets"] }, "Only an admin's app may run commands, change settings or use saved secrets here. Turn those off, or pick an admin."],
    ] as const;
    for (const [body, plain] of wrong) expect([body, await a.admin(`sign-ins/${id}`, body)]).toEqual([body, { status: 400, error: expect.any(String), plain }]);
    expect(await a.admin(`sign-ins/${id}`)).toMatchObject({ status: 200 });
    a.accounts.set("usr_mira", { role: "admin" });
    const allowed = await a.admin(`sign-ins/${id}`, { ...YES, scopes: ["agents", "exec", "admin", "secrets"], ttl_days: 0 });
    expect((await a.comes(allowed)).scope).toBe("agents exec admin secrets");
    expect(a.tokens.list()).toMatchObject([{ expiresAt: null, scopes: ["agents", "exec", "admin", "secrets"] }]);
    expect(a.rows("mcp_sign_in_allowed")).toMatchObject([{ actor: "mira", details: { scopes: ["agents", "exec", "admin", "secrets"], lasts_days: null } }]);
  });

  test("goes on saving its sessions when it is let in again, known by what it calls itself; another app has none to save", async () => {
    const saves = { ...YES, scopes: ["agents", "sessions"] };
    const a = await start("Claude Code (nouride)");
    await a.comes(await a.admin(`sign-ins/${await a.asks()}`, YES));
    const { id } = a.tokens.list()[0]!;
    a.tokens.change(id, { scopes: ["agents", "sessions"] }, Date.now());
    const { value: key } = await a.admin(`tokens/${id}/session-key`, {});
    await a.comes(await a.admin(`sign-ins/${await a.asks()}`, saves));
    expect(a.tokens.list()).toMatchObject([{ id, label: "claude_code", app: null, scopes: ["agents", "sessions"] }]);
    expect(a.sessionKeys.use(key!, Date.now())).toBe(id);
    await a.close();

    const zed = await start();
    const asked = await zed.asks();
    expect(await zed.admin(`sign-ins/${asked}`, saves)).toMatchObject({ status: 400, plain: "Only the sessions of Claude Code and Codex can be saved automatically." });
    expect(await zed.admin(`sign-ins/${asked}`)).toMatchObject({ status: 200 });
  });

  test("told no, is sent back with that, and has no connection", async () => {
    const a = await start();
    const id = await a.asks();
    const refused = await a.admin(`sign-ins/${id}`, { allow: false });
    expect(broughtBack(refused.to!)).toMatchObject({ error: "access_denied", error_description: "the answer on Nouride's page was No", state: "its-own" });
    expect(await a.admin(`sign-ins/${id}`)).toMatchObject(OVER);
    expect(a.tokens.list()).toEqual([]);
    expect(a.rows("mcp_sign_in_refused")).toHaveLength(1);
  });
});

describe("a connection made for an app that signs in by itself", () => {
  test("is given the site it comes in by from the internet, where there is one it may sign in to", async () => {
    const a = await start();
    const { dashboard } = a.bench.config;
    const outside = async (publicUrl: string) => ((dashboard.publicUrl = publicUrl), (await a.admin("")).outside);
    expect(await outside("https://nouride.example/")).toBe("https://nouride.example");
    expect(await outside("https://nouride.example:8443")).toBe("https://nouride.example:8443");
    for (const none of ["", "http://nouride.example", "https://192.168.0.9:8443", "https://nouride.lan", "https://localhost", "nouride.example"]) expect([none, await outside(none)]).toEqual([none, null]);
  });

  test("comes with no key, and is the one it is let in to", async () => {
    const a = await start();
    const made = await a.admin("tokens", { person: "mira", agents: ["nova"], app: "chatgpt", name: "ChatGPT", signs_in: true });
    expect(made).toEqual({ status: 201, enabled: true, value: null, token: expect.objectContaining({ name: "ChatGPT", app: "chatgpt", label: "chatgpt", scopes: ["agents"], lastsDays: 90, signsIn: true, lastUsedAt: null }) as never });
    expect(JSON.stringify(made)).not.toContain("nmcp_");
    expect(a.rows("mcp_token_created")).toMatchObject([{ actor: "mira", details: { id: made.token!.id, person: "mira", scopes: ["agents"] } }]);
    // There is no key to make again for it either: it waits to be signed in to.
    expect(await a.admin(`tokens/${made.token!.id}/key`, {})).toEqual({ status: 201, enabled: true, value: null, token: expect.objectContaining({ id: made.token!.id, renewing: true }) as never });

    const allowed = await a.admin(`sign-ins/${await a.asks()}`, { ...YES, agents: ["kelana"], connection: made.token!.id });
    const keys = await a.comes(allowed);
    expect((await a.rpc(keys.access_token, "tools/list")).status).toBe(200);
    expect(a.tokens.list()).toMatchObject([{ id: made.token!.id, name: "ChatGPT", agents: ["kelana"] }]);
  });

  test("is held to what an admin's app alone may do, as every other is", async () => {
    const a = await start();
    const asked = { person: "mira", agents: ["nova"], name: "ChatGPT", signs_in: true };
    expect(await a.admin("tokens", { ...asked, scopes: ["admin"] })).toMatchObject({ status: 400, plain: expect.stringContaining("pick an admin") });
    expect(await a.admin("tokens", { ...asked, person: undefined })).toMatchObject({ status: 400 });
    expect(a.tokens.list()).toEqual([]);
  });

  test("and one with a key of its own is not signed in to, since whoever holds that key would lose it", async () => {
    const a = await start();
    const keyed = a.connect();
    const gone = a.tokens.awaiting({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "chatgpt", now: Date.now(), lastsDays: 90 });
    a.tokens.revoke(gone.id, Date.now());
    const id = await a.asks();
    expect(await a.admin("tokens", { ...YES, name: "Zed", signs_in: "yes" })).toMatchObject({ status: 201, value: expect.stringMatching(/^nmcp_/), token: { signsIn: false } });
    for (const connection of [keyed.id, gone.id, "nothing"]) expect(await a.admin(`sign-ins/${id}`, { ...YES, connection })).toMatchObject({ status: 404, plain: "This app is not connected any more. Reload the page." });
    expect(await a.admin(`sign-ins/${id}`)).toMatchObject({ status: 200 });
    expect((await a.rpc(keyed.value, "tools/list")).status).toBe(200);
  });
});
