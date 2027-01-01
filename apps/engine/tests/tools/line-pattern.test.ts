/**
 * A model's pattern, asked of one line after the other. What it means has to be what the engine says it means, for every
 * pattern; how long it takes has to grow with the line alone, also where the engine would go on for years.
 */

import { describe, expect, test } from "bun:test";
import { linePattern } from "@/modules/tools/builtins/line-pattern.ts";

const noTurn = async () => {};
type Holds = (line: string, turn: () => Promise<void>) => Promise<boolean>;
/** Whether it is there at all, which is all most of these ask. */
const holding = (find: ReturnType<typeof linePattern>): Holds => async (line, turn) => (await find(line, turn)) >= 0;
/** The pattern followed place by place, however easy it is: never the engine asked. */
const followed = (source: string, ignoreCase = false) => holding(linePattern(source, ignoreCase, 0));
const LONGEST_MS = 3000;

/** The same numbers in every run. */
function numbers(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return Math.floor((state / 2 ** 31) * below);
  };
}

const ATOMS = ["a", "b", "c", "A", ".", "\\w", "\\W", "\\s", "\\d", "[ab]", "[^a]", "[a-c_]", "[\\]x]", "\\.", " ", "_", "1", "é", "\\u0061", "\\x62", "^", "$", "\\b", "\\B", "{", "]", "-", "[]", "[^]", "\\-", "İ", "K", "\\0", "\\101", "ß"];
const REPEATS = ["*", "+", "?", "*?", "+?", "??", "{2}", "{1,2}", "{0,3}", "{2,}", "{0}", "{1,}?", "{,2}"];
const LETTERS = ["a", "b", "c", "A", " ", "_", "1", ".", "é", "É", "x", "]", "{", "-", "\t", "\r", "k", "K", "ı", "i", "ß", "\0", "2", "}", ","];

function patternOf(next: (below: number) => number, depth: number): string {
  let out = "";
  for (let left = 1 + next(4); left > 0; left -= 1) {
    const opens = ["(", "(?:", "(?=", "(?!", "(?<=", "(?<!", `(?<n${out.length}${depth}${next(1e6)}>`];
    const one = depth > 0 && next(3) === 0 ? `${opens[next(opens.length)]}${patternOf(next, depth - 1)})` : ATOMS[next(ATOMS.length)]!;
    out += one;
    if (next(3) === 0 && !/^(\^|\$|\\b|\\B|\(\?<?[=!])/.test(one)) out += REPEATS[next(REPEATS.length)];
    if (next(6) === 0) out += "|";
  }
  return out;
}

describe("what a pattern means", () => {
  test("is what the engine says, for thousands of made-up ones", async () => {
    const next = numbers(74);
    let compared = 0;
    let held = 0;
    for (let round = 0; round < 4000; round += 1) {
      const source = patternOf(next, 3);
      const flags = next(2) === 0 ? "i" : "";
      let engine: RegExp;
      try {
        engine = new RegExp(source, flags);
      } catch {
        continue;
      }
      let holds: Holds;
      try {
        holds = followed(source, flags === "i");
      } catch (err) {
        expect(String(err)).toContain("looks around in more places");
        continue;
      }
      for (let one = 0; one < 6; one += 1) {
        const line = Array.from({ length: next(11) }, () => LETTERS[next(LETTERS.length)]).join("");
        const wanted = engine.test(line);
        const got = await holds(line, noTurn);
        if (got !== wanted) expect({ source, flags, line, got }).toEqual({ source, flags, line, got: wanted });
        compared += 1;
        if (wanted) held += 1;
      }
    }
    expect(compared).toBeGreaterThan(15_000);
    expect(held).toBeGreaterThan(compared / 4);
  });

  test("holds on a line ended as Windows ends one, and on letters past the first two hundred", async () => {
    for (const [source, line, wanted] of [
      ["bar$", "foo bar\r", false],
      ["bar\\s*$", "foo bar\r", true],
      ["^資料.*夾$", "資料的夾", true],
      ["\\bfoo\\b", "資foo料", true],
      ["🦊+", "a 🦊 fox", true],
    ] as const) {
      expect([source, await followed(source)(line, noTurn)]).toEqual([source, wanted]);
      expect([source, new RegExp(source).test(line)]).toEqual([source, wanted]);
    }
  });
});

describe("where a match is", () => {
  test("is one of its ends: where it begins as the engine has it, where the first one ends as it is followed", async () => {
    const line = `${"x".repeat(500)} width=42; ${"y".repeat(500)} width=77;`;
    expect(await linePattern("width=\\d+;", false)(line, noTurn)).toBe(501);
    expect(await linePattern("width=\\d+;", false, 0)(line, noTurn)).toBe(501 + "width=42;".length);
    expect(await linePattern("width=9", false)(line, noTurn)).toBe(-1);
    expect(await linePattern("width=9", false, 0)(line, noTurn)).toBe(-1);
  });
});

describe("a pattern the engine would not come back from", () => {
  test("is looked for in the time its line takes, and found where it is there", async () => {
    const words = "the quick brown fox jumps ".repeat(4000);
    for (const [source, line, wanted] of [
      ["(\\s*\\w+\\s*)+=", words, false],
      ["(\\s*\\w+\\s*)+=", `${words}= 1`, true],
      ["(a?){40}a{40}", "a".repeat(39), false],
      ["(a?){40}a{40}", "a".repeat(40), true],
      [".*foo.*bar.*baz", "foo bar ".repeat(10_000), false],
      ["\\s+$", `${" ".repeat(100_000)}x`, false],
      ["(?=.*fox)(?!.*cat)(\\w+ )+\\.$", `${words}.`, true],
      ["(x+x+)+y", "x".repeat(100_000), false],
      ["a*a*a*b", "a".repeat(800), false],
    ] as const) {
      const began = performance.now();
      expect([source, await holding(linePattern(source, true))(line, noTurn)]).toEqual([source, wanted]);
      expect(performance.now() - began).toBeLessThan(LONGEST_MS);
    }
  });

  test("gives everything else its turn on a long line, more often the more there is to follow", async () => {
    const turnsOver = async (source: string, line: string) => {
      let turns = 0;
      expect(await linePattern(source, false)(line, async () => void (turns += 1))).toBe(-1);
      return turns;
    };
    const next = numbers(5);
    const line = Array.from({ length: 60_000 }, () => "ab"[next(2)]).join("");
    expect(await turnsOver("(a|b)+c", line.repeat(6))).toBeGreaterThan(2);
    expect(await turnsOver("(a|b)*a[ab]{14}c", line)).toBeGreaterThan(2);
  });

  test("with more sets of places than characters is still followed, and forgets the old ones", async () => {
    const next = numbers(3);
    const line = Array.from({ length: 60_000 }, () => "ab"[next(2)]).join("");
    const began = performance.now();
    expect(await followed("a[ab]{14}c")(line, noTurn)).toBe(false);
    expect(await followed("a[ab]{14}c")(`${line}a${"b".repeat(14)}c`, noTurn)).toBe(true);
    expect(performance.now() - began).toBeLessThan(2 * LONGEST_MS);
  });
});

describe("a pattern that is not searched for", () => {
  test("says why: one that is none, one that refers back, one too long to follow", () => {
    expect(() => linePattern("(", false)).toThrow(SyntaxError);
    expect(() => linePattern("(\\w+) \\1", false)).toThrow("`\\1` refers back to what a group found");
    expect(() => linePattern("(?<word>\\w+) \\k<word>", false)).toThrow("`\\k<word>` refers back");
    expect(() => linePattern("(a{1000}){1000}", false)).toThrow("too long");
    expect(() => linePattern("(?=a)".repeat(9), false)).toThrow("looks around in more places");
  });

  test("a number after a sign that is no reference is the letter it stands for", async () => {
    expect(await followed("\\101")("A", noTurn)).toBe(true);
    expect(await followed("[(]\\1")("(\u0001", noTurn)).toBe(true);
    expect(await followed("\\k<a>")("k<a>", noTurn)).toBe(true);
  });
});
