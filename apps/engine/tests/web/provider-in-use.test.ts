/**
 * Removing a provider an agent's pack names, as the Models page removes it: through the route, with the packs loaded
 * as the daemon loads them. A pack that names a profile does not load once it is gone, whichever way it names it.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { AgentRegistry } from "@nouride/persona";
import { SecretStore } from "@nouride/secrets";
import { readConfigText } from "@/modules/config/global/index.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { registerProviderRoutes } from "@/modules/web/control/routes/providers.ts";

const profile = (name: string) => `[providers.${name}]\nkind = "openai"\nbase_url = "https://${name}.example/v1"\napi_key = "${name}_key"\n`;
const PROVIDERS = `${profile("main")}\n${profile("spare")}\n${profile("unused")}`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nouride-provider-in-use-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function install() {
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, PROVIDERS);
  const config = readConfigText(PROVIDERS, configPath);
  const agentsDir = join(dir, "agents");
  const pack = (id: string, llm: string) => {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# IDENTITY\n\n- **Name:** ${id}\n`);
    writeFileSync(join(agentsDir, id, "config.toml"), `[llm]\n${llm}\n`);
  };
  pack("nova", `provider = "main"\nmodel = "m"\nfallbacks = [{ provider = "spare", model = "n" }]`);
  pack("nero", `provider = "main"\nmodel = "m"`);
  const load = () => AgentRegistry.create({ agentsDir, llmDefaults: config.llm.defaults, knownProviders: () => Object.keys(config.providers) });
  const registry = await load();
  const secrets = await SecretStore.open(dir, {});
  const settings = new SettingsService({ config, configPath, secrets, providers: new ProviderRegistry(config.providers, secrets), gatewayStatus: () => new Map() });
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "usr_admin", username: "admin" } });
    await next();
  });
  registerProviderRoutes(control as never, { settings, registry } as never);
  const remove = async (name: string) => (await (await control.request(`/providers/${name}`, { method: "DELETE" })).json()) as { ok?: boolean; error?: string };
  const loaded = async () => (await load()).all().map((agent) => agent.config.id).sort();
  return { remove, loaded };
}

describe("removing a provider an agent names", () => {
  test("one that is only a fallback stays, and every agent loads again", async () => {
    const { remove, loaded } = await install();
    expect(await remove("spare")).toMatchObject({ error: "still a fallback of nova" });
    expect(await loaded()).toEqual(["nero", "nova"]);
  });

  test("each agent's own provider is said as used, and one nobody names goes", async () => {
    const { remove, loaded } = await install();
    const refused = (await remove("main")).error!;
    expect(refused).toStartWith("still used by ");
    expect(refused).toContain("nova");
    expect(refused).toContain("nero");
    expect(await remove("unused")).toMatchObject({ ok: true });
    expect(await loaded()).toEqual(["nero", "nova"]);
  });
});
