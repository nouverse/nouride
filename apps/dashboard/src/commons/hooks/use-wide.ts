/**
 * Whether the window is a tablet's width or more (768px, Tailwind's `md`): where a panel opens under its button rather
 * than as a sheet from the foot of a phone's screen. And whether it is an unfolded phone's (600px, `rail` in `main.css`):
 * where the menu stands beside the page, folded to its icons, rather than in More's sheet over the tab bar. And whether
 * it is a laptop's (1024px, `lg`): where that menu has room for its names. And whether it is a desktop's (1280px,
 * `xl`): where a page has room for a panel beside its own column, with the menu standing beside both. Followed as the
 * window is resized or a phone is turned. And whether it is read with a finger, beside a mouse or alone.
 */

import { useEffect, useState } from "react";

const RAIL = "(min-width: 600px)";
const WIDE = "(min-width: 768px)";
const LAPTOP = "(min-width: 1024px)";
const DESKTOP = "(min-width: 1280px)";
const LOW = "(max-height: 704px)";
const TOUCH = "(any-pointer: coarse)";

function matchesNow(query: string): boolean {
  try {
    return window.matchMedia(query).matches;
  } catch {
    return true;
  }
}

function useMedia(media: string): boolean {
  const [matches, setMatches] = useState(() => matchesNow(media));
  useEffect(() => {
    let query: MediaQueryList;
    try {
      query = window.matchMedia(media);
    } catch {
      return undefined;
    }
    const changed = () => setMatches(query.matches);
    changed();
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, [media]);
  return matches;
}

export function useRail(): boolean {
  return useMedia(RAIL);
}

export function useWide(): boolean {
  return useMedia(WIDE);
}

export function useLaptop(): boolean {
  return useMedia(LAPTOP);
}

export function useDesktop(): boolean {
  return useMedia(DESKTOP);
}

export function useTouch(): boolean {
  return useMedia(TOUCH);
}

/** A low window: a folding phone opened on its side, or a phone with its keyboard up. What stands over a chat takes it all there. */
export function useLow(): boolean {
  return useMedia(LOW);
}
