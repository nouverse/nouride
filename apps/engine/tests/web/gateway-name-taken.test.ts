/**
 * "Add Connection" with a name a connection has already: refused, and that connection keeps its agent and its key.
 * The save wrote over whatever had the name, so another agent's bot stopped answering and its saved key was replaced.
 * A save that does not say it is adding still changes the one that is there, as a script does.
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
import { registerGatewayRoutes } from "@/modules/web/control/routes/gateways.ts";

let dir: string;
let config: GlobalConfig;
let secrets: SecretStore;
let control: Hono<{ Variables: { principal: unknown } }>;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nouride-name-taken-"));
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, `[daemon]\nname = "nouride"\ndata_dir = "${dir}"\n`);
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.gateways = [];
  secrets = await SecretStore.open(dir, {});
  const settings = new SettingsService({ config, configPath, secrets, providers: new ProviderRegistry(config.providers, secrets), gatewayStatus: () => new Map() });
  control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "usr_admin", username: "admin" } });
    await next();
  });
  registerGatewayRoutes(control as never, { ctx: { config, gateways: new Map() }, settings } as never);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const post = async (body: Record<string, unknown>) => {
  const res = await control.request("/gateways", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ platform: "telegram", name: "main", enabled: true, ...body }) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const owner = () => config.gateways.map((gateway) => `${gateway.id} ${gateway.agent}`);
const FIRST = "5550001111:AAH-first-bot";
const SECOND = "5550003333:AAH-second-bot";

describe("adding a connection under a name that is taken", () => {
  test("another agent's connection keeps its agent and its key, and the refusal says whose it is", async () => {
    expect((await post({ agent: "ren", token: FIRST, adding: true })).status).toBe(200);
    for (const token of [{ token: SECOND }, {}]) {
      const refused = await post({ agent: "nora", adding: true, ...token });
      expect(refused.status).toBe(400);
      expect(refused.body.plain).toBe("ren already has a connection with this name. Give this one another name.");
    }
    expect(owner()).toEqual(["telegram:main ren"]);
    expect(secrets.resolve("telegram-main")).toBe(FIRST);
  });

  test("a save that is not adding changes it", async () => {
    await post({ agent: "ren", token: FIRST });
    expect((await post({ agent: "ren", token: SECOND })).status).toBe(200);
    expect(secrets.resolve("telegram-main")).toBe(SECOND);
  });
});
