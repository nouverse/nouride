/**
 * `GET /config/settings`: one setting by its key, or a table's, for anyone signed in, as the whole file is on the
 * Config page. A key that is none says where to look, and nobody without a sign-in reads one.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase } from "@nouride/runtime";
import type { SettingsReadAnswer } from "@nouride/wire";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { settingsBench, type SettingsBench } from "../config/settings-bench.ts";

const TOKEN = "control-token-for-tests-0000000000";
let bench: SettingsBench;
let app: Hono;

beforeEach(async () => {
  bench = await settingsBench();
  const db = openDatabase(join(bench.dir, "t.db"));
  await migrate(db);
  app = new Hono();
  mountControlRoutes(app, {
    ctx: { config: bench.config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 2, providerErrors: new Map() },
    token: TOKEN,
    audit: new AuditLog(db),
    registry: bench.registry,
    settingKeys: bench.keys,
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
