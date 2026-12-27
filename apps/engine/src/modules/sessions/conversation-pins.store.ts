/**
 * What each account pinned of its conversations with an agent (`conversation_pins`): its History of that agent opens
 * with them. An account's own, never another's. The conversation's delete takes its pins with it (`SessionStore`).
 *
 * And a pin is what keeps a conversation past `[retention] session_days`: the sweep passes over one any account pinned
 * (`pinned`), until the last of them takes it off.
 */

import type { Port, SessionKey } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";

/** As many as one agent's History keeps for an account: past it, Pinned is a second list to look through. */
export const CONVERSATION_PINS_MAX = 10;

export class ConversationPinStore {
  constructor(private readonly db: SqliteDb) {}

  /** The conversations with this agent the account pinned, the newest pin first. */
  of(account: string, agentId: string): string[] {
    return this.db
      .prepare<{ session_id: string }>("SELECT session_id FROM conversation_pins WHERE user_id = ? AND agent_id = ? ORDER BY place DESC")
      .all(account, agentId)
      .map((row) => row.session_id);
  }

  /** Pin it; one pinned already keeps its place. False when the account has as many with this agent as it may. */
  add(account: string, agentId: string, sessionId: string): boolean {
    return this.db.transaction(() => {
      const pinned = this.of(account, agentId);
      if (pinned.includes(sessionId)) return true;
      if (pinned.length >= CONVERSATION_PINS_MAX) return false;
      this.db
        .prepare("INSERT INTO conversation_pins (user_id, session_id, agent_id, place) SELECT ?, ?, ?, COALESCE(MAX(place), 0) + 1 FROM conversation_pins WHERE user_id = ?")
        .run(account, sessionId, agentId, account);
      return true;
    });
  }

  remove(account: string, sessionId: string): void {
    this.db.prepare("DELETE FROM conversation_pins WHERE user_id = ? AND session_id = ?").run(account, sessionId);
  }

  /** Every conversation some account pinned, whoever it is. */
  pinned(): SessionKey[] {
    return this.db
      .prepare<{ agent_id: string; gateway: string; chat_id: string }>(
        "SELECT agent_id, gateway, chat_id FROM sessions WHERE id IN (SELECT session_id FROM conversation_pins)",
      )
      .all()
      .map((row) => ({ agentId: row.agent_id, gatewayId: row.gateway, chatId: row.chat_id }));
  }
}

/** The accounts' pins, as the daemon depends on them. */
export type ConversationPinsPort = Port<ConversationPinStore>;
