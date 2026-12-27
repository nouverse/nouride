import { expect, test } from "bun:test";
import { serverSlots, slotsSaid } from "@/commons/lib/mission-slots";

const saved = (maxRunning: number, auto: boolean, room = 4) => serverSlots({ maxRunning, auto, room });

test("more than the server runs is said with the number it runs, and with its room while that is what holds it", () => {
  // Following its room, and two agents at one each keep it at two: raised, the agent's own number is no longer what holds it.
  expect(slotsSaid(10, saved(2, true))).toEqual({ held: "This server runs at most 4 missions at once across every agent, as many as it has room for.", past: null });
  // Set by hand, below its room and above it: the number set, and what it has room for beside it.
  const past = "It has room for about 4: with more it can get slow or run out of memory.";
  expect(slotsSaid(10, saved(3, false))).toEqual({ held: "This server runs at most 3 missions at once across every agent.", past });
  expect(slotsSaid(10, saved(6, false))).toEqual({ held: "This server runs at most 6 missions at once across every agent.", past });
  expect(slotsSaid(4, saved(3, false))).toEqual({ held: "This server runs at most 3 missions at once across every agent.", past: null });
});

test("as many as the server runs, but more than it has room for, is said as what it can cost", () => {
  expect(slotsSaid(10, saved(10, false))).toEqual({ held: null, past: "This server has room for about 4 missions at once. With more it can get slow or run out of memory." });
  expect(slotsSaid(5, saved(10, false))).toEqual({ held: null, past: "This server has room for about 4 missions at once. With more it can get slow or run out of memory." });
});

test("a number the server runs and has room for says nothing", () => {
  for (const server of [saved(2, true), saved(10, false), saved(4, false)]) expect(slotsSaid(4, server)).toEqual({ held: null, past: null });
});

test("one is one mission", () => {
  expect(slotsSaid(2, saved(1, true, 1)).held).toBe("This server runs at most 1 mission at once across every agent, as many as it has room for.");
  expect(slotsSaid(2, saved(2, false, 1)).past).toBe("This server has room for about 1 mission at once. With more it can get slow or run out of memory.");
});
