/**
 * Turns leaving the log: a conversation's, deleted with it, and the old ones, swept daily. Beside the turn store, which
 * hands both on; `EventedTurnStore` takes what the turns streamed with them.
 *
 * A conversation's delegates' turns go with it and stay with it: a helper's brief and report are this
 * conversation's, though each ran in a conversation of its own, a child of this one (`childSessionId`).
 */

import { childSessionsOf, sessionIdFor, type SessionKey } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";

/** The turns of a conversation's delegates, by id. */
export function delegatesOf(db: SqliteDb, sessionId: string): string[] {
  return db
    .prepare<{ id: string }>("SELECT id FROM turn_records WHERE session_id > ? AND session_id < ?")
    .all(...childSessionsOf(sessionId))
    .map((row) => row.id);
}

/**
 * Every turn of one conversation, gone; how many it had. Its delegates' are not counted: the number is what the person
 * had, said back to them by `/reset`.
 *
 * Counted before the delete rather than taken from `changes`: the driver reports cascaded step rows
 * in that number, so a conversation with one turn and one step deleted "2 turns" — which is the kind
 * of figure that ends up in an audit log and is then believed.
 */
export function deleteTurnsOf(db: SqliteDb, sessionId: string): number {
  const row = db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM turn_records WHERE session_id = ?").get(sessionId);
  db.prepare("DELETE FROM turn_records WHERE session_id > ? AND session_id < ?").run(...childSessionsOf(sessionId));
  db.prepare("DELETE FROM turn_records WHERE session_id = ?").run(sessionId);
  return row?.n ?? 0;
}

/**
 * The turns older than `retentionDays`, gone, but for those of a conversation in `keep`: it keeps every one it has.
 *
 * `started_at`, not `ended_at`: an interrupted row has no end, and keying on a column that can be
 * null is how a sweep quietly stops sweeping. `0` disables it, the same off position the other
 * retention knobs use.
 */
export function sweepTurns(db: SqliteDb, retentionDays: number, keep: readonly SessionKey[], now: number): number {
  if (retentionDays <= 0) return 0;
  const kept = keep.map(sessionIdFor).map((id) => [id, ...childSessionsOf(id)]);
  const result = db
    .prepare(
      `DELETE FROM turn_records WHERE started_at < ? AND NOT EXISTS (
         SELECT 1 FROM json_each(?) AS kept
         WHERE session_id = json_extract(kept.value, '$[0]')
            OR (session_id > json_extract(kept.value, '$[1]') AND session_id < json_extract(kept.value, '$[2]')))`,
    )
    .run(now - retentionDays * 24 * 60 * 60_000, JSON.stringify(kept));
  return Number(result.changes ?? 0);
}
