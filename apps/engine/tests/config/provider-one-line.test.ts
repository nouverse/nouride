/** A provider that an operator wrote as one line, `go = { … }`, saved from the dashboard's form. */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";

const BASE = "https://models.example.com/v1";

let dir: string;
let configPath: string;
let config: GlobalConfig;
let settings: SettingsService;

/** The file as the daemon would read it at its next start. */
const written = () => readConfigText(readFileSync(configPath, "utf8"), configPath);

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nouride-provider-one-line-"));
  configPath = join(dir, "config.toml");
  writeFileSync(configPath, `[providers]\ngo = { kind = "openai", base_url = "${BASE}", api_key = "go_api_key", headers = { x-team = "ops" } }\n`);
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.providers = { ...written().providers };
  const secrets = await SecretStore.open(dir, {});
  settings = new SettingsService({
    config,
    configPath,
    secrets,
    providers: new ProviderRegistry(config.providers, secrets),
    gatewayStatus: () => new Map(),
    retireGateway: async () => ({ stopped: true, loggedOut: true }),
  });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("its headers are gone from the file once the form is saved with none", async () => {
  expect(written().providers.go?.headers).toEqual({ "x-team": "ops" });
  expect(await settings.saveProvider({ name: "go", kind: "openai", baseUrl: BASE, apiKey: "sk-live", actor: "test", headers: {} })).toMatchObject({ ok: true });
  expect(readFileSync(configPath, "utf8")).not.toContain("x-team");
  expect(written().providers.go).toMatchObject({ baseUrl: BASE, apiKeySecret: "go_api_key" });
  expect(written().providers.go?.headers).toBeUndefined();
});

test("and one header of two is, the other as it was", async () => {
  writeFileSync(configPath, readFileSync(configPath, "utf8").replace('x-team = "ops"', 'x-team = "ops", x-old = "1"'));
  config.providers.go = { ...written().providers.go! };
  expect(await settings.saveProvider({ name: "go", kind: "openai", baseUrl: BASE, apiKey: "sk-live", actor: "test", headers: { "x-team": null } })).toMatchObject({ ok: true });
  expect(written().providers.go?.headers).toEqual({ "x-team": "ops" });
});
