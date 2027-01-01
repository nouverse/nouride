/**
 * The bots' profiles as boot hands them out (`boot/control-plane.ts`): one service behind the routes, the connections'
 * cards and a connection's removal, over the daemon's own state. Each part alone is held by its own test; what only boot
 * can get wrong is one of the three left without it.
 */

import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase, removePath } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import type { Gateway } from "@nouride/shared";
import { startControlPlane } from "@/boot/control-plane.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { McpTokenStore } from "@/modules/mcp-server/tokens.store.ts";
import { ensureControlToken } from "@/modules/web/control/index.ts";
import { FakeGateway, tempDir } from "../helpers.ts";

test("a bot updated from its card says so there, and what was set goes when its connection is removed", async () => {
  const dir = tempDir("bot-profiles-wired");
  mkdirSync(dir, { recursive: true });
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, `[gateways.telegram.nix]\nagent = "nix"\n`);
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.dashboard.enabled = false;
  config.cron.enabled = false;
  config.gateways = [{ id: "telegram:nix", platform: "telegram", name: "nix", agent: "nix", enabled: true, tokenSecret: "telegram-nix" }];
  const db = openDatabase(":memory:");
  await migrate(db);
  const secrets = await SecretStore.open(dir, {});
  const audit = new AuditLog(db);
  const bot = Object.assign(new FakeGateway("telegram:nix"), {
    selfId: "111",
    readProfile: async () => ({ name: "Nix", bio: "", limits: { name: { min: 1, max: 64, without: [], not: [] }, bio: { max: 120 }, nameWithPicture: false } }),
    writeProfile: async () => ({ fields: { name: { state: "taken" as const } } }),
  });
  const gateways = new Map<string, Gateway>([[bot.id, bot]]);
  const state = new DaemonStateStore(db);
  const app = new Hono();
  const ctx = { config, db, gateways, startedAt: Date.now(), status: "starting", agentCount: 1, providerErrors: new Map(), backgroundTimers: [] };
  try {
    await startControlPlane({
      ctx,
      db,
      config,
      configSource: configPath,
      secrets,
      audit,
      state,
      mcpTokens: new McpTokenStore(db, () => null),
      registry: { get: () => undefined, all: () => [] },
      providers: new ProviderRegistry(config.providers, secrets),
      pipeline: {},
      web: { serve: (_ctx: unknown, mounts: { mountControl?: (app: Hono) => void }) => mounts.mountControl?.(app) },
    } as never);
    const token = await ensureControlToken(dir);
    const asked = async (method: string, path: string, body?: unknown) => {
      const res = await app.request(`/api/control${path}`, { method, headers: { "x-nouride-token": token, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }, { clientAddress: "127.0.0.1" });
      return { status: res.status, body: await res.json() };
    };
    expect(await asked("POST", "/gateways/telegram%3Anix/profile", { name: "Nix" })).toMatchObject({ status: 200, body: { fields: { name: { state: "taken" } } } });
    expect(await asked("GET", "/gateways")).toMatchObject({ body: { gateways: [{ id: "telegram:nix", profile: { updatedAt: expect.any(Number) } }] } });
    expect(JSON.parse(state.get("bot-profiles")!)).toMatchObject({ "telegram:nix": { bot: "111", at: expect.any(Number), name: "Nix" } });
    expect(await asked("DELETE", "/gateways/telegram%3Anix")).toMatchObject({ status: 200 });
    expect([bot.status, gateways.size, JSON.parse(state.get("bot-profiles")!)]).toEqual(["disconnected", 0, {}]);
  } finally {
    audit.stop();
    db.close();
    removePath(dir);
  }
});
