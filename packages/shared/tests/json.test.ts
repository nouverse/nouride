/**
 * JSON for another program: whole characters alone, and otherwise exactly what `JSON.stringify` writes. A model's
 * provider answered 400 for a conversation in which one text had been cut through an emoji.
 */

import { describe, expect, test } from "bun:test";
import { toJson } from "../src/json.ts";

const HALF = "\ud83e";
const OTHER_HALF = "\udd8a";

describe("a value as JSON for another program", () => {
  test("half of a character is the sign for an unreadable one, wherever it stands", () => {
    expect(JSON.stringify(HALF)).toBe('"\\ud83e"');
    expect(toJson({ [HALF]: [`cut ${HALF}`, `${OTHER_HALF} begun`, OTHER_HALF + HALF] })).toBe(
      '{"\\ufffd":["cut \\ufffd","\\ufffd begun","\\ufffd\\ufffd"]}',
    );
  });

  test("a whole one is kept, beside a half too", () => {
    expect(toJson(`${HALF}${OTHER_HALF} fox`)).toBe('"🦊 fox"');
    expect(toJson(`🦊 ${HALF} 🦊`)).toBe('"🦊 \\ufffd 🦊"');
  });

  test("a text that spells such an escape out is a text, not half of a character", () => {
    const spelled = { a: "\\ud83e", b: "C:\\\\ud83e\\n", c: `\\${HALF}`, d: "\\\\\\" };
    expect(JSON.parse(toJson(spelled))).toEqual({ ...spelled, c: "\\\ufffd" });
  });

  test("is what JSON.stringify writes for every value with none", () => {
    for (const value of [null, 0, true, "", "line\nbreak\ttab \u0000 \u001f \" \\", { a: [1, { b: undefined, c: new Date(0) }] }, ["é", "資料", "👨‍👩‍👧"]]) {
      expect(toJson(value)).toBe(JSON.stringify(value));
    }
  });

  test("whatever stands around one, what is read back is the text with its halves replaced", () => {
    const parts = [HALF, OTHER_HALF, "\\", "u", "d83e", "ud83e", "\n", "a", '"', "🦊", "\u0001"];
    let state = 74;
    const pick = () => parts[(state = (state * 1103515245 + 12345) % 2 ** 31) % parts.length]!;
    for (let round = 0; round < 20_000; round += 1) {
      const text = Array.from({ length: 1 + (round % 9) }, pick).join("");
      const read = JSON.parse(toJson({ text })) as { text: string };
      if (read.text !== text.toWellFormed()) expect([text, read.text]).toEqual([text, text.toWellFormed()]);
    }
  });
});
