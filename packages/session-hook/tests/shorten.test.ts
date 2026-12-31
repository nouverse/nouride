/** A session cut to what a save holds, with no model (`src/program/shorten.ts`). */

import { describe, expect, test } from "bun:test";
import { LONGEST_SAVE, type SaidTurn } from "../src/apps.ts";
import { shortened, withoutLongCode } from "../src/program/shorten.ts";

const said = (role: SaidTurn["role"], text: string, at = 1): SaidTurn => ({ role, text, at });
const lengthOf = (turns: readonly SaidTurn[]) => turns.reduce((sum, { text }) => sum + text.length, 0);
const code = (lines: number) => Array.from({ length: lines }, (_, n) => `const line${n + 1} = ${n + 1};`).join("\n");

describe("code in what was said", () => {
  test("keeps its first lines and says how many are gone", () => {
    expect(withoutLongCode(`Here:\n\`\`\`ts\n${code(20)}\n\`\`\`\nDone.`)).toBe(`Here:\n\`\`\`ts\n${code(8)}\n[… 12 lines left out …]\n\`\`\`\nDone.`);
  });

  test("is left whole where it is short, and where it only looks like code", () => {
    for (const text of [`\`\`\`\n${code(8)}\n\`\`\``, code(40), "a ``` b\n".repeat(20)]) expect(withoutLongCode(text)).toBe(text);
  });

  test("ends where its own fence does, or with the text", () => {
    const inside = `~~~~\n\`\`\`\n${code(12)}\n~~~\n~~~~\nafter`;
    expect(withoutLongCode(inside)).toBe(`~~~~\n\`\`\`\n${code(7)}\n[… 6 lines left out …]\n~~~~\nafter`);
    expect(withoutLongCode(`\`\`\`\n${code(10)}`)).toBe(`\`\`\`\n${code(8)}\n[… 2 lines left out …]`);
  });
});

describe("a session", () => {
  test("that fits is as it was said, code and all", () => {
    const turns = [said("user", `\`\`\`\n${code(30)}\n\`\`\``), said("assistant", "Fixed.")];
    expect(shortened(turns)).toEqual(turns);
  });

  test("that is too long loses its long code first", () => {
    const turns = [said("user", "Why is it red?"), said("assistant", `\`\`\`\n${code(900)}\n\`\`\`\nIt was the clock.`), said("user", "x".repeat(2_000))];
    const short = shortened(turns);
    expect(short.map(({ text }) => text.length)).toEqual([14, withoutLongCode(turns[1]!.text).length, 2_000]);
    expect(short[1]!.text).toEndWith("It was the clock.");
  });

  test("then is cut in the middle of what is long, and what is short stays whole", () => {
    const log = `starts here ${"word ".repeat(9_000)}ends here`;
    const short = shortened([said("user", log, 5), said("assistant", "The disk was full.", 6), said("user", log, 7)]);
    expect(lengthOf(short)).toBeLessThanOrEqual(LONGEST_SAVE);
    expect(lengthOf(short)).toBeGreaterThan(LONGEST_SAVE / 2);
    expect(short[1]!.text).toBe("The disk was full.");
    for (const { text } of [short[0]!, short[2]!]) {
      expect(text).toStartWith("starts here word");
      expect(text).toEndWith("word ends here");
      expect(text.match(/\[… the middle is left out …\]/g)).toHaveLength(1);
    }
    expect(short.map(({ role, at }) => [role, at])).toEqual([["user", 5], ["assistant", 6], ["user", 7]]);
  });

  test("and of very many messages keeps how it began and how it ended", () => {
    const turns = Array.from({ length: 400 }, (_, n) => said(n % 2 ? "assistant" : "user", `message ${n} ${"and more ".repeat(60)}`, n));
    const short = shortened(turns);
    expect(lengthOf(short)).toBeLessThanOrEqual(LONGEST_SAVE);
    expect(short.slice(0, 2).map(({ at }) => at)).toEqual([0, 1]);
    expect(short.at(-1)!.at).toBe(399);
    const kept = short.slice(2).map(({ at }) => at);
    expect(kept).toEqual(Array.from({ length: kept.length }, (_, n) => 400 - kept.length + n));
    expect(short[2]!.text).toStartWith(`[… ${400 - short.length} messages left out …]\nmessage ${kept[0]} `);
  });

  test("of any shape is within the length, and never cuts a character in two", () => {
    for (let n = 1; n < 60; n += 1) {
      const turns = Array.from({ length: n * 3 }, (_, i) => said(i % 2 ? "assistant" : "user", "🦊é ".repeat(((n * 37 + i * 91) % 700) + 1) + (i % 5 ? "" : `\n\`\`\`\n${code((i * 13) % 90)}\n`), i));
      const short = shortened(turns, 6_000);
      expect(lengthOf(short)).toBeLessThanOrEqual(6_000);
      expect(short.length).toBeGreaterThan(1);
      for (const { text } of short) expect(text.isWellFormed()).toBe(true);
    }
  });
});
