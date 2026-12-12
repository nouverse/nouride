/**
 * The marks drawn between the entries of a conversation: where each day begins (`day-lines.ts`) and where what came since
 * the reader last saw it begins (`unread-line.ts`). One reading of the stream for both, so the chat and a group's page
 * draw them alike.
 */

import { dayLines, readerTimeZone } from "./day-lines";
import { unreadFrom, type Opening, type Unread } from "./unread-line";

/** An entry as the marks read it: when it began, whether an agent said it, and when what it said came. */
export interface Marked {
  at: number;
  fromAgent: boolean;
  saidAt: number;
}

export function streamMarks(entries: readonly Marked[], lastSeen: number | undefined, now = Date.now(), opening?: Pick<Opening, "newest">): { days: (string | null)[]; unread: Unread | null } {
  return {
    days: dayLines(entries.map((entry) => entry.at), { now, timeZone: readerTimeZone() }),
    unread: unreadFrom(entries.map((entry) => ({ fromAgent: entry.fromAgent, at: entry.saidAt, began: entry.at })), lastSeen, opening),
  };
}
