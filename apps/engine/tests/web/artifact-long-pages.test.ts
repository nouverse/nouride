/**
 * An artifact's page is read for every edit by hand, every check and every visit to edit it, in the daemon's one thread.
 * The work grows with the page's length: a table of twenty thousand cells took five seconds, and a page of elements
 * nobody closed minutes.
 */

import { describe, expect, test } from "bun:test";
import { checkArtifact } from "@/modules/web/control/artifact-check.ts";
import { forEdit, giveIds, spliceEdits } from "@/modules/web/control/artifact-edit.ts";
import { elements, tree } from "@/modules/web/control/artifact-html.ts";

const CHARS = 300_000;
const LONGEST_MS = 3000;

function inTime<T>(work: () => T): T {
  const began = performance.now();
  const result = work();
  expect(performance.now() - began).toBeLessThan(LONGEST_MS);
  return result;
}

const full = (of: string) => of.repeat(Math.ceil(CHARS / of.length));

describe("a long page", () => {
  test("of elements in each other is read once, whatever they are", () => {
    for (const mark of ["<div>", "<b>", "<p><button>", "<table><tr>", "<li><b>", "<td></td>", "</b>", "<svg>"]) {
      const page = `${full("<b>")}${full(mark)}`;
      expect(inTime(() => elements(tree(page))).length).toBeGreaterThanOrEqual(CHARS / 3);
    }
  });

  test("of cells is given its ids, opened to be edited, and an edit of one put in, all in time", () => {
    const cells = Array.from({ length: 20_000 }, (_, i) => `<tr><td>Cell ${i} of a long table</td></tr>`).join("\n");
    const { html, given } = inTime(() => giveIds(`<table>${cells}</table>`));
    expect(given).toBe(20_000);
    expect(html.replace(/ data-mid="[0-9a-z]{6}"/g, "")).toBe(`<table>${cells}</table>`);
    expect(inTime(() => forEdit(html, (page) => page, (words) => words.includes("Cell 7"))).split("data-nr-masked").length - 1).toBe(1111);
    const id = /data-mid="([0-9a-z]{6})">Cell 19999 /.exec(html)![1]!;
    const edited = inTime(() => spliceEdits(html, [{ id, before: ["Cell 19999 of a long table"], after: ["The last"] }], () => false));
    expect(edited).toMatchObject({ ok: true });
    expect(edited.ok && edited.html).toBe(html.replace("Cell 19999 of a long table", "The last"));
  });

  test("is checked in time", () => {
    expect(inTime(() => checkArtifact(full("<p>word</p>"), "")).textElements).toBe(Math.ceil(CHARS / 11));
  });
});

describe("what an open element is closed by", () => {
  const names = (html: string) => {
    const said = (el: ReturnType<typeof tree>): string => `${el.tag.name}(${el.children.flatMap((child) => ("tag" in child ? [said(child)] : [])).join(" ")})`;
    return said(tree(html)).slice("#document(".length, -1);
  };

  test("the nearest that its rule names, and none behind the element that holds them", () => {
    expect(names("<ul><li>a<b>c<li>d</ul>")).toBe("ul(li(b()) li())");
    expect(names("<ul><li>a<ul><li>b</ul><li>c</ul>")).toBe("ul(li(ul(li())) li())");
    expect(names("<table><tr><td>a<table><tr><td>b</table><td>c</table>")).toBe("table(tr(td(table(tr(td()))) td()))");
    expect(names("<p>a<div>b</div><p><button><div>c</div></button></p>")).toBe("p() div() p(button(div()))");
    expect(names("<p>a<b>b</p>c</b><i>d</x></i>")).toBe("p(b()) i()");
  });
});
