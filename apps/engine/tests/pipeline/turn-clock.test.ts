/**
 * The clock every turn has (`pipeline/turn-clock.ts`), wound by hand: each step starts it again and silence stops the
 * turn, whichever agent answers it; and the time of work a turn waits for, whose steps are steps of that turn too.
 */

import { describe, expect, test } from "bun:test";
import { turnClock, waitedTime } from "@/modules/pipeline/turn-clock.ts";
import { handClock } from "../hand-clock.ts";

/** A clock of 60 that notes when it rang, on time moved by hand. */
function wound(h = handClock(), ms = 60) {
  const rang: number[] = [];
  const clock = turnClock(ms, () => void rang.push(h.timers.now()), h.timers);
  return { h, clock, rang };
}

describe("a turn's clock", () => {
  test("each step starts it again, and it says when it would ring from there; silence still stops the turn, once", () => {
    const { h, clock, rang } = wound();
    for (let i = 0; i < 4; i += 1) {
      h.advance(30);
      clock.stillWorking();
      // What it says of when it rings moves with it: what waits on a person leaves room before that.
      expect(clock.deadlineAt).toBe(h.timers.now() + 60);
    }
    expect(rang).toEqual([]);
    h.advance(59);
    expect(rang).toEqual([]);
    h.advance(1);
    expect(rang).toEqual([h.timers.now()]);
    // A step that comes after it rang brings nothing back.
    clock.stillWorking();
    h.advance(600);
    expect(rang).toHaveLength(1);
    expect(h.standing()).toBe(0);
  });

  test("a turn that has ended leaves nothing to ring, whatever still says it took a step", () => {
    const { h, clock, rang } = wound();
    clock.stop();
    clock.stillWorking();
    expect(h.standing()).toBe(0);
    h.advance(600);
    expect(rang).toEqual([]);
  });
});

describe("the time of work a turn waits for", () => {
  test("a step of it is a step of the turn that waits, until it has gone on behind that turn", () => {
    const h = handClock();
    const [turn, own] = [wound(h), wound(h)];
    let moved = false;
    const time = waitedTime(turn.clock, () => moved, own.clock);
    h.advance(50);
    time.stillWorking();
    h.advance(50);
    expect([turn.rang, own.rang]).toEqual([[], []]);
    moved = true;
    time.stillWorking();
    h.advance(10);
    // The turn it left has only its own steps from there.
    expect(turn.rang).toHaveLength(1);
    expect(own.rang).toEqual([]);
  });

  test("it ends at the sooner of the two while it is waited on; behind the turn at its own, or never by silence where it has none", () => {
    const h = handClock();
    const [turn, own] = [wound(h, 60), wound(h, 90)];
    let moved = false;
    const both = waitedTime(turn.clock, () => moved, own.clock);
    const borrowed = waitedTime(turn.clock, () => moved);
    expect(both.deadlineAt).toBe(h.timers.now() + 60);
    expect(borrowed.deadlineAt).toBe(h.timers.now() + 60);
    moved = true;
    expect(both.deadlineAt).toBe(h.timers.now() + 90);
    expect(borrowed.deadlineAt).toBe(Infinity);
    // Work with no turn above it, a mission's review: its own alone.
    expect(waitedTime(undefined, () => false, own.clock).deadlineAt).toBe(h.timers.now() + 90);
  });
});
