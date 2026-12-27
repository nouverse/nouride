/**
 * A question an agent asked, in two parts: the question itself, which it writes in the first line, and what it says
 * after. A card, a notice and a list have room for the first alone; a mission's page draws the first as a heading and
 * the rest, with its Markdown, under it.
 */

import { plainLine } from "./markdown/plain";

/** As much of a first line as reads as one: a question written as a single paragraph is its first sentence, or a cut. */
const LINE_CHARS = 200;

export interface QuestionParts {
  /** In one line, with no mark of Markdown left in it. */
  first: string;
  /** As it was written; empty where the first line says all of it. */
  rest: string;
}

const FENCE = /^\s{0,3}(?:`{3,}|~{3,})/;
const TITLE = /^\s{0,3}(?:#{1,6}\s|(\*\*|__).*\1\s*$)/;
/** The other half of a sentence broken over two lines: small letters, and not an option ("b) wait"). */
const GOES_ON = /^\s*\p{Ll}(?![.)]\s)/u;

/** Where the line that begins at `at` ends: an agent that wraps its text breaks one sentence over several. */
function endOf(lines: readonly string[], at: number): number {
  let to = at;
  while (!TITLE.test(lines[at]!) && !/[.!?…:;]\W*$/u.test(lines[to]!) && GOES_ON.test(lines[to + 1] ?? "")) to += 1;
  return to;
}

/** The first sentence of a line, where there is more after it. A name in quotes is read past whole, whatever it ends in. */
function sentenceOf(line: string): string | null {
  const sentence = /^(?:"[^"]*"|[^"])*?[.!?](?=\s+\S)/su.exec(line)?.[0];
  return sentence && sentence.length <= LINE_CHARS ? sentence : null;
}

export function questionParts(question: string): QuestionParts {
  const whole = question.trim();
  const lines = whole.split("\n");
  const at = lines.findIndex((line) => plainLine(line) !== "");
  if (at < 0) return { first: whole, rest: "" };
  const inCode = lines.slice(0, at).some((one) => FENCE.test(one));
  const to = inCode ? at : endOf(lines, at);
  const written = lines.slice(at, to + 1).join(" ");
  const under = lines.slice(to + 1);
  const line = plainLine(written);
  // Inside a block of code, or longer than a heading: what is under the first line is all of it, so nothing is lost.
  if (line.length > LINE_CHARS) {
    const sentence = sentenceOf(line);
    if (sentence) return { first: sentence, rest: written.startsWith(sentence) && !inCode ? [written.slice(sentence.length), ...under].join("\n").trim() : whole };
    const cut = line.slice(0, LINE_CHARS);
    return { first: `${cut.slice(0, Math.max(cut.lastIndexOf(" "), LINE_CHARS / 2)).trimEnd()}…`, rest: whole };
  }
  return { first: line, rest: inCode ? whole : under.join("\n").trim() };
}

/** The question on one line, for a card, a notice and a list. */
export function questionLine(question: string): string {
  return questionParts(question).first;
}
