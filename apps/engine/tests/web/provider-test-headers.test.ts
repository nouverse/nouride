/**
 * A provider form's Test Connection asks the way a request through the profile does: with the form's extra headers.
 *
 * `POST /providers/probe` (the Models page's form) and `POST /setup/probe` (the setup wizard's) sent the address and
 * the key alone. A gateway that wants a header of its own beside the key refused the test, while the profile saved
 * from the same form answered every turn. The gateway here is a real HTTP server that refuses exactly that, and a
 * second server stands for another address, to see what of a saved profile is sent there: nothing.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase, removePath, serveHttp, type HttpServer, type SqliteDb } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import type { AgentRegistry } from "@nouride/persona";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { SetupService } from "@/modules/setup/service.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { cheapPasswords } from "../helpers.ts";

const TOKEN = "control-token-for-tests-0000000000";
const KEY = "sk-not-a-real-key";
const HEADER = "x-gateway-team";
const TEAM = "team-a";
const MODELS = { ok: true, models: ["model-a", "model-b"] };

/** Answers its listing only to a request that carries the key and its own header; keeps what each request carried. */
let gateway: HttpServer;
/** Another address: answers anybody, and keeps what it was sent. */
let other: HttpServer;
let baseUrl = "";
let otherUrl = "";
let heard: Headers[] = [];
let otherHeard: Headers[] = [];

beforeAll(() => {
  gateway = serveHttp({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req) => {
      heard.push(req.headers);
      const allowed = new URL(req.url).pathname === "/v1/models" && req.headers.get("authorization") === `Bearer ${KEY}` && req.headers.get(HEADER) === TEAM;
      return allowed ? Response.json({ data: [{ id: "model-b" }, { id: "model-a" }] }) : new Response("{}", { status: 401 });
    },
  });
  other = serveHttp({ port: 0, hostname: "127.0.0.1", fetch: (req) => (otherHeard.push(req.headers), Response.json({ data: [{ id: "elsewhere" }] })) });
  baseUrl = `http://127.0.0.1:${gateway.port}/v1`;
  otherUrl = `http://127.0.0.1:${other.port}/v1`;
});

afterAll(async () => {
  await gateway.stop(true);
  await other.stop(true);
});

let dir = "";
let db: SqliteDb;
let app: Hono;

beforeEach(async () => {
  heard = [];
  otherHeard = [];
  dir = mkdtempSync(join(tmpdir(), "provider-test-headers-"));
  db = openDatabase(join(dir, "t.db"));
  await migrate(db);
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  // The saved profile a form edits: its key and its header's value are never sent to the page.
  config.providers = { gateway: { kind: "openai", baseUrl, apiKeySecret: "gateway_api_key", headers: { [HEADER]: TEAM, "x-session-id": "{session}" } } };
  writeFileSync(join(dir, "config.toml"), "");
  const secrets = await SecretStore.open(dir, { GATEWAY_API_KEY: KEY });
  const providers = new ProviderRegistry(config.providers, secrets);
  const setup = new SetupService({ config, configPath: join(dir, "config.toml"), dataDir: dir, agentsDir: join(dir, "agents"), secrets, providers, registry: {} as AgentRegistry, userCount: () => 1 });
  const users = new UserStore({ db, passwords: cheapPasswords });
  await users.create({ username: "oli", password: "operator-password-1", role: "operator", createdBy: "test" });
  app = new Hono();
  mountControlRoutes(app, {
    ctx: { config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 0, providerErrors: new Map() },
    token: TOKEN,
    audit: new AuditLog(db),
    users,
    secrets,
    providers,
    setup,
  } as unknown as ControlDeps);
});

afterEach(() => {
  db.close();
  removePath(dir);
});

async function post(path: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const res = await app.request(`/api/control${path}`, { method: "POST", headers: { "x-nouride-token": TOKEN, "content-type": "application/json" }, body: JSON.stringify(body) }, { clientAddress: "203.0.113.10" });
  return { status: res.status, body: await res.json() };
}

/** The Models page's form, as it sends a test. */
const form = (fields: Record<string, unknown>) => post("/providers/probe", { kind: "openai", baseUrl, apiKey: "", ...fields });

describe("the Models page's form", () => {
  test("a new profile is tested with the headers typed, and the gateway does refuse the same test without them", async () => {
    expect(await form({ apiKey: KEY, headers: { [HEADER]: TEAM } })).toEqual({ status: 200, body: MODELS });
    // What the form's test sent before, and what keeps the line above honest.
    expect(await form({ apiKey: KEY })).toEqual({
      status: 200,
      body: { ok: false, models: [], error: "The endpoint rejected that API key.", why: "unauthorized", plain: "The service turned that key down. Check the key, and try again." },
    });
  });

  test("a saved profile is tested with its own key and its own header's value, where the form left both as saved", async () => {
    expect(await form({ name: "gateway", headers: { [HEADER]: null } })).toEqual({ status: 200, body: MODELS });
    // A value typed over the saved one is the one sent, and a header taken off the form is not sent at all.
    expect(((await form({ name: "gateway", headers: { [HEADER]: "team-b" } })).body as { ok: boolean }).ok).toBe(false);
    expect(heard.at(-1)!.get(HEADER)).toBe("team-b");
    expect(((await form({ name: "gateway", headers: {} })).body as { ok: boolean }).ok).toBe(false);
    expect(heard.at(-1)!.get(HEADER)).toBeNull();
    expect(heard.at(-1)!.get("authorization")).toBe(`Bearer ${KEY}`);
  });

  test("a header that asks for the conversation's id is sent an id, and the request says who asks, as every request does", async () => {
    await form({ apiKey: KEY, headers: { [HEADER]: TEAM, "x-session-id": "{session}" } });
    expect(heard.at(-1)!.get("x-session-id")).toMatch(/^[0-9a-f]{32}$/);
    expect(heard.at(-1)!.get("user-agent")).toMatch(/^nouride\//);
  });

  test("nothing saved is sent to another address: the key and a header's value are typed to test one", async () => {
    expect(await form({ name: "gateway", baseUrl: otherUrl, headers: {} })).toEqual({
      status: 200,
      body: { ok: false, models: [], error: "the saved key is sent only to the address it was saved for", plain: "The saved key is only sent to the address it was saved for. Type the key to test this address." },
    });
    expect(await form({ name: "gateway", baseUrl: otherUrl, apiKey: "typed-key", headers: { [HEADER]: null } })).toEqual({
      status: 200,
      body: {
        ok: false,
        models: [],
        error: "a saved header's value is sent only to the address it was saved for",
        plain: "A saved header's value is only sent to the address it was saved for. Type each header's value to test this address.",
      },
    });
    expect(otherHeard).toEqual([]);
    // Typed, both go: a test of another address carries what the form holds and nothing else.
    expect(await form({ name: "gateway", baseUrl: otherUrl, apiKey: "typed-key", headers: { [HEADER]: "typed-team" } })).toEqual({ status: 200, body: { ok: true, models: ["elsewhere"] } });
    expect(otherHeard.map((headers) => [headers.get("authorization"), headers.get(HEADER)])).toEqual([["Bearer typed-key", "typed-team"]]);
    // The same server at another path is the address it was saved for.
    expect(((await form({ name: "gateway", baseUrl: `${baseUrl}/`, headers: { [HEADER]: null } })).body as { ok: boolean }).ok).toBe(true);
  });

  test("what cannot be asked with is said, and nothing is asked: no key, a header a request sends itself, a line with no value", async () => {
    expect(await form({ headers: { [HEADER]: TEAM } })).toEqual({ status: 200, body: { ok: false, models: [], error: "an API key is required", plain: "Type the API key, and try again." } });
    expect(await form({ apiKey: KEY, headers: { authorization: "Bearer other" } })).toEqual({
      status: 200,
      body: { ok: false, models: [], error: "authorization is a header the request sends itself: the key goes in the API key field", plain: "Check the extra headers, and try again." },
    });
    expect(((await form({ apiKey: KEY, headers: { [HEADER]: null } })).body as { error: string }).error).toBe(`header ${HEADER} needs a value`);
    expect(heard).toEqual([]);
  });

  test("it stays an admin's", async () => {
    const signedIn = await app.request("/api/control/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "oli", password: "operator-password-1" }) }, { clientAddress: "203.0.113.10" });
    const cookie = (signedIn.headers.get("set-cookie") ?? "").split(";")[0]!;
    // Signed in, and no admin: the list answers the account, the test of a saved profile does not.
    expect((await app.request("/api/control/providers", { headers: { cookie } }, { clientAddress: "203.0.113.10" })).status).toBe(200);
    const res = await app.request("/api/control/providers/probe", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "openai", baseUrl, name: "gateway", headers: { [HEADER]: null } }) }, { clientAddress: "203.0.113.10" });
    expect(res.status).toBe(403);
    // The setup wizard's own test asks an address too.
    const wizards = await app.request("/api/control/setup/probe", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "openai", base_url: baseUrl, api_key: KEY }) }, { clientAddress: "203.0.113.10" });
    expect(wizards.status).toBe(403);
    expect(heard).toEqual([]);
  });
});

describe("the setup wizard's form", () => {
  const wizard = (fields: Record<string, unknown>) => post("/setup/probe", { kind: "openai", base_url: baseUrl, api_key: KEY, ...fields });

  test("its test carries the headers typed", async () => {
    expect(await wizard({ headers: { [HEADER]: TEAM } })).toEqual({ status: 200, body: MODELS });
    expect(((await wizard({})).body as { why?: string }).why).toBe("unauthorized");
  });

  test("it names no profile, so nothing saved is read: not the key, not a header's value", async () => {
    expect(await wizard({ api_key: "", name: "gateway", headers: { [HEADER]: TEAM } })).toEqual({ status: 200, body: { ok: false, models: [], error: "an API key is required", plain: "Type the API key, and try again." } });
    expect(((await wizard({ name: "gateway", headers: { [HEADER]: null } })).body as { error: string }).error).toBe(`header ${HEADER} needs a value`);
    expect(heard).toEqual([]);
  });

  test("its model list, asked of the saved profile, sends an id where a header asks for the conversation's", async () => {
    const res = await app.request("/api/control/setup/models", { headers: { "x-nouride-token": TOKEN } }, { clientAddress: "203.0.113.10" });
    expect(await res.json()).toEqual(MODELS);
    expect(heard.at(-1)!.get("x-session-id")).toMatch(/^[0-9a-f]{32}$/);
  });

  test("a save that checks the address first checks it with the headers it saves", async () => {
    const saved = await post("/setup/provider", { kind: "openai", name: "second", base_url: baseUrl, api_key: KEY, headers: { [HEADER]: TEAM } });
    expect(saved).toEqual({ status: 200, body: { ok: true, models: ["model-a", "model-b"], secret: "second_api_key" } });
    expect(readFileSync(join(dir, "config.toml"), "utf8")).toContain(`${HEADER} = "${TEAM}"`);
  });
});
