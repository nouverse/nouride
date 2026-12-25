/**
 * Whether the page has room for a panel beside its own column (`lib/panel-room.ts`), followed as the window is resized
 * or the menu beside the page is folded and expanded. One answer for the page: what is drawn where (a pressed box's
 * fields in the panel or in the box, a list beside what is open or in its place) and how the panel is laid out both
 * read it, so the two cannot disagree at the width where it turns.
 */

import type { RefObject } from "react";
import { roomBeside } from "@/commons/lib/panel-room";
import { useOwnWidth } from "./use-own-width";
import { useDesktop, useLaptop } from "./use-wide";

/** `rems`: the least width of the page, in rems, that has it. */
export function useRoomBeside(page: RefObject<HTMLElement | null>, rems: number): boolean {
  // Only where the menu stands beside the page. Under a laptop's width a page can be as wide (nothing is beside it),
  // but its shell is a phone's: the header that comes back on a scroll up covered the panel's top and its title.
  const menuBeside = useLaptop();
  // Until the page is measured, and where nothing lays it out: what the window's own width says.
  const byWindow = useDesktop();
  const measured = useOwnWidth(page, (width, rem) => roomBeside(width, rem, rems));
  return menuBeside && (measured ?? byWindow);
}
