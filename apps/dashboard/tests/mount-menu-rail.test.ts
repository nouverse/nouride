/**
 * Which menu a window has, by its width: a phone the tab bar, a laptop the menu with its names, and between them (an
 * unfolded phone, a small tablet) the menu folded to its icons beside the page. Those widths had the phone's tab bar
 * across a screen twice a phone's width, and a page one column wide over it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

/** The menu a page is drawn with at a width, and what of it can be pressed. */
async function menuAt(width: number) {
  dom.happyDOM.setViewport({ width, height: 800 });
  const seen = { beside: false, names: false, expand: false, fold: false, sheet: false };
  await renderPage("/agents", async (host) => {
    const body = host.ownerDocument.body;
    const menu = () => body.querySelector('nav[aria-label="Menu"]');
    await eventually(() => menu() !== null || body.querySelector('nav[aria-label="Tabs"]') !== null, 4_000, "a menu");
    // The page has sheets of its own; the menu's is the one that holds it.
    seen.sheet = menu()?.closest("[data-sheet]") != null;
    seen.beside = menu() !== null && !seen.sheet;
    seen.expand = body.querySelector('button[aria-label="Expand the menu"]') !== null;
    seen.fold = body.querySelector('button[aria-label="Fold the menu to icons"]') !== null;
    seen.names = seen.beside && menu()!.closest("div.w-\\[5\\.5rem\\]") === null;
  });
  return seen;
}

describe("the menu by the window's width", () => {
  test("a phone has the tab bar, with the menu in More's sheet", async () => {
    expect(await menuAt(599)).toMatchObject({ beside: false, sheet: true });
  });

  test("an unfolded phone and a tablet have its icons beside the page, with no Expand: its names have no room", async () => {
    for (const width of [600, 768, 1023]) expect({ width, ...(await menuAt(width)) }).toEqual({ width, beside: true, names: false, expand: false, fold: false, sheet: false });
  });

  test("a laptop has its names, and the button that folds it", async () => {
    expect(await menuAt(1024)).toEqual({ beside: true, names: true, expand: false, fold: true, sheet: false });
  });

  test("the stylesheet turns at the width the page's code does", () => {
    const source = (path: string) => readFileSync(join(import.meta.dir, "../src", path), "utf8");
    const rem = Number(/--breakpoint-rail: ([\d.]+)rem;/.exec(source("styles/main.css"))?.[1]);
    const px = Number(/const RAIL = "\(min-width: (\d+)px\)"/.exec(source("commons/hooks/use-wide.ts"))?.[1]);
    expect(rem * 16).toBe(px);
  });
});
