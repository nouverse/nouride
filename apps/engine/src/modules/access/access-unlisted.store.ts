/**
 * Somebody who wrote to a connection that answers only who is let in, and is not: kept for the Access page, and told
 * nothing.
 *
 * They were dropped without a trace, so whoever runs the install could not see that a relative had written, nor that
 * the platform brought them under an id nobody had let in: WhatsApp names most people by a hidden id, and not every
 * message has their number beside it.
 *
 * Kept as a request with a code, so every way to answer one answers this too. Nobody is given the code, which is what
 * `last_notified_at` left empty says. For a week from what they last wrote, and the newest of them on each connection:
 * a bot that strangers find would fill the list by itself.
 */

import type { SqliteDb } from "@nouride/runtime";
import type { SenderRecord } from "./access.store.ts";

const KEPT_MS = 7 * 24 * 3_600_000;
const KEPT_ON_ONE_CONNECTION = 50;
/** How long after one message of theirs the next is written down again: a flood of them is one row, written once a minute. */
const AGAIN_MS = 60_000;

export function keepUnlisted(
  db: SqliteDb,
  from: { gatewayId: string; senderId: string; senderName?: string | undefined; chatId: string; knownAs?: string | undefined },
  existing: SenderRecord | null,
  now: number,
  newCode: () => string,
): void {
  const waiting = existing?.status === "pending" && existing.expiresAt !== null && existing.expiresAt > now ? existing : null;
  if (waiting && (waiting.told || now - waiting.requestedAt < AGAIN_MS)) return;
  db.prepare(
    `INSERT INTO sender_access (gateway_id, sender_id, sender_name, status, code, chat_id, requested_at, expires_at, known_as)
     VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?)
     ON CONFLICT(gateway_id, sender_id) DO UPDATE SET
       sender_name = excluded.sender_name,
       status = 'pending',
       code = excluded.code,
       chat_id = excluded.chat_id,
       requested_at = excluded.requested_at,
       expires_at = excluded.expires_at,
       last_notified_at = NULL,
       resolved_at = NULL,
       resolved_by = NULL`,
  ).run(from.gatewayId, from.senderId, from.senderName ?? null, waiting?.code ?? newCode(), from.chatId, now, now + KEPT_MS, from.knownAs ?? null);
  if (existing) return;
  db.prepare(
    `DELETE FROM sender_access
     WHERE gateway_id = ?1 AND status = 'pending' AND last_notified_at IS NULL AND sender_id NOT IN (
       SELECT sender_id FROM sender_access
       WHERE gateway_id = ?1 AND status = 'pending' AND last_notified_at IS NULL
       ORDER BY requested_at DESC, sender_id LIMIT ?2)`,
  ).run(from.gatewayId, KEPT_ON_ONE_CONNECTION);
}
