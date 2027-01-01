/**
 * The turns of a conversation that wrote a page: what its artifacts are counted from where only its newest turns are
 * read. Counted from those alone, an artifact left the conversation's list once thirty turns had come after it.
 */

import type { SqliteDb } from "@nouride/runtime";
import type { TurnRow } from "./turns.store.ts";

/** How many turns back they are looked for: as far as a conversation is read whole. */
const NEWEST = 100;

/** From before `before`, oldest first. */
export function turnsThatMade(db: SqliteDb, sessionId: string, before: number): TurnRow[] {
  return db
    .prepare<TurnRow>(
      `SELECT * FROM (SELECT * FROM turn_records WHERE session_id = ? AND started_at < ? ORDER BY started_at DESC, seq DESC LIMIT ?) turn
       WHERE EXISTS (SELECT 1 FROM events WHERE events.turn_id = turn.id AND events.kind = 'tool_done' AND instr(events.data, '"page"') > 0)
       ORDER BY started_at, seq`,
    )
    .all(sessionId, before, NEWEST);
}
