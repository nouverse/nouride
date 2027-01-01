/**
 * What the tests of a conversation's scroll share. A browser's layout is not here, so the test says how tall things are
 * and where the view stands, and its own `ResizeObserver` says what it was given to watch and is told when that grew.
 */

import { afterEach, beforeEach } from "bun:test";
import { dom } from "./mount-harness.ts";

/** A `ResizeObserver` that keeps what it watches, and says it grew when the test says so. */
export class WatchedGrowth {
  static all: WatchedGrowth[] = [];
  readonly watching = new Set<Element>();
  constructor(private readonly grew: () => void) {
    WatchedGrowth.all.push(this);
  }
  observe(element: Element): void {
    this.watching.add(element);
  }
  unobserve(element: Element): void {
    this.watching.delete(element);
  }
  disconnect(): void {
    this.watching.clear();
  }
  /** Whatever watches `element` is told it grew. */
  static grow(element: Element): void {
    for (const one of WatchedGrowth.all) if (one.watching.has(element)) one.grew();
  }
}

/** That one in place of the page's, for each test of a file that asks for it. */
export function useWatchedGrowth(): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  let real: unknown;
  beforeEach(() => {
    real = globals.ResizeObserver;
    globals.ResizeObserver = WatchedGrowth;
    WatchedGrowth.all = [];
  });
  afterEach(() => void (globals.ResizeObserver = real));
}

/** The box a conversation under `root` scrolls in, and its content: what holds the exchanges, and grows. */
export function boxOf(root: ParentNode | null): HTMLElement | null {
  let at = (root?.querySelector("[data-agent]") ?? null) as HTMLElement | null;
  while (at && !at.classList.contains("overflow-y-auto")) at = at.parentElement;
  return at;
}
export const contentOf = (box: HTMLElement | null) => [...(box?.children ?? [])].find((child) => child.querySelector("[data-agent]") !== null) as HTMLElement | undefined;
export const watching = (element: Element | null | undefined) => element != null && WatchedGrowth.all.some((one) => one.watching.has(element));
/** The box as a browser would have laid it out: this tall inside, this much of it seen, scrolled this far. */
export function laidOut(box: HTMLElement, at: { height: number; seen: number; top: number }): void {
  Object.defineProperty(box, "scrollHeight", { value: at.height, configurable: true });
  Object.defineProperty(box, "clientHeight", { value: at.seen, configurable: true });
  box.scrollTop = at.top;
}
/** The scroll a browser says after the view has moved, by a hand or by the page. */
export const scrolled = (box: HTMLElement) => box.dispatchEvent(new dom.Event("scroll") as unknown as Event);
/** The reader moves the view to `top`, and the browser says so. */
export function reads(box: HTMLElement, at: { height: number; seen: number; top: number }): void {
  laidOut(box, at);
  scrolled(box);
}
