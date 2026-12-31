/**
 * What a fact's line says of it after its words: that another one disagrees with it, and the day it was last found
 * still true.
 *
 * ```markdown
 * - Works at Acme as a designer. (in doubt 7f2a) ([[one conversation]]) {alex}
 * - Works at Globex as a designer. (in doubt 7f2a) ([[another]]) {alex}
 * - Wants to learn the piano. (still true on YYYY-MM-DD) ([[a third]]) {alex}
 * ```
 *
 * Two facts in doubt carry the same four characters: that is how each names the other. On the line, and not in a file
 * of its own, so every rule that holds for a fact holds for its mark: an Undo of the profile brings back both, deleting
 * a conversation takes them, and a person who opens the file reads them. A mark whose other half is gone asks nothing
 * any more: it is not read as one, and the next change to the file takes it off (`profile.ts:withoutLoneMarks`).
 *
 * Pure.
 */

import { cutAtWord } from "@nouride/shared";
import type { Fact, Readers } from "./profile.ts";
import { textHash } from "./terms.ts";
import { SHARED } from "./vault.ts";

/** What a line says of its fact beside the words, its conversations and its readers. */
export interface FactMarks {
  /** One for each fact it is in doubt with: the four characters both lines carry. */
  doubts?: string[];
  /** The last day a conversation or a person said it still holds. */
  still?: string;
}

const DOUBTS = /^(.*\S)\s+\(in doubt ([0-9a-f]{4}(?:, [0-9a-f]{4})*)\)$/;
const STILL = /^(.*\S)\s+\(still true on (\d{4}-\d{2}-\d{2})\)$/;

/** A line's words without the marks that end them. Marks with no words before them are the words. */
export function readMarks(raw: string): { text: string } & FactMarks {
  const doubted = DOUBTS.exec(raw);
  const said = STILL.exec(doubted?.[1] ?? raw);
  return {
    text: said?.[1] ?? doubted?.[1] ?? raw,
    ...(doubted ? { doubts: doubted[2]!.split(", ") } : {}),
    ...(said ? { still: said[2]! } : {}),
  };
}

/** The marks as they stand after the words, or nothing. */
export function renderMarks(marks: FactMarks): string {
  return `${marks.still ? ` (still true on ${marks.still})` : ""}${marks.doubts?.length ? ` (in doubt ${marks.doubts.join(", ")})` : ""}`;
}

/** Who reads a fact, as one value to compare. Kept to direct chats is an audience of its own, and so is a line written by hand. */
export const readersKey = (readers: Readers | undefined): string =>
  readers ? `${[...readers.people].sort().join(",")}|${readers.chat ?? ""}|${readers.direct ? "direct" : ""}` : "written by hand";

/**
 * Whether two facts of one subject are read by the same people in the same places, and so may be compared, joined or
 * shown side by side. What `shared.md` holds is read by everyone, whatever its lines say of where they came from.
 */
export function readTogether(subject: string, a: { readers?: Readers }, b: { readers?: Readers }): boolean {
  return subject === SHARED || readersKey(a.readers) === readersKey(b.readers);
}

/** The facts this one is in doubt with, among its subject's: those that carry the same mark and have the same readers. */
export function inDoubtWith<T extends Pick<Fact, "text" | "doubts" | "readers">>(subject: string, fact: Pick<Fact, "text" | "doubts" | "readers">, facts: readonly T[]): T[] {
  const marks = fact.doubts;
  if (!marks?.length) return [];
  return facts.filter((other) => other.text !== fact.text && other.doubts?.some((mark) => marks.includes(mark)) === true && readTogether(subject, fact, other));
}

/** How much of the other fact's words a line in doubt quotes. */
const OTHER_MAX = 160;

/** What an agent is told of a fact besides its words. */
export interface ToldMarks {
  /** The last day a conversation or a person said it still holds. */
  still?: string;
  /** What each fact it is in doubt with says instead. */
  doubt?: string[];
}

/** A fact's marks as an agent is told them: with the other's words, which the four characters on its line only point to. */
export function toldMarks<T extends Pick<Fact, "text" | "doubts" | "readers">>(subject: string, fact: T & FactMarks, among: readonly T[]): ToldMarks {
  const others = inDoubtWith(subject, fact, among);
  return { ...(fact.still ? { still: fact.still } : {}), ...(others.length ? { doubt: others.map((other) => other.text) } : {}) };
}

/** Before what the other fact says, in the words an agent reads. */
const OTHER_SAYS = "(in doubt: another record says ";

/** A fact as an agent reads it, wherever it does. */
export function factTold(fact: { text: string } & ToldMarks): string {
  const others = fact.doubt?.map((other) => `"${cutAtWord(other, OTHER_MAX)}"`).join(" and ");
  return `${fact.text}${renderMarks({ ...(fact.still ? { still: fact.still } : {}) })}${others ? ` ${OTHER_SAYS}${others})` : ""}`;
}

/** The words of a fact an agent names the way it read it (`factTold`). */
export function factNamed(told: string): string {
  const named = told.trim();
  const from = named.endsWith('")') ? named.indexOf(OTHER_SAYS) : -1;
  return readMarks(from > 0 ? named.slice(0, from).trimEnd() : named).text;
}

/** The mark two facts in doubt get: from their words, so the same two get the same one, and none a line in the file has already. */
export function markFor(a: string, b: string, taken: ReadonlySet<string>): string {
  const pair = [a, b].sort().join("\n");
  for (let n = 0; ; n += 1) {
    const mark = textHash(`${n}\n${pair}`).slice(0, 4);
    if (!taken.has(mark)) return mark;
  }
}
