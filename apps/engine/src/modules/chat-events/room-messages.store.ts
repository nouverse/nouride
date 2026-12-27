/**
 * What people said in a room — read, written, and swept.
 *
 * A room's transcript used to be assembled from `turn_records`, and a turn record exists only when an
 * agent *runs* — so a message that addressed nobody vanished from the transcript. In a group chat every
 * message is part of the conversation; being answered is a separate question. So a person's message is
 * recorded here the moment the daemon accepts it, before routing has decided anything.
 *
 * Not a turn record for the same reason `chat_events` is not: a message nobody answered has no agent
 * and no session. It also fixes the mirror-image bug, a message answered by two agents drawn twice —
 * turns carry `message_id`, so a reply attaches to the message rather than restating it. A message is
 * its connection, its chat and its id together: a platform numbers messages per chat, so an id alone
 * names one line in every group (`080_chat_messages_key.sql`).
 *
 * Only what people say. Agent replies are turns, with their steps and timings, and a second record of
 * one reply could disagree with the first; an agent's own message echoed back inbound is filtered on
 * `sender_is_bot` at the write site for the same reason. This is the only thing that touches the table.
 *
 * It lives beside `ChatEventStore` because the two answer the same shape of question — what belongs
 * to the *room* rather than to one agent's conversation — and a reader assembling a room's transcript
 * needs both.
 */

import { createLogger, type Port} from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";
import type { QuotedMessage } from "@nouride/wire";
import { parseQuoted, quotedColumn } from "@/commons/quoted-messages.ts";

const log = createLogger("chat-messages");

export interface RoomMessageAttachment {
  name: string;
  mimeType: string;
  kind: string;
}

export interface RoomMessage {
  id: string;
  gatewayId: string;
  chatId: string;
  senderId: string;
  senderName?: string;
  text: string;
  attachments?: RoomMessageAttachment[];
  at: number;
  /** Its sender passed it on from another chat (`MessageEnvelope.forwarded`): the words are not theirs. */
  forwarded?: true;
  /** The message it answers, where it was sent as a reply. */
  quoted?: QuotedMessage[];
}

interface Row {
  id: string;
  gateway_id: string;
  chat_id: string;
  sender_id: string;
  sender_name: string | null;
  text: string;
  attachments: string | null;
  at: number;
  ids_per_connection: number;
  forwarded: number;
  quoted: string | null;
}

export class RoomMessageStore {
  constructor(private readonly db: SqliteDb) {}

  /**
   * Record one, or leave the existing row alone.
   *
   * Each connection keeps its own copy: on a platform that hands every bot its own copy of a message,
   * this is reached once per connection, and each agent's log is what its own bot heard. Keyed by the
   * id alone, the first bot's copy was kept and the rest dropped, and so was a second group's message
   * of the same number. What the conflict still turns away is one connection handed a message again.
   */
  record(input: {
    id: string;
    gatewayId: string;
    chatId: string;
    senderId: string;
    senderName?: string;
    text: string;
    attachments?: RoomMessageAttachment[];
    at?: number;
    /** The id is this connection's own numbering (the envelope's `idsPerConnection`): see `inRoom`. */
    idsPerConnection?: boolean;
    forwarded?: boolean;
    quoted?: readonly QuotedMessage[];
  }): void {
    // An empty message with no files is not something somebody said. A bare tag arrives that way and
    // the *turn* records what the harness made of it; a blank bubble would say nothing.
    if (!input.text.trim() && !input.attachments?.length) return;

    try {
      this.db
        .prepare(
          `INSERT INTO chat_messages (id, gateway_id, chat_id, sender_id, sender_name, text,
                                      attachments, at, ids_per_connection, forwarded, quoted)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(gateway_id, chat_id, id) DO NOTHING`,
        )
        .run(
          input.id,
          input.gatewayId,
          input.chatId,
          input.senderId,
          input.senderName ?? null,
          input.text,
          input.attachments?.length ? JSON.stringify(input.attachments) : null,
          input.at ?? Date.now(),
          input.idsPerConnection ? 1 : 0,
          input.forwarded ? 1 : 0,
          quotedColumn(input.quoted),
        );
    } catch (err) {
      // A transcript row is not worth failing a turn over: the message is already being routed, and
      // losing its bubble is better than losing the answer.
      log.warn("could not record a room message", {
        chat_id: input.chatId,
        error: String(err),
      });
    }
  }

  /**
   * A message somebody edited: the room's record says what it says now. Nothing when it was never recorded, and
   * nothing for an edit that leaves no words — a blank bubble says nothing.
   */
  revise(gatewayId: string, chatId: string, id: string, text: string): void {
    if (!text.trim()) return;
    try {
      this.db.prepare("UPDATE chat_messages SET text = ? WHERE id = ? AND gateway_id = ? AND chat_id = ?").run(text, id, gatewayId, chatId);
    } catch (err) {
      log.warn("could not record an edit of a room message", { chat_id: chatId, error: String(err) });
    }
  }

  /** One message of a room by its id, or null. */
  find(gatewayId: string, chatId: string, id: string): RoomMessage | null {
    const row = this.db.prepare<Row>("SELECT * FROM chat_messages WHERE gateway_id = ? AND chat_id = ? AND id = ?").get(gatewayId, chatId, id);
    return row ? toMessage(row) : null;
  }

  /** One room's messages, oldest first. */
  forChat(gatewayId: string, chatId: string, limit = 400): RoomMessage[] {
    return this.newest(gatewayId, chatId, limit).reverse().map(toMessage);
  }

  /**
   * One chat as several of our bots heard it — a group read as one room — its newest `limit` lines, oldest first.
   *
   * Each connection keeps its own copy, so a line two bots heard is two rows; here it is one. By its id in the chat,
   * which every bot there shares on one platform — the connections are one platform's. Where the platform numbered a
   * line for each bot apart (`ids_per_connection`, a Telegram basic group) the copies share no id, and are one line by
   * who said it, when and what: `at` is the platform's own time for the message, the same in every bot's copy. The
   * second such line one bot was handed is another line, as an album's pictures are, sent in one second with no words.
   */
  inRoom(gatewayIds: readonly string[], chatId: string, limit = 400): RoomMessage[] {
    // One connection holds a line once, so the room's newest `limit` lines are among each one's newest `limit`. Read
    // oldest first, and sorted stably: lines said in one second keep the order they were said in.
    const lines = new Map<string, RoomMessage>();
    for (const gatewayId of gatewayIds) {
      const heard = new Map<string, number>();
      for (const row of this.newest(gatewayId, chatId, limit).reverse()) {
        const said = `said\u0000${row.sender_id}\u0000${row.at}\u0000${row.text}`;
        const nth = heard.get(said) ?? 0;
        heard.set(said, nth + 1);
        const line = row.ids_per_connection ? `${said}\u0000${nth}` : `id\u0000${row.id}`;
        if (!lines.has(line)) lines.set(line, toMessage(row));
      }
    }
    return [...lines.values()].sort((a, b) => a.at - b.at).slice(-limit);
  }

  /** One connection's newest `limit` rows in a chat, newest first. */
  private newest(gatewayId: string, chatId: string, limit: number): Row[] {
    return this.db
      .prepare<Row>(
        `SELECT * FROM chat_messages WHERE gateway_id = ? AND chat_id = ?
         ORDER BY at DESC LIMIT ?`,
      )
      .all(gatewayId, chatId, limit);
  }

  /** One room's messages in a window, oldest first — the people's half of a group episode. */
  between(gatewayId: string, chatId: string, after: number, until: number): RoomMessage[] {
    return this.db
      .prepare<Row>("SELECT * FROM chat_messages WHERE gateway_id = ? AND chat_id = ? AND at > ? AND at <= ? ORDER BY at")
      .all(gatewayId, chatId, after, until)
      .map(toMessage);
  }

  /** Whether anything was ever recorded here — which only happens in a group, never a DM. */
  isRoom(gatewayId: string, chatId: string): boolean {
    return this.db.prepare<{ one: number }>("SELECT 1 AS one FROM chat_messages WHERE gateway_id = ? AND chat_id = ? LIMIT 1").get(gatewayId, chatId) !== null;
  }

  /**
   * The rooms these people spoke in, each as `chatPlace` writes it: whose groups and rooms an account reads. An id is
   * `[[people]]`'s, `platform:account`; a line counts where its connection is on that platform, since a person's
   * account is theirs whichever of our bots heard it. By `idx_chat_messages_sender`, so a list reads only their lines.
   */
  spokeIn(ids: readonly string[]): Set<string> {
    const platforms = new Map<string, Set<string>>();
    for (const id of ids) {
      const at = id.indexOf(":");
      if (at < 1 || at === id.length - 1) continue;
      const account = id.slice(at + 1);
      platforms.set(account, (platforms.get(account) ?? new Set()).add(id.slice(0, at)));
    }
    const places = new Set<string>();
    if (platforms.size === 0) return places;
    const accounts = [...platforms.keys()];
    const rows = this.db
      .prepare<{ gateway_id: string; chat_id: string; sender_id: string }>(
        `SELECT DISTINCT gateway_id, chat_id, sender_id FROM chat_messages WHERE sender_id IN (${marks(accounts)})`,
      )
      .all(...accounts);
    for (const row of rows) {
      if (platforms.get(row.sender_id)?.has(platformOf(row.gateway_id))) places.add(chatPlace(row.gateway_id, row.chat_id));
    }
    return places;
  }

  /**
   * The name somebody last wrote under on this connection, if they have written in a room it reads.
   *
   * For an account let in ahead (`nouride access allow`) — an id from config.toml carries no name, and
   * the room log has usually seen theirs. Newest first by `idx_chat_messages_at`, stopping at the first.
   */
  lastNameOf(gatewayId: string, senderId: string): string | null {
    return (
      this.db
        .prepare<{ sender_name: string }>(
          "SELECT sender_name FROM chat_messages WHERE gateway_id = ? AND sender_id = ? AND sender_name IS NOT NULL ORDER BY at DESC LIMIT 1",
        )
        .get(gatewayId, senderId)?.sender_name ?? null
    );
  }

  /**
   * Bounded by the conversation retention window, like the turns and the events.
   *
   * One knob for the three, because they are one transcript seen from three angles — see the note in
   * `ChatEventStore.sweep`.
   */
  sweep(retentionDays: number, now: number = Date.now()): number {
    if (retentionDays <= 0) return 0;
    const cutoff = now - retentionDays * 24 * 60 * 60_000;
    const result = this.db.prepare("DELETE FROM chat_messages WHERE at < ?").run(cutoff);
    return Number(result.changes ?? 0);
  }

  /** Dropped with the conversation, so a deleted room leaves nothing behind. */
  deleteForChat(gatewayId: string, chatId: string): number {
    const result = this.db
      .prepare("DELETE FROM chat_messages WHERE gateway_id = ? AND chat_id = ?")
      .run(gatewayId, chatId);
    return Number(result.changes ?? 0);
  }
}

/** `?, ?, …` for an `IN` list — bound, never spliced. */
const marks = (values: readonly unknown[]) => values.map(() => "?").join(", ");

/** The platform a connection is on: `telegram` of `telegram:nouva`. */
function platformOf(gatewayId: string): string {
  return gatewayId.split(":")[0] ?? gatewayId;
}

/**
 * A chat as one place on its platform, whichever of our bots is in it: a group two of them sit in is one room to a
 * person, and one key here.
 */
export function chatPlace(gatewayId: string, chatId: string): string {
  return `${platformOf(gatewayId)}\u0000${chatId}`;
}

function toMessage(row: Row): RoomMessage {
  return {
    id: row.id,
    gatewayId: row.gateway_id,
    chatId: row.chat_id,
    senderId: row.sender_id,
    ...(row.sender_name ? { senderName: row.sender_name } : {}),
    text: row.text,
    ...(row.attachments ? { attachments: parseAttachments(row.attachments) } : {}),
    at: row.at,
    ...(row.forwarded ? { forwarded: true as const } : {}),
    ...parseQuoted(row.quoted),
  };
}

/** A malformed blob costs one bubble its paperclip, not the whole transcript. */
function parseAttachments(raw: string): RoomMessageAttachment[] | undefined {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RoomMessageAttachment[]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What people said in a room, as the daemon depends on it.
 *
 * Business logic takes this, never `RoomMessageStore` — see `Port` in `@nouride/shared` for why it is derived
 * from the class rather than hand-written, and what that does and does not buy.
 */
export type RoomMessagesPort = Port<RoomMessageStore>;
