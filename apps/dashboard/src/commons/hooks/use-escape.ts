/**
 * Escape for what lies over the page while it is open: a drawer, a sheet, the floating chat. It is for the one on top
 * alone: not for this one where something inside it took the key (`preventDefault`), nor where a dialog or a menu was
 * opened over it since. Those have an Escape of their own, and both went at once: "Delete this conversation?" answered
 * with Escape took the History it was asked from with it.
 *
 * What is on top is read as the key goes down, before anybody is told of it: a dialog's own listener may have put it away
 * by the time this one runs.
 */

import { useEffect, useRef, type RefObject } from "react";
import { composing } from "@/commons/lib/enter-sends";

/** Every dialog and menu on the screen; one put away or on its way out is `inert`, or not there. */
const onScreen = (): Element[] => [...document.querySelectorAll('[role="dialog"], dialog[open], [role="menu"]')].filter((one) => !one.closest("[inert]"));

export function useEscape(open: boolean, panel: RefObject<HTMLElement | null>, onEscape: () => void): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!open) return undefined;
    /** What was there before it lies under it. */
    const under = new Set(onScreen());
    let covered = false;
    const look = (event: KeyboardEvent) => {
      if (event.key === "Escape") covered = onScreen().some((one) => one !== panel.current && !under.has(one));
    };
    const escape = (event: KeyboardEvent) => {
      // One that ends an input method's composition is the word's, not the panel's.
      if (event.key === "Escape" && !event.defaultPrevented && !covered && !composing({ keyCode: event.keyCode, nativeEvent: event })) latest.current();
    };
    document.addEventListener("keydown", look, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", look, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open, panel]);
}
