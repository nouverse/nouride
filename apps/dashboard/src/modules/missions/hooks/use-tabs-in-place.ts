/**
 * A press on a tab leaves the page where the person is reading it. Its tabs stay at the top of what scrolls, so a press
 * on one halfway down a long part used to open the next from the page's own top, its header and all, and the tabs left
 * the finger that pressed them. Now a row that has stopped at the top stays there and the part pressed begins right
 * under it; a row not yet there does not move at all.
 *
 * A part shorter than the window would pull the page back up, so the parts are given the window's height (`room`) for as
 * long as the row stands at the top.
 */

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { HEAD_CHANGED } from "@/commons/hooks/use-head";
import { scrollerOf } from "@/commons/lib/scroller";

/** How long the phone's header is waited for: scrolled up to, it comes back over the row, which then stops under it. */
const HEADER_MS = 400;

const headNow = () => Number.parseFloat(document.documentElement.style.getPropertyValue("--head")) || 0;

/** How far `mark` is past the line the row stops at: above nought, the row has stopped. */
function past(mark: HTMLElement, scroller: HTMLElement | null): number {
  return (scroller?.getBoundingClientRect().top ?? 0) + headNow() - mark.getBoundingClientRect().top;
}

/** `mark` goes right over the row, `room` on what holds the row and its parts, and `hold` is called as a tab is pressed. */
export function useTabsInPlace(): { mark: RefObject<HTMLDivElement | null>; room: number; hold: () => void } {
  const mark = useRef<HTMLDivElement>(null);
  /** Each press on a tab with the row at the top, and the room its part is given. */
  const [held, setHeld] = useState({ press: 0, room: 0 });

  const hold = useCallback(() => {
    if (!mark.current) return;
    const scroller = scrollerOf(mark.current);
    const room = past(mark.current, scroller) > 0 ? (scroller?.clientHeight ?? window.innerHeight) : 0;
    setHeld((was) => ({ press: was.press + 1, room }));
  }, []);

  // Before the paint, so the part pressed is never seen at the depth the one before it was read at.
  useLayoutEffect(() => {
    const at = mark.current;
    if (!at || held.room === 0) return undefined;
    const scroller = scrollerOf(at) ?? document.documentElement;
    const align = () => {
      scroller.scrollTop -= past(at, scrollerOf(at));
    };
    align();
    window.addEventListener(HEAD_CHANGED, align);
    const stop = () => window.removeEventListener(HEAD_CHANGED, align);
    const timer = setTimeout(stop, HEADER_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [held]);

  return { mark, room: held.room, hold };
}
