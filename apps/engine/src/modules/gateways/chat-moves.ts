/**
 * The chats a platform gave another id, as its connections go by them: one list for a platform, since each bot of a
 * group is told of the same move (`MovedChats`).
 *
 * A move is written down before anything goes by it, so a daemon that stops right after the word still knows it. The
 * chat stays filed under the id it had, which is what every part of the running daemon holds: a turn at work, a
 * question that waits, a queue. Where an agent has talked under the new id already, the word came late (a daemon from
 * before this, or one that was off for longer than the platform keeps its messages), and the chat is filed there.
 */

import { createLogger, MovedChats } from "@nouride/shared";
import type { ChatMovesPort } from "./chat-moves.store.ts";

const log = createLogger("gateways");

/** The moved chats of each platform, read from what is kept as its first connection asks. */
export function movedChatsOf(store: ChatMovesPort): (platform: string) => MovedChats {
  const lists = new Map<string, MovedChats>();
  return (platform) => {
    const known = lists.get(platform);
    if (known) return known;
    const chats = new MovedChats(store.on(platform), (from, to) => {
      const knownAs = store.talkedIn(platform, to) ? to : from;
      store.told({ platform, from, to, knownAs });
      log.info("a chat goes on under another id: what is kept of it moves there at the next start", { platform, from, to, filed_under: knownAs });
      return knownAs;
    });
    lists.set(platform, chats);
    return chats;
  };
}
