/**
 * A turn's clock wound by hand (`pipeline/turn-clock.ts`): a test moves an hour in no time, and rings what is due.
 *
 * It starts at the system's own time: what a clock says of when it rings (`deadlineAt`) is compared with that.
 */

import type { ClockTimers } from "@/modules/pipeline/turn-clock.ts";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

export interface HandClock {
  timers: ClockTimers;
  /** Move the time on, and ring what is due by then. */
  advance(ms: number): void;
  /** How many timers stand: a turn that has ended leaves none. */
  standing(): number;
}

export function handClock(start = Date.now()): HandClock {
  let now = start;
  let next = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    timers: {
      set: (fn, ms) => (due.set(++next, { at: now + ms, fn }), next),
      clear: (handle) => void due.delete(handle as number),
      now: () => now,
    },
    advance(ms) {
      now += ms;
      // One an earlier ring cleared does not ring: a turn stopped for its silence stops the clocks of what it waited for.
      for (const [id, timer] of [...due]) if (due.has(id) && timer.at <= now) (due.delete(id), timer.fn());
    },
    standing: () => due.size,
  };
}
