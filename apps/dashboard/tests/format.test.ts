/**
 * Sizes, times and counts as a person reads them. One `formatBytes` for the file picker, the update page, MCP's schema
 * cost, the archive line and the approval card.
 */

import { describe, expect, test } from "bun:test";
import { formatBytes, lasted, plural, howLong } from "@/commons/lib/format";
import { clockWhen } from "@/commons/lib/when";

describe("formatBytes", () => {
  test("bytes, then whole kilobytes, then megabytes to one place", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("2 KB");
    expect(formatBytes(1024 * 1024 - 1)).toBe("1024 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(formatBytes(921_792)).toBe("900 KB");
    expect(formatBytes(57 * 1024 * 1024)).toBe("57.0 MB");
  });
});

describe("how long something took", () => {
  const [SECOND, MINUTE, HOUR] = [1_000, 60_000, 3_600_000];

  test("to the second while that says something, and never a second too many", () => {
    expect([0, 999, SECOND, 23.4 * SECOND, 59.4 * SECOND].map(lasted)).toEqual(["under 1s", "under 1s", "1s", "23s", "59s"]);
    // Rounded up to a whole minute, not to "60s".
    expect([59.6 * SECOND, MINUTE, 74 * SECOND, 20 * MINUTE].map(lasted)).toEqual(["1 min", "1 min", "1 min 14s", "20 min"]);
    expect([HOUR, 2 * HOUR + 5 * MINUTE + 12 * SECOND, 72 * HOUR].map(lasted)).toEqual(["1 h", "2 h 5 min", "3 days"]);
  });
});

test("a length just short of a whole unit is said in that unit, never as 60 of the one below", () => {
  expect([3_599_000, 86_000_000].map(howLong)).toEqual(["1 h", "1 day"]);
});

test("a count has its word in its number", () => {
  expect([0, 1, 14].map((n) => plural(n, "day"))).toEqual(["0 days", "1 day", "14 days"]);
});

test("a moment is said to the minute, as short as its day allows", () => {
  const now = new Date(2026, 10, 12, 12, 0).getTime();
  const at = (day: number) => new Date(2026, 10, day, 9, 5).getTime();
  const clock = new Date(at(12)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  expect(clockWhen(at(12), now)).toBe(clock);
  expect(clockWhen(at(10), now)).toBe(`${new Date(at(10)).toLocaleDateString([], { weekday: "short" })} ${clock}`);
  expect(clockWhen(at(2), now)).toBe(`${new Date(at(2)).toLocaleDateString([], { day: "numeric", month: "short" })} ${clock}`);
});
