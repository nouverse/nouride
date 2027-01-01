/**
 * The end of a conversation first, as much of it as fills the window, and the rest of it a moment later.
 *
 * It opens at its newest message, where four or five are seen, and all of its thirty turns were drawn before one of them
 * was, which is what the press on it waited for. What stands above is drawn once the end is on the screen, in steps a
 * press can come between, and nothing seen moves (`KeepsPlace.tsx`).
 */

import { startTransition, useCallback, useEffect, useState } from "react";

/** The least of the window's height an entry takes, with the space under it: an agent's turn, and a line said or written there. */
const TURN_PX = 80;
const LINE_PX = 40;

/** How many of the last entries fill this height, were each of them as low as it can be. */
function filling(entries: readonly { kind: string }[], height: number): number {
  let filled = 0;
  let count = 0;
  while (filled < height && count < entries.length) {
    count += 1;
    const { kind } = entries[entries.length - count]!;
    filled += kind === "turn" || kind === "live" ? TURN_PX : LINE_PX;
  }
  return count;
}

/** A conversation gone to: another one each time, the same conversation opened again too. */
interface Visit {
  scope: string;
  isWhole: boolean;
}

/**
 * From which entry on the conversation is drawn: its end alone as it opens, and then from 0. `scope`: which one it is.
 * `rest` draws what is missing now, for whoever goes there before it is: absent once nothing is.
 */
export function useEndFirst(scope: string, entries: readonly { kind: string }[]): { from: number; rest: (() => void) | undefined } {
  const [visit, visits] = useState<Visit>({ scope, isWhole: false });
  if (visit.scope !== scope) visits({ scope, isWhole: false });
  // Held as state, and not noted down: the page is drawn a few times over before it is first seen, as its parts measure
  // themselves, and only the draw this asks for is to hold the rest.
  const [whole, setWhole] = useState<Visit | null>(null);
  const from = visit.isWhole || whole === visit ? 0 : entries.length - filling(entries, window.innerHeight);
  const [isRead, hasRest] = [entries.length > 0, from > 0];
  useEffect(() => {
    if (hasRest) startTransition(() => setWhole(visit));
    else if (isRead) visit.isWhole = true;
  }, [visit, isRead, hasRest]);
  const rest = useCallback(() => setWhole(visit), [visit]);
  return { from, rest: hasRest ? rest : undefined };
}
