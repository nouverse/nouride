/** Which kept facts a new one comes near to (`modules/memory/near.ts`): by meaning, by words, and what is made on the way. */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { factId } from "@/modules/memory/index-sync.ts";
import { nearestTo, type Told } from "@/modules/memory/near.ts";
import type { Fact } from "@/modules/memory/profile.ts";
import { household, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => {
  h = await household();
});
afterEach(() => h.close());

const fact = (n: number, text: string, section = "Work"): Fact => ({ n, section, text, readers: { people: ["gading"] } });
const told = (text: string, among: Fact[], more: Partial<Told> = {}): Told => ({ subject: "gading", section: "Work", text, among, ...more });
const numbers = (near: Fact[][]) => near.map((facts) => facts.map((one) => one.n));

/**
 * A model of meaning: every text has a direction of its own and as much in common with any other as `floor` says, and
 * one that has a word of `leans` leans that far towards what the word is about. No two texts here share a word.
 */
function meaning(floor: number, leans: Record<string, [about: string, much: number]>) {
  const asked: string[] = [];
  const names: string[] = [];
  const axis = (name: string) => (names.includes(name) ? names.indexOf(name) : names.push(name) - 1);
  const embed = async (texts: string[]) => {
    asked.push(...texts);
    return texts.map((text) => {
      const [about, part] = Object.entries(leans).find(([word]) => text.includes(word))?.[1] ?? ["", 0];
      const vector = Array.from({ length: 80 }, () => 0);
      vector[0] = Math.sqrt(floor);
      if (about) vector[1 + axis(about)] = Math.sqrt(1 - floor) * part;
      vector[20 + (axis(`own ${text}`) % 60)] = Math.sqrt(1 - floor) * Math.sqrt(1 - part * part);
      return vector;
    });
  };
  return { asked, semantic: { vectors: h.vectors, embedder: { model: `floor/${floor}@80`, embed } } };
}

/** One word in common: of three in the first kept fact, of four in the second. */
const THIRD = { told: "Peanuts were served at the harbour party last summer.", kept: [fact(1, "Is allergic to peanuts and shellfish."), fact(2, "Is allergic to peanuts, shellfish and pollen.")] };

describe("by meaning", () => {
  test("a fact is near where it stands out from sentences about nobody, whatever two unrelated ones score under the model", async () => {
    for (const floor of [0.1, 0.5]) {
      const { semantic } = meaning(floor, { Alpha: ["job", 0.9], Beta: ["job", 0.35], Gamma: ["job", 0.2], Epsilon: ["job", 0.9] });
      const kept = [fact(1, "Alpha"), fact(2, "Beta"), fact(3, "Gamma"), fact(4, "Delta")];
      // Of the way from nothing in common to the same words: 0.81, 0.32, 0.18 and none.
      expect([floor, numbers(await nearestTo({ semantic, now: () => 0 }, [told("Epsilon", kept)]))]).toEqual([floor, [[1, 2]]]);
    }
  });

  test("the three nearest at most, the nearest first, each new fact among its own", async () => {
    const { semantic } = meaning(0.5, { Alpha: ["job", 1], Beta: ["food", 1], Gamma: ["job", 1], Kepta: ["job", 0.5], Keptb: ["job", 0.9], Keptc: ["job", 0.7], Keptd: ["job", 0.8], Kepte: ["food", 0.6] });
    const jobs = ["Kepta", "Keptb", "Keptc", "Keptd"].map((text, i) => fact(i + 1, text));
    const near = await nearestTo({ semantic, now: () => 0 }, [told("Alpha", jobs), told("Beta", [...jobs, fact(5, "Kepte")]), told("Gamma", [])]);
    expect(numbers(near)).toEqual([[2, 4, 3], [5], []]);
  });

  test("what it embeds of the kept facts is kept as the night keeps it, and not embedded again", async () => {
    const { semantic, asked } = meaning(0.5, {});
    const kept = [fact(1, "Alpha"), fact(2, "Beta")];
    await nearestTo({ semantic, now: () => 7 }, [told("Gamma", kept)]);
    expect(asked.filter((text) => /Alpha|Beta/.test(text))).toEqual(["Work: Alpha", "Work: Beta"]);
    expect([...h.vectors.hashes(semantic.embedder.model).keys()].sort()).toEqual(kept.map((one) => factId("gading", one.text)).sort());
    asked.length = 0;
    await nearestTo({ semantic, now: () => 8 }, [told("Delta", kept)]);
    expect(asked.some((text) => /Alpha|Beta/.test(text))).toBe(false);
    // Forty of them at most: the rest of a long profile is the night's, and is compared by its words until then.
    asked.length = 0;
    const many = Array.from({ length: 60 }, (_, i) => fact(i + 1, `Filler${i}`));
    const near = await nearestTo({ semantic, now: () => 9 }, [told("Filler59 again", many)]);
    expect(asked.filter((text) => /^Work: Filler\d+$/.test(text))).toHaveLength(40);
    expect(numbers(near)).toEqual([[60]]);
  });

  test("a model that cannot be asked leaves it to the words, and with nothing kept it is not asked", async () => {
    let calls = 0;
    const semantic = { vectors: h.vectors, embedder: { model: "down/none@80", embed: async () => ((calls += 1), null) } };
    expect(numbers(await nearestTo({ semantic, now: () => 0 }, [told("Is a designer at Acme.", [fact(1, "Works for Acme as a designer."), fact(2, "Is allergic to peanuts.")])]))).toEqual([[1]]);
    expect(calls).toBe(1);
    expect(await nearestTo({ semantic, now: () => 0 }, [told("Is a designer at Acme.", [])])).toEqual([[]]);
    expect(calls).toBe(1);
    // As many of them as with no such model at all; beside vectors it takes half.
    expect(numbers(await nearestTo({ semantic, now: () => 0 }, [told(THIRD.told, THIRD.kept)]))).toEqual([[1]]);
    expect(numbers(await nearestTo({ semantic: meaning(0.5, {}).semantic, now: () => 0 }, [told(THIRD.told, THIRD.kept)]))).toEqual([[]]);
  });
});

describe("by words", () => {
  const near = async (text: string, among: Fact[], more: Partial<Told> = {}) => numbers(await nearestTo({ now: () => 0 }, [told(text, among, more)]))[0];

  test("a third of the shorter one's own words, and none of those every fact has", async () => {
    expect(await near("Has a daughter named Mia.", [fact(1, "Mia is the elder daughter, born in Medan."), fact(2, "Has a car and has a bicycle."), fact(3, "Likes and wants what works.")])).toEqual([1]);
    expect(await near("The spare key hangs beside the meter in the hall.", [fact(1, "The meter is read in March by the landlord's office."), fact(2, "A spare key is with the neighbour.")])).toEqual([2]);
    expect(await near(THIRD.told, THIRD.kept)).toEqual([1]);
  });

  test("the one the filing model calls closest is near without a word in common, and stands first", async () => {
    const kept = [fact(1, "Works for Acme as a designer."), fact(2, "Draws screens for a living.")];
    expect(await near("Is a designer at Acme.", kept, { closest: 2 })).toEqual([2, 1]);
    expect(await near("Is a designer at Acme.", kept, { closest: 9 })).toEqual([1]);
  });
});
