/**
 * What was pinned in a room (`room_pins`, migration 113): the message with its words, so that a pin is still there once
 * the message has gone with the retention window. The room's, not an account's: whoever opens the room sees them.
 */

import type { Port } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";

/** As many as a room keeps: past it a pin marks nothing out. */
export const PINS_MAX = 50;

export interface RoomPin {
  /** The message's id, or the turn's an agent said it in. */
  id: string;
  /** The agent that said it. Absent for a person. */
  agentId?: string;
  /** The person that said it, as the chat had them. */
  name?: string;
  text: string;
  /** When it was said. */
  at: number;
}

interface Row {
  message_id: string;
  agent_id: string | null;
  name: string | null;
  text: string;
  said_at: number;
}

export class RoomPinStore {
  constructor(private readonly db: SqliteDb) {}

  /** A room's pins, the newest pin first. */
  forChat(gatewayId: string, chatId: string): RoomPin[] {
    return this.db
      .prepare<Row>("SELECT message_id, agent_id, name, text, said_at FROM room_pins WHERE gateway_id = ? AND chat_id = ? ORDER BY place DESC")
      .all(gatewayId, chatId)
      .map((row) => ({
        id: row.message_id,
        ...(row.agent_id ? { agentId: row.agent_id } : {}),
        ...(row.name ? { name: row.name } : {}),
        text: row.text,
        at: row.said_at,
      }));
  }

  /** Pin it. One pinned already keeps its place. */
  add(gatewayId: string, chatId: string, pin: RoomPin): void {
    this.db
      .prepare(
        `INSERT INTO room_pins (gateway_id, chat_id, message_id, agent_id, name, text, said_at, place)
         SELECT ?, ?, ?, ?, ?, ?, ?, COALESCE(MAX(place), 0) + 1 FROM room_pins WHERE gateway_id = ? AND chat_id = ?
         ON CONFLICT(gateway_id, chat_id, message_id) DO NOTHING`,
      )
      .run(gatewayId, chatId, pin.id, pin.agentId ?? null, pin.name ?? null, pin.text, pin.at, gatewayId, chatId);
  }

  remove(gatewayId: string, chatId: string, messageId: string): void {
    this.db.prepare("DELETE FROM room_pins WHERE gateway_id = ? AND chat_id = ? AND message_id = ?").run(gatewayId, chatId, messageId);
  }

  /** Dropped with the room. */
  deleteForChat(gatewayId: string, chatId: string): void {
    this.db.prepare("DELETE FROM room_pins WHERE gateway_id = ? AND chat_id = ?").run(gatewayId, chatId);
  }
}

/** A room's pins, as the daemon depends on them. */
export type RoomPinsPort = Port<RoomPinStore>;
