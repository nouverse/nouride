/**
 * How many of the screen's own pixels one of the page's is: two on most phones and laptops, and another number once the
 * browser zooms or its window is moved to another screen. One listener for all that ask, a page having many faces.
 */

import { useSyncExternalStore } from "react";

const asking = new Set<() => void>();
let query: MediaQueryList | undefined;

/** A query is true for one ratio only: what it says once is that this one is over. */
function listen(): void {
  query?.removeEventListener("change", changed);
  query = asking.size > 0 ? window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`) : undefined;
  query?.addEventListener("change", changed);
}

function changed(): void {
  listen();
  for (const tell of asking) tell();
}

function subscribe(tell: () => void): () => void {
  asking.add(tell);
  if (asking.size === 1) listen();
  return () => {
    asking.delete(tell);
    if (asking.size === 0) listen();
  };
}

const now = () => window.devicePixelRatio || 1;
/** Where there is no window: drawn as words, as a test reads a page. */
const none = () => 1;

export function usePixelRatio(): number {
  return useSyncExternalStore(subscribe, now, none);
}
