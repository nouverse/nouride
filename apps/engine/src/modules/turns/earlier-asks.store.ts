/**
 * What an agent was asked before by another, read back from the turn log: the asks one agent made of another in one
 * conversation, for the asked agent's next ask there (`pipeline/earlier-asks.ts`), and every ask in a chat over a window,
 * for the cut that files the chat into memory (`memory/cut.ts`).
 *
 * An asked agent runs with no session of its own (`pipeline/peer-turn.ts`): asked "check again" five minutes after its
 * first answer, it knew nothing of the first ask; and a chat was filed into memory from its own turns alone, so from the
 * next day it did not either. Each answered ask is a record already, its task as the prompt and its answer as the reply
 * (`delegated-turn.ts`), under the asking conversation's id (`childSessionId`).
 */

import type { SqliteDb } from "@nouride/runtime";
import { SHOWN_ANSWER } from "@nouride/shared";

export interface EarlierAsk {
  task: string;
  answer: string;
  /** How it ended: an answer, or a stop, a failure, a restart. */
  status: "done" | "failed" | "cancelled" | "interrupted";
  endedAt: number;
}

/**
 * The asks `askingSession`'s conversation made of `agentId` that have ended, the newest first: `limit` of them at most,
 * which the caller bounds again by their length. A conversation is one agent's (`sessionIdFor`), so these are the asks
 * that agent made: in a room, another agent's asks are under its own conversation. And only since it last began: its
 * id outlives `/new` and the day's rollover, which keep its records and move its start (`sessions.store.ts`, `write`).
 */
export function earlierAsks(db: SqliteDb, askingSession: string, agentId: string, limit: number): EarlierAsk[] {
  return db
    .prepare<{ prompt: string; reply: string; status: EarlierAsk["status"]; ended_at: number | null; started_at: number }>(
      `SELECT prompt, reply, status, ended_at, started_at FROM turn_records
       WHERE session_id > ? AND session_id < ? AND agent_id = ? AND status <> 'running'
         AND json_extract(cause, '$.via') = 'ask_agent'
         AND started_at >= COALESCE((SELECT started_at FROM sessions WHERE id = ?), 0)
       ORDER BY started_at DESC, seq DESC LIMIT ?`,
    )
    // The asking conversation's children, `<id>:…` (`childrenOf` in `turns.store.ts`, not imported: it imports this).
    .all(`${askingSession}:`, `${askingSession};`, agentId, askingSession, limit)
    .map((row) => ({ task: row.prompt, answer: row.reply, status: row.status, endedAt: row.ended_at ?? row.started_at }));
}

export interface ChatAsk {
  /** The agent asked. */
  agentId: string;
  /** The agent that asked, where the turn that asked is still on record. */
  by?: string;
  task: string;
  answer: string;
  startedAt: number;
  endedAt: number;
}

/**
 * Every ask answered in a chat in a window, oldest first, as `exchangesBetween` reads its turns: one asked from an open
 * agent's turn, or of an open agent, is left out as their turns are (`memory/public.ts`); and one the room already read
 * as that agent's own message (`SHOWN_ANSWER`), which the cut has as that agent's turn.
 */
export function asksBetween(db: SqliteDb, gatewayId: string, chatId: string, after: number, until: number): ChatAsk[] {
  return db
    .prepare<{ agent_id: string; by: string | null; prompt: string; reply: string; started_at: number; ended_at: number | null }>(
      `SELECT a.agent_id, p.agent_id AS by, a.prompt, a.reply, a.started_at, a.ended_at FROM turn_records a
       LEFT JOIN turn_records p ON p.id = json_extract(a.cause, '$.parent')
       WHERE a.gateway_id = ? AND a.chat_id = ? AND a.started_at > ? AND a.started_at <= ?
         AND a.status = 'done' AND json_extract(a.cause, '$.via') = 'ask_agent'
         AND COALESCE(a.public, 0) = 0 AND COALESCE(p.public, 0) = 0
         AND NOT EXISTS (
           SELECT 1 FROM turn_records s WHERE s.gateway_id = a.gateway_id AND s.chat_id = a.chat_id AND s.agent_id = a.agent_id
             AND json_extract(s.cause, '$.via') = ? AND json_extract(s.cause, '$.parent') = json_extract(a.cause, '$.parent'))
       ORDER BY a.started_at, a.seq`,
    )
    .all(gatewayId, chatId, after, until, SHOWN_ANSWER)
    .map((row) => ({
      agentId: row.agent_id,
      ...(row.by ? { by: row.by } : {}),
      task: row.prompt,
      answer: row.reply,
      startedAt: row.started_at,
      endedAt: row.ended_at ?? row.started_at,
    }));
}
