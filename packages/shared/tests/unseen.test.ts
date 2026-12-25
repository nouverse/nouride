/** What a person decides by is all there to see: a character drawn as nothing, or as a space that is none, is written out. */

import { expect, test } from "bun:test";
import { writtenOut } from "../src/unseen.ts";

test("every character Unicode draws as nothing, as a space, or not at all is written out as its code, but for a space, a line break and a tab", () => {
  const seen: string[] = [];
  for (let code = 0; code <= 0x10ffff; code += 1) {
    const one = String.fromCodePoint(code);
    const nothing = /^[\p{Z}\p{C}\p{Default_Ignorable_Code_Point}\u2800\uFFFC\u{1D159}]$/u.test(one) && !" \n\t".includes(one);
    if (writtenOut(one) !== (nothing ? `\\u{${code.toString(16)}}` : one)) seen.push(code.toString(16));
  }
  expect(seen).toEqual([]);
}, 20_000);

test("where it stands, whatever is around it, and as often as it comes", () => {
  expect(writtenOut("telegram:nova:\u202e666\u202c and\u00a0\u200b\u200bon")).toBe("telegram:nova:\\u{202e}666\\u{202c} and\\u{a0}\\u{200b}\\u{200b}on");
});

test("but not what makes several signs one emoji: those are seen, and stay whole; the same character anywhere else is written out", () => {
  const emoji = "👨‍👩‍👧 ❤️ 1️⃣ 🏳️‍🌈 👩🏽‍💻";
  expect(writtenOut(emoji)).toBe(emoji);
  expect(writtenOut("a\u200db a\ufe0f 1\ufe0f 👩\u200dx")).toBe("a\\u{200d}b a\\u{fe0f} 1\\u{fe0f} 👩\\u{200d}x");
});
