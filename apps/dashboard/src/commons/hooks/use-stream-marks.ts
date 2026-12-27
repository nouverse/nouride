/**
 * The marks of a conversation (`lib/stream-marks.ts`: its days and where its unread part begins), and what agents said
 * below where the reader is, for the button that goes back to the newest (`ToNewest`).
 *
 * Below is read from the conversation's end: what was there the last time the reader was at it is read, and only what
 * came after they scrolled up from it is counted (`unread-line.ts`, `nextReadMark` and `newBelow`).
 */

import { useEffect, useState } from "react";
import { streamMarks, type Marked } from "@/commons/lib/stream-marks";
import { newBelow, nextReadMark, openingOf, type Opening, type ReadMark } from "@/commons/lib/unread-line";
import { useSeen } from "@/commons/hooks/use-seen";

/**
 * `loaded`: the conversation has been read since it was opened, so what is there now is what was there then. What the page
 * kept of it from the last time is not that: taken for it, everything an agent had said while the reader was in another
 * chat came in as if they had been there, and no line said that it was new.
 *
 * `readAs`: the row of the Chats list this conversation is. Read here to its end, it is read: the row is marked, as the
 * list marks one it has open. Without it an answer read in a page's chat, or in the floating one, stood under "1 new
 * message" once the reader went back to the conversation. On the Chats page too, where the list marks its open row only
 * as often as it is asked again, a few seconds apart: opened again within them, the page drew the line over the message
 * just sent. There it is given with `lastSeen`, once the list has said that: marked before, there is nothing left to say.
 */
export function useStreamMarks(entries: readonly Marked[], lastSeen: number | undefined, reader: { away: boolean; scope: string; loaded: boolean; readAs?: string | undefined }) {
  const said = entries.map((entry) => ({ fromAgent: entry.fromAgent, at: entry.saidAt, began: entry.at }));
  const [mark, setMark] = useState<ReadMark | null>(null);
  const next = nextReadMark(mark, { scope: reader.scope, away: reader.away, entries: said });
  // What was there when it was opened is what may be unread: what comes while it is open is read as it comes.
  const [opening, setOpening] = useState<Opening | null>(null);
  const here = openingOf(opening, { scope: reader.scope, loaded: reader.loaded, entries: said });
  useEffect(() => {
    if (next !== mark) setMark(next);
    if (here !== opening) setOpening(here);
  }, [next, mark, here, opening]);
  const { markSeen } = useSeen();
  const newest = said.reduce((latest, entry) => (entry.fromAgent ? Math.max(latest, entry.at) : latest), 0);
  const { readAs, away } = reader;
  useEffect(() => {
    if (readAs && !away && newest > 0) markSeen(readAs, newest);
  }, [readAs, away, newest, markSeen]);
  return { ...streamMarks(entries, lastSeen, undefined, here ?? undefined), below: newBelow(said, next) || undefined };
}
