/** An escape of JSON's: half of a character by its number, as `JSON.stringify` writes one, or any other, passed over whole. */
const ESCAPES = /\\(?:u(d[89a-f][0-9a-f]{2})|[^])/g;

/**
 * A value as JSON for another program to read.
 *
 * A text cut through an emoji ends in half of a character, which `JSON.stringify` writes by its number. A reader that
 * takes whole characters alone, as model providers, Telegram and programs in Rust are, then refuses all it was sent: a
 * conversation of a hundred messages for one of them cut in the wrong place. The half is written as the sign for an
 * unreadable character instead.
 */
export function toJson(value: unknown): string {
  const json = JSON.stringify(value);
  return json.includes("\\ud") ? json.replace(ESCAPES, (escape: string, half?: string) => (half ? "\\ufffd" : escape)) : json;
}
