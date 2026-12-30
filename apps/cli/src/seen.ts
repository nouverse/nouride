/**
 * What a daemon's answer holds of others' words, written out before a terminal draws it: a skill's text from a hub, a
 * catalog's entry, a stranger's name. A terminal does as a carriage return and an escape sequence in it say, so a skill
 * could rub out its own line, the command in it, on the screen where somebody reads it to approve it.
 */

import { writtenOut } from "@nouride/shared";

/** The answer with every text in it written out (`writtenOut`), a line break of another system's kind as a line break. */
export function seen<T>(answer: T): T {
  if (typeof answer === "string") return writtenOut(answer.replaceAll("\r\n", "\n")) as T;
  if (Array.isArray(answer)) return answer.map((one) => seen(one)) as T;
  if (answer && typeof answer === "object") return Object.fromEntries(Object.entries(answer).map(([key, one]) => [key, seen(one)])) as T;
  return answer;
}
