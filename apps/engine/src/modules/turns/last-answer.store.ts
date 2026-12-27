/**
 * The turn whose answer came last in a chat, or in one conversation: the last line of its row in the Chats list
 * (`web/control/routes/chat-list.ts`).
 *
 * By when it was said, not by which turn began last. Two agents tagged in one message begin together: the quick one's
 * answer stood as the room's last word, and the other's, said a minute after it, was on no row and marked none unread.
 */

import type { SqliteDb } from "@nouride/runtime";
import type { TurnRow } from "./turns.store.ts";

/** A chat, whoever answered there; or one conversation, which is one agent's. */
export type Conversed = { gatewayId: string; chatId: string } | { sessionId: string };

/** How many turns back it is looked for: one that began before these and ended after them all is not found. */
const NEWEST = 20;

/**
 * It is over and left something to read, as the conversation draws it (`answerIn` in the dashboard's `said.ts`): words, a
 * question with choices, a file it sent, or why there is no answer. By its reply alone, a question and a refusal were on no row.
 */
const ANSWERED = `ended_at IS NOT NULL AND (reply <> '' OR question IS NOT NULL OR attachments LIKE '%"direction":"out"%' OR (status = 'failed' AND error IS NOT NULL))`;

/** In a chat, never a delegate's own turn: what it answered went to the agent that asked, not to the chat. */
export function lastAnswer(db: SqliteDb, where: Conversed): TurnRow | null {
  return "sessionId" in where
    ? db
        .prepare<TurnRow>(
          `SELECT * FROM turn_records WHERE id = (
             SELECT id FROM turn_records
             WHERE id IN (SELECT id FROM turn_records WHERE session_id = ? ORDER BY started_at DESC, seq DESC LIMIT ?) AND ${ANSWERED}
             ORDER BY ended_at DESC, started_at DESC, seq DESC LIMIT 1)`,
        )
        .get(where.sessionId, NEWEST)
    : db
        .prepare<TurnRow>(
          `SELECT * FROM turn_records WHERE id = (
             SELECT id FROM turn_records
             WHERE id IN (
                 SELECT id FROM turn_records
                 WHERE gateway_id = ? AND chat_id = ? AND (cause IS NULL OR json_extract(cause, '$.via') NOT IN ('delegate', 'ask_agent'))
                 ORDER BY started_at DESC, seq DESC LIMIT ?) AND ${ANSWERED}
             ORDER BY ended_at DESC, started_at DESC, seq DESC LIMIT 1)`,
        )
        .get(where.gatewayId, where.chatId, NEWEST);
}
