/** A connection saved again: what the save does not say stays as the file has it. */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";

const TOKEN = "5550001111:AAH-this-is-a-live-looking-bot-token";

let dir: string;
let secrets: SecretStore;
let config: GlobalConfig;
let settings: SettingsService;

beforeEach(async () => {
  dir = join(tmpdir(), `nouride-gateway-save-${Math.floor(performance.now() * 1000)}`);
  mkdirSync(dir, { recursive: true });
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, '[daemon]\nname = "nouride"\n');
  config = structuredClone(DEFAULT_CONFIG);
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

test("a connection is added with a stored secret as its token, under that name", async () => {
  await secrets.set("my-bot", TOKEN);

  expect(await settings.saveGateway({ platform: "telegram", name: "nouva", tokenSecret: "my-bot", actor: "test" })).toMatchObject({ ok: true });

  expect(read()).toContain('token = "my-bot"');
  expect(read()).not.toContain(TOKEN);
});

test("a secret that is not saved, or a token in place of a name, is refused and nothing is written", async () => {
  const missing = await settings.saveGateway({ platform: "telegram", name: "nouva", tokenSecret: "nobody", actor: "test" });
  const value = await settings.saveGateway({ platform: "telegram", name: "nouva", tokenSecret: TOKEN, actor: "test" });
  const whatsapp = await settings.saveGateway({ platform: "whatsapp", name: "shop", tokenSecret: "nobody", actor: "test" });

  expect(missing).toMatchObject({ ok: false, field: "tokenSecret", error: expect.stringContaining('no secret "nobody"') });
  expect(value).toMatchObject({ ok: false, field: "tokenSecret" });
  expect(JSON.stringify(value)).not.toContain(TOKEN);
  expect(whatsapp).toMatchObject({ ok: false, field: "tokenSecret", error: expect.stringContaining("WhatsApp") });
  expect(read()).not.toContain("gateways");
});

test("removing a connection keeps a secret something else names", async () => {
  await secrets.set("my-bot", TOKEN);
  await settings.saveGateway({ platform: "telegram", name: "nouva", tokenSecret: "my-bot", actor: "test" });
  config.providers.mine = { ...config.providers.mine!, apiKeySecret: "my-bot" };

  expect(await settings.removeGateway("telegram:nouva", "test")).toMatchObject({ ok: true });

  expect(secrets.has("my-bot")).toBe(true);
});
