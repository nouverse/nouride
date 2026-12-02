/**
 * Fusing the keyword and the meaning rankings. The exact-match bonus was three rankings' worth: a
 * keyword-only hit at second place outranked an item both rankings put near the top. In shares of a first
 * place, the two properties it is for both hold.
 */

import { describe, expect, test } from "bun:test";
import { fuse, strengthsOf } from "@/modules/memory/semantic.ts";

/** A ranking with `item` at `rank`, the places before it filled. */
const at = (item: string, rank: number, prefix: string) => [...Array.from({ length: rank }, (_, i) => `${prefix}${i}`), item];

describe("the exact-match bonus", () => {
  test("an exact hit in the keyword top three outranks an item only meaning found, its first included", () => {
    for (const rank of [0, 1, 2]) {
      const score = fuse([at("exact", rank, "w"), at("meant", 0, "m")], { exact: at("exact", rank, "w") });
      expect(score.get("exact")!, `keyword rank ${rank}`).toBeGreaterThan(score.get("meant")!);
    }
  });

  test("an item both rankings place in their top three outranks one found by either alone, bonus and all", () => {
    // The agreed item as low as it can be and still be in both top threes; the lone hit above it.
    for (const lone of [0, 1]) {
      const words = at("agreed", 2, "w");
      words[lone] = "keyword-only";
      const meaning = at("agreed", 2, "m");
      const score = fuse([words, meaning], { exact: words });
      expect(score.get("agreed")!, `keyword-only at ${lone}`).toBeGreaterThan(score.get("keyword-only")!);
    }
  });
});

describe("what a place is worth, by how strong the match is", () => {
  test("with no strengths given, every place counts whole, as it did", () => {
    expect(fuse([["a", "b"]])).toEqual(fuse([["a", "b"]], { strengths: [undefined] }));
    expect(fuse([["a", "b"]]).get("b")! / fuse([["a", "b"]]).get("a")!).toBeCloseTo(61 / 62, 10);
  });

  test("a hit half as strong as the best counts half of what its place is worth: places alone are a sixtieth apart", () => {
    const score = fuse([["both-words", "one-word"]], { strengths: [new Map([["both-words", 1], ["one-word", 0.5]])] });
    expect(score.get("one-word")! / score.get("both-words")!).toBeCloseTo(0.5 * (61 / 62), 10);
  });

  test("each ranking by its own strengths, and a hit one of them names no strength for counts whole there", () => {
    const score = fuse([["a", "b"], ["b", "a"]], { strengths: [new Map([["a", 1], ["b", 0.2]]), undefined] });
    // b: a fifth of second place by words, and first place whole by meaning. a: first by words, second by meaning.
    expect(score.get("b")!).toBeCloseTo(0.2 / 62 + 1 / 61, 10);
    expect(score.get("a")!).toBeCloseTo(1 / 61 + 1 / 62, 10);
  });

  test("the exact bonus is a strong match's: a weak hit second by words is not lifted over a nearer one meaning found third", () => {
    // Second by words at three tenths of the best; third by meaning at half of the nearest. Whole, the bonus put the
    // weak hit above it by its place among the words alone.
    const words = ["best", "weak"];
    const meaning = ["m0", "m1", "meant"];
    const near = new Map([["m0", 1], ["m1", 0.8], ["meant", 0.5]]);
    const fused = (weak: number) => {
      const strengths = new Map([["best", 1], ["weak", weak]]);
      return fuse([words, meaning], { exact: words, strengths: [strengths, near], exactStrengths: strengths });
    };
    expect(fused(0.3).get("meant")!).toBeGreaterThan(fused(0.3).get("weak")!);
    expect(fused(0.3).get("weak")!).toBeCloseTo(0.3 / 62 + (0.3 * 0.25) / 61, 10);
    // As strong as the best, it is lifted as it was.
    expect(fused(1).get("weak")!).toBeGreaterThan(fused(1).get("meant")!);
  });
});

describe("how strong each hit is beside the best", () => {
  const hits = (...scores: number[]) => scores.map((score, at) => ({ item: `h${at}`, score }));

  test("the best is 1 and the rest in proportion, from nothing", () => {
    expect([...strengthsOf(hits(8, 4, 2)).values()]).toEqual([1, 0.5, 0.25]);
  });

  test("above a floor: what stands at the floor or under it is worth nothing", () => {
    expect([...strengthsOf(hits(0.7, 0.5, 0.3, 0.1), 0.3).values()].map((value) => Number(value.toFixed(6)))).toEqual([1, 0.5, 0, 0]);
  });

  test("where the best is no better than the floor there is nothing to tell them apart by: each counts whole", () => {
    expect([...strengthsOf(hits(0.3, 0.3), 0.3).values()]).toEqual([1, 1]);
    expect([...strengthsOf(hits(0, 0)).values()]).toEqual([1, 1]);
    expect(strengthsOf([]).size).toBe(0);
  });
});
