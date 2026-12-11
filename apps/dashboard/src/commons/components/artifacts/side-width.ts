/**
 * How wide a chat stands beside a page: on the Chats page, a conversation with an artifact open beside it, and over an
 * artifact full screen, its chat expanded and docked (`PageChat`). One width for both, kept by this browser: to the
 * person they are one chat beside one page, so the width set in one is the other's. Set by the line between the two
 * (`SideDivider`): dragged, or moved by the arrow keys once it has the focus; a double press gives each chat its own
 * width again. Until the person sets one, each stands as wide as it always did.
 *
 * Held between a chat whose name, box and buttons still fit, and a page beside it a phone's width: by the drag, and by
 * the browser itself (`sideWidthStyle`), so a window made narrower after the drag keeps both. The chat's floor is the
 * one that gives: a page under its Phone width is drawn narrower, a chat under 25rem cut its agent's name, broke its
 * event lines in two and pushed its header's ⋯ outside it (measured in Chromium and WebKit). While it is dragged the chat's width is written on the element alone and kept once it is let go: the page
 * around it is not drawn again at every move of a pointer, nor the browser's storage written sixty times a second.
 */

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { useKept } from "@/commons/hooks/use-kept";

/** Where this browser keeps the width: null until the person sets one. */
const WIDTH_KEY = "nouride-chat-beside-width";
/** The narrowest chat, 25rem: its agent's name whole, an event on one line, its header's ⋯ inside it. */
const CHAT_MIN_PX = 400;
/** The narrowest page beside it: a small phone's width. Its bar wraps to two rows there and cuts nothing. */
const PAGE_MIN_PX = 320;
/** How far an arrow key moves the line. */
const KEY_STEP_PX = 16;

/** Which side of the page the chat stands on: dragged toward the page, it widens. */
export type ChatSide = "left" | "right";

const isWidth = (value: unknown): value is number | null => value === null || (typeof value === "number" && Number.isFinite(value) && value > 0);

/** A chat `width` wide in a row `across` wide: no narrower than its floor, and the page beside it no narrower than its. */
function heldWidth(width: number, across: number): number {
  return Math.round(Math.max(CHAT_MIN_PX, Math.min(across - PAGE_MIN_PX, width)));
}

/**
 * The chat's width as CSS: kept, or `own` where none is, and held to both floors by the browser as the window changes.
 * A width kept under the chat's floor, by a build whose floor was lower, is drawn at the floor.
 */
export function sideWidthStyle(width: number | null, own: string): CSSProperties {
  const drawn = width === null ? own : `${Math.max(CHAT_MIN_PX, width)}px`;
  return { flex: "none", width: drawn, minWidth: `${CHAT_MIN_PX}px`, maxWidth: `calc(100% - ${PAGE_MIN_PX}px)` };
}

/** What the line takes: a press that drags, the arrow keys, and a double press. */
export interface SideHandle {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onDoubleClick: () => void;
}

/** The row the line stands in, and the chat in it: the elements that say they are. */
const rowOf = (line: HTMLElement) => line.closest<HTMLElement>("[data-side-row]");
const chatIn = (row: HTMLElement | null) => row?.querySelector<HTMLElement>("[data-side-chat]") ?? null;

export function useSideWidth(side: ChatSide): { width: number | null; held: boolean; handle: SideHandle } {
  const [kept, keep] = useKept<number | null>(WIDTH_KEY, null, isWidth);
  const [held, setHeld] = useState(false);
  const drag = useRef<{ pointer: number; from: number; start: number; across: number; chat: HTMLElement; now: number | null } | null>(null);
  /** A pixel the pointer moves toward the page is a pixel more of chat: rightward when it stands on the left. */
  const way = side === "left" ? 1 : -1;

  const end = (event: PointerEvent<HTMLElement>) => {
    const was = drag.current;
    if (!was || was.pointer !== event.pointerId) return;
    drag.current = null;
    setHeld(false);
    // A press that did not move sets nothing: the chat stays as wide as it stood, kept or not.
    if (was.now !== null) keep(was.now);
  };

  const handle: SideHandle = {
    onPointerDown: (event) => {
      const row = rowOf(event.currentTarget);
      const chat = chatIn(row);
      if (!row || !chat || event.button !== 0) return;
      // Not a text selection, and not the page scrolled under a finger.
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag.current = { pointer: event.pointerId, from: event.clientX, start: chat.getBoundingClientRect().width, across: row.getBoundingClientRect().width, chat, now: null };
      setHeld(true);
    },
    onPointerMove: (event) => {
      const was = drag.current;
      if (!was || was.pointer !== event.pointerId) return;
      was.now = heldWidth(was.start + (event.clientX - was.from) * way, was.across);
      was.chat.style.width = `${was.now}px`;
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onKeyDown: (event) => {
      const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      const row = rowOf(event.currentTarget);
      const chat = chatIn(row);
      if (step === 0 || !row || !chat) return;
      event.preventDefault();
      const across = row.getBoundingClientRect().width;
      // From what is kept now, not from the width this line was drawn with: two presses before a draw are two steps. A
      // width kept under the floor moves from the floor, where it is drawn.
      keep((now) => heldWidth(Math.max(CHAT_MIN_PX, now ?? chat.getBoundingClientRect().width) + step * way * KEY_STEP_PX, across));
    },
    onDoubleClick: () => keep(null),
  };

  return { width: kept, held, handle };
}
