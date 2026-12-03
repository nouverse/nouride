import { describe, expect, test } from "bun:test";
import { dayLabel, dayLines } from "../src/commons/lib/day-lines.ts";

/** Ten in the morning UTC: 17:00 in Jakarta, 19:00 in Tokyo, 02:00 in Los Angeles. */
const NOW = Date.UTC(2026, 11, 3, 10, 0);
const at = (iso: string) => Date.parse(iso);

describe("a line for each day inside a conversation", () => {
  test("across midnight: the first entry opens its day, the one after midnight opens the next, the rest draw none", () => {
    const ats = [at("2026-12-02T16:50:00+07:00"), at("2026-12-02T23:59:00+07:00"), at("2026-12-03T00:01:00+07:00"), at("2026-12-03T09:00:00+07:00")];
    expect(dayLines(ats, { now: NOW, timeZone: "Asia/Jakarta" })).toEqual(["Yesterday", null, "Today", null]);
  });

  test("in the reader's time zone, not the box's: the same two moments are one day in Tokyo and two in Jakarta", () => {
    // 23:30 and 00:30 in Jakarta are 01:30 and 02:30 the next day in Tokyo.
    const ats = [at("2026-12-02T23:30:00+07:00"), at("2026-12-03T00:30:00+07:00")];
    expect(dayLines(ats, { now: NOW, timeZone: "Asia/Jakarta" })).toEqual(["Yesterday", "Today"]);
    expect(dayLines(ats, { now: NOW, timeZone: "Asia/Tokyo" })).toEqual(["Today", null]);
  });

  test("what today is follows the reader too: at 02:00 in Los Angeles, Jakarta's afternoon is still yesterday there", () => {
    const jakartaAfternoon = at("2026-12-03T14:00:00+07:00");
    expect(dayLabel(jakartaAfternoon, { now: NOW, timeZone: "Asia/Jakarta" })).toBe("Today");
    expect(dayLabel(jakartaAfternoon, { now: NOW, timeZone: "America/Los_Angeles" })).toBe("Yesterday");
  });

  test("older days by their weekday and date, with the year once it is not this one", () => {
    const monday = at("2026-11-30T12:00:00Z");
    const label = dayLabel(monday, { now: NOW, timeZone: "UTC" });
    expect(label).toContain("30");
    expect(label).not.toContain("2026");
    expect(label).toBe(new Intl.DateTimeFormat([], { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(monday));
    expect(dayLabel(at("2025-12-31T12:00:00Z"), { now: NOW, timeZone: "UTC" })).toContain("2025");
  });
});
