/**
 * The kept facts that something about to be written comes near to: what it may say again in other words, take the place
 * of, or disagree with. What each pair comes to is the model's to say (`weigh.ts`); with none near, it is not asked.
 *
 * By meaning where semantic search is on. Two sentences with nothing in common score 0.5 under one embedding model and
 * 0.1 under another, so no score means anything by itself: a few sentences about nobody are embedded beside the new
 * fact, and a kept one is near when it stands well above them. By shared words where search by meaning is off or cannot
 * be asked, and there the model that files the conversation helps: it names the kept fact its new one is closest to.
 *
 * Nothing here decides who may read what: the caller hands over only facts it may compare.
 */

import type { Fact } from "./profile.ts";
import { factId } from "./index-sync.ts";
import { factText, similarity, vectorsFor, type Semantic } from "./semantic.ts";
import { queryTerms, sharedWords, textHash } from "./terms.ts";

/** Something about to be written about `subject`, and the kept facts it may be compared with. */
export interface Told {
  subject: string;
  section: string;
  text: string;
  /** The kept fact the model that filed the conversation called closest, by its number. */
  closest?: number;
  among: readonly Fact[];
}

/** Kept facts one new fact is weighed against, at most. */
const NEAREST = 3;
/**
 * How far above the sentences about nobody a kept fact stands, of the way from them to the same words. Measured with
 * bge-m3 over 82 made-up pairs: at 0.25 all 31 that say the same or replace one another, 14 of 16 that contradict each
 * other, and none of the five with nothing in common.
 */
const NEAR = 0.25;
const STRANGERS = ["Home: The hallway carpet is green.", "Health: Broke an arm while skiing in 2009.", "Travel: Flew to Lisbon with two suitcases.", "Music: Sings in a choir."];
/** Kept facts given a vector here at most, when the night has not reached them yet: the rest are compared by their words. */
const MADE_HERE = 40;

/** Words that are in every fact and tell none from another. */
const EVERYWHERE = new Set("has have had uses use used likes like prefers prefer wants want plans plan works work lives live goes go takes take keeps keep gets get does do did will can may every each day one two new old now since and".split(" "));
/** Of the shorter fact's words, the share the other has too: alone, and beside vectors, where it only adds what those miss. */
const WORDS_ALONE = 1 / 3;
const WORDS_BESIDE_MEANING = 1 / 2;

const rootsOfFact = (text: string): Set<string> => new Set(queryTerms(text).filter((word) => !EVERYWHERE.has(word)));

function sharedPart(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const shorter = Math.min(a.size, b.size);
  return shorter ? sharedWords(a, b) / shorter : 0;
}

/** For each new fact, how near a kept one of its own is by meaning, or null when no vector can be had. One with no vector is 0. */
async function byMeaning(semantic: Semantic, told: readonly Told[], now: number): Promise<((n: number, fact: Fact) => number) | null> {
  const { model } = semantic.embedder;
  const held = semantic.vectors.of(model);
  const missing = new Map<string, string>();
  for (const one of told) {
    for (const fact of one.among) {
      const id = factId(one.subject, fact.text);
      if (missing.size < MADE_HERE && !held.has(id)) missing.set(id, factText(fact));
    }
  }
  const made = await vectorsFor(semantic.embedder, [...STRANGERS, ...told.map(factText), ...missing.values()]);
  if (!made) return null;
  const strangers = made.slice(0, STRANGERS.length);
  const news = made.slice(STRANGERS.length, STRANGERS.length + told.length);
  const kept = made.slice(STRANGERS.length + told.length);
  // Kept as the night's own catch-up keeps them, so the next conversation finds them made.
  semantic.vectors.put([...missing].map(([item, text], i) => ({ item, vector: kept[i]!, hash: textHash(text) })), model, now);
  const vectors = semantic.vectors.of(model);
  const floors = news.map((vector) => strangers.reduce((sum, stranger) => sum + similarity(vector, stranger), 0) / strangers.length);
  return (n, fact) => {
    const vector = vectors.get(factId(told[n]!.subject, fact.text));
    return vector ? (similarity(news[n]!, vector) - floors[n]!) / (1 - floors[n]!) : 0;
  };
}

/** For each of `told`, the kept facts it comes near to, the nearest first. */
export async function nearestTo(deps: { semantic?: Semantic; now: () => number }, told: readonly Told[]): Promise<Fact[][]> {
  if (told.every((one) => one.among.length === 0)) return told.map(() => []);
  const meaning = deps.semantic ? await byMeaning(deps.semantic, told, deps.now()) : null;
  return told.map((one, n) => {
    const mine = rootsOfFact(one.text);
    return one.among
      .map((fact) => {
        const words = sharedPart(mine, rootsOfFact(fact.text));
        const near = meaning?.(n, fact) ?? 0;
        const named = one.closest === fact.n;
        return { fact, near: named || near >= NEAR || words >= (meaning ? WORDS_BESIDE_MEANING : WORDS_ALONE), rank: (named ? 2 : 0) + Math.max(near, words) };
      })
      .filter((candidate) => candidate.near)
      .sort((a, b) => b.rank - a.rank)
      .slice(0, NEAREST)
      .map((candidate) => candidate.fact);
  });
}
