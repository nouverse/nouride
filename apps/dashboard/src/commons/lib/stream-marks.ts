/**
 * The marks drawn between the entries of a conversation: where each day begins (`day-lines.ts`) and where what came since
 * the reader last saw it begins (`unread-line.ts`). One reading of the stream for both, so the chat and a group's page
 * draw them alike.
 */

import type { ChatTurn } from "@nouride/wire";
import { dayLines, readerTimeZone } from "./day-lines";
import { answerIn } from "./said";
import { unreadFrom, type Opening, type Unread } from "./unread-line";

/** An entry as the marks read it: when it began, whether an agent said it, and when what it said came. */
export interface Marked {
  at: number;
  fromAgent: boolean;
  saidAt: number;
}

/**
 * A turn, drawn at `at`, as the marks read it: what it answered, by when that came, and one still at work by when it
 * began. One that ended with nothing said left nothing to read: over the words of a person who had stopped a turn before
 * it answered, the conversation said "1 new message".
 */
export const turnMarked = (turn: ChatTurn, at: number, live: boolean): Marked =>
  live ? { at, fromAgent: true, saidAt: at } : { at, fromAgent: answerIn(turn) !== null, saidAt: turn.endedAt ?? at };

/** What a person said there, or the daemon: a line of the conversation, and nothing of an agent's to read. */
export const lineMarked = (at: number): Marked => ({ at, fromAgent: false, saidAt: at });

export function streamMarks(entries: readonly Marked[], lastSeen: number | undefined, now = Date.now(), opening?: Omit<Opening, "scope">): { days: (string | null)[]; unread: Unread | null } {
  return {
    days: dayLines(entries.map((entry) => entry.at), { now, timeZone: readerTimeZone() }),
    unread: unreadFrom(entries.map((entry) => ({ fromAgent: entry.fromAgent, at: entry.saidAt, began: entry.at })), lastSeen, opening),
  };
}
