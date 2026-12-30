/**
 * Removing a provider deletes its saved key, as the question before it says: the key stayed in the store and in every
 * backup. One that another provider or an agent's commands name stays, and one that cannot be deleted is said.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";

let dir: string;
let config: GlobalConfig;
let secrets: SecretStore;
let settings: SettingsService;
let commands: string[];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nouride-provider-key-"));
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, `[daemon]\nname = "nouride"\ndata_dir = "${dir}"\n`);
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.providers = {};
  secrets = await SecretStore.open(dir, {});
  commands = [];
  const packs = () => [{ agentId: "nora", configPath, reload: async () => {}, secrets: commands, onCli: false }];
  settings = new SettingsService({ config, configPath, secrets, providers: new ProviderRegistry(config.providers, secrets), gatewayStatus: () => new Map(), packs } as never);
  await settings.saveProvider({ name: "spare", kind: "openai", baseUrl: "https://spare.example/v1", apiKey: "key-spare-aaaa", actor: "t" });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const remove = () => settings.removeProvider("spare", "t", () => []);

describe("removing a provider", () => {
  test("deletes its saved key and says so", async () => {
    expect(await remove()).toMatchObject({ ok: true, credentialRemoved: true, secret: "spare_api_key" });
    expect(secrets.resolve("spare_api_key")).toBeUndefined();
  });

  test("keeps a key an agent's commands name", async () => {
    commands = ["spare_api_key"];
    expect(await remove()).toMatchObject({ ok: true, credentialRemoved: false, keyStays: "used" });
    expect(secrets.resolve("spare_api_key")).toBe("key-spare-aaaa");
  });

  test("keeps a key another provider names", async () => {
    config.providers.other = { ...config.providers.spare!, baseUrl: "https://other.example/v1" };
    writeFileSync(join(dir, "config.toml"), `[daemon]\nname = "nouride"\ndata_dir = "${dir}"\n[providers.spare]\nkind = "openai"\nbase_url = "https://spare.example/v1"\napi_key = "spare_api_key"\n[providers.other]\nkind = "openai"\nbase_url = "https://other.example/v1"\napi_key = "spare_api_key"\n`);
    expect(await remove()).toMatchObject({ ok: true, keyStays: "used" });
    expect(secrets.resolve("spare_api_key")).toBe("key-spare-aaaa");
  });

  test("is done when the key cannot be deleted, and says the key is left", async () => {
    const broken = spyOn(secrets, "delete").mockRejectedValue(new Error("the store is read-only"));
    expect(await remove()).toMatchObject({ ok: true, keyStays: "failed" });
    expect(config.providers.spare).toBeUndefined();
    broken.mockRestore();
  });
});
