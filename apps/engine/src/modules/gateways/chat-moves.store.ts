/**
 * `chat_moves` (migration 133): the chats a platform gave another id, each written down as its platform says so. What
 * is kept under the old id is moved by the start after that (`boot/chat-moves.ts`).
 */

import type { SqliteDb } from "@nouride/runtime";
import type { ChatMove, Port } from "@nouride/shared";

/** One move with the platform it is on. */
export interface PlatformMove extends ChatMove {
  platform: string;
}

interface Row {
  platform: string;
  from_chat: string;
  to_chat: string;
  known_as: string;
}

const moveOf = (row: Row): ChatMove => ({ from: row.from_chat, to: row.to_chat, knownAs: row.known_as });

export class ChatMoveStore {
  constructor(private readonly db: SqliteDb) {}

  /** Every chat of a platform that moved, whenever it did. */
  on(platform: string): ChatMove[] {
    return this.db.prepare<Row>("SELECT platform, from_chat, to_chat, known_as FROM chat_moves WHERE platform = ?").all(platform).map(moveOf);
  }

  /** A move, at its platform's word. One that is here already stays as it is. */
  told({ platform, from, to, knownAs }: PlatformMove, at: number = Date.now()): void {
    this.db
      .prepare("INSERT INTO chat_moves (platform, from_chat, to_chat, known_as, told_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (platform, from_chat) DO NOTHING")
      .run(platform, from, to, knownAs, at);
  }

  /** Whether an agent has a conversation under this chat's id on any of the platform's connections. */
  talkedIn(platform: string, chatId: string): boolean {
    return this.db.prepare("SELECT 1 FROM sessions WHERE chat_id = ? AND substr(gateway, 1, ?) = ? LIMIT 1").get(chatId, platform.length + 1, `${platform}:`) !== null;
  }

  /** The moves with something left under the old id, in the order they were told. */
  unfinished(): PlatformMove[] {
    return this.db.prepare<Row>("SELECT platform, from_chat, to_chat, known_as FROM chat_moves WHERE moved_at IS NULL ORDER BY told_at").all().map((row) => ({ platform: row.platform, ...moveOf(row) }));
  }

  /** From now on the chat is filed under its new id. */
  filedUnderNew({ platform, from }: PlatformMove): void {
    this.db.prepare("UPDATE chat_moves SET known_as = to_chat WHERE platform = ? AND from_chat = ?").run(platform, from);
  }

  /** Nothing is left under the old id. */
  finished({ platform, from }: PlatformMove, at: number = Date.now()): void {
    this.db.prepare("UPDATE chat_moves SET moved_at = ? WHERE platform = ? AND from_chat = ?").run(at, platform, from);
  }
}

export type ChatMovesPort = Port<ChatMoveStore>;
