/**
 * Where a floating chat stands along the window's foot, moved sideways by a grip on its header (`MoveGrip`). One place
 * for both floating chats, the dashboard's own over every page and the one over an artifact's page full screen: they
 * are one panel to the person, so the place they put one is where the other opens too. Kept by this browser as a
 * fraction of the window's width (where the panel's middle stands), so a window made narrower or wider keeps it on the
 * same side.
 *
 * Sideways only, never up or down: the person asked for it moved along the foot and nowhere else, where it covers no
 * more of the page than it did. Dragged with pointer events, so a mouse, a finger and a pen alike, the grip holding the
 * pointer while it moves (`setPointerCapture`), and a cover over the window while it is held (`MoveGrip`): in Chromium
 * a pointer that strayed over an artifact's frame went to the frame's own document, capture or not, and the drag
 * stopped there and was never let go. A capture lost all the same ends the drag where it stood. The arrow keys move it
 * from the focused grip. It stops
 * a margin in from either edge, as the dashboard's card always stood: the drag holds it there, and the browser holds
 * it there as a window is resized (`footLeft`). At a phone's width there is no grip: the panel is a sheet or the
 * window's width.
 */

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useKept } from "@/commons/hooks/use-kept";

/** Where this browser keeps the place: null until the person moves a panel, and each panel stands where it always did. */
const PLACE_KEY = "nouride-floating-chat-place";
/** How far in from either edge a panel stops: the 1rem the dashboard's card stood in from the corner. */
const MARGIN_PX = 16;
/** How far an arrow key moves it: a twentieth of the window's width. */
const KEY_STEP = 0.05;

/** A place as it is kept: four decimals, a seventh of a pixel on a wide screen, and no float's tail on each key. */
const tidy = (place: number) => Math.round(place * 10_000) / 10_000;
const isPlace = (value: unknown): value is number | null => value === null || (typeof value === "number" && value >= 0 && value <= 1);

/** The place a panel `width` wide may take in a window `across` wide: its middle held a margin and half itself in. */
export function heldPlace(place: number, width: number, across: number): number {
  if (across <= 0) return place;
  const low = (MARGIN_PX + width / 2) / across;
  const high = (across - MARGIN_PX - width / 2) / across;
  return low > high ? 0.5 : Math.min(high, Math.max(low, place));
}

/**
 * A panel's left edge, as CSS, for its middle at `place`: held a margin in from each edge by the browser itself, so a
 * window resized after the drag never pushes it off. `width` is the panel's own width, as CSS.
 */
export function footLeft(place: number, width: string): string {
  return `clamp(1rem, calc(${place} * 100vw - ${width} / 2), calc(100vw - ${width} - 1rem))`;
}

/** The side of the window a panel stands nearer: where an expanded chat docks. Right until it is moved. */
export const sideOf = (place: number | null): "left" | "right" => (place !== null && place < 0.5 ? "left" : "right");

/** What the grip takes: a press that drags, and the arrow keys. */
export interface FootGrip {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

/** The panel a grip moves: the nearest element around it that says it stands along the foot. */
const panelOf = (grip: HTMLElement) => grip.closest<HTMLElement>("[data-foot-place]");

/**
 * The place, and the grip's handlers. While it is dragged the place is this page's alone, drawn at each move and kept
 * once it is let go: a write to the browser's storage at every move of a pointer is sixty a second for nothing.
 */
export function useFootPlace(): { place: number | null; moving: boolean; grip: FootGrip } {
  const [kept, keep] = useKept<number | null>(PLACE_KEY, null, isPlace);
  const [moving, setMoving] = useState<number | null>(null);
  /** The grip held: from the press to the let-go, moved or not. */
  const [held, setHeld] = useState(false);
  const drag = useRef<{ pointer: number; from: number; middle: number; width: number; now: number | null } | null>(null);

  const end = (event: PointerEvent<HTMLElement>) => {
    const was = drag.current;
    if (!was || was.pointer !== event.pointerId) return;
    drag.current = null;
    setMoving(null);
    setHeld(false);
    // A press that did not move is no new place: the panel stays where it stood, kept or not.
    if (was.now !== null) keep(tidy(was.now));
  };

  const grip: FootGrip = {
    onPointerDown: (event) => {
      const panel = panelOf(event.currentTarget);
      if (!panel || event.button !== 0) return;
      // Not a text selection, and not the page scrolled under a finger.
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      const box = panel.getBoundingClientRect();
      drag.current = { pointer: event.pointerId, from: event.clientX, middle: box.left + box.width / 2, width: box.width, now: null };
      setHeld(true);
    },
    onPointerMove: (event) => {
      const was = drag.current;
      if (!was || was.pointer !== event.pointerId) return;
      was.now = heldPlace((was.middle + event.clientX - was.from) / window.innerWidth, was.width, window.innerWidth);
      setMoving(was.now);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onKeyDown: (event) => {
      const way = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      const panel = panelOf(event.currentTarget);
      if (way === 0 || !panel) return;
      event.preventDefault();
      const box = panel.getBoundingClientRect();
      // From what is kept now, not from the place this grip was drawn with: two presses before a draw are two steps.
      keep((now) => tidy(heldPlace((now ?? (box.left + box.width / 2) / window.innerWidth) + way * KEY_STEP, box.width, window.innerWidth)));
    },
  };

  return { place: moving ?? kept, moving: held, grip };
}
