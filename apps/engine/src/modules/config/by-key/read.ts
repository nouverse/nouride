/**
 * A setting as it is now, by its key: the value in force, what holds while nobody sets it, what it does and when a
 * change to it applies. For `nouride config get`, for the question an agent's change is asked by, and for the check of
 * that change before it is written.
 *
 * What is in force and what the file says can differ: a save that waits for a restart, or a hand edit, is in the file
 * and not in the daemon. Both are said, because "it is 4 now" and "it will be 4" are two answers.
 *
 * No secret is read back. A setting that names one shows the name, and only where it is a name; a table of the
 * operator's own (a provider's profile with its headers, a person with their accounts) shows the names in it; and every
 * text goes through the redactor, so a key pasted into an address or a label is masked here too.
 */

import { join, parseToml, readTextFileSync, statFile } from "@nouride/runtime";
import type { AgentRegistry } from "@nouride/persona";
import { assertSecretName, redact } from "@nouride/secrets";
import type { GlobalConfig, LoadedAgent } from "@nouride/shared";
import type { SettingRead, SettingValue } from "@nouride/wire";
import { sameValue } from "@/modules/config/edit-check.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { valueAtPath } from "@/modules/config/schema.ts";
import { allowedWords, noSuchSetting, settingField, settingsUnder, type SettingField } from "./fields.ts";

export interface SettingsReadDeps {
  /** The running daemon's config: what is in force. */
  config: GlobalConfig;
  /** Its file, which may say more than the daemon has read. */
  configPath: string;
  registry: Pick<AgentRegistry, "get">;
}

/** One setting, or every setting of a table; an agent's where one is named. */
export interface SettingOf {
  key: string;
  agent?: string | undefined;
}

export type SettingsRead = { ok: true; settings: SettingRead[] } | { ok: false; refused: "key" | "agent" | "file"; error: string; hint?: string };

/**
 * What is shown of a setting whose value is not to be read back: the names in a table of the operator's own, and of the
 * backup seal that there is one, since its value is what a guessed passphrase can be tried against.
 */
const SHOWN_AS: Readonly<Record<string, (config: GlobalConfig) => string[] | string | undefined>> = {
  providers: (config) => Object.keys(config.providers),
  gateways: (config) => config.gateways.map((gateway) => gateway.id),
  people: (config) => config.people.map((person) => person.key),
  external_clis: (config) => config.externalClis.map((cli) => cli.id),
  "daemon.backup_seal": (config) => (config.daemon.backupSeal ? "(set)" : ""),
};

export function readSettings(deps: SettingsReadDeps, of: SettingOf): SettingsRead {
  const scope = of.agent === undefined ? "install" : "agent";
  const agent = of.agent === undefined ? undefined : deps.registry.get(of.agent);
  if (of.agent !== undefined && !agent) return { ok: false, refused: "agent", error: `no agent "${of.agent}"` };
  const one = settingField(of.key, scope);
  const fields = one ? [one] : settingsUnder(of.key, scope);
  if (fields.length === 0) return { ok: false, refused: "key", ...noSuchSetting(of.key, scope) };
  try {
    return { ok: true, settings: fields.map(readerOf(deps, textOf(settingsFile(deps, agent)), agent)) };
  } catch (err) {
    return { ok: false, refused: "file", error: `${agent ? `${agent.config.id}'s config.toml` : "config.toml"} does not load as it is: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** The file a setting is in: the install's, or the agent's own. */
export function settingsFile(deps: Pick<SettingsReadDeps, "configPath">, agent: LoadedAgent | undefined): string {
  return agent ? join(agent.dir, "config.toml") : deps.configPath;
}

/**
 * What reads one setting after another from `text`, the file's or the file's with a change made: the install's as the
 * daemon would load it, so it throws where the text would not load; an agent's as its pack says it.
 */
export function readerOf(deps: SettingsReadDeps, text: string, agent: LoadedAgent | undefined): (field: SettingField) => SettingRead {
  const raw = parseToml<Record<string, unknown>>(text);
  if (agent) return (field) => ofPack(field, agent.config.id, raw, deps.config);
  const filed = readConfigText(text, deps.configPath);
  return (field) => ofInstall(field, raw, filed, deps.config);
}

/** A settings file's text, empty where there is none yet: an install on its defaults, a pack that says nothing. */
export function textOf(path: string): string {
  return statFile(path) ? readTextFileSync(path) : "";
}

function ofInstall(field: SettingField, raw: Record<string, unknown>, filed: GlobalConfig, running: GlobalConfig): SettingRead {
  const value = installValue(field, running);
  const later = installValue(field, filed);
  return {
    ...described(field),
    value: shown(field, value),
    set: writtenAt(raw, field.path) !== undefined,
    ...(sameValue(value, later) ? {} : { waiting: { value: shown(field, later) } }),
  };
}

function ofPack(field: SettingField, agent: string, raw: Record<string, unknown>, install: GlobalConfig): SettingRead {
  const own = writtenAt(raw, field.path);
  const follows = own === undefined ? followed(field, raw, install) : null;
  return {
    ...described(field),
    agent,
    value: shown(field, own ?? (follows ? inOwnUnit(field, valueAtPath(install, follows)) : field.default)),
    set: own !== undefined,
    ...(follows ? { follows } : {}),
  };
}

/** The install's number as the agent's own is written: how long a turn may take is in milliseconds there and in seconds here. */
function inOwnUnit(field: SettingField, value: unknown): unknown {
  return field.path === "llm.max_turn_seconds" && typeof value === "number" ? Math.round(value / 1000) : value;
}

/**
 * The install's setting an agent's goes by while its pack leaves it out. Its small and high model are the install's only
 * while it is asked through the install's own provider: a model's name means nothing on another.
 */
function followed(field: SettingField, raw: Record<string, unknown>, install: GlobalConfig): string | null {
  if (!field.follows) return null;
  const provider = writtenAt(raw, "llm.provider");
  const tier = field.path === "llm.small_model" || field.path === "llm.high_model";
  return tier && provider !== undefined && provider !== install.llm.defaults.provider ? null : field.follows;
}

function installValue(field: SettingField, config: GlobalConfig): unknown {
  const said = SHOWN_AS[field.path];
  return said ? said(config) : valueAtPath(config, field.path);
}

/** The value a file writes at a key's path, before any default. */
export function writtenAt(raw: Record<string, unknown>, key: string): unknown {
  let cursor: unknown = raw;
  for (const segment of key.split(".")) {
    if (typeof cursor !== "object" || cursor === null || Array.isArray(cursor)) return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

function described(field: SettingField): Omit<SettingRead, "value" | "set"> {
  return {
    key: field.path,
    default: shown(field, field.default),
    takes: allowedWords(field),
    description: field.description ?? "",
    ...(field.caveat ? { caveat: field.caveat } : {}),
    ...(field.secretRef ? { secretName: true as const } : {}),
    live: field.live,
  };
}

/** Shown in place of what stands where a secret's name belongs and is no name: it may be the secret. */
const NOT_A_NAME = "(not a secret's name, so it is not shown)";

/** A value as it may be shown to whoever asks, or null for none. */
function shown(field: Pick<SettingField, "secretRef">, value: unknown): SettingValue | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return field.secretRef ? nameOnly(value) : redact(value).text;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map((item) => shown(field, item) ?? "");
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shown(field, item) ?? ""]));
  return String(value);
}

function nameOnly(value: string): string {
  try {
    if (value !== "") assertSecretName(value, "it");
    return value;
  } catch {
    return NOT_A_NAME;
  }
}
