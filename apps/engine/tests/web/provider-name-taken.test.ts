/**
 * "Add Provider" with a name a provider has already: refused, and that one keeps its address and its key. The save wrote
 * over it, so every agent on it called the new address and the old key was gone. A save that does not say it is adding
 * still changes the one that is there, as setup and a script do.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { registerProviderRoutes } from "@/modules/web/control/routes/providers.ts";

let dir: string;
let config: GlobalConfig;
let secrets: SecretStore;
let control: Hono<{ Variables: { principal: unknown } }>;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nouride-provider-taken-"));
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, `[daemon]\nname = "nouride"\ndata_dir = "${dir}"\n`);
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.providers = {};
  secrets = await SecretStore.open(dir, {});
  const settings = new SettingsService({ config, configPath, secrets, providers: new ProviderRegistry(config.providers, secrets), gatewayStatus: () => new Map() });
  control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "usr_admin", username: "admin" } });
    await next();
  });
  registerProviderRoutes(control as never, { settings } as never);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const post = async (body: Record<string, unknown>) => {
  const res = await control.request("/providers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "main", kind: "openai", ...body }) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const FIRST = { baseUrl: "https://first.example/v1", apiKey: "key-first-aaaa" };
const SECOND = { baseUrl: "https://other.example/v1", apiKey: "key-second-bbbb" };

describe("adding a provider under a name that is taken", () => {
  test("the one that has it keeps its address and its key", async () => {
    expect((await post({ ...FIRST, adding: true })).status).toBe(200);
    for (const body of [SECOND, { baseUrl: SECOND.baseUrl }]) {
      const refused = await post({ ...body, adding: true });
      expect(refused.status).toBe(400);
      expect(refused.body.plain).toBe("There is a provider with this name already. Give this one another name, or change that one with its Edit button.");
    }
    expect(config.providers.main?.baseUrl).toBe(FIRST.baseUrl);
    expect(secrets.resolve("main_api_key")).toBe(FIRST.apiKey);
  });

  test("a save that is not adding changes it", async () => {
    await post(FIRST);
    expect((await post(SECOND)).status).toBe(200);
    expect(config.providers.main?.baseUrl).toBe(SECOND.baseUrl);
  });
});
