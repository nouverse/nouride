/**
 * The day's automations as one line of beats (`DayLine`): the last few that ran today with how each went, now, and the
 * next few to come. Pure, so each answer is tested without a page.
 *
 * Every time is said in the timezone the answers carry, the one the automations are written in: a person reading from
 * another zone would see 07:00's brief at some other hour, beside a schedule that says 07:00. An automation that runs
 * many times a day is one beat, its newest run: three runs of one check would push everything else off the line.
 */

import type { AutomationSummary, CronRunEntry } from "@nouride/wire";
import { inTime } from "@/commons/lib/format";
import { plainLine } from "@/commons/lib/markdown/plain";

export type BeatKind = "fine" | "failed" | "skipped" | "cut" | "running" | "waiting" | "now" | "next";

export interface DayBeat {
  key: string;
  kind: BeatKind;
  /** The clock in the automations' timezone: "07:00". */
  time: string;
  /** The automation's name, or "Now". */
  name: string;
  /** Whose it is. Absent on "Now". */
  agentId?: string;
  /** How it went or when it comes, in a few words. Empty on "Now". */
  said: string;
  /** Why it failed, cut to its first line. */
  reason?: string;
  /** The automation to open. Absent on "Now". */
  jobId?: string;
}

const DAY = 86_400_000;

/** A zone the browser does not know reads as the browser's own, rather than failing the page. */
export function formatter(timeZone: string | undefined, options: Intl.DateTimeFormatOptions, locale: string | string[] = "en-GB"): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone });
  } catch {
    return new Intl.DateTimeFormat(locale, options);
  }
}

/** "07:00", on a 24 hour clock. */
export function clockAt(at: number, timeZone: string): string {
  return formatter(timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

/** The calendar day there, as a count of days: two moments on one day give one number. */
function dayNumber(at: number, timeZone: string | undefined): number {
  const parts = formatter(timeZone, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const part = (type: string) => Number(parts.find((one) => one.type === type)?.value ?? 0);
  return Math.round(Date.UTC(part("year"), part("month") - 1, part("day")) / DAY);
}

/** Whole calendar days from `now` to `at` in that zone: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFromNow(at: number, now: number, timeZone: string | undefined): number {
  return dayNumber(at, timeZone) - dayNumber(now, timeZone);
}

/** When something comes, beside its clock: "in 28 min" today, "tomorrow", then the weekday, then the date. */
export function whenNext(at: number, now: number, timeZone: string): string {
  const days = daysFromNow(at, now, timeZone);
  if (days <= 0) return inTime(at, now);
  if (days === 1) return "tomorrow";
  if (days < 7) return `on ${formatter(timeZone, { weekday: "long" }).format(at)}`;
  return `on ${formatter(timeZone, { day: "numeric", month: "short" }).format(at)}`;
}

/** When the next one runs, as a sentence says it after "the next automation": "at 22:00", "tomorrow at 06:30", "on Thursday". */
export function whenNextRuns(at: number, now: number, timeZone: string): string {
  const days = daysFromNow(at, now, timeZone);
  if (days <= 0) return `at ${clockAt(at, timeZone)}`;
  return days === 1 ? `tomorrow at ${clockAt(at, timeZone)}` : whenNext(at, now, timeZone);
}

const RAN: Record<CronRunEntry["status"], { kind: BeatKind; said: string }> = {
  success: { kind: "fine", said: "all fine" },
  error: { kind: "failed", said: "failed" },
  skipped: { kind: "skipped", said: "skipped" },
  interrupted: { kind: "cut", said: "cut off" },
  running: { kind: "running", said: "running now" },
  waiting: { kind: "waiting", said: "waiting at a step" },
};

/** A failure's first line, without the Markdown that would show as stars: the few words a beat has room for. */
function reasonOf(result: string | undefined): string | undefined {
  const line = (result ?? "").split("\n").find((entry) => entry.trim()) ?? "";
  return plainLine(line) || undefined;
}

/** The automations still to come, soonest first: switched on, with a next time after `now`. */
export function comingNext(automations: readonly AutomationSummary[], now: number): AutomationSummary[] {
  return automations.filter((one) => one.enabled && one.nextRunAt !== undefined && one.nextRunAt > now).sort((a, b) => a.nextRunAt! - b.nextRunAt!);
}

/**
 * The line: at most `ran` automations that ran today, each by its newest run, oldest first; now; and at most `next`
 * still to come. With nothing that ran and nothing to come it is empty: "Now" alone says nothing.
 */
export function dayBeats(input: { runs: readonly CronRunEntry[]; automations: readonly AutomationSummary[]; timezone: string; now: number; ran?: number; next?: number }): DayBeat[] {
  const { runs, automations, timezone, now } = input;
  const newest = new Map<string, CronRunEntry>();
  for (const run of runs) {
    if (run.startedAt > now || daysFromNow(run.startedAt, now, timezone) !== 0) continue;
    const kept = newest.get(run.jobId);
    if (!kept || run.startedAt > kept.startedAt) newest.set(run.jobId, run);
  }
  const before = [...newest.values()].sort((a, b) => a.startedAt - b.startedAt).slice(-(input.ran ?? 3));
  const after = comingNext(automations, now).slice(0, input.next ?? 2);
  if (before.length === 0 && after.length === 0) return [];
  return [
    ...before.map((run): DayBeat => {
      const reason = run.status === "error" ? reasonOf(run.result) : undefined;
      // A way of ending this build has no words for is said as the answer has it, never dropped from the day.
      return { key: run.id, ...(RAN[run.status] ?? { kind: "cut", said: String(run.status) }), time: clockAt(run.startedAt, timezone), name: run.jobName, agentId: run.agentId, jobId: run.jobId, ...(reason ? { reason } : {}) };
    }),
    { key: "now", kind: "now", time: clockAt(now, timezone), name: "Now", said: "" },
    ...after.map((one): DayBeat => ({ key: `next-${one.id}`, kind: "next", time: clockAt(one.nextRunAt!, timezone), name: one.name, agentId: one.agentId, jobId: one.id, said: whenNext(one.nextRunAt!, now, timezone) })),
  ];
}
