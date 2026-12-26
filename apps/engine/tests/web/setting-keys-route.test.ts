/**
 * `/config/settings`: one setting by its key, or a table's, read by anyone signed in, as the whole file is on the
 * Config page, and changed by an admin. A key that is none says where to look, nobody without a sign-in reads one, and
 * an agent's change is made on the approval it brings or not at all.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase } from "@nouride/runtime";
import type { SettingChangedAnswer, SettingsReadAnswer } from "@nouride/wire";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { INSTALL, NIX, settingsBench, type SettingsBench } from "../config/settings-bench.ts";
import { cheapPasswords } from "../helpers.ts";

const TOKEN = "control-token-for-tests-0000000000";
let bench: SettingsBench;
let app: Hono;
/** The approvals there are, as the store would answer for them. */
let approvals: Record<string, unknown>;

beforeEach(async () => {
  bench = await settingsBench();
  const db = openDatabase(join(bench.dir, "t.db"));
  await migrate(db);
  const users = new UserStore({ db, passwords: cheapPasswords });
  await users.create({ username: "oli", password: "operator-password-1", role: "operator", createdBy: "test" });
  approvals = {};
  app = new Hono();
  mountControlRoutes(app, {
    ctx: { config: bench.config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 2, providerErrors: new Map() },
    token: TOKEN,
    audit: new AuditLog(db),
    users,
    registry: bench.registry,
    settingKeys: bench.keys,
    approvals: { get: (id: string) => approvals[id] ?? null },
  } as unknown as ControlDeps);
});

const get = (query: string, token: string | null = TOKEN) =>
  app.request(`/api/control/config/settings${query}`, { headers: token ? { "x-nouride-token": token } : {} }, { clientAddress: "203.0.113.10" });

describe("a setting over the control API", () => {
  test("one by its key, a table's, and an agent's own", async () => {
    const one = (await (await get("?key=missions.max_running")).json()) as SettingsReadAnswer;
    expect(one.settings).toHaveLength(1);
    expect(one.settings[0]).toMatchObject({ key: "missions.max_running", value: 3, set: true, takes: "a whole number from 1 up", live: true });
    const table = (await (await get("?key=missions")).json()) as SettingsReadAnswer;
    expect(table.settings).toHaveLength(5);
    const own = (await (await get("?key=missions.per_agent&agent=nix")).json()) as SettingsReadAnswer;
    expect(own.settings[0]).toMatchObject({ agent: "nix", value: 2 });
  });

  test("a key or an agent that is not there is 404, with where to look as the note a command prints", async () => {
    const missing = await get("?key=missions.per_agents");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: 'no such key: "missions.per_agents"', note: expect.stringContaining("missions.per_agent"), plain: "Nouride has no setting of that name." });
    expect((await get("?key=missions.per_agent&agent=nobody")).status).toBe(404);
    expect((await get("")).status).toBe(404);
  });

  test("not without a sign-in", async () => {
    expect((await get("?key=missions.max_running", null)).status).toBe(401);
  });
});

const post = (body: unknown, headers: Record<string, string> = { "x-nouride-token": TOKEN }) =>
  app.request("/api/control/config/settings", { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }, { clientAddress: "203.0.113.10" });
const FOUR = { action: "set", key: "missions.per_agent", value: "4", agent: "nix" };
const refusal = async (answer: Response) => ({ status: answer.status, ...((await answer.json()) as { error: string; plain?: string }) });

describe("a setting changed over the control API", () => {
  test("by an admin: what it is now and what it was, and put back the same way", async () => {
    const made = (await (await post(FOUR)).json()) as SettingChangedAnswer;
    expect(made).toMatchObject({ was: 2, setting: { key: "missions.per_agent", agent: "nix", value: 4 }, caution: "This machine runs at most 3 missions at once across every agent. More run once missions.max_running is raised." });
    const back = (await (await post({ action: "reset", key: "missions.per_agent", agent: "nix" })).json()) as SettingChangedAnswer;
    expect(back).toMatchObject({ was: 4, setting: { set: false, follows: "missions.per_agent" } });
    expect(back).not.toHaveProperty("caution");
    expect(bench.audited().map((row) => row.actor)).toEqual(["cli", "cli"]);
  });

  test("an operator's account reads it and does not change it, and nobody signed out does either", async () => {
    const login = await app.request("/api/control/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "oli", password: "operator-password-1" }) }, { clientAddress: "203.0.113.10" });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
    expect((await app.request("/api/control/config/settings?key=missions.per_agent&agent=nix", { headers: { cookie } }, { clientAddress: "203.0.113.10" })).status).toBe(200);
    expect((await post(FOUR, { cookie })).status).toBe(403);
    expect((await post(FOUR, {})).status).toBe(401);
    expect(bench.pack()).toBe(NIX);
  });

  test("an agent's: made on the approval it brings, and 403 in everyday words without one", async () => {
    const asked = bench.keys.verdict("nouva", { action: "set", key: "missions.per_agent", value: "4", agent: "nix" });
    if (asked.action !== "ask") throw new Error("not asked");
    approvals.apr_1 = { id: "apr_1", agentId: "nouva", status: "approved", tool: "nouride", reason: asked.reason, hardlineClass: asked.hardlineClass, resolvedBy: "5550001111", gateway: "telegram:nouva", chatId: "42" };
    for (const approval of [undefined, "apr_2"]) {
      const refused = await refusal(await post({ ...FOUR, asker: "nouva", ...(approval ? { approval } : {}) }));
      expect({ approval, ...refused }).toMatchObject({ status: 403, error: expect.stringContaining("nobody has said yes to this one"), plain: "A person has to say yes to an agent's change first, so nothing was saved." });
    }
    expect(bench.pack()).toBe(NIX);
    expect((await post({ ...FOUR, asker: "nouva", approval: "apr_1" })).status).toBe(200);
    expect(bench.audited()[0]).toMatchObject({ actor: "5550001111", details: { asked_by: "nouva", approval: "apr_1" } });
  });

  test("a value it does not take is 400 with the key and its ends, and a body that is no change is 400 too", async () => {
    expect(await refusal(await post({ ...FOUR, value: "0" }))).toMatchObject({ status: 400, error: expect.stringMatching(/missions\.per_agent.*a whole number from 1 up/), plain: "Nouride does not take that change, so nothing was saved." });
    for (const body of ["not json", "[]", {}, { ...FOUR, action: "get" }, { ...FOUR, key: "" }, { ...FOUR, value: 4 }, { action: "set", key: "missions.per_agent", agent: "nix" }, { ...FOUR, action: "reset" }, { ...FOUR, agent: "" }, { ...FOUR, asker: "" }, { ...FOUR, asker: 1 }, { ...FOUR, approval: "apr_1" }]) {
      const refused = await refusal(await post(body));
      expect({ body, status: refused.status, said: refused.error.startsWith("send { action, key, value?, agent? }") }).toEqual({ body, status: 400, said: true });
    }
    expect([bench.pack(), bench.file(), bench.audited()]).toEqual([NIX, INSTALL, []]);
  });
});
