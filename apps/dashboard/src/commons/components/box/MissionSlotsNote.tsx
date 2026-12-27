/** Beside a number of missions at once, on both pages that set one: that fewer run, and where to raise that, or that the server has room for fewer (`lib/mission-slots.ts`). */

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { slotsSaid, type ServerSlots } from "@/commons/lib/mission-slots";

/** `raise`: where more are let run, said only where fewer are. A screen reader is told as the number is typed. */
export function MissionSlotsNote({ slots, server, raise }: { slots: number; server: ServerSlots; raise: ReactNode }) {
  const { held, past } = slotsSaid(slots, server);
  return (
    <div role="status" data-mission-slots>
      {held || past ? (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-warning">
          <AlertTriangle size={13} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {held ? (
              <>
                {held} {raise}{" "}
              </>
            ) : null}
            {past}
          </span>
        </p>
      ) : null}
    </div>
  );
}
