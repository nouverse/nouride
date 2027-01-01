/**
 * An app's hooks, put into the text of its settings and taken out of it again. The text itself is changed and not read
 * and written anew: whatever else is in it, other programs' hooks among it, keeps every byte, its spaces and its order.
 *
 * Pure. For text that `JSON.parse` takes: what it refuses is nobody's to change (`readable`).
 */

interface Part {
  /** Where the value is: `text.slice(start, end)`. */
  start: number;
  end: number;
  /** What an object or a list holds, in order; undefined for anything else. */
  holds?: Held[];
}

/** One entry of an object or a list, `start` at its name where it has one. */
interface Held extends Part {
  name?: string;
  from: number;
}

const SPACE = /[ \t\n\r]/;

/** Where every value of a JSON text is. */
function partsOf(text: string): Part {
  let at = 0;
  const space = () => {
    while (at < text.length && SPACE.test(text[at]!)) at += 1;
  };
  const word = (): string => {
    const start = at;
    for (at += 1; text[at] !== '"'; at += 1) if (text[at] === "\\") at += 1;
    at += 1;
    return text.slice(start, at);
  };
  const value = (): Part => {
    const start = at;
    if (text[at] === '"') word();
    else if (text[at] === "{" || text[at] === "[") {
      const named = text[at] === "{";
      const holds: Held[] = [];
      at += 1;
      for (space(); text[at] !== "}" && text[at] !== "]"; space()) {
        const from = at;
        let name: string | undefined;
        if (named) {
          name = JSON.parse(word()) as string;
          space();
          at += 1;
          space();
        }
        holds.push({ ...(name === undefined ? {} : { name }), from, ...value() });
        space();
        if (text[at] === ",") at += 1;
      }
      at += 1;
      return { start, end: at, holds };
    } else while (at < text.length && !/[\s,\]}]/.test(text[at]!)) at += 1;
    return { start, end: at };
  };
  space();
  return value();
}

/** The entry of an object by its name: of two alike the last, as `JSON.parse` has it. */
const named = (part: Part | undefined, name: string): Held | undefined => part?.holds?.findLast((held) => held.name === name);

/** The spaces a line begins with, for the line `at` is on. */
const indentAt = (text: string, at: number): string => /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1))![0];

/** One step in, as this text has it. Two spaces where it does not say. */
function stepOf(text: string, whole: Part): string {
  const first = whole.holds?.[0];
  const before = first ? text.slice(whole.start + 1, first.from) : "";
  return before.includes("\n") ? before.slice(before.lastIndexOf("\n") + 1) || "  " : "  ";
}

/** `text` with one more entry at the end of what `into` holds, laid out as its other entries are. */
function withEntry(text: string, into: Part, step: string, name: string | null, value: unknown): string {
  const [last, other] = [into.holds!.at(-1), into.holds!.at(-2)];
  // The spaces after the comma that the last entry comes after, or after what opens it all.
  const between = last ? text.slice(other?.end ?? into.start, last.from) : "";
  const before = last ? between.slice(between.search(/[,{[]/) + 1) : `\n${indentAt(text, into.start)}${step}`;
  const onLines = before.includes("\n");
  const indent = before.slice(before.lastIndexOf("\n") + 1);
  const written = onLines ? JSON.stringify(value, null, step).replaceAll("\n", `\n${indent}`) : JSON.stringify(value);
  const entry = `${before}${name === null ? "" : `${JSON.stringify(name)}:${onLines ? " " : ""}`}${written}`;
  if (last) return `${text.slice(0, last.end)},${entry}${text.slice(last.end)}`;
  // What an empty one is closed with goes on a line of its own.
  const closes = text.slice(into.start + 1, into.end - 1).includes("\n") ? "" : `\n${indentAt(text, into.start)}`;
  return `${text.slice(0, into.start + 1)}${entry}${closes}${text.slice(into.start + 1)}`;
}

/** `text` without one entry of what `from` holds, and without the comma that stood between it and the next. */
function withoutEntry(text: string, from: Part, held: Held): string {
  const at = from.holds!.indexOf(held);
  const [before, after] = [from.holds![at - 1], from.holds![at + 1]];
  if (before) return text.slice(0, before.end) + text.slice(held.end);
  if (after) return text.slice(0, held.from) + text.slice(after.from);
  return text.slice(0, from.start + 1) + text.slice(from.end - 1);
}

/** Whether this is a settings file that can be changed: an object, its `hooks` an object, each event's a list. */
export function readable(text: string): boolean {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
  try {
    const whole: unknown = JSON.parse(text);
    if (!isObject(whole)) return false;
    return whole.hooks === undefined || (isObject(whole.hooks) && Object.values(whole.hooks).every(Array.isArray));
  } catch {
    return false;
  }
}

/** Each of `entries` after what its event has already; an event the text has none for gets a list. */
export function withHooks(text: string, entries: readonly { event: string; entry: unknown }[]): string {
  const step = stepOf(text, partsOf(text));
  let out = text;
  for (const { event, entry } of entries) {
    const whole = partsOf(out);
    const hooks = named(whole, "hooks");
    const list = named(hooks, event);
    if (list) out = withEntry(out, list, step, null, entry);
    else if (hooks) out = withEntry(out, hooks, step, event, [entry]);
    else out = withEntry(out, whole, step, "hooks", { [event]: [entry] });
  }
  return out;
}

/** Every hook of a text, with what it is in: its group's list, the group, and its event's list of groups. */
function* hooksIn(text: string, hooks: Part): Generator<{ list: Held; group: Held; among: Held; hook: Held; value: unknown }> {
  for (const list of hooks.holds ?? []) {
    for (const group of list.holds ?? []) {
      const among = named(group, "hooks");
      for (const hook of among?.holds ?? []) yield { list, group, among: among!, hook, value: JSON.parse(text.slice(hook.start, hook.end)) };
    }
  }
}

/** What a text has with nothing in it, as it is written: its `hooks`, or the list of an event, by where it is. */
export function emptyIn(text: string): Record<string, string> {
  const hooks = named(partsOf(text), "hooks");
  const all = [["hooks", hooks] as const, ...(hooks?.holds ?? []).map((list) => [`hooks.${list.name}`, list] as const)];
  return Object.fromEntries(all.flatMap(([where, part]) => (part?.holds?.length === 0 ? [[where, text.slice(part.start, part.end)]] : [])));
}

/**
 * The text without the hooks that `ours` knows, nor the groups, lists and `hooks` that held nothing else, save those that
 * were there with nothing in them before ours came (`empty`). A person may have put a hook of theirs in a group of ours:
 * that one stays, and the group with it.
 */
export function withoutHooks(text: string, ours: (hook: unknown) => boolean, empty: Readonly<Record<string, string>> = {}): string {
  let out = text;
  for (;;) {
    const whole = partsOf(out);
    const hooks = named(whole, "hooks");
    const found = hooks && [...hooksIn(out, hooks)].find(({ value }) => ours(value));
    if (!found) return out;
    const { list, group, among, hook } = found;
    const emptied = (part: Part, was: string): string => out.slice(0, part.start) + was + out.slice(part.end);
    const [noList, noHooks] = [empty[`hooks.${list.name}`], empty.hooks];
    if (among.holds!.length > 1) out = withoutEntry(out, among, hook);
    else if (list.holds!.length > 1) out = withoutEntry(out, list, group);
    else if (noList !== undefined) out = emptied(list, noList);
    else if (hooks.holds!.length > 1) out = withoutEntry(out, hooks, list);
    else out = noHooks === undefined ? withoutEntry(out, whole, hooks) : emptied(hooks, noHooks);
  }
}
