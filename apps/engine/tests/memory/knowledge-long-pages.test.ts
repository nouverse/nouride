/**
 * What the daemon reads of a file kept for reference, a page's words and the links in a text: in its one thread, and
 * files may be 50 MB. The work grows with the length alone, whatever the file is full of.
 */

import { describe, expect, test } from "bun:test";
import { linksIn } from "@/modules/memory/knowledge/links.ts";
import { htmlText } from "@/modules/memory/knowledge/html-text.ts";

const CHARS = 400_000;
/** Twenty times what the slowest takes on a machine at rest. At this length each took minutes. */
const LONGEST_MS = 3000;

function inTime<T>(work: () => T): T {
  const began = performance.now();
  const result = work();
  expect(performance.now() - began).toBeLessThan(LONGEST_MS);
  return result;
}

const full = (of: string) => of.repeat(Math.ceil(CHARS / of.length));

describe("the links of a text", () => {
  test("marks that nothing closes are gone over once", () => {
    for (const marks of ["[", "](", "[a](", "[x](y", "[a](b ", '[a](b "c', "[[", "[[a", "[[a#", "[[a|", "[[a#b|c"]) {
      expect(inTime(() => linksIn(full(marks)))).toEqual([]);
      expect(inTime(() => linksIn(`${full(marks)}\n\nwords\n\n[one](kept.md)`)).map((link) => link.target)).toContain("kept.md");
    }
    expect(inTime(() => linksIn(`${"[x](y".repeat(CHARS / 10)}${" ".repeat(CHARS / 2)}`))).toEqual([]);
    expect(inTime(() => linksIn(`${"[x](y".repeat(CHARS / 10)} "t"${" ".repeat(CHARS / 2)}`))).toEqual([]);
    // Two signs alone are looked for so fast that only a longer text shows it is done again and again.
    expect(inTime(() => linksIn(full("[[a|").repeat(8)))).toEqual([]);
  });

  test("a mark that opens nothing does not hide the link behind it", () => {
    expect(linksIn("[a](b c) [d](e.md)")).toEqual([{ kind: "relative", target: "e.md" }]);
    expect(linksIn('[a](b.md "said) [c](d.md)')).toEqual([{ kind: "relative", target: "d.md" }]);
    expect(linksIn('[a](b.md "said))')).toEqual([]);
    expect(linksIn("[[a] [[b]] [[c|\n]] [[d#e|f]]")).toEqual([{ kind: "name", target: "b" }, { kind: "name", target: "d" }]);
    expect(linksIn("[[#[[b]]")).toEqual([{ kind: "name", target: "b" }]);
    expect(linksIn("[](<>) [a]( \n<b.md> 'c' )")).toEqual([{ kind: "relative", target: "b.md" }]);
  });
});

describe("a page's words", () => {
  test("only its own: no style, script, comment or template, and none of what a tag says", () => {
    const page = `<!doctype html><html><head><link rel="stylesheet" href="a.css"><title>Rates &#8212; 2026</title><style>x > y {}</style></head>
      <body><!-- <p>old > new</p> --><SCRIPT>if (a < b) say("</p>")</Script><template><p>later</p></template><p title="a">Paid <b>monthly</b>.</p></body></html>`;
    expect(htmlText(page).split(/\s+/).join(" ")).toBe("Rates — 2026 Paid monthly.");
  });

  test("a heading is one line, whatever stands in it, and a list's lines begin with their mark", () => {
    expect(htmlText("<h2>\n  <a href='#x'>Bank</a>\n  <span>rates</span>\n</h2><ul><li>One</li><li>Two</li></ul><h3></h3>")).toBe("## Bank rates\n\n- One\n- Two");
    expect(htmlText("<h2>One<h3>Two</h3><p>Words</p>")).toBe("## One\n\n### Two\n\nWords");
  });

  test("a heading nobody closed does not make a title of the page", () => {
    const words = "A long paragraph. ".repeat(100);
    expect(htmlText(`<h1><p>${words}</p>`)).toBe(words.trim());
  });

  test("cells do not run into each other, and no blank stands before the first", () => {
    expect(htmlText("<table><tr><th>Song</th><th>Year</th></tr><tr><td></td><td>1961</td></tr></table>")).toBe("Song Year\n1961");
  });

  test("a sign that begins no tag is kept, and an entity is read once", () => {
    expect(htmlText("<p>i < n && a > b, x<5</p><p>write &amp;lt; for &lt;</p>")).toBe("i < n && a > b, x<5\nwrite &lt; for <");
  });

  test("the page is gone over once, whatever it is full of", () => {
    for (const marks of [" ", "\t", "<", "<a", "<a ", "<!--", "<style>", "</style", "<script>a</script>", "<h1>", "<h1>a", "<h1>a</h1>", "<li>", "<td>a</td>", "&", "&amp;", "a\n", " \n"]) {
      inTime(() => htmlText(full(marks)));
      expect(inTime(() => htmlText(`<p>first</p>${full(marks)}`)).startsWith("first")).toBe(true);
    }
  });
});
