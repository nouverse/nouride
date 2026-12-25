/**
 * A setting by its key, whoever's it is: the install's, from the schema its config is described by, or one agent's,
 * from the schema of its pack.
 *
 * One shape for both, so the command that reads a setting, the question about a change to it and the writer never ask
 * which of the two files it is in. Nothing is listed here: a key the config or a pack gains is here the day it is there.
 *
 * A key is its whole path as the file has it (`missions.per_agent`), and nothing else is one: another case, quotes, a
 * table or a place in a list is no setting. What a person is asked about is then the one thing that is changed.
 */

import { PACK_FIELDS, type PackField } from "@nouride/persona";
import { JOB_QUIET_MINUTES_MAX } from "@nouride/shared";
import { boundsText, describeConfig, type ConfigField } from "@/modules/config/schema.ts";
import { RETENTION_SCOPES } from "@/modules/config/settings/memory.ts";

export interface SettingField extends Omit<ConfigField, "type"> {
  type: ConfigField["type"] | PackField["type"];
  /** For an agent's: the install's setting that holds while its pack leaves this one out. */
  follows?: string;
}

/**
 * Where a save is held closer than the file: the ends the dashboard's own setters keep, which a hand-written file may
 * pass and still load. A number changed by its key is a save.
 */
const SAVED_WITHIN: Readonly<Record<string, { minimum?: number; maximum: number }>> = {
  "agents.mention_max_hops": { minimum: 1, maximum: 20 },
  "jobs.quiet_after_minutes": { maximum: JOB_QUIET_MINUTES_MAX },
  "llm.limits.max_daily_cost_usd": { maximum: 10_000 },
  ...Object.fromEntries(Object.values(RETENTION_SCOPES).map((scope) => [`${scope.table}.${scope.key}`, { maximum: scope.max }])),
};

/** Whose settings: the install's, or an agent's own. */
export type SettingScope = "install" | "agent";

/** Every setting of the install, or of an agent's pack. A pack is read again as it is saved, so its settings are all live. */
function settingFields(scope: SettingScope): SettingField[] {
  return scope === "install" ? describeConfig().map((field) => ({ ...field, ...SAVED_WITHIN[field.path] })) : PACK_FIELDS.map((field) => ({ ...field, default: field.default, live: true }));
}

export function settingField(key: string, scope: SettingScope): SettingField | null {
  return settingFields(scope).find((field) => field.path === key) ?? null;
}

/** The settings under a table, `missions` or `llm.limits`, in the schema's order; none where it is not one. */
export function settingsUnder(table: string, scope: SettingScope): SettingField[] {
  return settingFields(scope).filter((field) => field.path.startsWith(`${table}.`));
}

/** The top-level tables, for a word that is under none of them. */
function tables(scope: SettingScope): string[] {
  return [...new Set(settingFields(scope).map((field) => field.path.split(".")[0]!))].sort();
}

/**
 * Why `key` is no setting, and where to look: the same setting under its other name, where the install's was asked of an
 * agent or an agent's of the install; else the keys of the table it was looked for in, since the usual slip is in the
 * last word; else the tables there are.
 */
export function noSuchSetting(key: string, scope: SettingScope): { error: string; hint: string } {
  const whose = scope === "agent" ? "an agent has no setting" : "no such key:";
  const error = `${whose} ${JSON.stringify(key)}`;
  const twin = twinOf(key, scope);
  if (twin) return { error, hint: twin };
  const table = key.split(".").slice(0, -1).join(".");
  const near = settingsUnder(key, scope).length > 0 ? settingsUnder(key, scope) : table ? settingsUnder(table, scope) : [];
  if (near.length > 0 && near.length <= 20) return { error, hint: `keys in ${settingsUnder(key, scope).length > 0 ? key : table}:\n${near.map((field) => `    ${field.path}`).join("\n")}` };
  return { error, hint: `tables: ${tables(scope).join(", ")}` };
}

/** The setting of the other scope that a key names, in a sentence; null where it names none. */
function twinOf(key: string, scope: SettingScope): string | null {
  if (scope === "agent") {
    const own = settingFields("agent").find((field) => field.follows === key);
    return own ? `that is the install's: an agent's own is ${own.path}` : null;
  }
  return settingField(key, "agent") ? `that is one agent's setting: name the agent with --agent <id>` : null;
}

/** What a setting may be, in words: its kind, its bounds or its choices. */
export function allowedWords(field: SettingField): string {
  if (field.enum) return `one of ${field.enum.join(", ")}`;
  if (field.type === "number") return boundsText({ min: field.minimum ?? 0, ...(field.maximum === undefined ? {} : { max: field.maximum }), integer: field.integer !== false });
  if (field.type === "boolean") return "true or false";
  if (field.type === "string[]") return 'a list, such as ["a", "b"]';
  if (field.type === "table[]") return 'a list of tables, such as [{ provider = "…", model = "…" }]';
  return field.secretRef ? "the name of a saved secret, never its value" : "a text";
}
