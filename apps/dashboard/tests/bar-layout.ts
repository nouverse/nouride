/**
 * A conversation's bar laid out for a test: happy-dom lays nothing out, so what the bar's own words have (its agent's
 * name, its state) is given for each form the bar is tried in (`data-fit`), and what they need is their letters at a
 * width each. The forms are the header's; this says only what a browser would have answered.
 */

import { dom } from "./mount-harness.ts";

/** No whole number, as no browser's is. */
const LETTER = 8.1;

export function barLayout(room: Record<"words" | "icons" | "packed", number>) {
  const window = dom as unknown as { HTMLElement: { prototype: HTMLElement }; Range: { prototype: Range } };
  const box = window.HTMLElement.prototype.getBoundingClientRect;
  const words = window.Range.prototype.getBoundingClientRect;
  const wide = (width: number) => ({ width }) as DOMRect;
  const isMeasured = (at: Node): at is HTMLElement => (at as HTMLElement).dataset?.fitWhole !== undefined;
  window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return isMeasured(this) ? wide(room[(this.closest("header")?.dataset.fit ?? "words") as keyof typeof room]) : box.call(this);
  };
  window.Range.prototype.getBoundingClientRect = function (this: Range) {
    return isMeasured(this.startContainer) ? wide((this.startContainer.textContent ?? "").length * LETTER) : words.call(this);
  };
  return {
    /** The buttons take more or less from here on: told as a browser would tell it, by what is in the bar changing. */
    room,
    restore: () => {
      window.HTMLElement.prototype.getBoundingClientRect = box;
      window.Range.prototype.getBoundingClientRect = words;
    },
  };
}
