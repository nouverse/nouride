/**
 * A conversation's bar laid out for a test: happy-dom lays nothing out, so what the bar's own words have (its agent's
 * name, its state) is given for each form the bar is tried in (`data-fit`), and what they need is their letters at a
 * width each. The forms are the header's; this says only what a browser would have answered.
 */

import { dom } from "./mount-harness.ts";

const LETTER = 8;

export function barLayout(room: Record<"words" | "icons" | "packed", number>) {
  const proto = (dom as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
  const before = (["clientWidth", "scrollWidth"] as const).map((name) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
  const has = (at: HTMLElement) => (at.dataset.fitWhole === undefined ? undefined : room[(at.closest("header")?.dataset.fit ?? "words") as keyof typeof room]);
  const define = (name: string, get: (at: HTMLElement) => number) => Object.defineProperty(proto, name, { configurable: true, get(this: HTMLElement) { return get(this); } });
  define("clientWidth", (at) => has(at) ?? 0);
  define("scrollWidth", (at) => (has(at) === undefined ? 0 : (at.textContent ?? "").length * LETTER));
  return {
    /** The buttons take more or less from here on: told as a browser would tell it, by what is in the bar changing. */
    room,
    restore: () => {
      for (const [name, was] of before) {
        if (was) Object.defineProperty(proto, name, was);
        else delete (proto as Record<string, unknown>)[name];
      }
    },
  };
}
