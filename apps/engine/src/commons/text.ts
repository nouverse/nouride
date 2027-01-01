/**
 * Text and what is syntax in it: put into a regular expression or a SQL `LIKE` pattern as itself, and a Markdown heading
 * read.
 *
 * One copy each. The router, the gateway rename and the memory rename each had their own `escapeRegex`, and two
 * stores their own `likeLiteral` — identical today, and a fix to one would have reached none of the others.
 */

/** `value` matched as itself inside a `RegExp`. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `text` in a Markdown block whose fence is longer than any run of backticks in it, so that none closes it early. */
export function fenced(text: string): string[] {
  const fence = "`".repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((run) => run.length + 1)));
  return [fence, text, fence];
}

/** What a line says as a Markdown heading, and how deep, or null. The signs that may close it are no part of it; the one of `# C#` is. */
export function headingIn(line: string): { level: number; words: string } | null {
  const opens = /^ {0,3}(#{1,6})[ \t]+(?=\S)/.exec(line);
  const words = opens && line.slice(opens[0].length).trimEnd().replace(/(?<!\s)\s+#+$/, "");
  return words && !/^#+$/.test(words) ? { level: opens[1]!.length, words } : null;
}

/** `text` matched as itself inside a `LIKE … ESCAPE '\'` pattern: someone searching for `100%` means it. */
export function likeLiteral(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
