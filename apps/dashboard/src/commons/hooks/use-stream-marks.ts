/**
 * The marks of a conversation (`lib/stream-marks.ts`: its days and where its unread part begins), and what agents said
 * below where the reader is, for the button that goes back to the newest (`ToNewest`).
 *
 * Below is read from the conversation's end: what was there the last time the reader was at it is read, and only what
 * came after they scrolled up from it is counted (`unread-line.ts`, `nextReadMark` and `newBelow`).
 */

import { useEffect, useState } from "react";
import { streamMarks, type Marked } from "@/commons/lib/stream-marks";
import { newBelow, nextReadMark, type ReadMark } from "@/commons/lib/unread-line";

export function useStreamMarks(entries: readonly Marked[], lastSeen: number | undefined, reader: { away: boolean; scope: string }) {
  const said = entries.map((entry) => ({ fromAgent: entry.fromAgent, at: entry.saidAt }));
  const [mark, setMark] = useState<ReadMark | null>(null);
  const next = nextReadMark(mark, { scope: reader.scope, away: reader.away, entries: said });
  useEffect(() => {
    if (next !== mark) setMark(next);
  }, [next, mark]);
  return { ...streamMarks(entries, lastSeen), below: newBelow(said, next) || undefined };
}
