/**
 * A connection changed where it stands: what it may do, whose it is, how long it lasts, and a new key for it. Said on the
 * real control routes, and held to on the app's next call to `/mcp` over real HTTP.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { APP_GATEWAY_ID } from "@nouride/shared";
import type { McpTokenView } from "@nouride/wire";
import type { NewToken } from "@/modules/mcp-server/tokens.store.ts";
import type { Principal } from "@/modules/users/auth.ts";
import { registerMcpServerRoutes } from "@/modules/web/control/routes/mcp-server.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";
import { eventually } from "../helpers.ts";
import type { BenchOptions } from "../pipeline-bench.ts";
import { type AppBench, appBench, eachItsOwnUser, heldModel } from "./app-bench.ts";

const DAY = 86_400_000;

let b: AppBench | undefined;
afterEach(async () => {
  await b?.close();
  b = undefined;
});

/** A daemon with one connection of Mira's to nova, and the routes the page of connected apps works through. */
async function start(given: Partial<NewToken> = {}, turns: BenchOptions["turns"] = []) {
  const bench = (b = await appBench({ turns }));
  const key = bench.connect(given);
  const routes = (role: "admin" | "operator") => {
    const control: ControlApp = new Hono();
    control.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: role === "admin" ? "mira" : "rio", role } as Principal);
      await next();
    });
    registerMcpServerRoutes(control, { mcpTokens: bench.tokens, audit: bench.audit, registry: bench.bench.registry, users: bench.users, ctx: { config: bench.bench.config } } as unknown as ControlDeps);
    /** A connection by its id, or with none all of them. */
    return async (method: string, path: string, body?: unknown) => {
      const response = await control.request(`/mcp-server${method === "GET" ? "" : "/tokens"}${path && `/${path}`}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } });
      return { status: response.status, ...((await response.json()) as { token?: McpTokenView; tokens?: McpTokenView[]; value?: string; admins?: string[]; adminScopes?: string[]; stands?: Record<string, string>; error?: string; plain?: string }) };
    };
  };
  /** What the connection offers a key now, or the status it is turned away with. */
  const offered = async (value: string) => {
    const { status, result } = await bench.rpc(value, "tools/list");
    return status === 200 ? (result!.tools as { name: string }[]).map((tool) => tool.name) : status;
  };
  const rows = (action: string) => {
    bench.audit.flush();
    return bench.bench.db.prepare<{ actor: string; details: string }>("SELECT actor, details FROM audit_log WHERE action = ? ORDER BY rowid").all(action);
  };
  return { ...bench, key, admin: routes("admin"), operator: routes("operator"), offered, rows, shown: () => bench.tokens.list()[0]! };
}

describe("an app that has no key that works", () => {
  test("is told in words for its person: connect it, or connect it again", async () => {
    const { url, tokens, key: { id, value } } = await start();
    const said = async (headers: Record<string, string>) => {
      const response = await fetch(url, { method: "POST", headers, body: "{}" });
      return [response.status, ((await response.json()) as { error: string }).error];
    };
    expect(await said({})).toEqual([401, "This app has no key to this Nouride. Connect it on Nouride's Connected apps page."]);
    expect(await said({ authorization: "Basic abc" })).toEqual([401, "This app has no key to this Nouride. Connect it on Nouride's Connected apps page."]);
    tokens.revoke(id, Date.now());
    for (const key of [value, "nmcp_nothing", value.slice(0, -1)]) {
      expect([key, ...(await said({ authorization: `Bearer ${key}` }))]).toEqual([key, 401, "This app is not connected to this Nouride any more, or its key is not whole. Connect it again on Nouride's Connected apps page."]);
    }
  });

  test("and one that was not given what it calls, where its person can allow it", async () => {
    const { call, key: { value } } = await start({ scopes: ["agents"] });
    const lacks = (what: string) => ({ isError: true, text: `This app may not ${what}. Its owner can allow it on Nouride's Connected apps page.` });
    expect(await call(value, "memory", { query: "x" })).toMatchObject(lacks("read memory"));
    expect(await call(value, "memory_save_conversation", { turns: [] })).toMatchObject(lacks("save to memory"));
    expect(await call(value, "persona_read", { file: "soul" })).toMatchObject(lacks("read who your agents are"));
    expect(await call(value, "persona_read", { file: "soul", agent: "kelana" })).toMatchObject({ isError: true, text: "This app may read nova." });
  });
});

describe("how far an app goes for its person", () => {
  test("is said on the page for each app, and before one is made for each person, as their account stands", async () => {
    const a = await start({ scopes: ["agents", "exec"] });
    const page = async () => (({ stands, tokens }) => [stands, tokens!.map((one) => one.standing)])(await a.admin("GET", ""));
    // Rio has no account here, and an app does for him what he does in his chat.
    expect(await page()).toEqual([{}, ["acts"]]);
    expect(await a.offered(a.key.value)).toContain("agent_ask");
    a.accounts.set("usr_mira", { role: "viewer" });
    expect(await page()).toEqual([{ mira: "reads" }, ["reads"]]);
    expect(await a.offered(a.key.value)).toEqual(["agents_list", "conversation_read", "conversations_list"]);
    a.accounts.set("usr_mira", { role: "admin", out: true });
    expect(await page()).toEqual([{ mira: "out" }, ["out"]]);
    expect(await a.offered(a.key.value)).toEqual([]);
    // One made for her from here on would go by her chat. This one had her account.
    a.accounts.delete("usr_mira");
    expect(await page()).toEqual([{}, ["gone"]]);
    expect(await a.offered(a.key.value)).toEqual([]);
    a.accounts.set("usr_mira", { role: "operator" });
    expect(await page()).toEqual([{}, ["acts"]]);
  });

  test("and the page is told how it stands, never by which account", async () => {
    const a = await start();
    const answers = [await a.admin("GET", ""), await a.admin("PATCH", a.key.id, { ttl_days: 30 }), await a.admin("POST", `${a.key.id}/key`), await a.admin("POST", "", { person: "mira", agents: ["nova"], label: "codex" })];
    for (const { tokens, token, status } of answers) expect([status < 300, (token ?? tokens![0]!).standing]).toEqual([true, "acts"]);
    expect(JSON.stringify(answers)).not.toContain("usr_mira");
  });
});

describe("what only an admin does", () => {
  const no = (what: string, off: "that" | "those" = "that") => ({ status: 400, plain: `Only an admin's app may ${what} here. Turn ${off} off, or pick an admin.` });
  const [settings, secrets] = [no("change settings"), no("use saved secrets")];

  test("is given to an app of an admin's alone, when it is connected and when whose it is or what it may do is changed", async () => {
    const a = await start();
    const codex = { person: "mira", agents: ["nova"], label: "codex" };
    expect((await a.admin("GET", "")).admins).toEqual([]);
    expect(await a.admin("POST", "", { ...codex, scopes: ["admin"] })).toMatchObject(settings);
    expect(await a.admin("POST", "", { ...codex, scopes: ["agents", "secrets"] })).toMatchObject(secrets);
    expect(await a.admin("PATCH", a.key.id, { scopes: ["agents", "admin"] })).toMatchObject(settings);
    expect(a.tokens.list().map((one) => [one.label, one.scopes])).toEqual([["zed", ["agents"]]]);

    a.accounts.set("usr_mira", { role: "admin" });
    expect((await a.admin("GET", "")).admins).toEqual(["mira"]);
    expect(await a.admin("POST", "", { ...codex, scopes: ["admin", "secrets"] })).toMatchObject({ status: 201, token: { scopes: ["admin", "secrets"] } });
    expect(await a.admin("PATCH", a.key.id, { scopes: ["agents", "admin"] })).toMatchObject({ status: 200, token: { scopes: ["agents", "admin"] } });
    // Rio has no account: it is made his only without what he may not do himself.
    expect(await a.admin("PATCH", a.key.id, { person: "rio" })).toMatchObject(settings);
    expect(a.tokens.list().find((one) => one.id === a.key.id)).toMatchObject({ person: "mira", scopes: ["agents", "admin"] });
    expect(await a.admin("PATCH", a.key.id, { person: "rio", scopes: ["agents"] })).toMatchObject({ status: 200, token: { person: "rio", scopes: ["agents"] } });
  });

  test("running commands is an admin's too where they run as Nouride itself, and its agent's to do where each is a user of its own", async () => {
    const a = await start();
    const codex = { person: "mira", agents: ["nova"], label: "codex" };
    expect((await a.admin("GET", "")).adminScopes).toEqual(["exec", "admin", "secrets"]);
    expect(await a.admin("POST", "", { ...codex, scopes: ["exec"] })).toMatchObject({ ...no("run commands"), error: "exec: only for an app that acts for an admin, and mira has no admin's account here" });
    expect(await a.admin("POST", "", { ...codex, scopes: ["exec", "admin", "secrets"] })).toMatchObject(no("run commands, change settings, or use saved secrets", "those"));
    expect(a.tokens.list()).toHaveLength(1);

    eachItsOwnUser();
    expect((await a.admin("GET", "")).adminScopes).toEqual(["admin", "secrets"]);
    expect(await a.admin("POST", "", { ...codex, scopes: ["exec", "admin", "secrets"] })).toMatchObject(no("change settings or use saved secrets", "those"));
    // As it is when that person asks the agent for it.
    expect(await a.admin("POST", "", { ...codex, scopes: ["exec"] })).toMatchObject({ status: 201, token: { scopes: ["exec"] } });
  });

  test("an account that is let in no more is no admin's, and what else a connection has can still be changed", async () => {
    const a = await start({ scopes: ["agents", "secrets"] });
    a.accounts.set("usr_mira", { role: "admin", out: true });
    expect((await a.admin("GET", "")).admins).toEqual([]);
    expect(await a.admin("PATCH", a.key.id, { scopes: ["secrets"] })).toMatchObject(secrets);
    expect(await a.admin("PATCH", a.key.id, { agents: ["kelana"], ttl_days: 90 })).toMatchObject({ status: 200, token: { agents: ["kelana"] } });
    expect(await a.offered(a.key.value)).not.toContain("secrets_list");
    expect((await a.operator("GET", "")).status).toBe(403);
  });
});

describe("a request that is long in coming, or in being answered", () => {
  const asks = (id: number, name: string, args: object) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  const refused = (id: number, message: string) => ({ jsonrpc: "2.0", id, error: { code: -32000, message } });
  const GONE = "This app is not connected to this Nouride any more, or its key is not whole. Connect it again on Nouride's Connected apps page.";
  const OFF = "Nouride lets no connected app in now. That is switched on again on its Connected apps page.";
  const headers = (value: string) => ({ authorization: `Bearer ${value}`, "content-type": "application/json" });

  test("does nothing for an app that was disconnected before it was there whole", async () => {
    const { door, bench, tokens, key: { id, value } } = await start({}, [{ text: "Here." }]);
    const { readable, writable } = new TransformStream<Uint8Array>();
    const writer = writable.getWriter();
    const answer = door.request("/mcp", { method: "POST", headers: headers(value), body: readable, duplex: "half" } as RequestInit);
    const text = new TextEncoder().encode(JSON.stringify(asks(1, "agent_ask", { agent: "nova", message: "Go on" })));
    await writer.write(text.slice(0, 30));
    tokens.revoke(id, Date.now());
    await writer.write(text.slice(30));
    await writer.close();
    expect(await (await answer).json()).toEqual(refused(1, GONE));
    expect(bench.requests).toEqual([]);
  });

  test("holds each of its messages to the connection as it stands when their turn comes", async () => {
    const meanwhile = async (then: (b: AppBench, id: string) => void) => {
      const model = heldModel();
      const bench = await appBench({ turns: [{ text: "Here." }], fetch: model.fetch });
      const { id, value } = bench.connect({ agents: ["nova", "kelana"] });
      const several = fetch(bench.url, { method: "POST", headers: headers(value), body: JSON.stringify([asks(1, "agent_ask", { agent: "nova", message: "Go on", wait: 30 }), asks(2, "agents_list", {}), { jsonrpc: "2.0", method: "notifications/initialized" }]) });
      await eventually(() => bench.bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 1 }).length === 1);
      then(bench, id);
      model.letGo();
      const answers = (await (await several).json()) as { id: number; result?: { structuredContent: { reply?: string; agents?: { agent: string }[] } } }[];
      await bench.close();
      // The one that was under way is answered: what changes meanwhile holds from the next on.
      expect(answers[0]!.result!.structuredContent.reply).toBe("Here.");
      expect(answers).toHaveLength(2);
      return answers[1]!.result?.structuredContent.agents?.map(({ agent }) => agent) ?? answers[1];
    };
    expect(await meanwhile(() => {})).toEqual(["nova", "kelana"]);
    expect(await meanwhile((bench, id) => bench.tokens.change(id, { agents: ["kelana"] }, Date.now()))).toEqual(["kelana"]);
    expect(await meanwhile((bench, id) => bench.tokens.revoke(id, Date.now()))).toEqual(refused(2, GONE));
    expect(await meanwhile((bench) => void (bench.bench.config.mcpServer.enabled = false))).toEqual(refused(2, OFF));
  });
});

describe("what a connection may do, changed", () => {
  test("its app keeps its key, and its next call is held to what is said now", async () => {
    const a = await start({}, [{ text: "Hello." }]);
    expect(await a.offered(a.key.value)).toContain("agent_ask");
    const begun = (await a.call(a.key.value, "agent_ask", { agent: "nova", message: "Hi", wait_seconds: 20 })).data;
    expect(begun).toMatchObject({ state: "done", reply: "Hello." });

    // Another agent alone: the conversation with the one before is not there any more.
    expect(await a.admin("PATCH", a.key.id, { agents: ["kelana", "kelana"] })).toMatchObject({ status: 200, token: { agents: ["kelana"], scopes: ["agents"], person: "mira" } });
    expect((await a.call(a.key.value, "agents_list")).data.agents.map((one) => one.agent)).toEqual(["kelana"]);
    expect(await a.call(a.key.value, "conversation_read", { conversation: begun.conversation })).toMatchObject({ isError: true });
    // Memory alone: nothing it asks agents with is offered, and calling one by its name is refused.
    expect(await a.admin("PATCH", a.key.id, { scopes: ["memory"] })).toMatchObject({ status: 200, token: { agents: ["kelana"], scopes: ["memory"] } });
    expect(await a.offered(a.key.value)).not.toContain("agent_ask");
    expect(await a.call(a.key.value, "agent_ask", { agent: "kelana", message: "Hi" })).toMatchObject({ isError: true });
    expect(a.bench.requests).toHaveLength(1);

    expect(a.rows("mcp_token_changed").map((row) => [row.actor, JSON.parse(row.details)])).toEqual([
      ["mira", { id: a.key.id, person: "mira", agents: ["kelana"], scopes: ["agents"], label: "zed", expires_at: null }],
      ["mira", { id: a.key.id, person: "mira", agents: ["kelana"], scopes: ["memory"], label: "zed", expires_at: null }],
    ]);
  });

  test("made somebody else's, it reaches nothing that was said for the person before", async () => {
    const a = await start({}, [{ text: "Hello, Mira." }]);
    const { conversation } = (await a.call(a.key.value, "agent_ask", { agent: "nova", message: "Hi", wait_seconds: 20 })).data;
    expect((await a.call(a.key.value, "conversations_list")).data.conversations).toHaveLength(1);
    expect(await a.admin("PATCH", a.key.id, { person: "rio" })).toMatchObject({ status: 200, token: { person: "rio", agents: ["nova"] } });
    expect((await a.call(a.key.value, "conversations_list")).data.conversations).toEqual([]);
    for (const [tool, args] of [["conversation_read", {}], ["conversation_send", { message: "And then?" }], ["conversation_stop", {}]] as const) {
      expect(await a.call(a.key.value, tool, { conversation, ...args })).toMatchObject({ isError: true, text: expect.stringContaining("There is no such conversation.") });
    }
  });

  test("how long it lasts is counted from the change, and only where the change says it", async () => {
    const a = await start({ now: Date.now() - 80 * DAY, lastsDays: 90 });
    const ends = a.shown().expiresAt!;
    expect((await a.admin("PATCH", a.key.id, { scopes: ["agents", "memory"] })).token).toMatchObject({ expiresAt: ends, lastsDays: 90 });
    const year = (await a.admin("PATCH", a.key.id, { ttl_days: 365 })).token!;
    expect(year.lastsDays).toBe(365);
    expect(Math.abs(year.expiresAt! - (Date.now() + 365 * DAY))).toBeLessThan(60_000);
    expect((await a.admin("PATCH", a.key.id, { ttl_days: 0 })).token).toMatchObject({ expiresAt: null, lastsDays: null, scopes: ["agents", "memory"] });
  });

  test("an admin's to say; a part that makes no sense changes nothing of the rest", async () => {
    const a = await start();
    const refused = async (body: unknown, as = a.admin) => {
      const { status, error, plain } = await as("PATCH", a.key.id, body);
      expect([typeof error, typeof plain]).toEqual(["string", "string"]);
      return status;
    };
    expect(await refused({ scopes: ["memory"] }, a.operator)).toBe(403);
    for (const body of [
      {},
      { person: "nobody", scopes: ["memory"] },
      { agents: [], scopes: ["memory"] },
      { agents: ["nova", "nobody"], scopes: ["memory"] },
      { scopes: [] },
      { scopes: ["everything"] },
      { ttl_days: -1, scopes: ["memory"] },
      { ttl_days: 3651, scopes: ["memory"] },
      { ttl_days: null, scopes: ["memory"] },
    ]) {
      expect(await refused(body)).toBe(400);
    }
    expect(a.shown()).toMatchObject({ person: "mira", agents: ["nova"], scopes: ["agents"], lastsDays: null });
    expect((await a.admin("PATCH", "ffffffffffff", { scopes: ["memory"] })).status).toBe(404);
    a.tokens.revoke(a.key.id, Date.now());
    expect((await a.admin("PATCH", a.key.id, { scopes: ["memory"] })).status).toBe(404);
    expect(a.rows("mcp_token_changed")).toEqual([]);
  });
});

describe("a new key for a connection", () => {
  test("takes the old one's place at its first use, and not before", async () => {
    const a = await start({ now: Date.now() - 80 * DAY, lastsDays: 90 });
    const again = await a.admin("POST", `${a.key.id}/key`);
    expect(again).toMatchObject({ status: 201, value: expect.stringMatching(/^nmcp_/), token: { id: a.key.id, agents: ["nova"], scopes: ["agents"], renewing: true, lastsDays: 90 } });
    expect(again.value).not.toBe(a.key.value);
    // As long again as it was given.
    expect(Math.abs(again.token!.expiresAt! - (Date.now() + 90 * DAY))).toBeLessThan(60_000);

    // An app that still holds the one before goes on, and the page still waits for the new one.
    expect(await a.offered(a.key.value)).toContain("agent_ask");
    expect(a.shown().renewing).toBe(true);
    expect(await a.offered(again.value!)).toContain("agent_ask");
    expect(a.shown()).toMatchObject({ id: a.key.id, renewing: false });
    // The key it replaced opens nothing, now or later.
    expect(await a.offered(a.key.value)).toBe(401);
    expect(await a.offered(again.value!)).toContain("agent_ask");
    expect(await a.offered(a.key.value)).toBe(401);

    expect(a.rows("mcp_token_renewed").map((row) => row.actor)).toEqual(["mira"]);
    // Neither key is written down anywhere: not in what the page is answered later, not in the log, not in the row.
    const kept = JSON.stringify([a.tokens.list(), a.rows("mcp_token_renewed"), a.bench.db.prepare("SELECT * FROM mcp_tokens").all()]);
    for (const value of [a.key.value, again.value!]) expect(kept).not.toContain(value.slice(5));
  });

  test("asking whom a key stands for, as an open stream does, is no use of it", async () => {
    const a = await start();
    const next = a.tokens.renew(a.key.id, Date.now())!.value!;
    for (const value of [a.key.value, next, a.key.value]) expect(a.tokens.opens(value, Date.now())).toMatchObject({ id: a.key.id, person: "mira" });
    expect(a.shown().lastUsedAt).toBeNull();
    a.tokens.use(next, Date.now());
    expect([a.key.value, next, "nmcp_wrong", ""].map((value) => a.tokens.opens(value, Date.now())?.id)).toEqual([undefined, a.key.id, undefined, undefined]);
    a.tokens.revoke(a.key.id, Date.now());
    expect(a.tokens.opens(next, Date.now())).toBeNull();
  });

  test("only the last one made counts", async () => {
    const a = await start();
    const first = (await a.admin("POST", `${a.key.id}/key`)).value!;
    const second = (await a.admin("POST", `${a.key.id}/key`)).value!;
    expect(await a.offered(first)).toBe(401);
    expect(await a.offered(a.key.value)).toContain("agent_ask");
    expect(await a.offered(second)).toContain("agent_ask");
    expect([await a.offered(first), await a.offered(a.key.value)]).toEqual([401, 401]);
    // One that never ends stays one.
    expect(a.shown()).toMatchObject({ expiresAt: null, lastsDays: null });
  });

  test("a connection past its time works again with the new key alone: the one that ran out stays out", async () => {
    const a = await start({ now: Date.now() - 10 * DAY, lastsDays: 7 });
    expect(await a.offered(a.key.value)).toBe(401);
    const again = await a.admin("POST", `${a.key.id}/key`);
    expect(again.token!.expiresAt!).toBeGreaterThan(Date.now() + 6 * DAY);
    expect(await a.offered(a.key.value)).toBe(401);
    // Not called yet, whatever the key before did.
    expect(a.shown().renewing).toBe(true);
    expect(await a.offered(again.value!)).toContain("agent_ask");
    expect(a.shown().renewing).toBe(false);
    expect(await a.offered(a.key.value)).toBe(401);
  });

  test("a waiting one ends with its connection, and there is none for one that was taken back", async () => {
    const a = await start();
    const waiting = (await a.admin("POST", `${a.key.id}/key`)).value!;
    expect((await a.admin("DELETE", a.key.id)).status).toBe(200);
    expect([await a.offered(waiting), await a.offered(a.key.value)]).toEqual([401, 401]);
    expect((await a.admin("POST", `${a.key.id}/key`)).status).toBe(404);
    expect((await a.operator("POST", `${a.key.id}/key`)).status).toBe(403);
    expect(await a.offered(waiting)).toBe(401);
  });
});
