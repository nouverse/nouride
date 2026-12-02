/**
 * The room the panel beside an automation's canvas has. Whether it stands there at all is the page's own width to
 * say (`roomBeside`; `hooks/use-room-beside.ts` measures the page). How tall it may be: from where it stands to the
 * window's foot, less a margin (`panelRoom`; `hooks/use-panel-room.ts` reads the page and writes the answer). Both
 * pure (`tests/automation-panel-room.test.ts`).
 *
 * The panel was as tall as "the window less 13rem", a guess at the page's head over it. With the page scrolled the
 * head was gone and the guess left a hand's width of nothing under the panel, while the panel's own fields were cut
 * off above it. So the room is measured: the panel stands at its row's top until that scrolls past, then stays a
 * margin under the window's top, and ends a margin over the window's foot. Where the chat's button floats over the
 * panel's corner, it ends over the button: Done is at that corner.
 */

export interface Span {
  left: number;
  right: number;
  top: number;
}

/** The margin kept at the window's top once the page is scrolled (the panel's `top-4`), and at its foot. */
export const PANEL_MARGIN = 16;
/** Never shorter than a few fields: in a window too short for that, the page scrolls to the rest. */
const LEAST = 280;
const CLEAR = 12;

export function panelRoom(at: { /** The top of the row the panel stands in, in the window. */ rowTop: number; viewHeight: number; panel: Pick<Span, "left" | "right">; /** The chat's button, where it is drawn. */ chat: Span | null }): number {
  const top = Math.max(at.rowTop, PANEL_MARGIN);
  const over = at.chat && at.chat.left < at.panel.right && at.chat.right > at.panel.left ? at.chat.top - CLEAR : at.viewHeight - PANEL_MARGIN;
  return Math.max(LEAST, Math.round(over - top));
}

/**
 * The least width of a page, in rems, at which the panel stands beside its canvas: what a window of 1280px leaves a
 * page beside the whole menu, 960px, less a scrollbar where one is drawn (some 17px at its widest), in whole rems. A
 * narrower page opens a pressed box's fields inside the box.
 */
const BESIDE_REMS = 58;

/**
 * Whether a page that wide has room for the panel beside its canvas. Asked of the page and not of the window: the
 * rule was a window of 1280px, set while the whole menu stood beside every page. With the menu folded to its icons
 * the page had the same room in a window 168px narrower, and the fields still opened inside the box there.
 */
export function roomBeside(pageWidth: number, rem: number): boolean {
  return pageWidth >= BESIDE_REMS * rem;
}
