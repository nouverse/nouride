/**
 * A table of the docs that is wider than the page can be scrolled, and its words keep off its frame.
 *
 * The frame's corners were cut with `overflow: hidden`. On a phone that cut the last column too, in sixty tables, with
 * no way to the rest of it. Starlight draws no frame, so it has the first and the last cell flush with the page.
 */

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const styles = readFileSync(join(import.meta.dir, "../../../site/src/styles/custom.css"), "utf8");

/** What the docs' stylesheet says of a table, or of the part of it `selector` names. */
function said(selector: string): string {
  const from = styles.indexOf(`.sl-markdown-content ${selector}:not(:where(.not-content *)) {`);
  return from < 0 ? "" : styles.slice(from, styles.indexOf("}", from));
}

test("a table wider than the page is scrolled to its last column", () => {
  expect(said("table")).toContain("overflow-x: auto;");
  expect(said("table")).not.toContain("hidden");
});

test("the first and the last cell of a row keep off the frame", () => {
  expect(said(":is(th, td):first-child")).toContain("padding-inline-start: 1rem;");
  expect(said(":is(th, td):last-child")).toContain("padding-inline-end: 1rem;");
});
