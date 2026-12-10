/**
 * A mission as a road: the bar of how far along it is, the cat on its scooter where the bar ends, and a flag at the far
 * end. Home and Work's overview draw it for what is on the road, the step at work named in the row's line over it;
 * anything that says how far a mission is can.
 *
 * The rider stands where the count puts it. That is a place given once, not a move: nothing animates it there, as the
 * motion rules ask (nothing animates a width or a place), so a phone lays the page out once. A mission that has
 * stated no steps is at the start of an empty road, and the words beside it say what it is doing: nothing is drawn as
 * a guess.
 */

import { Flag } from "lucide-react";
import type { CSSProperties } from "react";
import { Mascot } from "@/commons/components/brand/Mascot";
import { ProgressBar } from "@/commons/components/ui/ProgressBar";
import { roadShare } from "@/commons/lib/mission-road";
import { cn } from "@/commons/lib/utils";

/** The rider's place: `--at`, how far along, kept half a cat from either end of the road. */
const RIDER = "left-[clamp(1.25rem,var(--at),calc(100%_-_1.25rem))]";

export function MissionRoad({
  done,
  total,
  label,
  className,
}: {
  /** The steps done of the steps stated: 0 of 0 for a mission that has stated none. */
  done: number;
  total: number;
  /** What the bar says to whoever cannot see it: who, and how far. */
  label: string;
  className?: string;
}) {
  const share = roadShare({ done, total, active: null });
  const at = Math.round(share * 1000) / 10;
  return (
    <div data-road className={cn("min-w-0", className)}>
      <div className="relative pt-9">
        <ProgressBar done={done} total={total} label={label} className="h-1.5" />
        {/* Where the bar ends, held inside the road at both ends: half a cat would hang over the card's edge at the start, and over the flag at the end. */}
        <span data-rider data-at={at} aria-hidden="true" className={cn("pointer-events-none absolute -bottom-1 -translate-x-1/2", RIDER)} style={{ "--at": `${at}%` } as CSSProperties}>
          <Mascot pose="speeding" decorative className="w-10" />
        </span>
        <Flag data-flag size={14} aria-hidden="true" className="absolute bottom-1.5 right-0 text-base-content/65" />
      </div>
    </div>
  );
}
