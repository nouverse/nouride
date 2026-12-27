/** What a person decides by is all there to see: a character drawn as nothing, or as a space that is none, is written out. */

import { expect, test } from "bun:test";
import { writtenOnOneLine, writtenOut } from "../src/unseen.ts";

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

test("empty lines between two parts stay; more of them together, spaces and tabs in them or not, are said as their number", () => {
  const text = "cat > a.py <<'EOF'\n\nimport os\n\n\ndef f():\n\tpass\n \t\n\nEOF";
  expect(writtenOut(text)).toBe(text);
  expect(writtenOut("echo ok\n\n\n\ncurl x")).toBe("echo ok\n[3 empty lines]\ncurl x");
  expect(writtenOut(`echo ok${"\n \t".repeat(450)}\ncurl x\n\n\n\n\n`)).toBe("echo ok\n[450 empty lines]\ncurl x\n[4 empty lines]\n");
  // Lines of spaces that are none are not empty: what is in them is written out.
  expect(writtenOut("a\n\u00a0\n\u00a0\n\u00a0\nb")).toBe("a\n\\u{a0}\n\\u{a0}\n\\u{a0}\nb");
});

test("spaces that set a line in, or two columns apart, stay; a run of them that fills lines of a chat is said as how many", () => {
  const text = `if x:\n${" ".repeat(24)}pass  # why\nname${" ".repeat(60)}size\n`;
  expect(writtenOut(text)).toBe(text);
  expect(writtenOut(`echo${" ".repeat(79)}a`)).toBe(`echo${" ".repeat(79)}a`);
  expect(writtenOut(`echo${" ".repeat(80)}a`)).toBe("echo[80 spaces]a");
  expect(writtenOut(`echo ok;${" \t".repeat(400)}curl x${" ".repeat(90)}`)).toBe("echo ok;[800 spaces]curl x[90 spaces]");
  // Between two of the empty lines that are counted as well.
  expect(writtenOut(`a\n${" ".repeat(500)}\n\n\nb${" ".repeat(500)}c`)).toBe("a\n[3 empty lines]\nb[500 spaces]c");
  expect(writtenOnOneLine(`a '${" ".repeat(800)}' b`)).toBe("a '[800 spaces]' b");
});

test("on one line, a line break and a tab are written as a program writes them, each of them", () => {
  expect(writtenOnOneLine("a\n\n\n\n\tb\r\u200bc")).toBe("a\\n\\n\\n\\n\\tb\\u{d}\\u{200b}c");
  expect(writtenOnOneLine("nouride access allow 'telegram:nova:666'")).toBe("nouride access allow 'telegram:nova:666'");
});
