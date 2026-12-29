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
