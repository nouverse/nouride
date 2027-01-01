/** Something of a conversation the daemon has to send, asked for at its turn (`lib/picture-queue.ts`) as its place comes near the view. */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { inQueue } from "@/commons/lib/picture-queue";

/** About a screen above and below the view, so that it is there by the time it is scrolled to. */
const NEAR = "800px 0px";

type Stage = "waits" | "asked" | "there";

/** What has come once and the browser keeps, by its address: asked for again, it is there at once and holds nothing up. */
const came = new Set<string>();

/**
 * `src`: null where there is nothing to ask for. `isKept`: whether the browser keeps it, as its answer says. `at`: where it
 * stands, which is there from the first draw. `over`: to be called once it is there, and once it cannot be had.
 */
export function useQueued<T extends HTMLElement>(src: string | null, isKept: boolean): { at: RefObject<T | null>; stage: Stage; over: (isThere: boolean) => void } {
  const at = useRef<T>(null);
  const [held, hold] = useState<{ src: string | null; stage: Stage }>({ src, stage: "waits" });
  const end = useRef<(() => void) | null>(null);

  useEffect(() => {
    const place = at.current;
    if (!place || src === null || came.has(src)) return undefined;
    let isAsked = false;
    const near = () => {
      end.current ??= inQueue(place, () => {
        isAsked = true;
        hold({ src, stage: "asked" });
      });
    };
    // Scrolled past before its turn: another one is looked at now. One that is on its way comes all the same.
    const far = () => {
      if (isAsked) return;
      end.current?.();
      end.current = null;
    };
    let watch: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "undefined") near();
    else {
      // The page's own scroller, where it has one: a margin around the window is not one around what scrolls inside it.
      watch = new IntersectionObserver((seen) => (seen.at(-1)!.isIntersecting ? near() : far()), { root: place.closest(".overflow-y-auto, .overflow-auto"), rootMargin: NEAR });
      watch.observe(place);
    }
    return () => {
      watch?.disconnect();
      end.current?.();
      end.current = null;
    };
  }, [src]);

  const over = useCallback(
    (isThere: boolean) => {
      if (isThere && src !== null) {
        if (isKept) came.add(src);
        hold({ src, stage: "there" });
      }
      end.current?.();
    },
    [src, isKept],
  );

  const stage = held.src === src ? held.stage : "waits";
  return { at, stage: stage === "waits" && src !== null && came.has(src) ? "asked" : stage, over };
}
