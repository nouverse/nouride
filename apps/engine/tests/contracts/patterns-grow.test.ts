/**
 * A regular expression runs in the daemon's one thread and nothing can stop it, so none in the sources may take more than
 * its text's length again and again: `\/+$` on a run of slashes with a word behind it, or `<!--[\s\S]*?-->` on comments
 * nobody closed, looks through the rest of the text from every place it could begin. A connected app, a web page, a file
 * or a model decides what the text is, and a megabyte of it held everything up for minutes.
 *
 * Each pattern is tried on texts made of its own parts (`patterns/texts.ts`). One that is refused here:
 * - takes a run off an end: begin it where the run begins, `(?<!\/)\/+$`;
 * - looks from an opening to its close: let nothing in between open again, `\[[^[\]]*\]`, or look for each close once
 *   (`nextOf`, packages/shared);
 * - looks for one word behind another: `holdsInOrder` (`commons/in-order.ts`);
 * - has two parts beside each other that take the same: leave one of them out, or say how many it takes at most.
 */

import { expect, test } from "bun:test";
import { workOf } from "../wait.ts";
import { textsFor } from "./patterns/texts.ts";
import { patterns, type Written } from "./patterns/written.ts";

/** By its file or as it is written, a pattern that may grow, and what keeps the text it reads short whoever wrote it. */
const HELD_SHORT = new Map([
  ["apps/engine/src/modules/setup/folder-words.ts", "a refusal of a folder, which has 5,000 characters at most"],
  ["/(?:\\/|\\b(?:cd|pushd)\\s+(?:(?:-|[\\d&]*[<>])\\S*\\s+)*)$/", "the 40 characters in front of a quote"],
  ["/\\{[^}]*\\}/g", "a setting of an MCP server's, one line of a file this install keeps"],
]);

function look(pattern: RegExp, text: string): void {
  if (pattern.global && !pattern.sticky) for (const hit of text.matchAll(pattern)) void hit;
  else {
    pattern.lastIndex = 0;
    pattern.exec(text);
  }
}

function took(pattern: RegExp, text: string): number {
  const began = performance.now();
  look(pattern, text);
  return performance.now() - began;
}

const worked = (pattern: RegExp, text: string): number => workOf(() => look(pattern, text));
const least = (of: typeof took, pattern: RegExp, text: string): number => Math.min(of(pattern, text), of(pattern, text), of(pattern, text));
/** Taken for so many characters, it is looked at no longer ones. */
const FAR_TOO_LONG = 200;

/** The text on which this pattern's work grows faster than the text does, or null. */
function growsOn({ source, flags }: Written): string | null {
  const pattern = new RegExp(source, flags);
  for (const { before, again } of textsFor(source, flags)) {
    for (const behind of ["", "\u0001"]) {
      const text = (length: number) => before + again.repeat(Math.ceil(length / again.length)) + behind;
      const said = () => JSON.stringify([before.slice(-80), again, behind]);
      // One that doubles with every sign more never comes back from a long text.
      for (const short of [26, 80, 400]) if (took(pattern, text(short)) > 20 && worked(pattern, text(short)) > 20) return said();
      if (took(pattern, text(8_000)) < 1.5) continue;
      const long = least(took, pattern, text(8_000));
      if (long <= 8 * Math.max(0.1, least(took, pattern, text(2_000)))) continue;
      // The clock is quick to ask, and other programs beside this one can make it seem so. The processor says if it is. A
      // core it shares with them is slower too, so eight times the text: straight work is eight times as much, work that
      // grows 64 times, and half or twice the speed in one of the two leaves them apart.
      if (long > FAR_TOO_LONG || least(worked, pattern, text(64_000)) > 24 * Math.max(0.1, least(worked, pattern, text(8_000)))) return said();
    }
  }
  return null;
}

test("no pattern's work grows faster than its text", () => {
  const all = [...patterns()];
  expect(all.length).toBeGreaterThan(800);
  const growing = all.flatMap(([written, one]) => {
    if (HELD_SHORT.has(written) || HELD_SHORT.has(one.at.split(":")[0]!)) return [];
    const on = growsOn(one);
    return on ? [`${one.at}  ${written}  on ${on}`] : [];
  });
  expect(growing).toEqual([]);
}, 120_000);
