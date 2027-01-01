/**
 * What a page needs of this device's copies of the chats (`lib/device-copy.ts`): a conversation is drawn once its copy is
 * on the page, and whoever shows one is told while it is a copy still.
 */

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useSyncExternalStore } from "react";
import { hashKey, notifyManager, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { ChatPlace } from "@/commons/lib/chat-parts";
import { copyShown, fillFromDevice, leaveCopies, readyToDraw, type CopyShown } from "@/commons/lib/device-copy";

/**
 * What to draw of conversations opened after the page was: what was asked for, as soon as what this device keeps of them
 * is on the page, and until then what was drawn last, or null. It is a few thousandths of a second, in which another
 * conversation's shape, or this one's while it loads, would only be seen to flash.
 */
export function useFromDevice<T>(asked: T, places: readonly ChatPlace[]): T | null {
  const [, again] = useReducer((times: number) => times + 1, 0);
  const shown = useRef<T | null>(null);
  const ready = readyToDraw(places);
  if (ready) shown.current = asked;
  const which = JSON.stringify(places);
  useEffect(() => {
    if (ready) return;
    let gone = false;
    void fillFromDevice(JSON.parse(which) as ChatPlace[]).then(() => {
      if (!gone) again();
    });
    return () => void (gone = true);
  }, [ready, which]);
  return shown.current;
}

/** The page on screen is one of Chats or it is not: gone from there, what is still a copy is not drawn (`leaveCopies`). */
export function useCopiesOnChats(onChats: boolean): void {
  const client = useQueryClient();
  useLayoutEffect(() => {
    if (!onChats) leaveCopies(client);
  }, [onChats, client]);
}

/**
 * Whether any of what these queries hold is this device's copy, which the daemon has not answered for since: when it was
 * read, and whether it cannot be now. Null once it has. It asks for nothing itself.
 *
 * Asked where the queries are: of data handed down by a parent, the parent hands this down with it. Drawn again by
 * itself a moment before its parent, a child had the answer's word for it that nothing is a copy, and the copy's data.
 */
export function useCopyShown(keys: readonly QueryKey[]): CopyShown | null {
  const client = useQueryClient();
  const which = keys.map((key) => hashKey(key)).join("\n");
  const follow = useCallback(
    (listener: () => void) => {
      const these = new Set(which.split("\n"));
      const told = notifyManager.batchCalls(listener);
      // A page opening tells of hundreds of things in its cache, and a conversation has five of these to ask each time.
      return client.getQueryCache().subscribe(({ query }) => void (these.has(query.queryHash) && told()));
    },
    [client, which],
  );
  // As text: what it compares has to stay the same while nothing changed.
  const said = useSyncExternalStore(follow, () => JSON.stringify(copyShown(client, keys)));
  return JSON.parse(said) as CopyShown | null;
}
