/**
 * A scroll container that follows its own bottom, the way a chat is expected to.
 *
 * Four behaviours, and they are separate on purpose:
 *
 * 1. **Open at the bottom.** A conversation is read newest-first, so arriving at the top of a
 *    three-month transcript is arriving in the wrong place. `resetKey` — the conversation's id — snaps
 *    to the end without asking, because a fresh view has no reading position to preserve.
 * 2. **Follow while it grows.** Steps arrive, an answer is revealed a few characters at a time, an
 *    image finishes loading and pushes everything down. A `useEffect` on some length cannot see most
 *    of that; a `ResizeObserver` on the content sees all of it. The box is watched too: a strip that
 *    appears over the composer takes its height from the box, and the newest message with it.
 * 3. **Stop following the moment somebody scrolls up.** That is the difference between a live view and
 *    an unusable one: if the reader has moved away from the end, nothing here is allowed to drag them
 *    back. Scrolling to the bottom again re-arms it.
 * 4. **Go to the end when asked.** What the reader sends is theirs to see, wherever they were reading
 *    (`toEnd`), and `away` says they are far enough from the end for a way back to it.
 *
 * Only the reader stops it. Every scroll said whether the view was at the end, and that was read as the reader's
 * word: the view's own move to the end is a scroll too, said a frame later, and where the content had grown by more
 * than a few lines in that frame (an answer handed over whole, a long conversation still laying itself out) the view
 * was found away from the end it had just gone to, and stopped following. A reader leaves the end by moving up;
 * nothing the page does moves the view up but content getting shorter, or its box taller.
 *
 * However little they move up. A few lines from the end still counted as at it, so a reader who went up by less was
 * taken back by the next words of the answer, and while one was being written could not leave by small steps at all.
 */

import { useCallback, useEffect, useRef, useState } from "react";

/** How close to the end somebody coming back to it has to be, to be at it. A few lines of text. */
const NEAR_BOTTOM_PX = 140;
/** At the very end, but for rounding. */
const AT_END_PX = 2;

/** Where the view stands, how tall what it shows is, and how much of that is seen. */
interface View {
  top: number;
  height: number;
  seen: number;
}
const viewOf = (box: HTMLElement): View => ({ top: box.scrollTop, height: box.scrollHeight, seen: box.clientHeight });
/** How much is below what is seen. */
const below = (view: View): number => view.height - view.top - view.seen;

/** Whether the end is followed once the view has gone from `was` to `now`, by the reader's hand or by the page's. */
function followsAfter(followed: boolean, was: View, now: View): boolean {
  if (below(now) <= AT_END_PX) return true;
  const near = below(now) <= NEAR_BOTTOM_PX;
  if (now.top > was.top) return followed || near;
  if (now.top === was.top) return followed;
  // Up, as what is there got shorter or the box taller: the page's own doing, unless it leaves the view far away.
  return (now.height < was.height || now.seen > was.seen) && near && followed;
}

export interface StickyScroll {
  /** The reader has left the end: what comes is not followed, and they have not seen it. */
  left: boolean;
  /** They have left it, and are too far from it to see what is newest: the way back is offered. */
  away: boolean;
  /** To the end now, and following again: `smooth` for a press the reader watches, at once for what they sent. */
  toEnd: (how?: "smooth") => void;
  /**
   * The view was moved to keep what the reader sees where it was, with something drawn above it (`KeepsPlace.tsx`).
   * Told here, since further down than it was reads as a reader on their way back to the end.
   */
  kept: () => void;
}

export function useStickyScroll<T extends HTMLElement>(options: {
  /** The scrolling element. */
  container: React.RefObject<T | null>;
  /** The element whose height changes — usually the inner list. */
  content: React.RefObject<HTMLElement | null>;
  /** Changing this snaps to the bottom unconditionally. The conversation id. */
  resetKey?: string | undefined;
}): StickyScroll {
  const { container, content, resetKey } = options;
  /** Whether the reader is at the end. Starts true: a new view opens at the bottom. */
  const following = useRef(true);
  /** Where that leaves them, as the page is told it. */
  const [place, setPlace] = useState<"end" | "near" | "away">("end");
  /** What watches the content grow, and the content it watches now. */
  const growth = useRef<ResizeObserver | null>(null);
  const watched = useRef<HTMLElement | null>(null);
  /** The view as it last was, by a scroll, a growth or this hook's own hand: what a move is measured from. */
  const last = useRef<View>({ top: 0, height: 0, seen: 0 });
  const land = useCallback((box: HTMLElement) => {
    box.scrollTop = box.scrollHeight;
    last.current = viewOf(box);
  }, []);

  useEffect(() => {
    const box = container.current;
    if (!box) return undefined;
    last.current = viewOf(box);

    // Away is the reader's leaving, not the view's distance alone: on its way to the end it is short of it, and not away.
    const say = () => setPlace(following.current ? "end" : below(last.current) > NEAR_BOTTOM_PX ? "away" : "near");
    const onScroll = () => {
      const now = viewOf(box);
      // Under a pixel is rounding. A hand that slow adds up to one.
      if (Math.abs(now.top - last.current.top) < 1) now.top = last.current.top;
      following.current = followsAfter(following.current, last.current, now);
      last.current = now;
      say();
    };
    box.addEventListener("scroll", onScroll, { passive: true });

    if (typeof ResizeObserver !== "undefined") {
      growth.current = new ResizeObserver(() => {
        if (following.current) return land(box);
        // A keyboard, or a strip over the composer, takes its room from the foot of the box: a reader a line or two up
        // from the end would lose what they were reading behind it.
        const taken = last.current.seen - box.clientHeight;
        if (taken > 0 && below(last.current) <= NEAR_BOTTOM_PX) box.scrollTop += taken;
        last.current = viewOf(box);
        say();
      });
      growth.current.observe(box);
    }

    return () => {
      box.removeEventListener("scroll", onScroll);
      growth.current?.disconnect();
      growth.current = null;
      watched.current = null;
    };
  }, [container, land]);

  /**
   * The content is watched from the draw it first appears in, looked for after every draw.
   *
   * It is not there at the first one: a conversation still being read draws its loading shape, and an empty one its
   * greeting. Looked for once, when the hook was set up, it was never found where the conversation was read after the
   * page drew — the chat that floats over a page, opened for the first time — and nothing followed the answer as it
   * was written: it went on under the fold. Watching it from when it appears also lands a conversation just read at
   * its end, since an observer says the size of what it is given at once.
   */
  useEffect(() => {
    const now = content.current;
    if (now === watched.current) return;
    if (watched.current) growth.current?.unobserve(watched.current);
    watched.current = now;
    if (now) growth.current?.observe(now);
  });

  /**
   * A different conversation opens at its newest message.
   *
   * Twice, a frame apart: the first lands before markdown, code blocks and images have laid out, and
   * the height they add afterwards would leave the view short of the end. The observer above catches
   * growth only while `following` is true, and this is what guarantees it starts that way.
   */
  useEffect(() => {
    const box = container.current;
    if (!box) return undefined;
    following.current = true;
    setPlace("end");
    land(box);
    const settle = requestAnimationFrame(() => land(box));
    return () => cancelAnimationFrame(settle);
  }, [container, land, resetKey]);

  const toEnd = useCallback(
    (how?: "smooth") => {
      const box = container.current;
      if (!box) return;
      following.current = true;
      setPlace("end");
      // Moving there is for a reader who asked to be taken: not for one who asked for less motion, and never for
      // what was just sent, which is at the end before the eye looks for it.
      const smooth = how === "smooth" && typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      // Moved there over a few frames, each scroll of it is further down than the last: none reads as leaving.
      if (smooth && typeof box.scrollTo === "function") return box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
      land(box);
    },
    [container, land],
  );

  const kept = useCallback(() => {
    if (container.current) last.current = viewOf(container.current);
  }, [container]);

  return { left: place !== "end", away: place === "away", toEnd, kept };
}
