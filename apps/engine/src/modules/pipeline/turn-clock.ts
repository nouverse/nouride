/**
 * A turn's clock: the turn is stopped after `turnMs` without a step, whichever agent answers it and wherever it runs,
 * and never for being long. Cut at the hour while it was still taking steps, a turn ended as if stuck, with its work
 * half done. All it reports starts its time again (`stillWorking`): what the model writes, a tool's call, its lines and
 * its result, and the steps of a helper or another agent it waits for.
 */

import { contained, createLogger, type TurnTime } from "@nouride/shared";

const log = createLogger("pipeline.turn-clock");

export interface TurnClock extends TurnTime {
  /** How long the turn may go without a step. */
  readonly turnMs: number;
  stop(): void;
}

/** The timer it runs on — the runtime's, or a test's hand-wound one. */
export interface ClockTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
  now(): number;
}

const REAL: ClockTimers = { set: (fn, ms) => setTimeout(contained(log, "a turn's clock could not stop it", fn), ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now() };

export function turnClock(turnMs: number, abort: () => void, timers: ClockTimers = REAL): TurnClock {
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
    turnMs,
    get deadlineAt() {
      return deadlineAt;
    },
    stillWorking() {
      if (stopped) return;
      timers.clear(timer);
      timer = wind();
    },
    stop() {
      stopped = true;
      timers.clear(timer);
    },
  };
}

/**
 * The time of work a turn waits for, a helper's or another agent's: each step of it is a step of that turn too, which is
 * silent only when both are. Not once the work has gone on behind the turn (`moved`). `own`: its own clock, where it has
 * one. One object that reads both, so work it starts in its turn is handed the time as it stands.
 */
export function waitedTime(by: TurnTime | undefined, moved: () => boolean, own?: TurnTime): TurnTime {
  const waiting = (): TurnTime | undefined => (moved() ? undefined : by);
  return {
    get deadlineAt() {
      return Math.min(own?.deadlineAt ?? Infinity, waiting()?.deadlineAt ?? Infinity);
    },
    stillWorking() {
      own?.stillWorking();
      waiting()?.stillWorking();
    },
  };
}
