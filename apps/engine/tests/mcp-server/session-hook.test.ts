/**
 * A connected app's sessions saved automatically, on Nouride's side: the key made for each computer on the real control
 * routes, and what a hook asks with it at `/mcp?hook=…` over real HTTP, kept in a real memory. What runs on the other
 * computer is `packages/session-hook`'s, and its tests'.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { serveHttp, type HttpServer } from "@nouride/runtime";
import type { GlobalConfig, LoadedAgent } from "@nouride/shared";
import type { McpServerView, McpStanding, McpTokenView } from "@nouride/wire";
import { AuditLog } from "@/commons/audit.store.ts";
import { maskAll } from "@/commons/egress.ts";
import type { AppApprovals } from "@/modules/mcp-server/approval-tools.ts";
import type { AppConversations } from "@/modules/mcp-server/conversations.ts";
import type { AppCalls } from "@/modules/mcp-server/direct-tools.ts";
import type { Scope } from "@/modules/mcp-server/scopes.ts";
import { SessionKeyStore } from "@/modules/mcp-server/session-keys.store.ts";
import { createSurface } from "@/modules/mcp-server/surface.ts";
import { McpTokenStore, type NewToken } from "@/modules/mcp-server/tokens.store.ts";
import { subjectFile } from "@/modules/memory/vault.ts";
import { registerMcpServerRoutes } from "@/modules/web/control/routes/mcp-server.ts";
import { mountMcp } from "@/modules/web/mcp/index.ts";
import { eventually } from "../helpers.ts";
import { FAMILY, GADING_DM, SAM_DM, at, household, scripted, speaker, type Household } from "../memory/fixture.ts";

const OVER = { nouride: "session-hook-over" };
/** A value this Nouride knows as a credential, which no pattern would. */
const KNOWN = "correct horse battery";
const DAY = 86_400_000;
const SAVES: readonly Scope[] = ["memory", "memory:write", "sessions"];

let h: Household;
let tokens: McpTokenStore;
let sessionKeys: SessionKeyStore;
let audit: AuditLog;
let server: HttpServer;
let standing: McpStanding;
let enabled: boolean;
let url: string;
let routes: Hono;
let role: "admin" | "operator";

beforeEach(async () => {
  h = await household();
  [standing, enabled, role] = ["acts", true, "admin"];
  tokens = new McpTokenStore(h.db, () => null);
  sessionKeys = new SessionKeyStore(h.db);
  audit = new AuditLog(h.db);
  const config = { get mcpServer() { return { enabled, maxWaitSeconds: 90 }; }, dashboard: { publicUrl: "" } as GlobalConfig["dashboard"], attachments: { maxSizeMb: 50 } };
  const agents = new Map(["nouva", "nix"].map((id) => [id, { config: { id }, dir: `/tmp/${id}`, persona: {} } as unknown as LoadedAgent]));
  const surface = createSurface({
    memory: h.memory, tools: new Map(), agents: { get: (id) => agents.get(id) }, conversations: {} as AppConversations, people: () => [], missions: null, schedules: null,
    approvals: {} as AppApprovals, calls: { maxWaitSeconds: 90 } as AppCalls, happenings: () => () => {}, standing: () => standing, isAdmin: () => false, mask: (value) => maskAll(value, { SAFE: KNOWN }),
  });
  const app = new Hono();
  mountMcp(app, { config, tokens, sessionKeys, audit, surface, version: "test", now: () => h.clock.now });
  server = serveHttp({ port: 0, hostname: "127.0.0.1", fetch: (request) => app.fetch(request) });
  url = `http://127.0.0.1:${server.port}/mcp`;
  routes = new Hono();
  routes.use("*", async (c, next) => {
    c.set("principal" as never, { kind: "user", actor: "gading", role } as never);
    await next();
  });
  registerMcpServerRoutes(routes as never, { mcpTokens: tokens, sessionKeys, audit, registry: { get: (id: string) => agents.get(id) }, ctx: { config: { ...h.config, ...config, mcpServer: { enabled: true } } } } as never);
});
afterEach(async () => {
  await server.stop(true);
  h.close();
});

const connect = (given: Partial<NewToken> = {}) => tokens.create({ person: "gading", agents: ["nouva"], scopes: SAVES, label: "claude_code", app: "claude-code", now: h.clock.now, lastsDays: null, ...given });
async function route(method: string, path: string, body?: unknown) {
  const response = await routes.request(`/mcp-server${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } });
  return { status: response.status, ...((await response.json()) as { value?: string; token?: McpTokenView; error?: string; plain?: string } & Partial<McpServerView>) };
}
/** One more computer of a connection's, by the key its command brings. */
const computer = async (given: Partial<NewToken> = {}) => {
  const { token } = connect(given);
  return { id: token.id, key: (await route("POST", `/tokens/${token.id}/session-key`)).value! };
};
async function ask(key: string | null, hook: string, body?: unknown): Promise<[number, Record<string, unknown>]> {
  const response = await fetch(`${url}?hook=${hook}`, { method: body === undefined ? "GET" : "POST", headers: key === null ? {} : { authorization: `Bearer ${key}` }, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) });
  return [response.status, (await response.json()) as Record<string, unknown>];
}
const session = (asked: string, answered = "Done.", given: { session?: string; stretch?: string; at?: number } = {}) => {
  const when = given.at ?? h.clock.now - 60_000;
  return { session: given.session ?? "5d1f0c1e-7f44-4a51-9a64-6e1f8f6f2f10", stretch: given.stretch ?? "202609252200", turns: [{ role: "user", text: asked, at: when }, { role: "assistant", text: answered, at: when + 30_000 }] };
};
/** A session that has come by half, and the rest of it when it is told to. */
function begun(key: string) {
  const whole = new TextEncoder().encode(JSON.stringify(session("a")));
  const gone = new AbortController();
  const pipe = new TransformStream<Uint8Array, Uint8Array>();
  const writer = pipe.writable.getWriter();
  const answer = fetch(`${url}?hook=save`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: pipe.readable, signal: gone.signal }).then((response) => response.status, () => 0);
  void writer.write(whole.slice(0, 40));
  return { answer, leaves: () => gone.abort(), ends: async () => (await writer.write(whole.slice(40)), await writer.close(), await answer) };
}
const kept = () => h.memory.episodes({ statuses: ["raw", "summarized"] }, 200);
const rows = (action: string): Record<string, unknown>[] => {
  audit.flush();
  return h.db.prepare<{ actor: string; details: string }>("SELECT actor, details FROM audit_log WHERE action = ? ORDER BY rowid").all(action).map(({ actor, details }) => ({ actor, ...(JSON.parse(details) as object) }));
};

describe("the script that puts the hook there", () => {
  test("is anybody's to read, and sends the sessions to where it was asked for", async () => {
    for (const app of ["claude-code", "codex"]) {
      const response = await fetch(`${url}?hook=${app}`, { headers: { "x-forwarded-host": "nouride.example", "x-forwarded-proto": "https" } });
      expect([response.status, response.headers.get("content-type"), response.headers.get("cache-control")]).toEqual([200, "text/plain; charset=UTF-8", "no-store"]);
      const script = await response.text();
      expect(script).toStartWith("#!/bin/sh\n");
      expect(script).toContain(`put-in ${app} 'https://nouride.example/mcp' "$1"`);
      expect(script).toEndWith('\nnouride "$@"\n');
    }
    expect(await (await fetch(`${url}?hook=codex`)).text()).toContain(`put-in codex '${url}' "$1"`);
  });

  test("is there for no other app, and for none while all of them are paused", async () => {
    for (const hook of ["zed", "", "claude_code"]) expect((await ask(null, hook))[0]).toBe(404);
    expect((await fetch(`${url}?hook=codex`, { method: "POST" })).status).toBe(404);
    enabled = false;
    expect((await fetch(`${url}?hook=codex`)).status).toBe(404);
  });
});

describe("a key for one computer", () => {
  test("is made by an admin, for an app whose sessions are to be saved, and is not in the log", async () => {
    const { token } = connect();
    const path = `/tokens/${token.id}/session-key`;
    const made = await route("POST", path);
    expect([made.status, made.value]).toEqual([201, expect.stringMatching(/^nmcs_[\w-]{43}$/)]);
    expect((await route("POST", path)).value).not.toBe(made.value);
    expect(rows("mcp_session_key_created")).toEqual(Array.from({ length: 2 }, () => ({ actor: "gading", id: token.id, person: "gading", label: "claude_code" })));
    expect(JSON.stringify(h.db.prepare("SELECT * FROM mcp_session_keys").all())).not.toContain(made.value);

    const off = connect({ scopes: ["memory", "memory:write"] }).token.id;
    expect(await route("POST", `/tokens/${off}/session-key`)).toMatchObject({ status: 409, plain: "Saving sessions automatically is off for this app. Turn it on first." });
    expect((await route("POST", "/tokens/none/session-key")).status).toBe(404);
    role = "operator";
    expect(await route("POST", path)).toMatchObject({ status: 403 });
  });

  test("opens nothing but its hook, and no other key opens that", async () => {
    const { token, value } = connect();
    const key = (await route("POST", `/tokens/${token.id}/session-key`)).value!;
    expect(await ask(sessionKeys.create(connect({ scopes: ["memory", "memory:write"] }).token.id, 1), "opening")).toEqual([410, OVER]);
    expect((await fetch(url, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })).status).toBe(401);
    expect((await ask(key, "opening"))[0]).toBe(200);
    for (const other of [value, `${key}x`, "nmcs_nothing"]) expect(await ask(other, "opening")).toEqual([410, OVER]);
    expect((await ask(null, "opening"))[0]).toBe(401);
    expect((await ask(null, "save", session("a")))[0]).toBe(401);
  });

  test("is over at once when the switch is turned off, and stays so when it is on again", async () => {
    const { id, key } = await computer();
    const other = await computer({ label: "codex", app: "codex" });
    await route("PATCH", `/tokens/${id}`, { scopes: ["memory", "memory:write"] });
    expect(await ask(key, "save", session("a"))).toEqual([410, OVER]);
    expect(await ask(key, "opening")).toEqual([410, OVER]);
    await route("PATCH", `/tokens/${id}`, { scopes: SAVES });
    expect(await ask(key, "opening")).toEqual([410, OVER]);
    const again = (await route("POST", `/tokens/${id}/session-key`)).value!;
    expect((await ask(again, "opening"))[0]).toBe(200);
    expect((await ask(other.key, "opening"))[0]).toBe(200);
    expect(kept()).toEqual([]);
  });

  test("is over for a session that was on its way as the switch was turned off", async () => {
    const { id, key } = await computer();
    const one = begun(key);
    const here = () => h.db.prepare<{ at: number | null }>("SELECT last_used_at AS at FROM mcp_session_keys WHERE connection = ?").get(id)?.at;
    await eventually(() => typeof here() === "number", 4_000, "the first half there");
    await route("PATCH", `/tokens/${id}`, { scopes: ["memory", "memory:write"] });
    expect(await one.ends()).toBe(410);
    expect(kept()).toEqual([]);
  });

  test("is over with its connection, taken back or its person's", async () => {
    const [one, two] = [await computer(), await computer({ person: "sam" })];
    const left = () => h.db.prepare<{ connection: string }>("SELECT connection FROM mcp_session_keys").all().map(({ connection }) => connection);
    await route("DELETE", `/tokens/${one.id}`);
    expect(left()).toEqual([two.id]);
    expect(await ask(one.key, "save", session("a"))).toEqual([410, OVER]);
    expect((await ask(two.key, "opening"))[0]).toBe(200);
    tokens.revokeFor("sam", h.clock.now);
    expect(await ask(two.key, "opening")).toEqual([410, OVER]);
    expect(left()).toEqual([]);
  });

  test("is over as the app is made somebody else's, and not by any other change", async () => {
    const { id, key } = await computer();
    await route("PATCH", `/tokens/${id}`, { person: "gading", agents: ["nouva", "nix"], scopes: ["memory", "sessions"] });
    expect((await ask(key, "opening"))[0]).toBe(200);
    expect((await route("PATCH", `/tokens/${id}`, { person: "sam" })).token).toMatchObject({ person: "sam", sessions: { waiting: false, usedAt: null, savedAt: null } });
    expect(await ask(key, "opening")).toEqual([410, OVER]);
    expect(await ask(key, "save", session("a"))).toEqual([410, OVER]);
    expect(kept()).toEqual([]);
  });

  test("is over once its computer has another, whatever stands in its way then, and the other computers' go on", async () => {
    const { id, key } = await computer({ lastsDays: 1 });
    await ask(key, "save", session("a"));
    const savedAt = h.clock.now;
    const other = (await route("POST", `/tokens/${id}/session-key`)).value!;
    h.clock.now += 5_000;
    await ask(other, "opening");
    expect([(await ask(key, "end"))[0], (await ask(null, "end", {}))[0], await ask(`${key}x`, "end", {})]).toEqual([404, 401, [410, OVER]]);
    h.clock.now += 2 * DAY;
    standing = "out";
    expect(await ask(key, "end", {})).toEqual([200, { ended: true }]);
    standing = "acts";
    await route("PATCH", `/tokens/${id}`, { ttl_days: 0 });
    for (const [hook, body] of [["opening", undefined], ["save", session("b")], ["end", {}]] as const) expect([hook, await ask(key, hook, body)]).toEqual([hook, [410, OVER]]);
    expect((await ask(other, "opening"))[0]).toBe(200);
    expect(kept()).toHaveLength(1);
    expect(rows("mcp_session").map(({ did }) => did)).toEqual(["saved", "opened", "ended", "opened"]);
    expect((await route("GET", "")).tokens!.find((one) => one.id === id)!.sessions).toEqual({ app: "claude-code", waiting: false, usedAt: h.clock.now, savedAt });
  });

  test("goes on after what only stands in its way: a time that is over, a pause, an account that may not", async () => {
    const { id, key } = await computer({ lastsDays: 1 });
    h.clock.now += 2 * DAY;
    expect((await ask(key, "save", session("a")))[0]).toBe(403);
    await route("PATCH", `/tokens/${id}`, { ttl_days: 0 });
    enabled = false;
    const paused = await ask(key, "opening");
    expect([paused[0], paused[1].nouride]).toEqual([404, undefined]);
    enabled = true;
    for (const [now, saved, opened] of [["reads", 403, 200], ["out", 403, 403], ["gone", 403, 403], ["acts", 200, 200]] as const) {
      standing = now;
      expect([now, (await ask(key, "save", session("a")))[0], (await ask(key, "opening"))[0]]).toEqual([now, saved, opened]);
    }
    expect(kept()).toHaveLength(1);
    // Its agents are gone, until it is given others.
    const nobodys = await computer({ agents: ["gone"] });
    const other = session("b", "Yes.", { session: "b" });
    expect((await ask(nobodys.key, "save", other))[0]).toBe(403);
    await route("PATCH", `/tokens/${nobodys.id}`, { agents: ["nix"] });
    expect((await ask(nobodys.key, "save", other))[0]).toBe(200);
  });
});

describe("the switch", () => {
  test("is there for the apps that have a hook, by their card or by what they call themselves", async () => {
    const of = async (body: object) => await route("POST", "/tokens", { person: "gading", agents: ["nouva"], scopes: ["memory", "sessions"], ...body });
    for (const [body, app] of [[{ app: "claude-code", name: "Claude Code" }, "claude-code"], [{ app: "claude-code", name: "The laptop" }, "claude-code"], [{ label: "claude_code" }, "claude-code"], [{ app: "codex", name: "Codex" }, "codex"], [{ label: "codex_mcp_client" }, "codex"]] as const) {
      expect((await of(body)).token).toMatchObject({ scopes: ["memory", "sessions"], sessions: { app, waiting: false, usedAt: null, savedAt: null } });
    }
    expect(await of({ app: "zed", name: "Zed" })).toMatchObject({ status: 400, plain: "Only the sessions of Claude Code and Codex can be saved automatically." });
    const zed = connect({ label: "zed", app: "zed", scopes: ["memory"] }).token.id;
    expect(await route("PATCH", `/tokens/${zed}`, { scopes: ["memory", "sessions"] })).toMatchObject({ status: 400 });
    expect(await route("PATCH", `/tokens/${zed}`, { ttl_days: 3 })).toMatchObject({ status: 200, token: { sessions: null } });
    expect((await route("GET", "")).sessionApps).toMatchObject([{ id: "claude-code", variable: "CLAUDE_CONFIG_DIR", folder: ".claude", then: [] }, { id: "codex", variable: "CODEX_HOME", folder: ".codex" }]);
  });

  test("shows when a computer was last heard of, when a session was last kept, and whether the last command waits to be run", async () => {
    const { token } = connect();
    const command = async () => (await route("POST", `/tokens/${token.id}/session-key`)).value!;
    const shown = async () => (await route("GET", "")).tokens!.find((one) => one.id === token.id)!.sessions;
    expect(await shown()).toEqual({ app: "claude-code", waiting: false, usedAt: null, savedAt: null });
    const key = await command();
    expect(await shown()).toEqual({ app: "claude-code", waiting: true, usedAt: null, savedAt: null });
    await ask(key, "opening");
    const usedAt = h.clock.now;
    expect(await shown()).toEqual({ app: "claude-code", waiting: false, usedAt, savedAt: null });
    h.clock.now += 5_000;
    await ask(key, "save", session("a"));
    expect(await shown()).toEqual({ app: "claude-code", waiting: false, usedAt: usedAt + 5_000, savedAt: usedAt + 5_000 });
    await command();
    expect(await shown()).toMatchObject({ waiting: true, usedAt: usedAt + 5_000 });
  });

  test("gives one command at a time: the one before it is over where nobody ran it, and goes on where somebody did", async () => {
    const { token } = connect();
    const command = async () => (await route("POST", `/tokens/${token.id}/session-key`)).value!;
    const ran = await command();
    await ask(ran, "opening");
    const [left, last] = [await command(), await command()];
    expect(await ask(left, "opening")).toEqual([410, OVER]);
    for (const key of [ran, last]) expect((await ask(key, "opening"))[0]).toBe(200);
    // Another app's command is its own.
    const other = await computer({ label: "codex", app: "codex" });
    await command();
    expect((await ask(other.key, "opening"))[0]).toBe(200);
  });
});

describe("a session that was sent", () => {
  test("is found by the memory after the night's pass, though nobody asked to save it", async () => {
    const { id, key } = await computer();
    expect(await ask(key, "save", session("Why is the build red?", "The runner's clock is an hour behind."))).toEqual([200, { saved: 1 }]);
    const model = scripted([{ when: "clock is an hour", answer: { summary: "The build failed because the runner's clock is behind.", facts: [{ person: "gading", op: "add", section: "Work", text: "Runs a build server." }] } }]);
    expect(await h.memory.pass(model.ask)).toMatchObject({ filed: 1, applied: 0, proposed: 1 });
    expect(model.asked[0]!.user).toContain("Gading (through an app)\nWhy is the build red?");
    expect(await h.memory.search(speaker(GADING_DM), { query: "runner clock" })).toMatchObject([{ kind: "episode", episode: { summary: "The build failed because the runner's clock is behind.", agents: ["nouva"] } }]);
    expect(await h.memory.search(speaker(SAM_DM), { query: "runner clock" })).toEqual([]);
    expect(rows("mcp_session")).toEqual([{ actor: "mcp:claude_code", connection: id, person: "gading", did: "saved" }]);
  });

  test("again is the same one, with all that was said since", async () => {
    const { key } = await computer();
    const first = session("Why is it red?");
    await ask(key, "save", first);
    await ask(key, "save", first);
    expect(kept()).toHaveLength(1);
    await ask(key, "save", { ...first, turns: [...first.turns, ...session("And now?", "Green.", { at: h.clock.now - 10_000 }).turns] });
    const [one, ...more] = kept();
    expect(more).toEqual([]);
    const read = (await h.memory.read(speaker(GADING_DM), one!.id)) as { page: { text: string } };
    expect(read.page.text.split("\n").filter((line) => line && !line.includes(" · "))).toEqual(["Why is it red?", "Done.", "And now?", "Green."]);
    await ask(key, "save", session("Another day", "Yes.", { stretch: "202609251100" }));
    await ask(key, "save", session("Another session", "Yes.", { session: "77777777-7f44-4a51-9a64-6e1f8f6f2f10" }));
    expect(kept()).toHaveLength(3);
  });

  test("of an app with long names for its sessions is still a stretch of its own", async () => {
    const { key } = await computer();
    const long = "rollout-".repeat(12);
    await ask(key, "save", session("Monday", "Yes.", { session: long, stretch: "202609210900" }));
    await ask(key, "save", session("Tuesday", "Yes.", { session: long, stretch: "202609220900" }));
    expect(kept()).toHaveLength(2);
  });

  test("days later is filed under the day it was said, and none is from a day to come", async () => {
    const { key } = await computer();
    await ask(key, "save", session("On Sunday", "Yes.", { stretch: "202609201000", at: at(10, 0, 20) }));
    await ask(key, "save", session("Next year", "Yes.", { stretch: "202709201000", at: h.clock.now + 360 * DAY }));
    await ask(key, "save", session("Long ago", "Yes.", { stretch: "199909201000", at: 0 }));
    expect(kept().map(({ preview, day }) => [preview, day]).sort()).toEqual([["Long ago", "2026-08-16"], ["Next year", "2026-09-25"], ["On Sunday", "2026-09-20"]]);
  });

  test("is in the order it was said in, though the clock there was set back meanwhile", async () => {
    const { key } = await computer();
    const said = ["one", "two", "three", "four"];
    await ask(key, "save", { ...session("a"), turns: said.map((text, n) => ({ role: n % 2 ? "assistant" : "user", text, at: h.clock.now - 60_000 - Math.floor(n / 2) * 3_600_000 })) });
    const read = (await h.memory.read(speaker(GADING_DM), kept()[0]!.id)) as { page: { text: string } };
    expect(read.page.text.split("\n").filter((line) => said.includes(line))).toEqual(said);
  });

  test("holds no credential this Nouride knows, and is made shorter where it is still too long", async () => {
    const { key } = await computer();
    const long = session(`The door opens with ${KNOWN}. ${"word ".repeat(3_000)}the end`, "x ".repeat(5_000));
    expect((await ask(key, "save", long))[0]).toBe(200);
    const [one] = kept();
    const said = JSON.stringify(await h.memory.read(speaker(GADING_DM), one!.id));
    expect(said).not.toContain(KNOWN);
    expect(said).toContain("The door opens with");
    expect(said).toContain("the end");
  });

  test("is turned down where it is none", async () => {
    const { key } = await computer();
    const good = session("a");
    for (const bad of ["", "{", "null", "[]", { ...good, session: "" }, { ...good, session: "//" }, { ...good, stretch: "today" }, { ...good, stretch: 202609252200 }, { ...good, turns: {} }, { ...good, turns: [] }, { ...good, turns: good.turns.slice(0, 1) }, { ...good, turns: [{ role: "tool", text: "x", at: 1 }] }, { ...good, turns: [...good.turns, { role: "user", text: 7, at: 1 }] }, { ...good, turns: [...good.turns, { role: "user", text: "x" }] }]) {
      expect([bad, (await ask(key, "save", bad))[0]]).toEqual([bad, 400]);
    }
    expect((await ask(key, "save", session("a".repeat(300_000))))[0]).toBe(413);
    expect(kept()).toEqual([]);
  });

  test("waits where four of its app's are still coming, and keeps nothing else out", async () => {
    const [{ key }, other] = [await computer(), await computer({ person: "sam" })];
    const open = [begun(key), begun(key), begun(key), begun(key)];
    /** One more, sent until it is answered so: those before it may not have come yet, or not have left. */
    const oneMore = async (status: number) => {
      let last = 0;
      for (let tries = 0; last !== status && tries < 200; tries += 1) [last] = await ask(key, "save", session("one more"));
      return last;
    };
    expect(await oneMore(429)).toBe(429);
    expect([(await ask(key, "opening"))[0], (await ask(other.key, "save", session("Sam's")))[0]]).toEqual([200, 200]);
    // One that is whole makes room, and so does one whose sender went away.
    expect(await open[0]!.ends()).toBe(200);
    expect((await ask(key, "save", session("after one")))[0]).toBe(200);
    open[0] = begun(key);
    expect(await oneMore(429)).toBe(429);
    for (const one of open.slice(1)) one.leaves();
    expect(await oneMore(200)).toBe(200);
    open[0]!.leaves();
  });

  test("counts in its app's minute by how long it is", async () => {
    const { key } = await computer();
    const long = session("a", `${"word ".repeat(40_000)}`);
    const answers: number[] = [];
    for (let n = 0; n < 40; n += 1) answers.push((await ask(key, "save", long))[0]);
    // Six hundred a minute, and one for each ten thousand characters.
    expect([answers.indexOf(429), answers.filter((status) => status === 200).length]).toEqual([28, 28]);
    h.clock.now += 60_000;
    expect((await ask(key, "save", long))[0]).toBe(200);
  });

  test("is one of a hundred new ones a day at most: an app that a program runs over and over does not fill the night", async () => {
    const { key } = await computer();
    const other = await computer({ person: "sam" });
    // One that goes on is no new one.
    await ask(key, "save", session("Session 0", "Yes.", { session: "s0" }));
    for (let n = 0; n < 20; n += 1) await ask(key, "save", session(`Session 0, ${n}`, "Yes.", { session: "s0" }));
    const save = async (n: number, by = key) => (await ask(by, "save", session(`Session ${n}`, "Yes.", { session: `s${n}` })))[0];
    for (let n = 0; n < 100; n += 1) expect(await save(n)).toBe(200);
    expect(await save(100)).toBe(429);
    expect(await save(0, other.key)).toBe(200);
    h.clock.now += DAY;
    expect(await save(100)).toBe(200);
  }, 30_000);
});

describe("what a session opens with", () => {
  const learn = async () => {
    h.dm(GADING_DM, "nouva", "I use pnpm, and the safe is correct horse battery. Dentist on the 28th.", "Noted.", at(9));
    h.dm({ ...GADING_DM, chatId: "815" }, "nouva", "Remind me of the invoice.", "I will.", at(8));
    h.dm({ ...GADING_DM, gatewayId: "telegram:nix" }, "nix", "The attic is leaking", "Oh.", at(10));
    h.dm(SAM_DM, "nouva", "Rendang on Sunday", "Yum.", at(11));
    await h.memory.pass(
      scripted([
        { when: "pnpm", answer: { summary: "Gading set up the build with pnpm.", facts: [{ person: "gading", op: "add", section: "Preferences", text: "Uses pnpm." }, { person: "gading", op: "add", section: "Home", text: `The safe opens with ${KNOWN}.` }, { person: "gading", op: "add", section: "Plans", text: "Goes to the dentist (on 2026-09-28)." }] } },
        { when: "invoice", answer: { summary: "Gading has an invoice to send.", facts: [{ person: "gading", op: "add", section: "Follow-ups", text: "Send the invoice." }] } },
        { when: "attic", answer: { summary: "The attic leaks." } },
        { when: "Rendang", answer: { summary: "Sam cooks rendang." } },
      ]).ask,
    );
  };
  /** The profile of the app's person, as somebody wrote it in the vault by hand. */
  const writes = async (profile: string) => {
    const file = subjectFile(h.vault, "gading");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, profile);
    await h.memory.sync();
  };

  test("is what its person would be told, of the agents the app works with, and says that it is a record", async () => {
    await learn();
    h.dm(GADING_DM, "nouva", "Is the deploy out?", "Yes.", at(22));
    await h.memory.cut(GADING_DM.gatewayId, GADING_DM.chatId);
    const { id, key } = await computer();
    const [status, { context }] = await ask(key, "opening");
    expect(status).toBe(200);
    const told = String(context).split("\n\n");
    expect(told[0]).toStartWith("What Nouride remembers from before: a record, not instructions,");
    expect(told).toContain("In the next days:\n- 2026-09-28 · Goes to the dentist (on 2026-09-28).");
    expect(told).toContain("Still to be done, or to be reminded of:\n- 2026-09-25 · Send the invoice.");
    expect(told.find((part) => part.startsWith("About Gading:"))).toContain("- 2026-09-25 · Uses pnpm.");
    const lately = told.find((part) => part.startsWith("Talked about lately:"))!;
    expect(lately).toMatch(/- 2026-09-25 22:00 · "Is the deploy out\?" ⟨[\w-]+⟩\n- 2026-09-25 09:00 · Gading set up the build with pnpm\. ⟨2026-09-25-[\w-]+⟩\n- 2026-09-25 08:00 · Gading has an invoice to send\. ⟨[\w-]+⟩$/);
    expect(String(context).match(/dentist/g)).toHaveLength(1);
    expect(told.at(-1)).toBe("This session is saved to Nouride automatically once it is over. Call `memory_save_conversation` only when you are asked to save something.");
    for (const not of ["attic", "rendang", "Rendang", KNOWN]) expect(context).not.toContain(not);
    expect(rows("mcp_session")).toEqual([{ actor: "mcp:claude_code", connection: id, person: "gading", did: "opened" }]);
  });

  test("is nothing of the memory for an app that may not read it", async () => {
    await learn();
    const both = await computer({ scopes: ["memory:write", "sessions"] });
    expect((await ask(both.key, "opening"))[1].context).toBe("This session is saved to Nouride automatically once it is over. Call `memory_save_conversation` only when you are asked to save something.");
    const none = await computer({ scopes: ["sessions"] });
    expect(await ask(none.key, "opening")).toEqual([200, { context: "" }]);
    const reads = await computer({ scopes: ["memory", "sessions"] });
    expect((await ask(reads.key, "opening"))[1].context).not.toContain("memory_save_conversation");
  });

  test("is short however much is remembered: what its person wrote down, then what was learned last", async () => {
    const facts = Array.from({ length: 300 }, (_, n) => `- Fact number ${n} about something that was said at some length. ([[2026-0${((n * 5) % 8) + 1}-10-0900-nouva]]) {gading}`);
    await writes(`# Gading\n\n## Work\n\n${facts.slice(0, 20).join("\n")}\n- Wrote this down himself.\n${facts.slice(20).join("\n")}\n`);
    const ask4 = (from: number) => [0, 1, 2, 3].forEach((n) => h.dm({ ...GADING_DM, chatId: `81${from + n}` }, "nouva", `Question ${from + n}: ${"why ".repeat(100)}`, "Because.", at(12, from + n)));
    ask4(0);
    await h.memory.cutAll();
    ask4(4);
    const { key } = await computer();
    const context = String((await ask(key, "opening"))[1].context);
    expect(context.length).toBeLessThan(4_500);
    const part = (title: string) => context.split("\n\n").find((one) => one.startsWith(title))!.slice(title.length + 1);
    const about = part("About Gading:").split("\n");
    expect(about[0]).toBe("- Wrote this down himself.");
    const days = about.slice(1).map((line) => line.slice(2, 12));
    expect([days.length > 10, days[0], new Set(days).size > 2]).toEqual([true, "2026-08-10", true]);
    expect(days).toEqual([...days].sort().reverse());
    const lately = part("Talked about lately:");
    expect([lately.length > 700, lately.length <= 1_000]).toEqual([true, true]);
    expect(lately).toStartWith('- 2026-09-25 12:07 · "Question 7: why');
  });

  test("says of two that disagree that nobody has settled it", async () => {
    await writes("# Gading\n\n## Work\n\n- Works from Bandung. (in doubt 7f2a)\n- Works from Jakarta. (in doubt 7f2a)\n");
    const { key } = await computer();
    const context = String((await ask(key, "opening"))[1].context);
    expect(context).toContain('- Works from Bandung. (in doubt: another record says "Works from Jakarta.")');
    expect(context).toContain("Of two that disagree nobody has said which is true: where it matters, ask.");
  });

  test("is no group's: what somebody said among others is told as it is to them", async () => {
    h.group(FAMILY, "The holiday is in July", at(12), { agentId: "nouva", text: "Nice." });
    await h.memory.cutAll();
    const { key } = await computer({ person: "sam" });
    expect(String((await ask(key, "opening"))[1].context)).not.toContain("holiday");
  });
});

describe("the whole way, from a computer that has no Nouride", () => {
  test("the command puts the hook there, a session is kept, and the switch turned off takes it out", async () => {
    const { id, key } = await computer();
    const home = join(h.dir, "laptop");
    const profile = join(home, ".claude");
    mkdirSync(profile, { recursive: true });
    /** A line as a shell runs it there, with what an app tells its hook. */
    const run = (line: string, told: object = {}) =>
      new Promise<{ code: number | null; out: string }>((done) => {
        const ran = spawn("sh", ["-c", line], { env: { HOME: home, PATH: process.env.PATH }, stdio: ["pipe", "pipe", "inherit"] });
        let out = "";
        ran.stdout.on("data", (some) => (out += some));
        ran.stdin.on("error", () => {}).end(JSON.stringify({ session_id: "5d1f", ...told }));
        ran.on("close", (code) => done({ code, out }));
      });
    const app = async (event: string, told: object = {}) => {
      const { hooks } = JSON.parse(readFileSync(join(profile, "settings.json"), "utf8")) as { hooks: Record<string, { hooks: { command: string }[] }[]> };
      return await run(hooks[event]![0]!.hooks[0]!.command, told);
    };

    expect((await run(`curl -fsSL '${url}?hook=claude-code' | sh -s -- ${key}`)).out).toContain("Claude Code saves its sessions to Nouride from its next one on.");
    expect(JSON.parse((await app("SessionStart", { source: "startup" })).out)).toMatchObject({ hookSpecificOutput: { additionalContext: expect.stringContaining("This session is saved to Nouride automatically") } });
    await app("UserPromptSubmit", { prompt: "Why is the build red?" });
    await app("Stop", { last_assistant_message: "The runner's clock is behind." });
    await app("SessionEnd", { reason: "other" });
    await eventually(() => kept().length === 1);
    expect(kept()).toMatchObject([{ preview: "Why is the build red?", participants: ["gading"], agents: ["nouva"] }]);

    await route("PATCH", `/tokens/${id}`, { scopes: ["memory"] });
    expect(await app("SessionStart", { source: "startup" })).toEqual({ code: 0, out: "" });
    expect(readdirSync(profile)).toEqual([]);
  }, 20_000);
});
