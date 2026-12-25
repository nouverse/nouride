/**
 * What an element's own width lets it do, followed as the window is resized, the menu beside the page is folded and
 * expanded, or the page stands in a panel beside a chat: for what is drawn in one place or another by that width, where
 * a class could only hide one of the two. Null until it is measured, and where nothing lays it out.
 */

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** A rem in pixels, as the document has it: panels and boxes are sized in rems, so the room they need is too. */
function remPx(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export function useOwnWidth(element: RefObject<HTMLElement | null>, fits: (width: number, rem: number) => boolean): boolean | null {
  const [fitting, setFitting] = useState<boolean | null>(null);
  const asked = useRef(fits);
  asked.current = fits;
  useLayoutEffect(() => {
    const at = element.current;
    if (!at) return undefined;
    const measure = () => {
      const width = at.getBoundingClientRect().width;
      setFitting(width > 0 ? asked.current(width, remPx()) : null);
    };
    measure();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(at);
    return () => watch?.disconnect();
  }, [element]);
  return fitting;
}
