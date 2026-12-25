/**
 * A wait that is no question and no approval, over the page's tabs: paused, held up, at a limit, stuck, cut off by a
 * restart, its result to accept, not started because the one before it did not end done. What to press is in the page's
 * header. A question and an approval are answered in Follow-up, under their agent's own face: one that waited for an
 * approval stands here only for the moment between the answer and its next step.
 */

import type { MissionView } from "@nouride/wire";
import { Mascot } from "@/commons/components/brand/Mascot";
import { needsYouSaid } from "../lib/mission";

export function OtherWait({ mission }: { mission: MissionView }) {
  // A pause is under its own word: nothing is asked of the reader until they want it to go on. Nor is one held up for
  // its model: it tries again by itself, and the label says which of the two it is.
  const answered = mission.waitKind === "approval";
  const label = mission.waitKind === "paused" || answered ? null : mission.waitKind === "retry" ? "Held up" : "Needs you";
  return (
    <div role="status" className="alert alert-soft alert-warning grid-cols-[auto_minmax(0,1fr)] items-center rounded-2xl">
      <Mascot pose="waiting" decorative className="w-12 sm:w-14" />
      <p className="min-w-0 text-sm leading-relaxed text-base-content [overflow-wrap:anywhere]">
        {label && <span className="mr-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-warning">{label}</span>}
        {answered ? "What it waited for is answered. It goes on in a moment." : needsYouSaid(mission)}
      </p>
    </div>
  );
}
