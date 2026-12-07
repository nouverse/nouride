/**
 * A conversation's list of conversations not summarized yet, held as it last read while the conversation's cache is warm.
 *
 * The list is part of the recall, a block a provider caches with the whole conversation behind it, and it moves
 * whenever any chat the agent may see begins to talk: on a week of a live install, 26 of the 29 turns that lost a
 * warm cache lost it to the recall, each paying for its whole conversation again. Sent after the conversation
 * instead, where it moves nothing, it was read as part of the message being answered: a model asked to set
 * something up looked around a round trip longer with it there, and one asked to find a file opened a conversation
 * that began like its message. So it stays in the recall and is kept still: read again when the conversation's
 * cache is gone anyway (nothing was asked of it for as long as its endpoint keeps one, or this process has not seen
 * it), and as it last read until then. A conversation that began elsewhere in between is found by a search all the
 * same, and is in the list from the next time the cache is cold.
 */

import { recallSaysAnything, type Recall } from "@/modules/memory/index.ts";

/** Conversations remembered at most: past it the oldest is forgotten, and its next turn reads its list afresh. */
const KEPT = 2_000;

export class WaitingStill {
  private readonly last = new Map<string, Recall["waiting"]>();

  /**
   * This turn's recall with the list as the conversation's prompt last had it, while its cache is warm; as the memory
   * reads it now otherwise. `lastAt` is when the conversation was last asked, `lifetimeMs` how long its endpoint keeps
   * a cache. Nothing else of the recall is held: a fact written about a person moves it once, as it should.
   */
  held(sessionId: string, recall: Recall | undefined, lastAt: number | undefined, now: number, lifetimeMs: number): Recall | undefined {
    const before = this.last.get(sessionId);
    const warm = before !== undefined && lastAt !== undefined && now - lastAt < lifetimeMs;
    const waiting = warm ? before : (recall?.waiting ?? []);
    this.last.delete(sessionId);
    if (this.last.size >= KEPT) this.last.delete(this.last.keys().next().value!);
    this.last.set(sessionId, waiting);
    if (!warm || !recall) return recall;
    const still = { ...recall, waiting };
    // A recall that held only a conversation begun since is no recall yet: the prompt had no such block a moment ago.
    return recallSaysAnything(still) ? still : undefined;
  }
}
