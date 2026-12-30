/**
 * Tables, as a page uses them: for data, and for laying itself out.
 *
 * A table inside a table is how older pages place things, and many mails and forums still do. Its rows were read as the
 * outer one's too, so everything in it came once more for each table around it: a front page of thirty stories came
 * twice over, and a sentence in ten tables a thousand times.
 */

import { describe, expect, test } from "bun:test";
import { htmlToMarkdown } from "@/modules/tools/builtins/html/index.ts";

const times = (text: string, words: string): number => text.split(words).length - 1;

describe("a table that holds another", () => {
  test("has what stands in it said once, however many are around it", () => {
    for (const depth of [2, 3, 12]) {
      const md = htmlToMarkdown(`<body>${"<table><tr><td>".repeat(depth)}The one sentence.${"</td></tr></table>".repeat(depth)}</body>`);
      expect(times(md, "The one sentence.")).toBe(1);
    }
  });

  test("is read cell by cell, and the one inside keeps its columns", () => {
    const stories = "<table><tr><td>1.</td><td>First story</td></tr><tr><td>2.</td><td>Second story</td></tr></table>";
    const md = htmlToMarkdown(`<body><table><tr><td>Top of the page</td></tr><tr><td>${stories}</td><td><p>One.</p><p>Two.</p></td></tr></table></body>`);

    expect(md).toBe("Top of the page\n\n| 1. | First story |\n| --- | --- |\n| 2. | Second story |\n\nOne.\n\nTwo.");
  });

  test("leaves a table beside it as it is", () => {
    const md = htmlToMarkdown("<body><div><table><tr><td><table><tr><td>a</td></tr></table></td></tr></table><table><tr><th>b</th><th>c</th></tr></table></div></body>");
    expect(md).toContain("| b | c |\n| --- | --- |");
  });
});

describe("a table of data", () => {
  test("has its first row filled up to the widest, and the others as the page wrote them", () => {
    const md = htmlToMarkdown("<body><table><tr><td>a</td></tr><tr><td>b</td><td>c</td><td>d</td></tr><tr><td>e</td><td>f</td></tr></table></body>");
    expect(md).toBe("| a |  |  |\n| --- | --- | --- |\n| b | c | d |\n| e | f |");
  });

  test("of one long row and many short ones comes no longer than it was", () => {
    const page = `<body><table><tr>${"<td>x".repeat(4000)}${"<tr><td>y".repeat(2000)}</table></body>`;
    expect(htmlToMarkdown(page).length).toBeLessThan(3 * page.length);
  });

  test("keeps its caption, and a cell the page wrote without a row", () => {
    expect(htmlToMarkdown("<body><table><caption>Limits per plan</caption><tbody><tr><td>Free</td><td>100</td></tr></tbody></table></body>")).toBe(
      "Limits per plan\n\n| Free | 100 |\n| --- | --- |",
    );
    expect(htmlToMarkdown("<body><p>Before.</p><table><td>Only a cell</td></table></body>")).toBe("Before.\n\nOnly a cell");
  });

  test("keeps the rows a page put inside a form", () => {
    expect(htmlToMarkdown("<body><table><form><tr><td>Name</td><td>Rina</td></tr></form></table></body>")).toContain("| Name | Rina |");
  });
});

describe("a table with merged cells", () => {
  const md = (rows: string): string => htmlToMarkdown(`<body><table>${rows}</table></body>`);

  test("has every value under its own column, the merged words said in each place they cover", () => {
    const rows = "<tr><th>Plan<th>Region<th>Price<tr><td rowspan=2>Pro<td>US<td>$10<tr><td>EU<td>$12<tr><td colspan=2>Free<td>$0";
    expect(md(rows)).toBe("| Plan | Region | Price |\n| --- | --- | --- |\n| Pro | US | $10 |\n| Pro | EU | $12 |\n| Free | Free | $0 |");
  });

  test("leaves the other places of a long merged cell empty, and takes a span as far as the rows go", () => {
    const long = "Terms apply. ".repeat(9).trim();
    expect(md(`<tr><td>a<td>b<tr><td colspan=2>${long}<tr><td>c<td>d`)).toContain(`| ${long} |  |\n| c | d |`);
    expect(md("<tr><td>a<td>b<tr><td rowspan=0>all<td>1<tr><td>2")).toEndWith("| all | 1 |\n| all | 2 |");
    expect(md("<tr><td>a<td>b<tr><td rowspan=9>all<td>1<tr></tr>")).toEndWith("| all | 1 |\n| all |");
    expect(md("<tr><td rowspan=two>a<td colspan=-3>b<tr><td>c<td>d")).toBe("| a | b |\n| --- | --- |\n| c | d |");
  });

  test("with a place no cell reaches, keeps the value that came down in its column", () => {
    expect(md("<tr><td>a<td>b<td rowspan=2>c<tr><td>d")).toEndWith("| d |  | c |");
  });

  test("of spans no real table holds is left as written, and costs no more than one without them", () => {
    const page = (cell: string) => `<body><table>${`<tr>${cell.repeat(40)}`.repeat(100)}</table></body>`;
    const spanned = page("<td rowspan=65534 colspan=1000>x");
    expect(htmlToMarkdown(spanned).length).toBeLessThan(3 * spanned.length);
    // The best of three each, one beside the other: about the same, and some fifty times as much where every place is laid.
    const cost = (html: string) =>
      Math.min(
        ...[1, 2, 3].map(() => {
          const from = performance.now();
          htmlToMarkdown(html);
          return performance.now() - from;
        }),
      );
    expect(cost(spanned)).toBeLessThan(10 * cost(page("<td rowspan=1 colspan=1>x")));
    // One cell over many places of its own row, past the most one is taken to be.
    expect(md("<tr><td colspan=100000>wide<tr><td>a").split("wide").length - 1).toBe(100);
    // Few places added by the spans themselves, many by the empty places left of them.
    const gaps = `<tr>${"<td>x".repeat(2000)}<td rowspan=0>y${"<tr><td>z".repeat(2000)}`;
    expect(md(gaps).length).toBeLessThan(100_000);
  });
});
