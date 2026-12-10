/**
 * What one agent asked another, read whole: folded to its first line, opened by a press. In an ask's row while it is
 * waited on (`JobStrip`) and in the card of its answer (`AskAnswers`).
 *
 * Both showed the ask as one cut line, or two, with the rest in a tooltip a phone never shows: a brief of a page was
 * read by its first words. The daemon hands it whole; this draws it whole once asked to.
 */

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Markdown } from "@/commons/components/ui/Markdown";

export function AskBrief({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const whole = text.trim();
  const first = whole.split("\n").find((line) => line.trim())?.trim() ?? "";
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div className="w-full min-w-0 text-[11px] leading-relaxed text-base-content/70" data-ask-brief={open ? "open" : "folded"}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Fold what was asked" : "Read all that was asked"}
        onClick={() => setOpen((was) => !was)}
        className="flex w-full min-w-0 items-start gap-1 rounded-md text-left outline-none transition-colors hover:text-base-content focus-visible:ring-2 focus-visible:ring-primary/50 max-sm:min-h-8"
      >
        <span className="shrink-0 font-semibold">Asked: </span>
        {open ? <span className="flex-1" /> : <span className="min-w-0 flex-1 truncate">{first}</span>}
        <Chevron size={12} className="mt-0.5 shrink-0 text-base-content/50" aria-hidden="true" />
      </button>
      {open ? (
        <div className="mt-1 min-w-0 [overflow-wrap:anywhere]" data-ask-whole="">
          <Markdown source={whole} compact />
        </div>
      ) : null}
    </div>
  );
}
