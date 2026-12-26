/**
 * What a person reads when an agent asks to change a setting: who asks, whose setting it is, its key, the value now and
 * the new one, what the setting is, and whether it waits for a restart. Made by the daemon from the change itself
 * (`change.ts`), never from words of the agent's.
 *
 * Said whole or not asked: a value too long to read in a question is changed on the dashboard, where it is seen whole.
 * The yes is held to these very words when the change is made, so all that a person decided by is in them.
 */

import type { SettingValue } from "@nouride/wire";
import { adminAlone } from "./answers.ts";
import { settled, type PlannedChange } from "./change.ts";

export interface SettingQuestion {
  reason: string;
  /** Who answers: an admin alone, or whoever may in the chat it is asked in. */
  hardlineClass: "setting" | "admin-setting";
}

/** The folders Nouride keeps its own things in. Pointed elsewhere, it starts from what is there, which may be nothing. */
const FOLDERS: ReadonlySet<string> = new Set(["daemon.data_dir", "daemon.agents_dir", "daemon.workspace_dir", "memory.dir", "security.credentials_dir"]);
/** The longest question put to a person: past it a phone shows a wall nobody reads before answering. */
const LONGEST = 1_000;
/** A list longer than this is said by what is added to it and what is taken out. */
const LIST_WHOLE = 200;

export function questionOf(asker: string, change: PlannedChange): SettingQuestion | { refused: string } {
  const { field, agent } = change;
  const what = whatItIs(field.description);
  const reason = [
    `${asked(asker, change)}: ${field.path}, ${moved(change)}.`,
    ...(what ? [`What it sets: ${what}`] : []),
    ...(change.caution ? [change.caution] : []),
    ...(agent === undefined && FOLDERS.has(field.path) ? ["What is in the folder now is not moved."] : []),
    ...(field.live ? [] : ["It applies once Nouride is restarted."]),
  ].join(" ");
  if (reason.length > LONGEST) return { refused: `${field.path} would change by more than a person can read in one question: a person changes it on the dashboard` };
  return { reason, hardlineClass: adminAlone(field.path, agent === undefined ? "install" : "agent") ? "admin-setting" : "setting" };
}

function asked(asker: string, { agent, reset, after }: PlannedChange): string {
  const own = agent === asker;
  const whose = own ? "a setting of its own" : agent === undefined ? "a setting of this install" : `a setting of ${agent}'s`;
  return `${asker} asks${own ? ", for itself," : ""} to ${reset ? `put ${whose} back to ${after.follows ? "what this install has" : "its default"}` : `change ${whose}`}`;
}

/** The value now and the new one. What the file says and the daemon has not read is the value now, said with the one in force. */
function moved({ field, before, after }: PlannedChange): string {
  const [was, will] = [settled(before), settled(after)];
  const waits = before.waiting ? ` (saved, and waiting for a restart: it is ${valueWords(field.path, before.value)} until then)` : "";
  const theirs = (read: typeof before) => (read.follows ? " (this install's)" : "");
  const lists = Array.isArray(was) && Array.isArray(will) ? listMoved(was, will) : null;
  return lists ?? `from ${valueWords(field.path, was)}${theirs(before)}${waits} to ${valueWords(field.path, will)}${theirs(after)}`;
}

/**
 * A long list by what is added to it and what is taken out, which says the new one whole to whoever knows the old. Null
 * for one short enough to say as it is, for one that is every one there is, and for one whose other items change
 * places, which this would not say.
 */
function listMoved(was: readonly SettingValue[], will: readonly SettingValue[]): string | null {
  const [had, has] = [was.map(itemWords), will.map(itemWords)];
  if (had.join(", ").length + has.join(", ").length <= LIST_WHOLE || was.includes("*") || will.includes("*")) return null;
  const added = has.filter((item) => !had.includes(item));
  const gone = had.filter((item) => !has.includes(item));
  const stay = has.filter((item) => had.includes(item));
  if (stay.join() !== had.filter((item) => has.includes(item)).join()) return null;
  const parts = [...(added.length > 0 ? [`adding ${added.join(", ")}`] : []), ...(gone.length > 0 ? [`taking out ${gone.join(", ")}`] : [])];
  return `${parts.join(" and ")} (${stay.length === 0 ? "nothing else is in it" : `${stay.length} other${stay.length === 1 ? " stays" : "s stay"}`})`;
}

/** A value in a person's words: on and off, a number read by its thousands, a time beside its milliseconds, a text in quotes. */
function valueWords(key: string, value: SettingValue | null): string {
  if (value === null || value === "") return "not set";
  if (typeof value === "boolean") return value ? "on" : "off";
  // By its thousands from where one is hard to read without: a port or a year is not said in them.
  if (typeof value === "number") return `${Math.abs(value) < 100_000 ? value : value.toLocaleString("en-US", { maximumFractionDigits: 6 })}${key.endsWith("_ms") ? ` milliseconds${spanOf(value)}` : ""}`;
  if (Array.isArray(value)) return value.length === 0 ? "an empty list" : value.map(itemWords).join(", ");
  return itemWords(value);
}

/** An item of a list, or a text: in quotes, so its end is seen; a fallback as its provider and model. */
function itemWords(item: SettingValue): string {
  if (typeof item === "object" && !Array.isArray(item) && "provider" in item && "model" in item) return JSON.stringify(`${String(item.provider)}/${String(item.model)}`);
  return typeof item === "string" ? (item === "*" ? '"*" (every one)' : JSON.stringify(item)) : JSON.stringify(item);
}

/** " (1 hour)", for a time said in milliseconds that is whole in a unit a person counts by. */
function spanOf(ms: number): string {
  for (const [size, unit] of [[86_400_000, "day"], [3_600_000, "hour"], [60_000, "minute"], [1_000, "second"]] as const) {
    if (ms >= size && ms % size === 0) return ` (${(ms / size).toLocaleString("en-US")} ${unit}${ms === size ? "" : "s"})`;
  }
  return "";
}

/** The description's first sentence, which is written to stand on its own. */
function whatItIs(description: string | undefined): string {
  const first = /^.*?[.](?=\s|$)/s.exec(description ?? "")?.[0] ?? description ?? "";
  return first.replaceAll("`", "");
}
