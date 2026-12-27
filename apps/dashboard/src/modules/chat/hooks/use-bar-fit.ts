/**
 * How much of its buttons a conversation's bar draws, by what it holds and not by a width: every button with its word
 * (`words`), the icons alone (`icons`), or with those that More has as rows put away there (`packed`). The first of the
 * three that leaves whole what is marked `data-fit-whole`, the agent's name and its state, is the one it takes.
 * One width for all could not say it: a long model name, a ring or "Waiting for you" needs more of the bar than none,
 * "Opus" and "Idle", and at the width that suited those the pill lay under the buttons.
 *
 * It is said on the bar as `data-fit`, which the classes in it go by (`bar-icons:`, `bar-packed:` in `main.css`), so each
 * form is tried on the bar itself and the one kept is on it before anything is painted. Measured again as the bar is
 * resized, as what is in it changes (a ring's share arrives, a turn begins) and once the fonts are there.
 */

import { useLayoutEffect, useState, type RefObject } from "react";

export type BarFit = "words" | "icons" | "packed";

const FITS: readonly BarFit[] = ["words", "icons", "packed"];

/** What a browser's own sums of fractions may differ by, and draws no "…" for. */
const ROUNDING = 0.02;

/**
 * By the words' own width and not by `scrollWidth`, which is whole pixels: a box a third of a pixel short of its words
 * reads as wide enough there, and is drawn with "…".
 */
function isWhole(words: HTMLElement): boolean {
  const range = document.createRange();
  range.selectNodeContents(words);
  return range.getBoundingClientRect().width <= words.getBoundingClientRect().width + ROUNDING;
}

function fitOf(bar: HTMLElement): BarFit {
  const words = [...bar.querySelectorAll<HTMLElement>("[data-fit-whole]")];
  return FITS.find((fit) => {
    bar.dataset.fit = fit;
    return words.every(isWhole);
  }) ?? "packed";
}

export function useBarFit(bar: RefObject<HTMLElement | null>): BarFit {
  const [fit, setFit] = useState<BarFit>("words");
  useLayoutEffect(() => {
    const at = bar.current;
    if (!at) return undefined;
    let gone = false;
    const measure = () => {
      if (!gone) setFit(fitOf(at));
    };
    measure();
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resized?.observe(at);
    const changed = new MutationObserver(measure);
    changed.observe(at, { childList: true, characterData: true, subtree: true });
    void document.fonts?.ready.then(measure);
    return () => {
      gone = true;
      resized?.disconnect();
      changed.disconnect();
    };
  }, [bar]);
  return fit;
}
