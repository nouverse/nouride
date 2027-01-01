/**
 * Where a conversation crosses into a new day, and what that day is called: "Today", "Yesterday", or its date.
 *
 * A conversation that goes on for weeks read as one block: nothing said that the message above was last Tuesday's. The
 * day is the reader's, in their own time zone, not the box's: a message at 23:30 on the box in Jakarta is the next
 * morning's for someone reading in Tokyo, and the line goes where their own day turns. Calendar days, as `when.ts`
 * counts them: 23:00 last night is yesterday at 08:00 this morning.
 */

/** The reader's time zone, as their browser says it. */
export function readerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** What writes a day, by its time zone: making one takes a browser longer than a hundred days are written in. */
const writers = new Map<string, Intl.DateTimeFormat>();

/** A moment's calendar day in a time zone, as `YYYY-MM-DD`: what two moments are compared by. */
function dayKey(at: number, timeZone: string): string {
  let writer = writers.get(timeZone);
  if (!writer) writers.set(timeZone, (writer = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })));
  return writer.format(at);
}

/** Whole calendar days from one day key to another. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** What a day is called: "Today", "Yesterday", else its weekday and date, with the year once it is not this one. */
export function dayLabel(at: number, context: { now: number; timeZone: string }): string {
  const day = dayKey(at, context.timeZone);
  const today = dayKey(context.now, context.timeZone);
  const days = daysBetween(day, today);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat([], { timeZone: context.timeZone, weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) }).format(at);
}

/**
 * For each entry of a conversation, oldest first, the line drawn above it: its day's name where its day is not the one
 * before it — the first entry always, as a conversation opens on its first day — else null.
 */
export function dayLines(ats: readonly number[], context: { now: number; timeZone: string }): (string | null)[] {
  let before: string | null = null;
  return ats.map((at) => {
    const day = dayKey(at, context.timeZone);
    if (day === before) return null;
    before = day;
    return dayLabel(at, context);
  });
}
