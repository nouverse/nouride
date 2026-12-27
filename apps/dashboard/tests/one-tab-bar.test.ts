/**
 * One tab bar in the whole dashboard. There were eight: four looks of `SegmentedTabs`, a section's tabs in a face of
 * their own, four tall boxes on Missions, daisyUI's tabs in three places and a pill in the automation form, so what a
 * tab looked like changed from page to page. A bar is `SegmentedTabs`, or for tabs that are links its two exported
 * classes together, and nothing else draws one.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { SEGMENTED_BAR, segmentClass } from "@/commons/components/ui/SegmentedTabs";

const SRC = join(dirname(import.meta.path), "..", "src");
const THE_BAR = "commons/components/ui/SegmentedTabs.tsx";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith(".tsx") ? [path] : [];
  });
}
const files = sources(SRC).map((path) => ({ name: relative(SRC, path), text: readFileSync(path, "utf8") }));

/** What a bar drawn by hand is made of: the roles of one, or daisyUI's classes for one. */
const BY_HAND = /role="tab(?:list)?"|\btabs?-(?:box|border|lift|active|xs|sm|md|lg|xl)\b/;

describe("one tab bar", () => {
  test("no page draws its own", () => {
    expect(files.some((file) => file.name === THE_BAR && BY_HAND.test(file.text))).toBe(true);
    expect(files.filter((file) => file.name !== THE_BAR && BY_HAND.test(file.text)).map((file) => file.name)).toEqual([]);
  });

  test("a bar of links takes the bar and its tabs from it, never one without the other", () => {
    const links = files.filter((file) => file.name !== THE_BAR && /\bSEGMENTED_BAR\b|\bsegmentClass\b/.test(file.text));
    expect(links.map((file) => file.name).sort()).toEqual(["commons/components/layout/SectionTabs.tsx", "modules/agents/layout.page.tsx"]);
    for (const file of links) expect([file.name, /className=\{(?:cn\()?SEGMENTED_BAR/.test(file.text), /className=\{segmentClass\(/.test(file.text)]).toEqual([file.name, true, true]);
  });

  test("as tall as the search and the pickers beside it, with their corners, and a finger's 44 px to press", () => {
    const px = (words: string, name: RegExp) => Number(words.split(" ").map((word) => name.exec(word)?.[1]).find(Boolean)) * 4;
    const tab = segmentClass(true);
    // The bar: its tab, 4 px of room and a 1 px line over and under it.
    expect(SEGMENTED_BAR.split(" ")).toEqual(expect.arrayContaining(["p-1", "border", "rounded-[14px]"]));
    expect(px(tab, /^h-([\d.]+)$/) + 8 + 2).toBe(40);
    expect(px(tab, /^by-finger:h-([\d.]+)$/) + 8).toBe(44);
    // Beside it the fields are as tall as the whole bar: 40 px, and 46 to a finger.
    expect(tab.split(" ")).toContain("after:-inset-y-1");
    const field = (name: string) => files.find((file) => file.name === `commons/components/ui/${name}.tsx`)!.text;
    for (const name of ["SearchInput", "SearchSelect"]) expect([name, /\bh-10 [^"]*rounded-\[14px\][^"]*by-finger:h-11\.5\b/.test(field(name))]).toEqual([name, true]);
  });
});
