/**
 * What the turn log and the room log still hold, read once: the start that fills memory's archive from them
 * (`memory/fill.ts`, `boot/memory.ts`). Every finished turn of a chat's own, every ask answered, every line a room
 * heard, said before a moment. An open agent's turns, and asks of one or from one, are left out as memory has always
 * left them out (`096_turn_public.sql`); an ask the room already read as the agent's own message is that turn.
 */

import type { SqliteDb } from "@nouride/runtime";
import { DELEGATED, SHOWN_ANSWER } from "@nouride/shared";

export interface KeptTurnRow {
  id: string;
  agentId: string;
  gatewayId: string;
  chatId: string;
  messageId: string | null;
  senderId: string | null;
  prompt: string;
  reply: string;
  /** No model: a command's reply. */
  note: boolean;
  startedAt: number;
  endedAt: number;
}

export interface KeptAskRow {
  id: string;
  agentId: string;
  by: string | null;
  gatewayId: string;
  chatId: string;
  task: string;
  answer: string;
  endedAt: number;
}

export interface KeptLineRow {
  id: string;
  gatewayId: string;
  chatId: string;
  senderId: string;
  senderName: string | null;
  text: string;
  at: number;
}

export class KeptTalkStore {
  constructor(private readonly db: SqliteDb) {}

  /** Every turn of a chat's own that finished as it should, before `before`, oldest first. */
  turns(before: number): KeptTurnRow[] {
    return this.db
      .prepare<{ id: string; agent_id: string; gateway_id: string; chat_id: string; message_id: string | null; sender_id: string | null; prompt: string; reply: string; model: string | null; started_at: number; ended_at: number | null }>(
        `SELECT id, agent_id, gateway_id, chat_id, message_id, sender_id, prompt, reply, model, started_at, ended_at FROM turn_records
         WHERE status = 'done' AND started_at < ? AND COALESCE(public, 0) = 0
           AND (cause IS NULL OR json_extract(cause, '$.via') NOT IN (SELECT value FROM json_each(?)))
         ORDER BY started_at, seq`,
      )
      .all(before, JSON.stringify(DELEGATED))
      .map((row) => ({
        id: row.id,
        agentId: row.agent_id,
        gatewayId: row.gateway_id,
        chatId: row.chat_id,
        messageId: row.message_id,
        senderId: row.sender_id,
        prompt: row.prompt,
        reply: row.reply,
        note: row.model === null,
        startedAt: row.started_at,
        endedAt: row.ended_at ?? row.started_at,
      }));
  }

  /** Every ask answered before `before`, with the agent that asked where its turn is still on record, oldest first. */
  asks(before: number): KeptAskRow[] {
    return this.db
      .prepare<{ id: string; agent_id: string; by: string | null; gateway_id: string; chat_id: string; prompt: string; reply: string; started_at: number; ended_at: number | null }>(
        `SELECT a.id, a.agent_id, p.agent_id AS by, a.gateway_id, a.chat_id, a.prompt, a.reply, a.started_at, a.ended_at FROM turn_records a
         LEFT JOIN turn_records p ON p.id = json_extract(a.cause, '$.parent')
         WHERE a.started_at < ? AND a.status = 'done' AND json_extract(a.cause, '$.via') = 'ask_agent'
           AND COALESCE(a.public, 0) = 0 AND COALESCE(p.public, 0) = 0
           AND NOT EXISTS (
             SELECT 1 FROM turn_records s WHERE s.gateway_id = a.gateway_id AND s.chat_id = a.chat_id AND s.agent_id = a.agent_id
               AND json_extract(s.cause, '$.via') = ? AND json_extract(s.cause, '$.parent') = json_extract(a.cause, '$.parent'))
         ORDER BY a.started_at, a.seq`,
      )
      .all(before, SHOWN_ANSWER)
      .map((row) => ({ id: row.id, agentId: row.agent_id, by: row.by, gatewayId: row.gateway_id, chatId: row.chat_id, task: row.prompt, answer: row.reply, endedAt: row.ended_at ?? row.started_at }));
  }

  /** Every line a room heard before `before`, oldest first. */
  lines(before: number): KeptLineRow[] {
    return this.db
      .prepare<{ id: string; gateway_id: string; chat_id: string; sender_id: string; sender_name: string | null; text: string; at: number }>(
        "SELECT id, gateway_id, chat_id, sender_id, sender_name, text, at FROM chat_messages WHERE at < ? ORDER BY at",
      )
      .all(before)
      .map((row) => ({ id: row.id, gatewayId: row.gateway_id, chatId: row.chat_id, senderId: row.sender_id, senderName: row.sender_name, text: row.text, at: row.at }));
  }
}
