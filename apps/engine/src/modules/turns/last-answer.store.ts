/**
 * The answer that came last in a chat, or in one conversation: the last line of its row in the Chats list
 * (`web/control/routes/chat-list.ts`).
 *
 * By when it was said, not by which turn began last. Two agents tagged in one message begin together: the quick one's
 * answer stood as the room's last word, and the other's, said a minute after it, was on no row and marked none unread.
 */

import type { SqliteDb } from "@nouride/runtime";

export interface LastAnswer {
  agentId: string;
  reply: string;
  /** When it was said: its turn's end. */
  at: number;
}

/** A chat, whoever answered there; or one conversation, which is one agent's. */
export type Conversed = { gatewayId: string; chatId: string } | { sessionId: string };

/** How many turns back it is looked for: one that began before these and ended after them all is not found. */
const NEWEST = 20;

/** In a chat, never a delegate's own turn: what it answered went to the agent that asked, not to the chat. */
export function lastAnswer(db: SqliteDb, where: Conversed): LastAnswer | null {
  const row =
    "sessionId" in where
      ? db
          .prepare<{ agent_id: string; reply: string; ended_at: number }>(
            `SELECT agent_id, reply, ended_at FROM turn_records
             WHERE id IN (SELECT id FROM turn_records WHERE session_id = ? ORDER BY started_at DESC, seq DESC LIMIT ?)
               AND reply <> '' AND ended_at IS NOT NULL
             ORDER BY ended_at DESC, started_at DESC, seq DESC LIMIT 1`,
          )
          .get(where.sessionId, NEWEST)
      : db
          .prepare<{ agent_id: string; reply: string; ended_at: number }>(
            `SELECT agent_id, reply, ended_at FROM turn_records
             WHERE id IN (
                 SELECT id FROM turn_records
                 WHERE gateway_id = ? AND chat_id = ? AND (cause IS NULL OR json_extract(cause, '$.via') NOT IN ('delegate', 'ask_agent'))
                 ORDER BY started_at DESC, seq DESC LIMIT ?)
               AND reply <> '' AND ended_at IS NOT NULL
             ORDER BY ended_at DESC, started_at DESC, seq DESC LIMIT 1`,
          )
          .get(where.gatewayId, where.chatId, NEWEST);
  return row ? { agentId: row.agent_id, reply: row.reply, at: row.ended_at } : null;
}
