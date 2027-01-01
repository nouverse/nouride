/** Where the next of something stands: asked for ever further on, the text is read once. */

import { describe, expect, test } from "bun:test";
import { nextOf } from "../src/next-of.ts";

describe("the next of something", () => {
  test("where the first one at the place, or after it, begins, or the text's length", () => {
    const next = nextOf("a)b c)", /[)\s]/);
    expect([0, 1, 2, 3, 4, 5, 6].map(next)).toEqual([1, 1, 3, 3, 5, 5, 6]);
    expect(nextOf("", /a/)(0)).toBe(0);
  });

  test("asked for further back again, it looks again from there", () => {
    const next = nextOf("x..x..x", /x/g);
    expect([next(4), next(1), next(0), next(7), next(2)]).toEqual([6, 3, 0, 7, 3]);
  });

  test("the text is read once, however often and wherever it is asked", () => {
    const text = "[".repeat(200_000);
    const next = nextOf(text, /[)\]\s]/);
    const began = performance.now();
    for (let at = 0; at < text.length; at += 1) if (next(at) !== text.length) throw new Error(`found one at ${at}`);
    expect(performance.now() - began).toBeLessThan(1500);
  });
});
