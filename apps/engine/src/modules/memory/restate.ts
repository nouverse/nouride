/**
 * Whether a fact told now is one already kept, told again.
 *
 * Mostly the same words is the same fact, but for two that differ by whom or what they are about: "Mia takes piano
 * lessons on Mondays" and "Tom takes piano lessons on Mondays" share four words of six, and the second was kept in the
 * place of the first. Such a pair is told apart by a word each has and the other lacks, in what the sentence is about
 * (the words before its verb) or as a name anywhere in it: a cat named Miko and one named Luna, vitamin C and vitamin D.
 * An amount, a time, an address or a weekday that differs is the same fact, newer. And two of which one says no are
 * two: "not" is a word no search looks for, so "Not allergic to nuts" had every word of "Allergic to nuts" and was
 * passed over as known.
 *
 * Facts are written in English (`pass-prompt.ts`), which is what makes a capital letter and the ending of a verb worth
 * reading. Read wrongly, one fact stands twice until the profile is tidied (`consolidate.ts`); taken for one, a fact is
 * gone.
 *
 * Pure.
 */

import { overlapOf, sharedWords, stemsOfFact, tokens, wordSet } from "./terms.ts";

/** A verb as facts use one: `is`, `has`, `takes`, `moved`. */
const VERB = /^(?:is|are|was|were|has|have|had|will|can|does|do|did|[a-z]{2,}[a-rt-z]s|[a-z]{2,}ed)$/;
/** Capitals that say when, not who or what. */
const WHEN = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|january|february|march|april|may|june|july|august|september|october|november|december|am|pm)$/i;
/** Whoever the sentence before was about. */
const PRONOUN = /^(?:he|she|they|his|her|hers|their|theirs|its)$/i;

/** A text's sentences as words, a possessive read as whose it is. */
const sentences = (text: string): string[][] => text.split(/[.!?;]\s+/).map((sentence) => sentence.replace(/['’]s\b/g, "").match(/[\p{L}\p{N}]+/gu) ?? []);

/** What the text is about: the words before its first verb, none where the verb comes first ("Owns a MacBook"). */
function subject(text: string): Set<string> {
  const words = sentences(text)[0] ?? [];
  const verb = (at: number) => VERB.test(at === 0 ? (words[0] ?? "").toLowerCase() : (words[at] ?? ""));
  const from = verb(1) ? 1 : verb(0) ? 0 : words.findIndex((_, at) => at > 1 && verb(at));
  const about = words.slice(0, from < 0 ? 1 : from).filter((word) => !PRONOUN.test(word));
  return new Set(tokens(about.join(" ")));
}

/** The names in a text: a capital that no sentence begins with, one letter alone among them. */
function names(text: string): Set<string> {
  const found = sentences(text).flatMap((words) => words.slice(1).filter((word) => /\p{Lu}/u.test(word) && !WHEN.test(word)));
  return new Set(found.map((name) => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()));
}

const lacks = (all: ReadonlySet<string>, some: ReadonlySet<string>): boolean => [...some].some((word) => !all.has(word));

/** What turns a sentence round. */
const DENIES = /\b(?:not|no|never|cannot|nor|neither|without)\b|n['’]t\b/i;

/** What a sentence says is not so, or no more. */
const NOT_SO = new RegExp(`${DENIES.source}|\\bused to\\b`, "i");

/** What a text says plainly, and what it says no to: the words after a "not", to the end of its sentence or a "but". */
function saidAndDenied(text: string): { said: Set<string>; denied: Set<string> } {
  const parts = text.split(/[.!?;](?=\s|$)|\bbut\b/i).map((part) => [part, part.search(NOT_SO)] as const);
  const words = (of: (part: string, no: number) => string) => stemsOfFact(parts.map(([part, no]) => of(part, no)).join(". "));
  const said = words((part, no) => (no < 0 ? part : part.slice(0, no)));
  // "Does not eat pork but eats fish" says no to pork, and not to eating.
  return { said, denied: words((part, no) => (no < 0 ? "" : part.slice(no).replace(NOT_SO, ""))).difference(said) };
}

/** What a text comes from, and what it goes to: the word after each, where it is not after both. */
function fromAndTo(text: string): { from: Set<string>; to: Set<string> } {
  const after = (word: string) => new Set([...text.toLowerCase().matchAll(new RegExp(String.raw`\b${word} (?:(?:the|an?|his|her|their|its) )?([\p{L}\p{N}]+)`, "gu"))].map((found) => found[1]!));
  const [from, to] = [after("from"), after("to")];
  return { from: from.difference(to), to: to.difference(from) };
}

/**
 * Whether one of two says no to what the other says, or goes the other way: "Eats pork" and "Does not eat pork", "Moved
 * from Bandung to Jakarta" and "Moved from Jakarta to Bandung". Not "Vegetarian" and "Does not eat meat".
 */
export function turnedRound(a: string, b: string): boolean {
  const [one, other] = [saidAndDenied(a), saidAndDenied(b)];
  const [there, back] = [fromAndTo(a), fromAndTo(b)];
  return sharedWords(one.said, other.denied) + sharedWords(one.denied, other.said) + sharedWords(there.from, back.to) + sharedWords(there.to, back.from) > 0;
}

/** Whether each names something the other does not, or one denies and the other does not: two facts, however alike their words. */
export function aboutOthers(a: string, b: string): boolean {
  if (DENIES.test(a) !== DENIES.test(b)) return true;
  const [subjectA, subjectB, namesA, namesB] = [subject(a), subject(b), names(a), names(b)];
  return (lacks(subjectA, subjectB) && lacks(subjectB, subjectA)) || (lacks(namesA, namesB) && lacks(namesB, namesA));
}

/** How far two facts are one told twice: how much of their wording is shared, and 0 for two facts. */
export function likeness(a: string, b: string): number {
  return aboutOthers(a, b) ? 0 : overlapOf(wordSet(a), wordSet(b));
}

/** Whether a fact told again says a number or a name the kept one does not: worth its place, though nearly every word is the same. */
export function saysMore(told: string, kept: string): boolean {
  const had = wordSet(kept);
  return [...wordSet(told)].some((word) => /\p{N}/u.test(word) && !had.has(word)) || lacks(names(kept), names(told));
}
