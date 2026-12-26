/**
 * An install on disk for the tests of a setting read and changed by its key: its own `config.toml`, two agents' packs,
 * a real registry and a real audit log, with the running config loaded as the daemon loads it.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import type { GlobalConfig } from "@nouride/shared";
import type { AuditEntry, AuditPort, StoredAudit } from "@/commons/audit.store.ts";
import type { Machine } from "@/commons/machine.ts";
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

/** An install with a second provider to change to, and a sign-in of its own so that the password's may be turned off. */
export const WHOLE_INSTALL = `${INSTALL}\n[providers.second]\nkind = "openai"\nbase_url = "http://127.0.0.1:11435/v1"\napi_key = "local_key"\n
[dashboard]\npublic_url = "https://box.example.com"\n\n[dashboard.oauth]\nissuer = "https://login.example.com"\nclient_id = "box"\nsecret_name = "local_key"\n`;

/** Values where a setting's kind alone does not give one that is taken. */
const SAMPLES: Readonly<Record<string, string>> = {
  "memory.pass_at": "02:30",
  "memory.dir": "/srv/elsewhere/memory",
  "daemon.agents_dir": "/srv/elsewhere/agents",
  "daemon.backup_dir": "/srv/elsewhere/backups",
  "daemon.data_dir": "/srv/elsewhere/data",
  "daemon.workspace_dir": "/srv/elsewhere/workspace",
  "cron.quiet_hours": "22:00-07:00",
  "daemon.timezone": "Asia/Jakarta",
  "daemon.orchestrator": "nix",
  "dashboard.public_url": "https://nouride.example.com",
  "dashboard.trusted_proxies": '["10.0.0.5"]',
  "dashboard.oauth.issuer": "https://other.example.com",
  "llm.defaults.provider": "second",
  "llm.provider": "second",
  "llm.defaults.fallbacks": '[{"provider":"second","model":"m-9"}]',
  "llm.fallbacks": '[{"provider":"second","model":"m-9"}]',
  "llm.defaults.small_effort": "low",
  "llm.defaults.high_effort": "high",
  "llm.small_effort": "low",
  "llm.high_effort": "high",
  "llm.effort": "high",
  "llm.limits.max_turn_duration_ms": "1800000",
  "llm.context.compact_at_ratio": "0.5",
  "llm.context.max_context_ratio": "0.5",
  "missions.max_running": "2",
  "media.transcribe_provider": "second",
  "security.model_guard": "small",
  "security.web.search_endpoint": "https://search.example.com",
  "tools.enabled": '["exec"]',
  "queue.max_concurrent_per_agent": "1",
};

/** A value of this setting's, as it is typed, that it takes and is not at `now`. */
export function sampleFor(field: { path: string; type: string; enum?: readonly string[]; minimum?: number; maximum?: number; default?: unknown; secretRef?: boolean }, now: unknown): string {
  const own = SAMPLES[field.path];
  if (own) return own;
  if (field.secretRef) return "search_key";
  if (field.enum) return field.enum.find((one) => one !== now && one !== "open" && one !== "per-person")!;
  if (field.type === "boolean") return String(now !== true);
  if (field.type === "number") {
    const min = field.minimum ?? 0;
    const at = typeof now === "number" ? now : min;
    return String(field.maximum === undefined || at + 1 <= field.maximum ? at + 1 : at - 1);
  }
  return field.type === "string[]" ? '["something"]' : "something";
}

/** An audit log of these tests' own: what was recorded, as it is read back. */
function auditInMemory(): Pick<AuditPort, "record" | "ofActions"> & { rows: AuditEntry[] } {
  const rows: AuditEntry[] = [];
  const ofActions = (actions: readonly string[]) => rows.map((row, at): StoredAudit => ({ ...row, id: `aud_${at}`, timestamp: at })).filter((row) => actions.includes(row.action)).reverse();
  return { rows, record: (entry) => void rows.push(entry), ofActions: ofActions as AuditPort["ofActions"] };
}

/** A machine with room for four missions at once, the most a machine is given. */
const ROOM_FOR_FOUR: Machine = { cores: 6, memoryBytes: 8 * 1024 ** 3 };

/** `audit`: the log to record in, made once the install's folder is there. */
export async function settingsBench(options: { install?: string; nix?: string; machine?: Machine; audit?: (dir: string) => Pick<AuditPort, "record" | "ofActions"> } = {}) {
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
  const inMemory = auditInMemory();
  const audit = options.audit?.(dir) ?? inMemory;
  const keys = buildSettingKeys({ config, configPath, registry, audit, machine: options.machine ?? ROOM_FOR_FOUR, secrets: { has: (name) => SAVED_SECRETS.includes(name) }, tools: () => TOOLS });
  return { dir, configPath, config, registry, keys, packPath, audited: () => inMemory.rows, file: () => readFileSync(configPath, "utf8"), pack: (id = "nix") => readFileSync(packPath(id), "utf8") };
}

export type SettingsBench = Awaited<ReturnType<typeof settingsBench>>;
