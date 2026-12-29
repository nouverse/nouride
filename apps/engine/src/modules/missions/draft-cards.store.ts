/**
 * The messages of a mission in its chat that are rewritten later (`mission_cards`): a draft's (`draft-notices.ts`), and
 * those that ask its person something once it runs (`asked-messages.ts`).
 *
 * Kept with the mission and not in memory. A draft waits for days, and an update of the daemon in between left its card
 * in the chat with buttons that nothing could take away: Start it, under a mission that had long run.
 */

import type { Port } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";

/** One of its messages: the one its buttons are under, and whether that is the whole of what was sent. */
export interface DraftCard {
  gatewayId: string;
  chatId: string;
  messageId: string;
  buttons: boolean;
  whole: boolean;
  /** What it asks (`asksOf`). Absent on a draft's. */
  asks?: string;
}

interface Row {
  gateway_id: string;
  chat_id: string;
  message_id: string;
  buttons: number;
  whole: number;
  asks: string | null;
}

export class DraftCardStore {
  constructor(private readonly db: SqliteDb) {}

  /** Its messages, the newest last. */
  of(missionId: string): DraftCard[] {
    return this.db
      .prepare<Row>("SELECT gateway_id, chat_id, message_id, buttons, whole, asks FROM mission_cards WHERE mission_id = ? ORDER BY rowid")
      .all(missionId)
      .map((row) => ({ gatewayId: row.gateway_id, chatId: row.chat_id, messageId: row.message_id, buttons: row.buttons === 1, whole: row.whole === 1, ...(row.asks === null ? {} : { asks: row.asks }) }));
  }

  /** One more, the newest. A mission removed while its message was on its way keeps none. */
  add(missionId: string, card: DraftCard): void {
    this.db
      .prepare("INSERT INTO mission_cards (mission_id, gateway_id, chat_id, message_id, buttons, whole, asks) SELECT id, ?, ?, ?, ?, ?, ? FROM missions WHERE id = ?")
      .run(card.gatewayId, card.chatId, card.messageId, card.buttons ? 1 : 0, card.whole ? 1 : 0, card.asks ?? null, missionId);
  }

  /** One that asks nothing any more. */
  drop(missionId: string, { gatewayId, chatId, messageId }: DraftCard): void {
    this.db.prepare("DELETE FROM mission_cards WHERE mission_id = ? AND gateway_id = ? AND chat_id = ? AND message_id = ?").run(missionId, gatewayId, chatId, messageId);
  }

  /** The draft is over, and its messages say so or never will. */
  forget(missionId: string): void {
    this.db.prepare("DELETE FROM mission_cards WHERE mission_id = ?").run(missionId);
  }
}

export type DraftCardsPort = Port<DraftCardStore>;
