import { describe, expect, test } from "bun:test";
import { CronParseError, assertTimezone, nextCronOccurrence, parseCronExpr } from "@/modules/cron/expr.ts";

/** The instant a zone's wall clock reads a given local time — the inverse of what the parser answers. */
function jakarta(iso: string): number {
  return Date.parse(`${iso}+07:00`);
}

describe("parsing", () => {
  test("rejects the wrong number of fields", () => {
    expect(() => parseCronExpr("0 9 * *")).toThrow(CronParseError);
    expect(() => parseCronExpr("0 9 * * * *")).toThrow(CronParseError);
  });

  test("rejects out-of-range values rather than clamping them", () => {
    expect(() => parseCronExpr("60 * * * *")).toThrow(/minute must be 0-59/);
    expect(() => parseCronExpr("0 24 * * *")).toThrow(/hour must be 0-23/);
  });

  test("accepts names for month and day-of-week", () => {
    const parsed = parseCronExpr("0 9 * jan mon");
    expect(parsed.month.values.has(1)).toBe(true);
    expect(parsed.dayOfWeek.values.has(1)).toBe(true);
  });

  test("7 and 0 are both Sunday", () => {
    expect(parseCronExpr("0 9 * * 7").dayOfWeek.values.has(0)).toBe(true);
  });

  test("steps expand from a bare value to the end of the range", () => {
    expect([...parseCronExpr("5/15 * * * *").minute.values]).toEqual([5, 20, 35, 50]);
  });
});

describe("next occurrence", () => {
  test("daily at 09:00 Jakarta, from just before", () => {
    const parsed = parseCronExpr("0 9 * * *");
    const next = nextCronOccurrence(parsed, jakarta("2026-08-18T08:59:00"), "Asia/Jakarta");
    expect(next).toBe(jakarta("2026-08-18T09:00:00"));
  });

  test("daily at 09:00 Jakarta rolls to tomorrow once passed", () => {
    const parsed = parseCronExpr("0 9 * * *");
    const next = nextCronOccurrence(parsed, jakarta("2026-08-18T09:00:00"), "Asia/Jakarta");
    expect(next).toBe(jakarta("2026-08-19T09:00:00"));
  });

  test("the same expression is a different instant in a different zone", () => {
    const parsed = parseCronExpr("0 9 * * *");
    const wib = nextCronOccurrence(parsed, jakarta("2026-08-18T00:00:00"), "Asia/Jakarta");
    const utc = nextCronOccurrence(parsed, jakarta("2026-08-18T00:00:00"), "UTC");
    expect(utc - wib).toBe(7 * 60 * 60 * 1000);
  });

  test("every 15 minutes", () => {
    const parsed = parseCronExpr("*/15 * * * *");
    const next = nextCronOccurrence(parsed, jakarta("2026-08-18T10:07:00"), "Asia/Jakarta");
    expect(next).toBe(jakarta("2026-08-18T10:15:00"));
  });

  test("day-of-month and day-of-week are OR when both are restricted", () => {
    // 2026-08-15 is a Saturday. `0 9 15 * 1` must also fire on the Mondays around it.
    const parsed = parseCronExpr("0 9 15 * 1");
    const next = nextCronOccurrence(parsed, jakarta("2026-08-15T10:00:00"), "Asia/Jakarta");
    expect(next).toBe(jakarta("2026-08-17T09:00:00")); // the Monday, not the 15th of September
  });

  test("a restricted day-of-month with a wildcard day-of-week is not vetoed", () => {
    const parsed = parseCronExpr("0 9 15 * *");
    const next = nextCronOccurrence(parsed, jakarta("2026-08-15T10:00:00"), "Asia/Jakarta");
    expect(next).toBe(jakarta("2026-09-15T09:00:00"));
  });

  test("crosses a year for a February-only expression", () => {
    const parsed = parseCronExpr("0 0 29 2 *");
    const next = nextCronOccurrence(parsed, jakarta("2026-08-18T00:00:00"), "Asia/Jakarta");
    expect(next).toBe(jakarta("2028-02-29T00:00:00"));
  });

  test("an expression that can never match throws rather than sitting there looking scheduled", () => {
    expect(() => nextCronOccurrence(parseCronExpr("0 0 30 2 *"), Date.now(), "UTC")).toThrow(
      /no occurrence/,
    );
  });

  test("survives a DST spring-forward — 02:30 does not exist on that day in New York", () => {
    const parsed = parseCronExpr("30 2 * * *");
    // 2027-03-14 is the US spring-forward. The job must still land once, and move on.
    const from = Date.parse("2027-03-13T12:00:00-05:00");
    const first = nextCronOccurrence(parsed, from, "America/New_York");
    const second = nextCronOccurrence(parsed, first, "America/New_York");
    expect(second).toBeGreaterThan(first);
    // Consecutive daily occurrences across the transition are never more than two days apart.
    expect(second - first).toBeLessThan(48 * 60 * 60 * 1000);
  });

  test("the answer is always strictly after the instant asked about", () => {
    const parsed = parseCronExpr("* * * * *");
    const now = jakarta("2026-08-18T10:00:00");
    expect(nextCronOccurrence(parsed, now, "Asia/Jakarta")).toBeGreaterThan(now);
  });
});

describe("the hour a clock repeats, and the one it skips", () => {
  const runs = (expr: string, tz: string, from: string, count: number): string[] => {
    const out: string[] = [];
    let at = Date.parse(from);
    for (let i = 0; i < count; i++) {
      at = nextCronOccurrence(parseCronExpr(expr), at, tz);
      out.push(new Date(at).toISOString().slice(0, 16));
    }
    return out;
  };
  const gaps = (times: string[]): number[] => [...new Set(times.slice(1).map((one, i) => (Date.parse(`${one}Z`) - Date.parse(`${times[i]}Z`)) / 60_000))];

  test("a cron of every hour keeps its pace through both changes of the clock", () => {
    const changes = [
      ["America/New_York", "2026-11-01T04:00:00Z", "2026-03-08T05:00:00Z"],
      ["Europe/London", "2026-10-24T23:00:00Z", "2026-03-28T23:00:00Z"],
      ["Europe/Berlin", "2026-10-24T23:00:00Z", "2026-03-28T23:00:00Z"],
      ["Australia/Sydney", "2026-04-04T14:00:00Z", "2026-10-03T14:00:00Z"],
      // Set by half an hour.
      ["Australia/Lord_Howe", "2026-04-04T13:00:00Z", "2026-10-03T13:00:00Z"],
    ] as const;
    for (const [tz, back, forward] of changes) {
      for (const from of [back, forward]) expect({ tz, from, gaps: gaps(runs("*/5 * * * *", tz, from, 60)) }).toEqual({ tz, from, gaps: [5] });
    }
    expect(gaps(runs("0 * * * *", "America/Los_Angeles", "2026-11-01T06:00:00Z", 6))).toEqual([60]);
    // The repeated hour has its run twice.
    expect(runs("59 * * * *", "America/New_York", "2026-11-01T04:30:00Z", 3)).toEqual(["2026-11-01T04:59", "2026-11-01T05:59", "2026-11-01T06:59"]);
  });

  test("one of every hour is due at each minute that reads as it says, and at no other", () => {
    // By half an hour, by two, back over midnight, and the first hour of a day repeated.
    const changes = [["Australia/Lord_Howe", "2026-04-04T15:00:00Z"], ["Australia/Lord_Howe", "2026-10-03T15:30:00Z"], ["Antarctica/Troll", "2026-10-25T01:00:00Z"], ["Asia/Beirut", "2026-10-24T21:00:00Z"], ["America/Havana", "2026-11-01T05:00:00Z"]] as const;
    const exprs = { "0 * * * *": /:00$/, "*/20 * * * *": /:[024]0$/, "45 * 24 10 *": /^24.10, ..:45$/, "10 * * * 0": /^(05.04|04.10|25.10|01.11), ..:10$/ };
    for (const [tz, change] of changes) {
      const wall = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const minutes = Array.from({ length: 9 * 60 }, (_, i) => Date.parse(change) + (i - 5 * 60) * 60_000).map((at) => ({ at, reads: wall.format(at) }));
      for (const [expr, fits] of Object.entries(exprs)) {
        const due = minutes.filter(({ reads }) => fits.test(reads)).map(({ at }) => at);
        const wrong = minutes.flatMap(({ at, reads }) => {
          const next = due.find((one) => one > at);
          return next === undefined || nextCronOccurrence(parseCronExpr(expr), at, tz) === next ? [] : [reads];
        });
        expect({ tz, expr, wrong, any: due.length > 0 || expr.includes("24 10") }).toEqual({ tz, expr, wrong: [], any: true });
      }
    }
  });

  test("a cron at set hours runs once on the day its hour is repeated", () => {
    expect(runs("30 1 * * *", "America/New_York", "2026-11-01T00:00:00Z", 2)).toEqual(["2026-11-01T05:30", "2026-11-02T06:30"]);
    expect(runs("30 1 * * *", "Europe/London", "2026-10-24T12:00:00Z", 2)).toEqual(["2026-10-25T01:30", "2026-10-26T01:30"]);
  });

  test("asked from inside the repeated hour, one at the hour's last minute still has a next day", () => {
    expect(runs("59 1 * * *", "America/New_York", "2026-11-01T06:00:00Z", 1)).toEqual(["2026-11-02T06:59"]);
  });
});

test("an unknown timezone is refused", () => {
  expect(() => assertTimezone("Asia/Jakartaa")).toThrow(/IANA/);
  expect(() => assertTimezone("Asia/Jakarta")).not.toThrow();
});
