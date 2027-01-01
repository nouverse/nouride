/**
 * A message is formatted in the daemon's one thread, a model's and an app's alike, and everything else waits while it
 * is: the work grows with the message's length, whatever marks it is full of. Each of these held the daemon up for half
 * a second to many minutes, or ended in an error, at the length one message may have.
 */

import { describe, expect, test } from "bun:test";
import { toTelegramHtml } from "../src/channels/telegram/html.ts";
import { toWhatsAppText } from "../src/channels/whatsapp/format.ts";
import { escapeMarkdown } from "../src/commons/markdown-inline.ts";
import { parseMarkdown, toPlainText } from "../src/commons/markdown.ts";
import { chunkRendered } from "../src/commons/text.ts";

const CHARS = 100_000;
/** Ten times what the slowest of these takes on a machine at rest, and a fraction of what each took. */
const LONGEST_MS = 1500;

function inTime<T>(work: () => T): T {
  const began = performance.now();
  const result = work();
  expect(performance.now() - began).toBeLessThan(LONGEST_MS);
  return result;
}

const full = (of: string) => of.repeat(Math.floor(CHARS / of.length));
const plain = (source: string) => toPlainText(parseMarkdown(source));

describe("marks nobody closed", () => {
  test("a message full of them is read once", () => {
    for (const mark of ["[", "*", "**", "_", "__", "~~", "`", "\\", "[a](", "[a](b", "[[a](b(", "**a ", "~~a", " _a", " __a", "*a\n", "h", "https://", "https://a_b*c ", "2 ** ", "5*", "*.a ", "a/**/"]) {
      const source = full(mark);
      expect(inTime(() => toTelegramHtml(parseMarkdown(source))).length).toBeGreaterThan(0);
    }
  });

  test("a link's target that never ends is looked at once, however many brackets stand before it", () => {
    const source = `${"[".repeat(CHARS / 2)}x](${"y".repeat(CHARS / 2)}`;
    expect(inTime(() => parseMarkdown(source))).toEqual([{ type: "text", value: source }]);
  });

  test("a message full of marks that are closed keeps every one of them", () => {
    for (const [mark, type] of [["**a** ", "bold"], ["*a* ", "italic"], ["`a` ", "code"], ["[a](b) ", "link"], ["\\* ", "text"]] as const) {
      const nodes = inTime(() => parseMarkdown(full(mark)));
      expect(nodes.filter((node) => node.type === type).length).toBeGreaterThanOrEqual(Math.floor(CHARS / mark.length));
    }
  });

  test("free text made literal comes back as it was, at any length", () => {
    const raw = full("a_b*c`d~~[e](f)|#>\\ ");
    expect(inTime(() => plain(escapeMarkdown(raw)))).toBe(raw);
  });
});

describe("lines", () => {
  test("a heading with a long gap in it is a heading, read once", () => {
    const gap = " ".repeat(CHARS);
    expect(inTime(() => parseMarkdown(`# a${gap}b #${gap}`))).toEqual([{ type: "heading", level: 1, children: [{ type: "text", value: `a${gap}b` }] }]);
    expect(inTime(() => parseMarkdown(`# a${"# ".repeat(CHARS / 2)}b`))[0]?.type).toBe("heading");
  });

  test("quotes in each other nest to a depth, and what they say past it is kept", () => {
    for (const mark of [">", "> ", ">  "]) {
      const nodes = inTime(() => parseMarkdown(`${full(mark)}deep`));
      expect(inTime(() => [toPlainText(nodes).trim(), toTelegramHtml(nodes).includes("deep"), toWhatsAppText(nodes).includes("deep")])).toEqual(["deep", true, true]);
    }
    expect(plain("> a\n>> b\n>>> c")).toBe("a\nb\nc");
  });

  test("a row of fence marks with a word after it is no fence, and is read once", () => {
    for (const mark of ["`", "~"]) {
      const nodes = inTime(() => parseMarkdown(`${mark.repeat(CHARS)} a\`b`));
      expect(nodes[0]?.type).toBe("text");
      expect(toPlainText(nodes)).toStartWith(mark.repeat(CHARS - 1));
    }
    expect(inTime(() => parseMarkdown(`~~~${" ".repeat(CHARS)}\`a`)).map((node) => node.type)).toEqual(["text"]);
  });

  test("WhatsApp's marks go around the words of a line, whatever gap stands in them", () => {
    const words = `a${" ".repeat(CHARS)}b`;
    expect(inTime(() => toWhatsAppText([{ type: "bold", children: [{ type: "text", value: ` ${words} ` }] }]))).toBe(` *${words}* `);
  });
});

describe("tables", () => {
  test("labels that would be nearly all of what is sent are said once, above the rows", () => {
    const label = "word ".repeat(2000).trim();
    const source = `| Name | ${label} | B |\n|---|---|---|\n${"| x | 1 | 2 |\n".repeat(5000)}`;
    const text = inTime(() => plain(source));
    expect(text.split(label).length - 1).toBe(1);
    expect(text.startsWith(`Name · ${label} · B\n\nx\n1\n2\n\nx\n1\n2`)).toBe(true);
    expect(text.length).toBeLessThan(2 * source.length);
  });
});

describe("a long message in parts", () => {
  test("a message of nothing but fence marks is as many parts as its length needs", () => {
    for (const mark of ["`", "~", "~~~\n", "```a\n"]) {
      const parts = inTime(() => chunkRendered(full(mark), 4096, (part) => toWhatsAppText(parseMarkdown(part))));
      expect(parts.length).toBeLessThan(60);
    }
  });

  test("a fence line longer than a part leaves the parts to the text", () => {
    const text = `\`\`\`${"x".repeat(3000)}\n${"a line\n".repeat(2000)}\`\`\``;
    const parts = chunkRendered(text, 4096, (part) => toTelegramHtml(parseMarkdown(part)));
    expect(parts.length).toBeLessThan(7);
    expect(parts.slice(1).every((part) => part.startsWith("```\na line\n"))).toBe(true);
  });
});
