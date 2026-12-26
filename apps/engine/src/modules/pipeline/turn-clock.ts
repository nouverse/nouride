/**
 * A turn's clock: it is stopped after `turnMs` — or, for a turn a coding CLI answers, a chat's and a mission's alike,
 * after `turnMs` without a step. One prompt to a CLI is a whole piece of work it may be on for well over an hour; cut
 * at the hour while it was still running steps, the turn ended as if stuck. Each step it reports starts the clock again
 * (`stillWorking`); a CLI that goes silent is still stopped.
 */

import { contained, createLogger } from "@nouride/shared";

const log = createLogger("pipeline.turn-clock");

export interface TurnClock {
  /** When it rings, as it stands now: a step moves it, where silence is what it counts. */
  readonly deadlineAt: number;
  /** A step reported: for a quiet-only clock, the time starts again. Otherwise nothing. */
  stillWorking(): void;
  stop(): void;
}

/** The timer it runs on — the runtime's, or a test's hand-wound one. */
export interface ClockTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
  now(): number;
}

const REAL: ClockTimers = { set: (fn, ms) => setTimeout(contained(log, "a turn's clock could not stop it", fn), ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now() };

export function turnClock(turnMs: number, abort: () => void, quietOnly: boolean, timers: ClockTimers = REAL): TurnClock {
  let stopped = false;
  let deadlineAt = 0;
  const ring = (): void => {
    stopped = true;
    abort();
  };
  const wind = (): unknown => {
    deadlineAt = timers.now() + turnMs;
    return timers.set(ring, turnMs);
  };
  let timer = wind();
  return {
    get deadlineAt() {
      return deadlineAt;
    },
    stillWorking() {
      if (!quietOnly || stopped) return;
      timers.clear(timer);
      timer = wind();
    },
    stop() {
      stopped = true;
      timers.clear(timer);
    },
  };
}
