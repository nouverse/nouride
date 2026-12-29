/**
 * Where a long reply is cut, part by part.
 *
 * `markdown.test.ts` holds the invariants — every part within the limit, every fence balanced — and the 0.7.11
 * mutation sweep found them satisfied by a cutter that cut in the wrong places: the re-fit loop in `nextPart`
 * corrects any budget mistake by sending more, smaller parts, so 57 mutants of `commons/text.ts` survived. These pin
 * the parts themselves. One of them was a bug: the cut was the *latest* of a paragraph break, a line break and a
 * space, so a space always won — a fenced listing was cut mid-line, and a reply mid-sentence with its paragraph break
 * in reach.
 */

import { describe, expect, test } from "bun:test";
import { parseMarkdown, toPlainText } from "../src/commons/markdown.ts";
import { chunk, chunkRendered, wholeCharacters } from "../src/commons/text.ts";

describe("where a part ends", () => {
  test("at a paragraph break before a later line break or space, when it is in the second half of the window", () => {
    expect(chunk("one two\nthree four\n\nfive six seven", 30)).toEqual(["one two\nthree four", "five six seven"]);
    expect(chunk("the first line here\nsecond line is longer", 30)).toEqual(["the first line here", "second line is longer"]);
  });

  test("a fenced listing is cut between its lines, not inside one, and each part reopens with the language", () => {
    const lines = Array.from({ length: 6 }, (_, i) => `row ${i} ${"=".repeat(12)}`).join("\n");
    expect(chunk("```ts\n" + lines + "\n```", 60)).toEqual([
      "```ts\nrow 0 ============\nrow 1 ============\n```",
      "```ts\nrow 2 ============\nrow 3 ============\n```",
      "```ts\nrow 4 ============\nrow 5 ============\n```",
    ]);
  });

  test("a tilde fence closes with tildes, and an indented one still closes", () => {
    expect(chunk("~~~\n" + "q".repeat(30) + "\n" + "r".repeat(30) + "\n~~~", 40)).toEqual([
      "~~~\n" + "q".repeat(30) + "\n~~~",
      "~~~\n" + "r".repeat(30) + "\n~~~",
    ]);
    expect(chunk("text\n  ```\n" + "s".repeat(30) + "\n" + "t".repeat(30) + "\n  ```", 40)).toEqual([
      "text\n  ```\n" + "s".repeat(25) + "\n```",
      "```\nsssss\n" + "t".repeat(26) + "\n```",
      "```\ntttt\n  ```",
    ]);
  });

  test("words when there is no line to cut at, and the budget itself when the only space is too early", () => {
    expect(chunk("alpha beta gamma delta epsilon zeta eta theta", 20)).toEqual(["alpha beta gamma", "delta epsilon zeta", "eta theta"]);
    expect(chunk(`a ${"b".repeat(100)}`, 50)).toEqual([`a ${"b".repeat(48)}`, "b".repeat(50), "bb"]);
  });

  test("text exactly at the limit is one part, and a last part of one character is still sent", () => {
    expect(chunk("abcde", 5)).toEqual(["abcde"]);
    expect(chunk("a".repeat(11), 5)).toEqual(["aaaaa", "aaaaa", "a"]);
  });

  test("never between the halves of an emoji, however little room there is, and nothing is lost", () => {
    for (const limit of [1, 2, 3, 20, 21]) {
      for (const text of ["🦊".repeat(50), `a${"🦊".repeat(50)}`]) {
        const parts = chunk(text, limit);
        expect([limit, parts.join("")]).toEqual([limit, text]);
        expect(parts.filter((part) => !part.isWellFormed())).toEqual([]);
        if (limit > 1) expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(limit);
      }
    }
  });

  test("a half that was in the text goes out as the sign for an unreadable character", () => {
    expect(chunk("cut \ud83e", 100)).toEqual(["cut \ufffd"]);
    expect(chunk(`cut \ud83e ${"b".repeat(20)}`, 20).join(" ")).toBe(`cut \ufffd ${"b".repeat(14)} ${"b".repeat(6)}`);
  });
});

describe("what is handed to a platform", () => {
  test("has whole characters in every text, however deep, and its files as they are", () => {
    class Upload {
      name = "cut \ud83e";
    }
    const file = new Upload();
    const sent = { text: "cut \ud83e", at: 7, none: null, markup: { rows: [[{ text: "\udd8a", url: "https://example.com" }]] }, photo: file };
    const whole = wholeCharacters(sent);
    expect(whole).toEqual({ ...sent, text: "cut \ufffd", markup: { rows: [[{ text: "\ufffd", url: "https://example.com" }]] } });
    expect(whole.photo).toBe(file);
    expect(wholeCharacters(undefined)).toBeUndefined();
  });
});

describe("what a cut leaves open", () => {
  const shown = (part: string) => toPlainText(parseMarkdown(part));
  const rows = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `| Town ${from + i} | ${20 + i} | ${30 + i} |`).join("\n");
  const head = "| City | Morning | Evening |\n|---|---|---|";

  test("a listing keeps what its next line is set in by", () => {
    expect(chunk("```py\ndef a():\n    first = 1\n    second = 2\n\n    third = 3\n```", 48)).toEqual([
      "```py\ndef a():\n    first = 1\n    second = 2\n```",
      "```py\n    third = 3\n```",
    ]);
  });

  test("a line that would only close the listing is no part of its own", () => {
    const text = `\`\`\`\n${"q".repeat(30)}\n   \`\`\`\nAnd after it a few words more.`;
    expect(chunk(text, 39)).toEqual([`\`\`\`\n${"q".repeat(30)}\n\`\`\``, "And after it a few words more."]);
  });

  test("a table's rows in the next part have its head over them, and the text after it does not", () => {
    const parts = chunkRendered(`Here it is:\n\n${head}\n${rows(0, 12)}\n\nThat is all.`, 300, shown);
    expect(parts.length).toBe(2);
    expect(parts[1]!.startsWith(`${head}\n| Town `)).toBe(true);
    expect(shown(parts[1]!)).toMatch(/^Town \d+\nMorning: \d+\nEvening: \d+\n/);
    expect([...(parts.map(shown).join("\n").match(/Town \d+/g) ?? [])]).toEqual(Array.from({ length: 12 }, (_, i) => `Town ${i}`));
    const after = chunk(`${head}\n${rows(0, 3)}\n\n${"Some words. ".repeat(12)}`, 150);
    expect(after.length).toBeGreaterThan(1);
    expect(after.slice(1).some((part) => part.includes("City"))).toBe(false);
  });

  test("a table's head is not left at the foot of a part, with or without its line of dashes", () => {
    for (const limit of [70, 82, 100]) {
      const parts = chunk(`${"Words before it. ".repeat(3).trim()}\n${head}\n${rows(0, 4)}`, limit);
      expect(parts[0]).toBe("Words before it. Words before it. Words before it.");
      expect(parts[1]!.startsWith(head)).toBe(true);
    }
  });

  test("a table inside a listing is lines of the listing", () => {
    const parts = chunk(`\`\`\`\n${head}\n${rows(0, 6)}\n\`\`\``, 130);
    expect(parts.length).toBe(2);
    expect(parts[1]!.startsWith("```\n| Town ")).toBe(true);
    expect(parts[1]).not.toContain("City");
  });
});

describe("re-cutting against the rendered length", () => {
  test("a render that doubles the text is cut once per part, as many parts as it needs and no more", () => {
    expect(chunkRendered("alpha beta gamma delta epsilon zeta eta theta iota kappa", 30, (s) => s + s)).toEqual([
      "alpha beta",
      "gamma delta",
      "epsilon zeta",
      "eta theta",
      "iota kappa",
    ]);
  });

  test("a part that never fits is re-cut six times and then sent as it is", () => {
    // Longer than two characters renders past the limit whatever its length: the budget shrinks two a try.
    const parts = chunkRendered("a".repeat(300), 100, (s) => (s.length > 2 ? "x".repeat(101) : s));
    expect(parts.map((p) => p.length)).toEqual([88, 88, 88, 24, 2, 2, 2, 2, 2, 2]);
  });
});
