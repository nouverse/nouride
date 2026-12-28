/**
 * The messages a draft has in its chat (`mission_cards`, `124_mission_cards.sql`), for its notices (`draft-notices.ts`).
 *
 * Kept with the mission and not in memory. A draft waits for days, and an update of the daemon in between left its card
 * in the chat with buttons that nothing could take away: Start it, under a mission that had long run.
 */

import type { Port } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";

/** One message of a draft's: the one its buttons are under, and whether that is the whole of what was sent. */
export interface DraftCard {
  gatewayId: string;
  chatId: string;
  messageId: string;
  buttons: boolean;
  whole: boolean;
}

interface Row {
  gateway_id: string;
  chat_id: string;
  message_id: string;
  buttons: number;
  whole: number;
}

export class DraftCardStore {
  constructor(private readonly db: SqliteDb) {}

  /** The draft's messages, the newest last. */
  of(missionId: string): DraftCard[] {
    return this.db
      .prepare<Row>("SELECT gateway_id, chat_id, message_id, buttons, whole FROM mission_cards WHERE mission_id = ? ORDER BY rowid")
      .all(missionId)
      .map((row) => ({ gatewayId: row.gateway_id, chatId: row.chat_id, messageId: row.message_id, buttons: row.buttons === 1, whole: row.whole === 1 }));
  }

  /** One more, the newest. A mission removed while its message was on its way keeps none. */
  add(missionId: string, card: DraftCard): void {
    this.db
      .prepare("INSERT INTO mission_cards (mission_id, gateway_id, chat_id, message_id, buttons, whole) SELECT id, ?, ?, ?, ?, ? FROM missions WHERE id = ?")
      .run(card.gatewayId, card.chatId, card.messageId, card.buttons ? 1 : 0, card.whole ? 1 : 0, missionId);
  }

  /** The draft is over, and its messages say so or never will. */
  forget(missionId: string): void {
    this.db.prepare("DELETE FROM mission_cards WHERE mission_id = ?").run(missionId);
  }
}

export type DraftCardsPort = Port<DraftCardStore>;
