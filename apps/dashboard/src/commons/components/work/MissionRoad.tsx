/**
 * A mission as a road: the bar of how far along it is, the cat on its scooter where the bar ends, a flag at the far
 * end, and under it the stops the mission's checklist names, where it states them. Work's overview draws it for what is
 * on the road; anything that says how far a mission is can.
 *
 * The rider stands where the count puts it. That is a place given once, not a move: nothing animates it there, as the
 * motion rules ask (nothing animates a width or a place), so a phone lays the page out once. A mission that has
 * stated no steps is at the start of an empty road, and the words beside it say what it is doing: nothing is drawn as
 * a guess. The stops are as many columns as there are steps, each name starting where its stretch of road starts, so
 * the rider is over the step at work.
 */

import { Check, Flag } from "lucide-react";
import type { CSSProperties } from "react";
import { Mascot } from "@/commons/components/brand/Mascot";
import { ProgressBar } from "@/commons/components/ui/ProgressBar";
import { roadShare, type RoadStop } from "@/commons/lib/mission-road";
import { cn } from "@/commons/lib/utils";

const SAID: Record<RoadStop["state"], string> = { done: "done", active: "at work on it", pending: "to do", skipped: "skipped" };

const TONE: Record<RoadStop["state"], string> = {
  done: "font-semibold text-success",
  active: "font-semibold text-success",
  pending: "text-base-content/65",
  skipped: "text-base-content/65 line-through decoration-base-content/30",
};

/** The rider's place: `--at`, how far along, kept half a cat from either end of the road. */
const RIDER = "left-[clamp(2rem,var(--at),calc(100%_-_2rem))]";
const RIDER_SMALL = "left-[clamp(1.25rem,var(--at),calc(100%_-_1.25rem))]";

/** More names than this do not fit under a phone's road: there the line over the road says the step at work. */
const STOPS_ON_A_PHONE = 4;

export function MissionRoad({
  done,
  total,
  label,
  stops,
  compact = false,
  className,
}: {
  /** The steps done of the steps stated: 0 of 0 for a mission that has stated none. */
  done: number;
  total: number;
  /** What the bar says to whoever cannot see it: who, and how far. */
  label: string;
  /** The checklist's steps by name (`roadStops`), where the mission states them and they were read. */
  stops?: readonly RoadStop[] | null | undefined;
  /** A smaller road, for one of several under the first. */
  compact?: boolean;
  className?: string;
}) {
  const share = roadShare({ done, total, active: null });
  const at = Math.round(share * 1000) / 10;
  return (
    <div data-road className={cn("min-w-0", className)}>
      <div className={cn("relative", compact ? "pt-9" : "pt-14")}>
        <ProgressBar done={done} total={total} label={label} className={compact ? "h-1.5" : "h-2.5"} />
        {/* Where the bar ends, held inside the road at both ends: half a cat would hang over the card's edge at the start, and over the flag at the end. */}
        <span data-rider data-at={at} aria-hidden="true" className={cn("pointer-events-none absolute -bottom-1 -translate-x-1/2", compact ? RIDER_SMALL : RIDER)} style={{ "--at": `${at}%` } as CSSProperties}>
          <Mascot pose="speeding" decorative className={compact ? "w-10" : "w-16"} />
        </span>
        <Flag data-flag size={compact ? 14 : 18} aria-hidden="true" className={cn("absolute right-0 text-base-content/65", compact ? "bottom-1.5" : "bottom-2.5")} />
      </div>
      {stops && stops.length > 0 && !compact ? (
        <ol data-stops className={cn("mt-2 grid gap-x-2 text-xs", stops.length > STOPS_ON_A_PHONE && "max-sm:hidden")} style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}>
          {stops.map((stop, index) => (
            <li key={`${index}-${stop.name}`} data-stop={stop.state} title={stop.name} className={cn("flex min-w-0 items-center gap-1", TONE[stop.state])}>
              {stop.state === "done" ? <Check size={12} aria-hidden="true" className="shrink-0" /> : null}
              {stop.state === "active" ? <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-success" /> : null}
              <span className="truncate">{stop.name}</span>
              <span className="sr-only">, {SAID[stop.state]}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
