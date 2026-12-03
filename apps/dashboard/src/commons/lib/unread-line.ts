/**
 * Where the unread part of a conversation begins, and how much of it there is: read from what this browser last saw of
 * it (`modules/chat/hooks/use-seen.ts`), as the list's own unread mark is.
 *
 * A chat that went on in Telegram while the dashboard was closed opened at its newest message with nothing to say where
 * the reader had left it. The line goes over the first thing an agent said after that, and the count of what agents said
 * from there goes on the way to the newest (`ToNewest`). What a person typed is not something to read: it does not open
 * the unread part, and it is not counted. Nothing read before it, the whole conversation is new: no line, which would
 * only sit over the first message.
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
  return { index: index > 0 ? index : null, count };
}

/** The words on the line and the button: "1 new message", "3 new messages". */
export const newWords = (count: number): string => `${count} new ${count === 1 ? "message" : "messages"}`;
