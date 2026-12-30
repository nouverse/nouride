/**
 * Removing a connection an agent's `[channels]` lists chats for. A pack naming a connection that is not configured does
 * not load, so the line goes with the connection, from every pack, loaded again here as the next start loads them.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { SecretStore } from "@nouride/secrets";
import { packSecrets } from "@/boot/pack-secrets.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";

const CONFIG = `[providers.main]\nkind = "openai"\nbase_url = "https://main.example/v1"\napi_key = "main_key"\n
[gateways.telegram.old]\ntoken = "telegram-old"\n
[gateways.telegram.other]\ntoken = "telegram-other"\n`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nouride-gateway-channels-"));
});

afterEach(() => {
  chmodSync(join(dir, "agents", "nova"), 0o755);
  rmSync(dir, { recursive: true, force: true });
});

async function install() {
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, CONFIG);
  const config = readConfigText(CONFIG, configPath);
  const agentsDir = join(dir, "agents");
  const file = (id: string) => join(agentsDir, id, "config.toml");
  const pack = (id: string, rest: string) => {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# IDENTITY\n\n- **Name:** ${id}\n`);
    writeFileSync(file(id), `[llm]\nprovider = "main"\nmodel = "m"\n${rest}`);
  };
  pack("nova", `\n[channels]\n"telegram:old" = ["-100123"]\n"telegram:other" = ["-100456"]\n`);
  pack("nero", `\n[agent]\nenabled = false\n\n[channels]\n"telegram:old" = ["-100789"]\n`);
  pack("nox", `\n# its own chats\n[channels]\n"telegram:other" = ["-100999"]\n`);
  const load = (cfg: typeof config) => AgentRegistry.create({ agentsDir, llmDefaults: cfg.llm.defaults, knownProviders: () => Object.keys(cfg.providers), knownGateways: cfg.gateways.map((gateway) => gateway.id) });
  const registry = await load(config);
  const secrets = await SecretStore.open(dir, {});
  const audited: { action: string; details?: Record<string, unknown> }[] = [];
  const settings = new SettingsService({
    config,
    configPath,
    secrets,
    providers: new ProviderRegistry(config.providers, secrets),
    gatewayStatus: () => new Map(),
    packs: () => packSecrets(registry, config),
    audit: { record: (row: (typeof audited)[number]) => void audited.push(row) } as never,
  });
  const nextStart = async () => (await load(readConfigText(readFileSync(configPath, "utf8"), configPath))).all().map((agent) => agent.config.id).sort();
  return { settings, file, audited, nextStart };
}

describe("removing a connection a pack lists chats for", () => {
  test("its line goes from every pack, a disabled one too, and every agent loads again", async () => {
    const { settings, file, audited, nextStart } = await install();
    const untouched = readFileSync(file("nox"), "utf8");

    const result = await settings.removeGateway("telegram:old", "admin");

    expect(result).toEqual({ ok: true, restartRequired: true });
    expect(await nextStart()).toEqual(["nero", "nova", "nox"]);
    expect(readFileSync(file("nova"), "utf8")).toContain(`"telegram:other" = ["-100456"]`);
    expect(readFileSync(file("nova"), "utf8")).not.toContain("telegram:old");
    expect(readFileSync(file("nox"), "utf8")).toBe(untouched);
    expect(audited.find((row) => row.action === "gateway_removed")?.details?.agents).toEqual(expect.arrayContaining(["nova", "nero"]));
    expect(audited.find((row) => row.action === "gateway_removed")?.details?.agents).toHaveLength(2);
  });

  test("a pack that cannot be written is named in the answer, and the others are still cleaned", async () => {
    const { settings, file } = await install();
    chmodSync(join(dir, "agents", "nova"), 0o555);

    const result = await settings.removeGateway("telegram:old", "admin");

    expect(result).toMatchObject({ ok: true, stillNamed: ["nova"] });
    expect(readFileSync(file("nero"), "utf8")).not.toContain("telegram:old");
  });
});
