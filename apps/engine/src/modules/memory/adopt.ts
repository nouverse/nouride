/**
 * Archive rows an episode already holds, filed into it: by the chat and the time each was said.
 *
 * A cut writes an episode's file, then marks its rows. A crash between the two leaves rows the next cut would read
 * again and file a second time, as `…-2`; and the archive's backfill finds rows of talk cut before the archive existed.
 * Both are the same question: which episode of this chat, if any, already spans the moment this row was said. A row
 * before the chat's latest episode that none spans was left out of every cut on purpose (talk too long before an
 * agent's answer to open its conversation), and is marked read with no episode.
 */

import { WITHIN_THE_SECOND_MS } from "./episode.ts";
import type { MemoryIndexPort } from "./memory-index.store.ts";
import type { MemoryMessagesPort, MessageRow } from "./memory-messages.store.ts";

/** File each row into the episode of `chat` spanning it. The rows still not read by any cut. */
export function adoptFiled(deps: { index: Pick<MemoryIndexPort, "lastEndedAt" | "spansIn">; messages: Pick<MemoryMessagesPort, "markCut"> }, chat: string, rows: readonly MessageRow[]): MessageRow[] {
  const ended = deps.index.lastEndedAt(chat);
  if (ended === null) return [...rows];
  const filed = rows.filter((row) => row.at <= ended + WITHIN_THE_SECOND_MS);
  if (filed.length === 0) return [...rows];
  // `started` and `ended` are written to the second: a row later in the second is still the episode's.
  const spans = deps.index.spansIn(chat, filed[0]!.at - WITHIN_THE_SECOND_MS, filed[filed.length - 1]!.at);
  const into = new Map<string | null, number[]>();
  for (const row of filed) {
    const span = spans.find((one) => row.at >= one.startedAt && row.at <= one.endedAt + WITHIN_THE_SECOND_MS)?.id ?? null;
    into.set(span, [...(into.get(span) ?? []), row.id]);
  }
  for (const [episode, ids] of into) deps.messages.markCut(ids, episode);
  return rows.filter((row) => row.at > ended + WITHIN_THE_SECOND_MS);
}
