/**
 * Where the unread part of a conversation begins, and how much of it there is: read from what this browser last saw of
 * it (`modules/chat/hooks/use-seen.ts`), as the list's own unread mark is.
 *
 * A chat that went on in Telegram while the dashboard was closed opened at its newest message with nothing to say where
 * the reader had left it. The line goes over the first thing an agent said after that, with the count of what agents
 * said from there. What a person typed is not something to read: it does not open
 * the unread part, and it is not counted. Nothing read before it, the whole conversation is new: no line, which would
 * only sit over the first message. "Nothing read before it" is nothing that was there when the reader last looked,
 * not "nothing above it": a new conversation whose first message held a credential opens with the daemon's notice of
 * what it took out, and the line sat under that notice, over the message the person had only just sent.
 */

/** One entry, as far as reading goes: whether an agent said it, and when what it said came. */
export interface ReadEntry {
  fromAgent: boolean;
  at: number;
}

/** The unread part: where it begins (null when no line is drawn) and how many entries of agents it holds. */
export interface Unread {
  index: number | null;
  count: number;
}

export function unreadFrom(entries: readonly ReadEntry[], lastSeen: number | undefined): Unread | null {
  if (lastSeen === undefined) return null;
  const index = entries.findIndex((entry) => entry.fromAgent && entry.at > lastSeen);
  if (index < 0) return null;
  const count = entries.slice(index).filter((entry) => entry.fromAgent).length;
  const readBefore = entries.slice(0, index).some((entry) => entry.at <= lastSeen);
  return { index: readBefore ? index : null, count };
}

/** The words on the line and the button: "1 new message", "3 new messages". */
export const newWords = (count: number): string => `${count} new ${count === 1 ? "message" : "messages"}`;

/**
 * How far down the reader has read: the newest thing an agent said the last time they were at the conversation's end.
 * Kept with the conversation it belongs to, so the one opened next starts unread again.
 */
export interface ReadMark {
  scope: string;
  at: number;
}

/** The mark once more: moved to the newest while the reader is at the end, kept while they are up the conversation. */
export function nextReadMark(was: ReadMark | null, now: { scope: string; away: boolean; entries: readonly ReadEntry[] }): ReadMark | null {
  const kept = was?.scope === now.scope ? was : null;
  if (now.away) return kept;
  const newest = now.entries.reduce((latest, entry) => (entry.fromAgent ? Math.max(latest, entry.at) : latest), 0);
  if (newest === 0 || (kept && kept.at >= newest)) return kept;
  return { scope: now.scope, at: newest };
}

/**
 * The count on the way to the newest: what agents said after the reader was last at the end. Not what came since the
 * conversation was opened: that counted every answer read while it stayed open, and a chat kept open all day said 39
 * on its button with nothing left to read.
 */
export function newBelow(entries: readonly ReadEntry[], mark: ReadMark | null): number {
  if (!mark) return 0;
  return entries.filter((entry) => entry.fromAgent && entry.at > mark.at).length;
}
