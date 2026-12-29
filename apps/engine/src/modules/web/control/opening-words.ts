/**
 * The first words a person would read of a long answer: what a list shows of what came of a piece of work. An agent
 * writes Markdown, and its first line is often a heading, a table's head or "Here is what I found:", which says nothing
 * of what it found.
 */

import { clip } from "@nouride/shared";

/** A line that is no sentence: a heading, bold words alone on theirs, a table's row, a rule, a picture. */
const NOT_PROSE = /^(#{1,6}\s|\*\*[^*]+\*\*:?$|__[^_]+__:?$|\||[-*_=]{3,}$|!\[)/;

/** A line without the marks Markdown draws with, and a list's bullet or number off its front. */
function unmarked(line: string): string {
  return line
    .replace(/^(>\s*)+/, "")
    .replace(/^([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
    .replace(/!?\[([^[\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/(^|[\s(])[*_](\S[^*_]*)[*_](?=[\s).,:;!?]|$)/g, "$1$2")
    .trim();
}

/** Each paragraph of prose in it, in order, as plain words: code left out, and what only draws. */
function paragraphs(text: string): string[] {
  return text
    .replace(/```[\s\S]*?(```|$)/g, "\n\n")
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "" && !NOT_PROSE.test(line))
        .map(unmarked)
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " "),
    )
    .filter(Boolean);
}

/** Its first paragraph, cut at `max`; one that only leads up to the next ("Here is what I found:") goes on into it. */
export function openingOf(text: string, max = 300): string {
  let opening = "";
  for (const paragraph of paragraphs(text)) {
    opening = opening ? `${opening} ${paragraph}` : paragraph;
    if (!opening.endsWith(":")) break;
  }
  // Nothing but a table, a heading or code: its words as they are, which is more than none.
  return clip(opening || unmarked(text.replace(/\s+/g, " ").trim()), max);
}

/** Its newest paragraph: of an answer still being written, what it says now. Empty where it said nothing yet. */
export function newestOf(text: string, max = 300): string {
  return clip(paragraphs(text).at(-1) ?? "", max);
}
