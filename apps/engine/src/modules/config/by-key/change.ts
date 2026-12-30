/**
 * One setting changed by its key, worked out whole before anybody is asked and before anything is written: which
 * setting, whose, what it is now, what it would be, and the file's text with that one change made.
 *
 * The question is made of this and the write is this same text, so what a person says yes to is what is saved. Worked
 * out from the file's text and nothing else, it is asked for again under the file's lock with the text as it is then.
 *
 * Refused here, naming the setting and what it takes: a key that is none, one a command of its own changes, a value of
 * another kind or past its ends, one the dashboard would refuse, one the daemon or the agent would not load with, and a
 * change that changes nothing. So nobody is asked about any of them.
 */

import type { SettingCommand } from "@nouride/cli-kit";
import type { AgentRegistry } from "@nouride/persona";
import { parseToml } from "@nouride/runtime";
import type { LoadedAgent } from "@nouride/shared";
import type { SettingRead, SettingValue } from "@nouride/wire";
import { removeTomlKey, removeTomlTable, upsertTomlTable, type TomlValue } from "@/modules/config/edit.ts";
import { sameValue } from "@/modules/config/edit-check.ts";
import { changedElsewhere } from "./elsewhere.ts";
import { noSuchSetting, settingField, type SettingField } from "./fields.ts";
import { readerOf, writtenAt, type SettingsReadDeps } from "./read.ts";
import { asSaved, cautionOf, ruleAgainst, type RuleFacts } from "./rules.ts";
import { typedValue } from "./value.ts";

export interface ChangeDeps extends SettingsReadDeps, RuleFacts {
  registry: Pick<AgentRegistry, "get" | "enabled" | "problemWith">;
}

export interface PlannedChange {
  field: SettingField;
  /** The agent whose setting it is; absent for the install's. */
  agent?: string;
  /** Put back to its default, or given a value. */
  reset: boolean;
  /** As `config get` reads it now, and as it would once the change is saved. */
  before: SettingRead;
  after: SettingRead;
  /** What a person should know beside the new value, which is taken all the same (`cautionOf`). */
  caution?: string;
  /** The file's text with the change made, and with nothing else changed. */
  text: string;
}

export type Planned = { change: PlannedChange } | { refused: string };

/** What a setting is once everything the file says is in force. */
export function settled(read: SettingRead): SettingValue | null {
  return read.waiting ? read.waiting.value : read.value;
}

/** The change `command` makes to `text`, the settings file as it is; or why it is not made. */
export function plannedIn(deps: ChangeDeps, command: SettingCommand, text: string): Planned {
  const agent = command.agent === undefined ? undefined : deps.registry.get(command.agent);
  if (command.agent !== undefined && !agent) return { refused: `There is no agent "${command.agent}"` };
  const scope = agent ? "agent" : "install";
  const field = settingField(command.key, scope);
  if (!field) {
    const { error, hint } = noSuchSetting(command.key, scope);
    return { refused: `${error}. ${hint}` };
  }
  const elsewhere = changedElsewhere(field.path, scope);
  if (elsewhere) return { refused: `${field.path} is not changed by its key: ${elsewhere}` };
  const wanted = command.action === "set" ? typedValue(field, command.value ?? "") : { value: undefined };
  if ("refused" in wanted) return wanted;
  if (agent && wanted.value === "") {
    return { refused: `${field.path} is not given an empty value: to have it go by ${field.follows ? "the install's" : "its default"} again, use \`config reset\`` };
  }
  // As it was typed, before it is put in the form it is saved in, which would drop what a rule refuses. Put back to its
  // default, it is held to the rules as its default is: the last model named does not go this way.
  const broken = ruleAgainst(field, wanted.value ?? (agent ? undefined : (field.default as TomlValue | undefined)), deps, agent);
  if (broken) return { refused: `${field.path} is not changed: ${broken}` };
  return written(deps, field, wanted.value === undefined ? undefined : asSaved(field, wanted.value, deps), text, agent);
}

/** `text` with the setting gone, written as a line of its table or, as a list of models is, in tables of its own: `[[llm.fallbacks]]`. */
function withoutSetting(text: string, table: string, key: string): string {
  const next = removeTomlKey(text, table, key);
  return next === text ? removeTomlTable(text, `${table}.${key}`) : next;
}

/** The change made to the text, read back from it as the daemon would, and refused where nothing would load it or nothing changes. */
function written(deps: ChangeDeps, field: SettingField, value: TomlValue | undefined, text: string, agent: LoadedAgent | undefined): Planned {
  const at = field.path.lastIndexOf(".");
  const [table, key] = [field.path.slice(0, at), field.path.slice(at + 1)];
  const whose = agent ? agent.config.id : "Nouride";
  let before: SettingRead;
  let next: string;
  try {
    before = readerOf(deps, text, agent)(field);
    // A list that stands in tables of its own, `[[llm.fallbacks]]`, goes first: a line beside them is a second one.
    const listed = Array.isArray(value) && text !== removeTomlTable(text, field.path);
    next = value === undefined ? withoutSetting(text, table, key) : upsertTomlTable(listed ? withoutSetting(text, table, key) : text, table, { [key]: value });
  } catch (err) {
    return { refused: `The settings file cannot be changed as it is: ${messageOf(err)}` };
  }
  const own = writtenAt(parseToml<Record<string, unknown>>(text), field.path);
  if (value === undefined && own === undefined) return { refused: `${field.path} is not set, so it is ${before.follows ? "the install's" : "at its default"} already` };
  if (value !== undefined && own !== undefined && sameValue(own, value)) {
    return { refused: `${field.path} is that already${before.waiting ? ": it is saved, and applies once Nouride is restarted" : ""}` };
  }
  let after: SettingRead;
  try {
    const problem = agent ? deps.registry.problemWith(agent.config.id, next) : null;
    if (problem) return { refused: `${whose} would not start with that: ${unstopped(problem)}` };
    after = readerOf(deps, next, agent)(field);
  } catch (err) {
    return { refused: `${whose} would not start with that: ${unstopped(messageOf(err))}` };
  }
  // An agent's own that says what the install says is a change: it no longer moves with the install's.
  if (!agent && sameValue(settled(before), settled(after))) {
    return { refused: own === undefined || value === undefined ? `${field.path} is that already` : `${field.path} would stay as it is with that saved: something outside the file sets it, such as an environment variable` };
  }
  const caution = cautionOf(field, settled(after), deps);
  return { change: { field, ...(agent ? { agent: agent.config.id } : {}), reset: value === undefined, before, after, ...(caution ? { caution } : {}), text: next } };
}

/** A sentence without its stop, for one that goes on or is ended by whoever says it. */
function unstopped(sentence: string): string {
  return sentence.replace(/\.$/, "");
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
