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

/** `loaded`: the conversation's entries are in, so what is there now is what was there when it was opened. */
export function useStreamMarks(entries: readonly Marked[], lastSeen: number | undefined, reader: { away: boolean; scope: string; loaded: boolean }) {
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
  return { ...streamMarks(entries, lastSeen, undefined, here ?? undefined), below: newBelow(said, next) || undefined };
}
