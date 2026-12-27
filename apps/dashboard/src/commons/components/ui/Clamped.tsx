/**
 * A few lines of somebody's words, with a press for the rest where they run longer: a mission's goal under its name, a
 * long note in its history. The press is there only where the lines cut it, measured as it is drawn: a count of
 * characters offered it under words a wide window showed whole.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/commons/lib/utils";

const HELD = { 3: "line-clamp-3", 6: "line-clamp-6" } as const;

export function Clamped({
  text,
  drawn,
  lines = 3,
  more,
  className,
  moreClassName,
}: {
  text: string;
  /** How the words are drawn; left out, as they were written. */
  drawn?: (text: string) => ReactNode;
  lines?: keyof typeof HELD;
  /** The press's own words: "Show the whole goal". */
  more: string;
  className?: string;
  moreClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const words = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const shown = words.current;
    if (!shown || open) return undefined;
    const measure = () => setCut(shown.scrollHeight > shown.clientHeight + 1);
    measure();
    // Its own width too, not only the window's: words drawn while their tab was hidden were laid out in no width at all.
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(shown);
    window.addEventListener("resize", measure);
    return () => {
      watch?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [text, open]);

  return (
    <div className="space-y-1">
      <div ref={words} className={cn("[overflow-wrap:anywhere]", !drawn && "whitespace-pre-wrap", className, !open && HELD[lines])} data-clamped={open ? "open" : "held"}>
        {drawn ? drawn(text) : text}
      </div>
      {(cut || open) && (
        <button type="button" className={cn("btn btn-ghost btn-xs -ml-2 rounded-lg", moreClassName)} aria-expanded={open} onClick={() => setOpen((was) => !was)}>
          {open ? "Show less" : more}
        </button>
      )}
    </div>
  );
}
