/**
 * A setting's new value as it was typed, read as the kind of thing the setting holds.
 *
 * One reading, which the question shows and the file is given. A value that could be read two ways is refused rather
 * than guessed, and so is one a person could not read for certain in a question: a line break, a character nobody
 * sees, or a quote, which looks like the end of the value and lets the words after it pass for the question's own.
 */

import { redact } from "@nouride/secrets";
import { clip } from "@nouride/shared";
import type { TomlValue } from "@/modules/config/edit.ts";
import { withinBounds } from "@/modules/config/schema.ts";
import { allowedWords, type SettingField } from "./fields.ts";

export type TypedValue = { value: TomlValue } | { refused: string };

const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Control and format characters, line ends, every space but the plain one, a quote and a backtick; and what is drawn as
 * nothing: every character Unicode lets a font leave out (a filler, a variation selector), and three it counts as
 * symbols that show nothing all the same (a Braille cell with no dots, an object's place, a note with no head).
 */
const UNREADABLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\uFFFC\u{1D159}"`]|[^\S ]/u;

/** What is part of an emoji a person sees: the joiner inside one of several (a family, a flag), and the selector that colours one (a heart, a number in its key). */
const JOINED = /(?<=[\p{Extended_Pictographic}\u{FE0F}\u{1F3FB}-\u{1F3FF}])\u200D(?=\p{Extended_Pictographic})|(?<=\p{Extended_Pictographic})\uFE0F|(?<=[0-9#*])\uFE0F(?=\u20E3)/gu;

/** `typed` as this setting's value, or why it is not one, naming the setting and what it takes. */
export function typedValue(field: SettingField, typed: string): TypedValue {
  const text = typed.trim();
  // The name of a secret: what was typed may be the secret, so it is not said back.
  if (field.secretRef) return readable(text) ? { value: text } : { refused: `${field.path} takes ${allowedWords(field)}` };
  const not = { refused: `${field.path} takes ${allowedWords(field)}, not ${JSON.stringify(clip(redact(text).text, 80))}` };
  if (field.type === "boolean") return text === "true" || text === "false" ? { value: text === "true" } : not;
  if (field.type === "number") {
    const value = NUMBER.test(text) ? Number(text) : Number.NaN;
    const bounds = { min: field.minimum ?? 0, ...(field.maximum === undefined ? {} : { max: field.maximum }), integer: field.integer !== false };
    return withinBounds(value, bounds) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? { value } : not;
  }
  if (field.type === "string[]" || field.type === "table[]") return listed(field, text) ?? not;
  if (field.enum && !field.enum.includes(text)) return not;
  return holdsASecret(text) ?? (readable(text) ? { value: text } : hidden(field));
}

/** A list, written as JSON: of texts, or of a provider and a model each, which is every list of tables a key changes. */
function listed(field: SettingField, text: string): TypedValue | null {
  let items: unknown;
  try {
    items = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(items)) return null;
  const texts = field.type === "string[]" ? items : items.flatMap((item) => pairOf(item) ?? [null]);
  if (!texts.every((one): one is string => typeof one === "string" && one.trim() !== "")) return null;
  const refused = texts.map((one) => holdsASecret(one) ?? (readable(one) ? null : hidden(field))).find((why) => why !== null);
  if (refused) return refused;
  if (field.type === "string[]") return { value: texts.map((one) => one.trim()) };
  return { value: (items as { provider: string; model: string }[]).map(({ provider, model }) => ({ provider: provider.trim(), model: model.trim() })) };
}

/** The two texts of `{ provider, model }`; null for a table with any other key, or without one of the two. */
function pairOf(item: unknown): unknown[] | null {
  if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
  const { provider, model, ...more } = item as Record<string, unknown>;
  return Object.keys(more).length === 0 ? [provider, model] : null;
}

function readable(text: string): boolean {
  return !UNREADABLE.test(text.replace(JOINED, ""));
}

function hidden(field: SettingField): { refused: string } {
  return { refused: `${field.path} is asked about in one line a person reads, so it is not given a line break, a quote, a backtick or a character that is not seen. A person can write such a value on the dashboard` };
}

/** A setting's value is in the file, the question and the audit log for good: no place for a credential. */
function holdsASecret(text: string): { refused: string } | null {
  return redact(text).text === text ? null : { refused: "That value looks like it holds a credential, and a setting is kept in a file, in the question and in the audit log. Keep it as a secret, and name the secret where a setting takes a name" };
}
