/**
 * What the daemon's start does for the apps connected before it (`boot/control-plane.ts`): each is held to the dashboard
 * account its person has then. One that has not called since the account was first written down has none on its row, and
 * would otherwise go on by its person's chat once that account is taken off them, where they may do more.
 */

import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openDatabase, removePath } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import { startControlPlane } from "@/boot/control-plane.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { accountOf, appPerson } from "@/modules/mcp-server/app-person.ts";
import { McpTokenStore } from "@/modules/mcp-server/tokens.store.ts";
import { tempDir } from "../helpers.ts";

test("an app that has not called since goes by its person's account from the start on, and stops with it", async () => {
  const dir = tempDir("app-accounts-settled");
  mkdirSync(dir, { recursive: true });
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, "");
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.dashboard.enabled = false;
  config.cron.enabled = false;
  config.people = [{ key: "mira", name: "Mira", ids: ["web:usr_mira", "telegram:814"] }];
  const db = openDatabase(":memory:");
  await migrate(db);
  const secrets = await SecretStore.open(dir, {});
  const audit = new AuditLog(db);
  const mcpTokens = new McpTokenStore(db, (person) => accountOf(config.people, person, () => true));
  try {
    const { token } = mcpTokens.create({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "zed", now: 1, lastsDays: null });
    db.prepare("UPDATE mcp_tokens SET account = NULL").run();
    await startControlPlane({
      ctx: { config, db, gateways: new Map(), startedAt: 1, status: "starting", agentCount: 1, providerErrors: new Map(), backgroundTimers: [] },
      db,
      config,
      configSource: configPath,
      secrets,
      audit,
      state: new DaemonStateStore(db),
      mcpTokens,
      registry: { get: () => undefined, all: () => [] },
      providers: new ProviderRegistry(config.providers, secrets),
      pipeline: {},
      web: { serve: () => {} },
    } as never);
    expect(db.prepare("SELECT account FROM mcp_tokens").all()).toEqual([{ account: "web:usr_mira" }]);
    config.people[0]!.ids = ["telegram:814"];
    expect(appPerson(config.people, mcpTokens.working(token.id, 2)!)).toBeNull();
  } finally {
    audit.stop();
    db.close();
    removePath(dir);
  }
});
