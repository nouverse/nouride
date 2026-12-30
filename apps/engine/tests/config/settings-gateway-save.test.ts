/** A connection saved again: what the save does not say stays as the file has it. */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecretStore } from "@nouride/secrets";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";

const TOKEN = "5550001111:AAH-this-is-a-live-looking-bot-token";

let dir: string;
let secrets: SecretStore;
let settings: SettingsService;

beforeEach(async () => {
  dir = join(tmpdir(), `nouride-gateway-save-${Math.floor(performance.now() * 1000)}`);
  mkdirSync(dir, { recursive: true });
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, '[daemon]\nname = "nouride"\n');
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.gateways = [];
  secrets = await SecretStore.open(dir, {});
  settings = new SettingsService({ config, configPath, secrets, providers: new ProviderRegistry(config.providers, secrets), gatewayStatus: () => new Map() });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const read = () => readFileSync(join(dir, "config.toml"), "utf8");

test("a save that does not say on or off leaves a connection that was turned off, off", async () => {
  await settings.saveGateway({ platform: "telegram", name: "nouva", enabled: false, token: TOKEN, actor: "test" });

  const result = await settings.saveGateway({ platform: "telegram", name: "nouva", agent: "nouva", actor: "test" });

  expect(result).toMatchObject({ ok: true });
  expect(read()).toContain("enabled = false");
  expect(read()).not.toContain("enabled = true");
});
