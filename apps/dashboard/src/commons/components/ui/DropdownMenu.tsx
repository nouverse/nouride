/**
 * A button that opens a menu, the one way the dashboard does it: the menu is drawn on `document.body`, placed by
 * `placeMenu` (inside the window, flipped up when there is no room below), and closed by a click elsewhere, Escape, an
 * item that calls `close`, or its button scrolling out of the window. Replaces daisyUI's `dropdown`, whose fixed-width list tied to the button's edge left a
 * phone's screen and slid under the next card.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { outOfSight, placeMenu } from "@/commons/lib/menu-place";

export function DropdownMenu({
  trigger,
  triggerClassName,
  ariaLabel,
  width,
  maxHeight = 360,
  align = "end",
  beside = false,
  menuClassName,
  onButton,
  children,
}: {
  trigger: ReactNode;
  triggerClassName: string;
  ariaLabel?: string;
  /** The menu's width where the window has room for it; narrower on a phone, never wider than the window. */
  width: number;
  maxHeight?: number;
  /** Which edge of the button the menu lines up with. */
  align?: "start" | "end";
  /** Drawn to the right of its button, their feet level: a rail's menu, which over or under its button would cover the rail. */
  beside?: boolean;
  menuClassName: string;
  /** Its button as it is drawn, null as it goes: for a panel one of its items opens under it, and to give it the focus. */
  onButton?: (button: HTMLButtonElement | null) => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLUListElement>(null);
  /** By an item or by Escape. The focus, where the menu had it, is its button's again: so is it once what the item opened is closed. */
  const close = () => {
    if (menu.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
    setOpen(false);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const box = button.current?.getBoundingClientRect();
      if (!box || !button.current) return;
      if (outOfSight(button.current, { height: window.innerHeight })) {
        setOpen(false);
        return;
      }
      const [wide, tall] = [window.innerWidth, window.innerHeight];
      setPlace(
        beside
          ? { position: "fixed", left: box.right + 8, bottom: Math.max(8, tall - box.bottom), width: Math.max(0, Math.min(width, wide - box.right - 16)), maxHeight: tall - 16 }
          : { position: "fixed", ...placeMenu(box, { width: wide, height: tall }, { width, maxHeight }, align) },
      );
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, width, maxHeight, align, beside]);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !menu.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <>
      <button
        ref={(node) => {
          button.current = node;
          onButton?.(node);
        }}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && place && createPortal(
        <ul ref={menu} role="menu" aria-label={ariaLabel} style={place} className={`menu z-[1000] flex-nowrap overflow-y-auto ${menuClassName}`}>
          {children(close)}
        </ul>,
        document.body,
      )}
    </>
  );
}
