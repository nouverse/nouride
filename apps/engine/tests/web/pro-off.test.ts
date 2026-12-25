/**
 * Pro off on a machine whose license was moved to another one or refunded (`modules/users/pro-off.ts`): the dashboard
 * takes one admin account and no other, by every way in, with no restart. Nothing of the others is taken away, and all
 * of it is good again at the first request after a license is here.
 *
 * Through the real control routes and stores. A sign-in through a provider is in `oidc-login.test.ts`, which has one.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import type { Principal, ProOff } from "@nouride/wire";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { AuditLog } from "@/commons/audit.store.ts";
import type { DaemonContext } from "@/commons/context.ts";
import { openAndMigrate } from "@/db/index.ts";
import { proHere } from "@/boot/license.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import type { EmbeddedGateway } from "@/modules/gateways/nougate-inproc.ts";
import { callerLater } from "@/modules/users/auth.ts";
import { DeviceTokenStore } from "@/modules/users/devices.store.ts";
import { resolveMultiUserSupport } from "@/modules/users/multi-user.ts";
import { whoStays } from "@/modules/users/pro-off.ts";
import { UserStore, type UserRecord } from "@/modules/users/users.store.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { readerNow } from "@/modules/web/control/whose.ts";
import { mountLlmGateway } from "@/modules/web/llm-gateway.ts";
import { cheapPasswords, tempDir } from "../helpers.ts";

const TOKEN = "control-token-for-tests-0000000000";
const PASSWORD = "correct horse battery";
const WORDS = "Pro is off on this Nouride, so only its admin can sign in. Ask them about it.";

let dir = "";
let db: SqliteDb;
let ctx: DaemonContext;
let users: UserStore;
let audit: AuditLog;
let app: Hono;
/** What the plugin says of Pro here. */
let off: ProOff | null;
/** Who the gateway was asked as. */
let throughTheGateway: string[];

beforeEach(async () => {
  dir = tempDir("pro-off");
  db = await openAndMigrate(join(dir, "t.db"));
  off = null;
  throughTheGateway = [];
  ctx = {
    config: structuredClone(DEFAULT_CONFIG),
    db,
    gateways: new Map(),
    startedAt: Date.now(),
    status: "ready",
    agentCount: 1,
    providerErrors: new Map(),
    appliance: { proOff: () => off },
  } as unknown as DaemonContext;
  users = new UserStore({ passwords: cheapPasswords, db, pro: proHere(ctx) });
  audit = new AuditLog(db);
  app = new Hono();
  mountControlRoutes(app, { ctx, token: TOKEN, audit, users, devices: new DeviceTokenStore(db), files: {} } as unknown as ControlDeps);
  const gateway = { url: "http://127.0.0.1:18256", port: 18256, reachableFromNetwork: false, serveAs: async (_request: Request, as: { username: string }) => (throughTheGateway.push(as.username), Response.json({ ok: true })) } as unknown as EmbeddedGateway;
  mountLlmGateway(app, { gateway: () => gateway, users });
});
afterEach(() => {
  db.close();
  removePath(dir);
});

type Ask = { method?: string; body?: unknown; cookie?: string; token?: boolean };
async function ask(path: string, { method, body, cookie, token }: Ask = {}): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json", ...(token ? { "x-nouride-token": TOKEN } : {}), ...(cookie ? { cookie } : {}) };
  return app.request(path, { method: method ?? (body === undefined ? "GET" : "POST"), headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, { clientAddress: "203.0.113.10" });
}
const call = (path: string, more?: Ask) => ask(`/api/control${path}`, more);
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;
const signIn = (username: string, password = PASSWORD) => call("/auth/login", { body: { username, password } });
const me = (cookie: string) => call("/auth/me", { cookie });

/** A household on Pro, each of them signed in: the admin who set it up, a second one, and an operator. */
async function household() {
  const made: Record<string, UserRecord & { cookie: string }> = {};
  for (const [username, role] of [["gading", "admin"], ["rina", "admin"], ["sam", "operator"]] as const) {
    const user = await users.create({ username, password: PASSWORD, role, createdBy: "test" });
    made[username] = { ...user, cookie: cookieOf(await signIn(username)) };
  }
  return made as Record<"gading" | "rina" | "sam", UserRecord & { cookie: string }>;
}

describe("a session that is open", () => {
  test("goes on for the one admin, whose pages are told why, and stops for everybody else at their next request", async () => {
    const { gading, rina, sam } = await household();
    for (const one of [gading, rina, sam]) {
      const answer = await me(one.cookie);
      expect(answer.status).toBe(200);
      expect((await answer.json()) as Principal).not.toHaveProperty("proOff");
    }
    for (const why of ["moved", "refunded"] as const) {
      off = why;
      expect((await (await me(gading.cookie)).json()) as Principal).toMatchObject({ user: { username: "gading" }, proOff: why });
      expect((await call("/users", { cookie: gading.cookie })).status).toBe(200);
      for (const one of [rina, sam]) {
        for (const path of ["/auth/me", "/users", "/agents"]) {
          const answer = await call(path, { cookie: one.cookie });
          expect(answer.status).toBe(401);
          expect(await answer.json()).toEqual({ error: "Pro is off on this Nouride, so its dashboard takes one admin account", plain: WORDS });
        }
      }
    }
    // Nobody's session, and a session of nobody's, are told nothing of it.
    for (const cookie of [undefined, "nouride_session=nobody"]) expect(await (await call("/auth/me", cookie ? { cookie } : {})).json()).toEqual({ error: "unauthorized" });
  });

  test("is good again with the license, with no sign-in between: neither an account nor a session was taken away", async () => {
    const { gading, rina, sam } = await household();
    const rows = () => db.prepare<{ user_id: string }>("SELECT user_id FROM user_sessions ORDER BY rowid").all();
    const before = rows();
    off = "moved";
    for (const one of [gading, rina, sam]) await me(one.cookie);
    expect(rows()).toEqual(before);
    expect(users.count()).toBe(3);
    off = null;
    for (const one of [gading, rina, sam]) expect(await (await me(one.cookie)).json()).toMatchObject({ user: { username: one.username, role: one.role } });
  });

  test("the control token of the machine itself is nobody's account, and works on", async () => {
    await household();
    off = "moved";
    expect((await call("/users", { token: true })).status).toBe(200);
  });
});

describe("a password", () => {
  test("lets the one admin in, and says why to the others, once it is right", async () => {
    await household();
    off = "moved";
    expect(await (await me(cookieOf(await signIn("gading")))).json()).toMatchObject({ user: { username: "gading" } });
    const before = db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM user_sessions").get()!.n;
    for (const username of ["rina", "sam"]) {
      const refused = await signIn(username);
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ plain: WORDS });
      expect(refused.headers.get("set-cookie")).toBeNull();
    }
    expect(db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM user_sessions").get()!.n).toBe(before);
    expect(audit.ofActions(["login_refused"]).map(({ actor, details }) => ({ actor, details }))).toEqual(expect.arrayContaining([
      { actor: "rina", details: { username: "rina", why: "pro_off" } },
      { actor: "sam", details: { username: "sam", why: "pro_off" } },
    ]));
  });

  test("that is wrong is told what a wrong one always is, for an account that is there and one that is not", async () => {
    await household();
    const usual = await (await signIn("sam", "wrong password")).json();
    off = "moved";
    for (const username of ["sam", "nobody"]) {
      const refused = await signIn(username, "wrong password");
      expect(refused.status).toBe(401);
      expect(await refused.json()).toEqual(usual);
    }
  });

  test("that is right costs nothing of the allowance: asked again and again, the words are the same", async () => {
    await household();
    off = "moved";
    for (let i = 0; i < 40; i++) expect((await signIn("sam")).status).toBe(403);
    expect((await signIn("gading")).status).toBe(200);
  });
});

describe("a device's token", () => {
  const mint = async () => ((await (await call("/auth/devices", { token: true, body: { name: "Home" } })).json()) as { value: string; device: { username: string } });
  const trade = (token: string) => call("/auth/device", { body: { token } });

  test("signs the one admin in, and nobody else", async () => {
    const { gading, rina } = await household();
    const hers = new DeviceTokenStore(db).create({ userId: rina.id, label: "Home", now: 1 });
    const his = await mint();
    expect(his.device.username).toBe("gading");
    off = "moved";
    const refused = await trade(hers.value);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ plain: WORDS });
    expect(refused.headers.get("set-cookie")).toBeNull();
    expect(await (await me(cookieOf(await trade(his.value)))).json()).toMatchObject({ user: { id: gading.id }, device: true });
    off = null;
    expect((await trade(hers.value)).status).toBe(200);
  });

  test("made meanwhile is for the admin who comes in, whoever was made first", async () => {
    // Passwords are off and the provider is what signs people in: the first admin has no e-mail for a name.
    await household();
    await users.create({ username: "ana@example.test", role: "admin", createdBy: "test" });
    ctx.config.dashboard.passwordLogin = false;
    users = new UserStore({ db, pro: { off: () => off, signIn: () => ({ password: false, provider: true }) } });
    app = new Hono();
    mountControlRoutes(app, { ctx, token: TOKEN, audit, users, devices: new DeviceTokenStore(db), files: {} } as unknown as ControlDeps);
    expect((await mint()).device.username).toBe("gading");
    off = "moved";
    const made = await mint();
    expect(made.device.username).toBe("ana@example.test");
    expect((await trade(made.value)).status).toBe(200);
  });
});

test("the gateway's page, which is every upstream account, opens for the one admin", async () => {
  const { gading, rina } = await household();
  const page = (cookie: string) => ask("/llm-gateway/api/providers", { cookie });
  expect((await page(rina.cookie)).status).toBe(200);
  off = "moved";
  expect((await page(rina.cookie)).status).toBe(401);
  expect((await page(gading.cookie)).status).toBe(200);
  expect(throughTheGateway).toEqual(["rina", "gading"]);
});

test("what is left open ends too: an event stream at its next beat, an artifact's folder at its next file", async () => {
  const { gading, rina } = await household();
  const deps = { users, ctx };
  const as = (user: UserRecord) => ({ kind: "user", role: user.role, actor: user.username, user }) as const;
  const folder = callerLater(as(rina), rina.cookie, users);
  expect(readerNow(deps, as(rina))).not.toBeNull();
  expect(folder.now()).toMatchObject({ user: { id: rina.id } });
  off = "moved";
  expect(readerNow(deps, as(rina))).toBeNull();
  expect(folder.now()).toBeNull();
  expect(readerNow(deps, as(gading))).not.toBeNull();
  expect(callerLater(as(gading), gading.cookie, users).now()).not.toBeNull();
});

describe("the accounts", () => {
  // A build with Pro's rules for accounts, which here take whatever is asked: what refuses is that Pro is off.
  beforeAll(async () => {
    const taken = ({ requestedRole: role }: { requestedRole: unknown }) => ({ ok: true, role });
    mock.module("nouride-multi-user", () => ({ verifyMultiUserEdition: () => "active", admitAccountCreation: taken, admitRoleChange: taken }));
    expect(await resolveMultiUserSupport()).toBe(true);
  });
  // Every other file of this run is a build without them, as a checkout is.
  afterAll(async () => {
    mock.module("nouride-multi-user", () => ({}));
    expect(await resolveMultiUserSupport()).toBe(false);
  });

  test("stay listed, with why no more are added, and none is added and no role changed until there is a license", async () => {
    const { gading, sam } = await household();
    off = "refunded";
    expect(await (await call("/users", { cookie: gading.cookie })).json()).toMatchObject({ users: [{ username: "gading" }, { username: "rina" }, { username: "sam" }], multiUser: false, proOff: "refunded" });
    const add = () => call("/users", { cookie: gading.cookie, body: { username: "tamu", password: PASSWORD, role: "viewer" } });
    const added = await add();
    expect(added.status).toBe(403);
    expect(await added.json()).toMatchObject({ plain: "Pro is off on this Nouride, so no account can be added until it has a license." });
    const promote = () => call(`/users/${sam.id}/role`, { cookie: gading.cookie, body: { role: "admin" } });
    const moved = await promote();
    expect(moved.status).toBe(403);
    expect(await moved.json()).toMatchObject({ plain: "Pro is off on this Nouride, so no role can be changed until it has a license." });
    expect(users.count()).toBe(3);
    expect(users.byId(sam.id)?.role).toBe("operator");

    off = null;
    const listed = (await (await call("/users", { cookie: gading.cookie })).json()) as object;
    expect(listed).toMatchObject({ multiUser: true });
    expect(listed).not.toHaveProperty("proOff");
    expect((await add()).status).toBe(200);
    expect((await promote()).status).toBe(200);
    expect(users.count()).toBe(4);
  });

  test("the admin who stays may go, and the next one made is who comes in then", async () => {
    const { gading, rina, sam } = await household();
    off = "moved";
    expect((await call(`/users/${gading.id}`, { token: true, method: "DELETE" })).status).toBe(200);
    expect((await me(rina.cookie)).status).toBe(200);
    expect((await me(sam.cookie)).status).toBe(401);
  });
});

describe("who stays", () => {
  const admin = (username: string, hasPassword = true) => ({ username, hasPassword });
  const both = { password: true, provider: true };

  test("is the admin made first, of those who can sign in as this install is set", () => {
    const [first, second] = [admin("gading"), admin("rina")];
    expect(whoStays([first, second], both)).toBe(first);
    // Made through Nouverse, with no password: in by the provider, and shut out where there is only a password.
    const nouverse = admin("ana@example.test", false);
    expect(whoStays([nouverse, second], both)).toBe(nouverse);
    expect(whoStays([nouverse, second], { password: true, provider: false })).toBe(second);
    // Passwords turned off: a name that is no e-mail is one no provider knows.
    expect(whoStays([first, nouverse], { password: false, provider: true })).toBe(nouverse);
    expect(whoStays([admin("ana@example.test"), nouverse], { password: false, provider: true })).toMatchObject({ hasPassword: true });
  });

  test("is still the first where none can: somebody is, whatever has to be mended to sign in", () => {
    const [first, second] = [admin("gading"), admin("rina")];
    expect(whoStays([first, second], { password: false, provider: true })).toBe(first);
    expect(whoStays([], both)).toBeNull();
  });
});

test("a store that was told nothing of Pro lets every account in: a build without it, a command's own", async () => {
  const { sam } = await household();
  off = "moved";
  const plain = new UserStore({ db });
  expect(plain.comesIn(sam)).toBe(true);
  expect(plain.proOff()).toBeNull();
});
