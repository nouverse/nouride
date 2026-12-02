/**
 * Whether the page has room for the panel beside its canvas (`lib/panel-room.ts`), followed as the window is resized
 * or the menu beside the page is folded and expanded. One answer for the page: what is drawn where (a pressed box's
 * fields in the panel or in the box) and how the panel is laid out both read it, so the two cannot disagree at the
 * width where it turns.
 */

import { useLayoutEffect, useState, type RefObject } from "react";
import { useDesktop, useLaptop } from "@/commons/hooks/use-wide";
import { roomBeside } from "../lib/panel-room";

/** A rem in pixels, as the document has it: the panel and the boxes are sized in rems, so the room they need is too. */
function remPx(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export function useRoomBeside(page: RefObject<HTMLElement | null>): boolean {
  // Only where the menu stands beside the page. Under a laptop's width a page can be as wide (nothing is beside it),
  // but its shell is a phone's: the header that comes back on a scroll up covered the panel's top and its title.
  const menuBeside = useLaptop();
  // Until the page is measured, and where nothing lays it out: what the window's own width says.
  const byWindow = useDesktop();
  const [measured, setMeasured] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return undefined;
    const measure = () => {
      const width = element.getBoundingClientRect().width;
      setMeasured(width > 0 ? roomBeside(width, remPx()) : null);
    };
    measure();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(element);
    return () => watch?.disconnect();
  }, [page]);
  return menuBeside && (measured ?? byWindow);
}
