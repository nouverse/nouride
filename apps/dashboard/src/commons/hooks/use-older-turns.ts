/**
 * What of a conversation is older than the part its page opened on, read when somebody goes there and drawn before it
 * (`lib/older-turns.ts`): a reader who scrolls up finds it there, and one who does not is sent none of it. A group is
 * several conversations read as one, a side for each agent in it, and all their older parts are read together.
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useQueries } from "@tanstack/react-query";
import type { Transcript } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { transcriptKey, type ChatPlace } from "@/commons/lib/chat-parts";
import { leadToOlder } from "@/commons/lib/go-to-message";
import { isOutrun, withOlder } from "@/commons/lib/older-turns";

export interface OlderTurns {
  /** When what the page opened on begins, where there is something from before it. */
  from: number | undefined;
  /** There is, and it is not on the page: the conversation begins at `from` there. */
  left: boolean;
  reading: boolean;
  /** It could not be read: asked for again when somebody says so. */
  failed: boolean;
  /** Reads it. Done once it is drawn, or could not be read. */
  read: () => Promise<void>;
}

interface Side {
  place: ChatPlace;
  newest: Transcript | undefined;
}

/** `scope`: which conversation it is, so that the one opened next, and this one opened again, begins with its newest part. `wanted`: read at once. */
export function useOlderTurns(scope: string, sides: readonly Side[], wanted = false): { whole: (Transcript | undefined)[]; older: OlderTurns } {
  const [asked, ask] = useState<string | null>(null);
  const on = wanted || asked === scope;
  const answers = useQueries({
    queries: sides.map(({ place, newest }) => ({
      queryKey: ["older-turns", ...transcriptKey(place).slice(1)],
      queryFn: () => api.olderTurns(place),
      enabled: on && newest?.more !== undefined,
      // Turns that are over do not change. It is read again when the newest part has moved on from it, below.
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      // Said as soon as it cannot be, with a way to ask again, and not waited for while the browser says it is offline.
      networkMode: "always" as const,
      retry: 1,
    })),
  });
  const parts = sides.map(({ newest }, at) => ({ newest, answer: answers[at]!, isShort: newest?.more !== undefined && !(on && answers[at]!.data) }));
  const short = parts.filter(({ isShort }) => isShort);
  const begins = (short.length > 0 ? short : parts).flatMap(({ newest }) => newest?.more ?? []);
  const left = short.length > 0;
  const failed = on && short.some(({ answer }) => answer.isError);

  const outrun = useRef(new WeakSet<Transcript>());
  useEffect(() => {
    for (const { newest, answer } of parts) {
      if (!on || !newest || !answer.data || answer.isFetching || outrun.current.has(newest) || !isOutrun(newest, answer.data)) continue;
      outrun.current.add(newest);
      void answer.refetch();
    }
  });

  /** Who waits for it, told once it is on the page: the effects of a draw run when the draw is there to be looked at. */
  const waiting = useRef<(() => void)[]>([]);
  const isOver = !left || failed;
  useEffect(() => {
    if (isOver) for (const done of waiting.current.splice(0)) done();
  });
  useEffect(
    () => () => {
      ask(null);
      for (const done of waiting.current.splice(0)) done();
    },
    [scope],
  );

  const now = useRef({ left, failed, short });
  now.current = { left, failed, short };
  const read = useCallback(() => {
    if (!now.current.left) return Promise.resolve();
    ask(scope);
    if (now.current.failed) for (const { answer } of now.current.short) void answer.refetch();
    return new Promise<void>((resolve) => waiting.current.push(resolve));
  }, [scope]);

  return {
    whole: parts.map(({ newest, answer }) => newest && withOlder(newest, on ? answer.data : undefined)),
    older: { from: begins.length > 0 ? Math.max(...begins) : undefined, left, reading: on && left && !failed, failed, read },
  };
}

/**
 * Where a conversation is drawn: what is older is read as its reader leaves the end, before they are at the top of what
 * is there; where what came since they were last here begins before it (`lastSeen`); where what is drawn is too short to
 * scroll far; and when a line that answers an older message is pressed (`goToMessage`).
 *
 * Its end is drawn first, and `rest` draws the rest of what was read of it (`use-end-first.ts`). It follows by itself when
 * nothing else goes on, which an agent writing its answer puts off: a reader who goes up has it at once.
 */
export function useGoingUp(older: OlderTurns, { box, away, lastSeen, rest }: { box: RefObject<HTMLElement | null>; away: boolean; lastSeen?: number | undefined; rest: (() => void) | undefined }): void {
  useEffect(() => {
    if (rest) return void (away && rest());
    if (!older.left || older.reading || older.failed) return;
    const isShort = box.current !== null && box.current.scrollHeight < 2 * box.current.clientHeight;
    if (away || isShort || (lastSeen !== undefined && lastSeen < older.from!)) void older.read();
  });
  // Said by each draw that is on the page, and by none still being made: a press would take its word for what is drawn.
  useEffect(() =>
    leadToOlder(() => {
      if (!older.left && !rest) return null;
      // There as this answers, where the message is looked for next.
      if (rest) flushSync(rest);
      return older.read();
    }),
  );
}
