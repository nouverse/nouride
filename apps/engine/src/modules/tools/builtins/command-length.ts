/**
 * How long a command may be, told before anything reads it.
 *
 * Linux takes 131,071 bytes of one word given to a program, and a shell's line is one word, with a few of ours beside
 * it. A longer one never ran, and still everything a gate asks of a command was asked of it first.
 */

const LONGEST = 128_000;

/** Why a command, or what is typed into a program at once, is too long to be taken, or null. */
export function tooLong(field: "command" | "input", value: unknown): string | null {
  const text = typeof value === "string" ? value : Array.isArray(value) ? value.join(" ") : "";
  if (text.length <= LONGEST / 4 || new TextEncoder().encode(text).length <= LONGEST) return null;
  return `\`${field}\` is too long: a system takes about ${LONGEST.toLocaleString("en-US")} bytes at once. Put the long part in a file first, and use that file`;
}
