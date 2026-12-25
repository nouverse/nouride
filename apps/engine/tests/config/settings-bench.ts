/**
 * An install on disk for the tests of a setting read and changed by its key: its own `config.toml`, two agents' packs,
 * a real registry and a real audit log, with the running config loaded as the daemon loads it.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import type { GlobalConfig } from "@nouride/shared";
import { buildSettingKeys } from "@/boot/setting-keys.ts";
import { refusedByThisInstall } from "@/boot/preflight.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { tempDir } from "../helpers.ts";

/** Made up, and shaped like the real thing, so a test can see that it is not read back. */
export const HEADER_VALUE = "team-header-value-0001";
export const ACCOUNT = "telegram:5550001111";

/** The names of the secrets that are saved, and the daemon's tools. */
const SAVED_SECRETS = ["local_key", "search_key"];
const TOOLS = ["read", "write", "exec", "nouride", "web_search"];

export const INSTALL = `# Kept by hand.

[daemon]
name = "nouride"
orchestrator = "nouva"

[providers.local]
kind = "openai"
base_url = "http://127.0.0.1:11434/v1"
api_key = "local_key"
headers = { "x-team" = "${HEADER_VALUE}" }

[llm.defaults]
provider = "local"
model = "m-1"

[gateways.telegram.nouva]
enabled = true
token = "telegram_nouva"
agent = "nouva"

[[people]]
key = "sam"
name = "Sam"
ids = ["${ACCOUNT}"]

[missions]
max_running = 3 # as many as the box holds
`;

export const NIX = '# Nix\n\n[agent]\ndisplay_name = "Nix"\n\n[llm]\nmodel = "m-2"\n\n[missions]\nper_agent = 2\n';

export async function settingsBench(options: { install?: string; nix?: string } = {}) {
  const dir = tempDir("setting-keys");
  const configPath = join(dir, ".nouride", "config.toml");
  const agentsDir = join(dir, ".nouride", "agents");
  const packPath = (id: string) => join(agentsDir, id, "config.toml");
  mkdirSync(join(dir, ".nouride"), { recursive: true });
  writeFileSync(configPath, options.install ?? INSTALL);
  for (const [id, pack] of [["nix", options.nix ?? NIX], ["nouva", '[llm]\nmodel = "m-1"\n']] as const) {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# ${id}\n`);
    writeFileSync(packPath(id), pack);
  }
  const config: GlobalConfig = readConfigText(options.install ?? INSTALL, configPath);
  const registry = await AgentRegistry.create({ agentsDir, llmDefaults: config.llm.defaults, knownProviders: Object.keys(config.providers), refuse: refusedByThisInstall(config) });
  const keys = buildSettingKeys({ config, configPath, registry, secrets: { has: (name) => SAVED_SECRETS.includes(name) }, tools: () => TOOLS });
  return { dir, configPath, config, registry, keys, packPath, file: () => readFileSync(configPath, "utf8"), pack: (id = "nix") => readFileSync(packPath(id), "utf8") };
}

export type SettingsBench = Awaited<ReturnType<typeof settingsBench>>;
