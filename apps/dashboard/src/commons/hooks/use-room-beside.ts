/**
 * Whether the page has room for a panel beside its own column (`lib/panel-room.ts`), followed as the window is resized
 * or the menu beside the page is folded and expanded. One answer for the page: what is drawn where (a pressed box's
 * fields in the panel or in the box, a list beside what is open or in its place) and how the panel is laid out both
 * read it, so the two cannot disagree at the width where it turns.
 */

import { useLayoutEffect, useState, type RefObject } from "react";
import { roomBeside } from "@/commons/lib/panel-room";
import { useDesktop, useLaptop } from "./use-wide";

/** A rem in pixels, as the document has it: the panel and the boxes are sized in rems, so the room they need is too. */
function remPx(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/** `rems`: the least width of the page, in rems, that has it. */
export function useRoomBeside(page: RefObject<HTMLElement | null>, rems: number): boolean {
  // From a laptop up. Under that width the menu's icons can stand beside the page, and what is left of it has no room.
  const laptop = useLaptop();
  // Until the page is measured, and where nothing lays it out: what the window's own width says.
  const byWindow = useDesktop();
  const [measured, setMeasured] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return undefined;
    const measure = () => {
      const width = element.getBoundingClientRect().width;
      setMeasured(width > 0 ? roomBeside(width, remPx(), rems) : null);
    };
    measure();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(element);
    return () => watch?.disconnect();
  }, [page, rems]);
  return laptop && (measured ?? byWindow);
}
