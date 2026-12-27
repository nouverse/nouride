/**
 * A finger held still on something, which is what a right click is to a mouse. A mouse's right click stays the browser's
 * own. A finger that moves is scrolling, and the hold is let go of: nothing here keeps a touch from the browser, so the
 * page scrolls from anywhere on it.
 *
 * The browser's own long press is a finger's too: it selects the word under it, and brings up a menu. Over what is held
 * here neither comes.
 */

import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

const HOLD_MS = 450;
/** How long after a finger is lifted its click may still come. */
const CLICK_MS = 400;
/** How far a finger held still may drift. */
const DRIFT_PX = 10;

function isFor(frame: Element, target: Element): boolean {
  // One held inside another is the inner one's.
  if (target.closest("[data-hold]") !== frame) return false;
  // What a finger held on it is for already: a link's own menu, a button's press, a player's line. A message's files are
  // part of it, though each is a button or a link.
  const own = target.closest("a, button, input, textarea, select, summary, audio, video[controls]");
  return !own || (own.closest("[data-file-rows], [data-album]") !== null && !own.matches("audio, video"));
}

/**
 * Nothing is chosen while the finger is down. Chrome on a phone chooses the word under it a moment before the hold is
 * one, and takes the touch from the page for that word's two handles, so nothing here ever came up.
 */
function chooseNothing(): void {
  const down = new AbortController();
  const until = { capture: true, signal: down.signal };
  window.addEventListener("selectstart", (choosing) => choosing.preventDefault(), until);
  // On the window: what was held may be gone by the time the finger is.
  for (const lifted of ["pointerup", "pointercancel"]) window.addEventListener(lifted, () => down.abort(), until);
}

/** The finger that held is lifted, and that is no press: over a picture it would open it. */
function swallowClick(): void {
  const over = new AbortController();
  const until = { capture: true, signal: over.signal };
  const lifted = () => void setTimeout(() => over.abort(), CLICK_MS);
  window.addEventListener(
    "click",
    (click) => {
      click.preventDefault();
      click.stopPropagation();
      over.abort();
    },
    until,
  );
  // The next press is a press, and there may be no click to come: after the browser's own long press there is none.
  window.addEventListener("pointerdown", () => over.abort(), until);
  window.addEventListener("pointerup", lifted, until);
  window.addEventListener("pointercancel", lifted, until);
}

/** Spread on what is held. */
export function useHold(onHold: () => void) {
  const held = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const isTouched = useRef(false);
  const letGo = () => {
    if (held.current) clearTimeout(held.current.timer);
    held.current = null;
  };
  useEffect(() => letGo, []);

  return {
    "data-hold": "",
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      // A second finger is a pinch.
      letGo();
      isTouched.current = event.pointerType === "touch" && isFor(event.currentTarget, event.target as Element);
      if (!isTouched.current || !event.isPrimary) return;
      chooseNothing();
      const hold = () => {
        held.current = null;
        window.getSelection()?.removeAllRanges();
        swallowClick();
        onHold();
      };
      held.current = { timer: setTimeout(hold, HOLD_MS), x: event.clientX, y: event.clientY };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (held.current && Math.hypot(event.clientX - held.current.x, event.clientY - held.current.y) > DRIFT_PX) letGo();
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      if (isTouched.current) event.preventDefault();
    },
  };
}
