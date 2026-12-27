/**
 * What a bot's profile form holds to and says: each field against its chat app's limits, what an update sends, and what
 * came of it, field by field. The app is a name and its limits here, never one app and its rules.
 */

import type { ConnectionProfile, ProfileField, ProfileLimits, ProfileOutcome } from "@nouride/wire";
import { plural } from "@/commons/lib/format";

/** A name as it is sent, counted and compared: one line. */
export const tidyName = (name: string): string => name.trim().replace(/\s+/g, " ");
/** A bio as it is: its own lines are the person's. */
export const tidyBio = (bio: string): string => bio.trim();
/** What a person counts, as the chat apps do: an emoji is one, not the two a string holds it in. */
export const lengthOf = (text: string): number => [...text].length;

const tooLong = (over: number, app: string) => `${plural(over, "character")} too long for ${app}. Shorten it here.`;

/** Why this name cannot go there, or null. */
export function nameFault(name: string, { name: limits }: ProfileLimits, app: string): string | null {
  const length = lengthOf(name);
  if (length > limits.max) return tooLong(length - limits.max, app);
  if (length < limits.min) return limits.min === 1 ? "Give it a name." : `${app} needs at least ${limits.min} characters.`;
  const lower = name.toLowerCase();
  const held = limits.without.find((word) => lower.includes(word));
  if (held !== undefined) return `${app} does not allow ${/^\w+$/.test(held) ? "the word " : ""}“${held}” in a name.`;
  return limits.not.includes(lower) ? `${app} does not allow “${lower}” as a name.` : null;
}

/** Why this bio cannot go there, or null. */
export function bioFault(bio: string, { bio: limits }: ProfileLimits, app: string): string | null {
  const over = lengthOf(bio) - limits.max;
  return over > 0 ? tooLong(over, app) : null;
}

/** What came of a field, a wait by the time it is over rather than by its length: it is said again as time passes. */
export type Outcome = Exclude<ProfileOutcome, { state: "wait" }> | { state: "wait"; until?: number };
export type Outcomes = Partial<Record<ProfileField, Outcome>>;

const FIELDS = ["name", "bio", "picture"] as const satisfies readonly ProfileField[];

/** An update's answer, as it arrives. */
export const outcomesOf = (fields: Partial<Record<ProfileField, ProfileOutcome>>, now: number): Outcomes =>
  Object.fromEntries(
    FIELDS.flatMap((field) => {
      const outcome = fields[field];
      if (!outcome) return [];
      return [[field, outcome.state === "wait" ? { state: "wait", ...(outcome.seconds === undefined ? {} : { until: now + outcome.seconds * 1000 }) } : outcome]];
    }),
  );

const waits = (outcome: Outcome | undefined, now: number): boolean => outcome?.state === "wait" && outcome.until !== undefined && outcome.until > now;

/** The fields their chat app still asks to wait for: said on, and not sent, whatever is typed meanwhile. */
export const stillWaiting = (outcomes: Outcomes, now: number): Outcomes => Object.fromEntries(FIELDS.flatMap((field) => (waits(outcomes[field], now) ? [[field, outcomes[field]]] : [])));

/** What the form holds that its bot does not. `cat`: the box is ticked, and the cat is not the picture there. */
export function changedFrom(now: ConnectionProfile["now"], { name, bio, cat }: { name: string; bio: string; cat: boolean }): ProfileField[] {
  return [...(name === tidyName(now.name) ? [] : ["name" as const]), ...(bio === tidyBio(now.bio) ? [] : ["bio" as const]), ...(cat ? ["picture" as const] : [])];
}

const MINUTE = 60_000;

function tryAgain(until: number | undefined, now: number): string {
  if (until === undefined) return "Try again later.";
  if (until <= now) return "You can try again now.";
  const minutes = Math.ceil((until - now) / MINUTE);
  if (minutes < 60) return `Try again in ${plural(minutes, "minute")}.`;
  const hours = Math.ceil(minutes / 60);
  return `Try again in ${hours < 48 ? plural(hours, "hour") : plural(Math.ceil(hours / 24), "day")}.`;
}

/** "the name", "the name and the bio", "the name, the bio and the picture". */
const listed = (fields: readonly ProfileField[]): string => {
  const words = fields.map((field) => `the ${field}`);
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
};
const starting = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
const were = (fields: readonly ProfileField[]): string => (fields.length === 1 ? "was" : "were");

/**
 * What came of an update, by name: what was changed, what was not and why. "Nothing was changed" only where that is so:
 * an app that did not answer may have taken it all the same. `detail`: the app's own words for what it refused.
 */
export function updateSaid(outcomes: Outcomes, app: string, now: number): { all: boolean; text: string; detail?: string } | null {
  const of = (state: Outcome["state"]) => FIELDS.filter((field) => outcomes[field]?.state === state);
  const [taken, refused, waiting, unanswered] = [of("taken"), of("refused"), of("wait"), of("unanswered")];
  if (taken.length + refused.length + waiting.length + unanswered.length === 0) return null;
  if (refused.length + waiting.length + unanswered.length === 0) return { all: true, text: `${app} updated. Nouride keeps its own name and headline.` };

  // The longest wait of those there are: before it, a press would still leave one of them out.
  const untils = waiting.map((field) => (outcomes[field] as { until?: number }).until);
  const wait = `${app} is not taking more changes right now. ${tryAgain(untils.includes(undefined) ? undefined : Math.max(...(untils as number[])), now)}`;
  const some = taken.length > 0;
  const text = [
    some ? `${starting(listed(taken))} ${were(taken)} changed.` : "",
    refused.length === 0 ? "" : some ? `${starting(listed(refused))} ${were(refused)} not: ${app} refused ${refused.length === 1 ? "it" : "them"}.` : `${app} refused ${listed(refused)}.`,
    waiting.length === 0 ? "" : some ? `${starting(listed(waiting))} ${were(waiting)} not: ${wait}` : wait,
    unanswered.length === 0 ? "" : `${app} did not answer, so ${listed(unanswered)} may or may not have changed. Look there before you try again.`,
    some || unanswered.length > 0 ? "" : "Nothing was changed.",
  ];
  // One request refused says the same of each field in it: once is enough.
  const reasons = new Set([...refused, ...unanswered].map((field) => (outcomes[field] as { reason: string }).reason));
  return { all: false, text: text.filter(Boolean).join(" "), ...(reasons.size > 0 ? { detail: [...reasons].join("\n") } : {}) };
}

/** Whether a bot was updated from here within the last minute. */
export const justUpdated = (at: number | undefined, now: number): boolean => at !== undefined && now - at < MINUTE;

/** When a bot was last updated from here: "Updated just now", "Updated 23 Dec, 17:30". */
export function updatedWhen(at: number | undefined, now: number): string {
  if (at === undefined) return "Not updated from here yet";
  if (justUpdated(at, now)) return "Updated just now";
  const when = new Date(at);
  return `Updated ${when.toLocaleString([], { day: "numeric", month: "short", ...(when.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }), hour: "2-digit", minute: "2-digit" })}`;
}
