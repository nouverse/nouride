/**
 * A mission's one time line ("drafted 2 days ago"), with the day and the minute behind it: hovered, or reached with the
 * keyboard, it says when the mission was made, started, has waited since and ended. A phone has nothing to hover, so
 * there the day is written beside the line.
 */

import type { MissionView } from "@nouride/wire";
import { useWide } from "@/commons/hooks/use-wide";
import { cn } from "@/commons/lib/utils";
import { dayBeside, headLine, timeLine, whenTip } from "../lib/board";

/** Where the tip opens. Over the line on a card, whose buttons are under it; beside it on a row at the page's edge. */
const SIDE = { over: "tooltip-top", under: "tooltip-bottom", left: "tooltip-left" };

export function WhenLine({ mission, className, side = "over", head }: { mission: MissionView; className?: string; side?: keyof typeof SIDE; /** At the head of its own page, not on a card. */ head?: boolean }) {
  const wide = useWide();
  const tip = whenTip(mission);
  const { line, day } = head ? headLine(mission) : { line: timeLine(mission), day: dayBeside(mission) };
  if (!wide) {
    return (
      <span className={cn("font-mono text-[11px] text-base-content/65", !head && "block", className)} data-time>
        {day ? `${line} · ${day}` : line}
      </span>
    );
  }
  return (
    <span className={cn("tooltip text-[11px]", !head && "block", SIDE[side], className)} data-tip={tip}>
      <span tabIndex={0} className="cursor-default rounded font-mono text-base-content/65 underline decoration-base-content/25 decoration-dotted underline-offset-4" data-time>
        {line}
      </span>
      {/* A tooltip is drawn by CSS from `data-tip`, which a screen reader does not read. */}
      <span className="sr-only">: {tip}</span>
    </span>
  );
}
