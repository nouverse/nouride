/**
 * What the daemon's start does to the guest links already made (`boot/control-plane.ts`): the links of a removed agent
 * end, and an agent that only did not load keeps them, since a revoked link never comes back.
 */

import { expect, test } from "bun:test";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { openDatabase, removePath } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import { startControlPlane } from "@/boot/control-plane.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { McpTokenStore } from "@/modules/mcp-server/tokens.store.ts";
import { ArtifactShareStore } from "@/modules/web/control/artifact-share.store.ts";
import { tempDir, writeAgentPack } from "../helpers.ts";

test("a start ends no guest link of an agent whose pack does not load, nor any where the agents' folder cannot be read", async () => {
  const dir = tempDir("guest-links-at-start");
  const agentsDir = join(dir, "agents");
  mkdirSync(agentsDir, { recursive: true });
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, "");
  await writeAgentPack(agentsDir, { id: "nova" });
  writeFileSync(join(agentsDir, "nova", "config.toml"), "[agent\n");
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.dashboard.enabled = false;
  config.cron.enabled = false;
  const db = openDatabase(":memory:");
  await migrate(db);
  const secrets = await SecretStore.open(dir, {});
  const audit = new AuditLog(db);
  const timers: ReturnType<typeof setInterval>[] = [];
  const shares = new ArtifactShareStore({ db, dataDir: dir });
  const start = async () => {
    await startControlPlane({
      ctx: { config, db, gateways: new Map(), startedAt: 1, status: "starting", agentCount: 0, providerErrors: new Map(), backgroundTimers: timers },
      db,
      config,
      configSource: configPath,
      secrets,
      audit,
      state: new DaemonStateStore(db),
      mcpTokens: new McpTokenStore(db, () => null),
      registry: await AgentRegistry.create({ agentsDir, llmDefaults: config.llm.defaults }),
      providers: new ProviderRegistry(config.providers, secrets),
      pipeline: {},
      web: { serve: () => {} },
    } as never);
  };
  try {
    const link = (id: string, agent: string) => {
      db.prepare("INSERT INTO artifact_shares (id, agent_id, path, title, created_at, created_by, expires_at, copy_bytes, file_count) VALUES (?, ?, 'artifacts/a/index.html', 'A', ?, 'gading', ?, 1, 1)").run(id, agent, Date.now(), Date.now() + 60_000);
      mkdirSync(shares.copyDir(id), { recursive: true });
      writeFileSync(join(shares.copyDir(id), "index.html"), "x");
      return id;
    };
    const [broken, gone] = [link("n".repeat(22), "nova"), link("r".repeat(22), "rex")];
    await start();
    expect(shares.live(broken)?.agent).toBe("nova");
    expect(existsSync(join(shares.copyDir(broken), "index.html"))).toBe(true);
    expect(shares.live(gone)).toBeNull();

    // A folder of agents that cannot be read holds none: that is not every agent removed.
    renameSync(agentsDir, `${agentsDir}-away`);
    await start();
    expect(shares.live(broken)?.agent).toBe("nova");
  } finally {
    for (const timer of timers) clearInterval(timer);
    audit.stop();
    db.close();
    removePath(dir);
  }
});
