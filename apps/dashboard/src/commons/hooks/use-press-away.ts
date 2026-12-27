/**
 * A press anywhere but on an open list's own parts closes it. Its parts are its button or field and the list itself,
 * which is drawn on `document.body` and so is inside neither.
 */

import { useEffect, useRef, type RefObject } from "react";

export function usePressAway(open: boolean, parts: readonly RefObject<HTMLElement | null>[], onAway: () => void): void {
  const now = useRef({ parts, onAway });
  now.current = { parts, onAway };
  useEffect(() => {
    if (!open) return;
    const pressed = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && now.current.parts.some((part) => part.current?.contains(target))) return;
      now.current.onAway();
    };
    // On its way down: a part of the page that keeps a press to itself closes the list too.
    document.addEventListener("pointerdown", pressed, true);
    return () => document.removeEventListener("pointerdown", pressed, true);
  }, [open]);
}
