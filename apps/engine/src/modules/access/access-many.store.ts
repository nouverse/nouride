/**
 * The access store's operations over many senders at once: a whole list let in ahead, the listing a page or a
 * terminal reads, bounded, and the rows kept as somebody typed them read again. Apart from `access.store.ts`, which
 * is about one sender and one answer, and reached through it.
 */

import { senderIdWritten } from "@nouride/gateways";
import { createLogger } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { AccessStatus, Row } from "./access.store.ts";

const log = createLogger("access");

/** How many approved senders one listing holds, the newest first (`listedRows`). */
export const APPROVED_LISTED = 500;

/**
 * Many let in ahead at once, from a list (`nouride access allow --from`): each as `allow` lets one in, in one
 * write. Not past a block, and one approved already is left as it is, its name filled in where it had none.
 * `dryRun` counts and writes nothing. One line in the history for the whole list: ten thousand lines of it would
 * bury every answer a person gave.
 */
export function allowMany(
  on: { db: SqliteDb; audit: AuditPort | undefined; now: number },
  gatewayId: string,
  senders: readonly { senderId: string; name?: string }[],
  by: string,
  dryRun: boolean,
): { added: number; already: number; blocked: number } {
  const standing = new Map(
    on.db.prepare<{ sender_id: string; status: string }>("SELECT sender_id, status FROM sender_access WHERE gateway_id = ?").all(gatewayId).map((row) => [row.sender_id, row.status] as const),
  );
  const counts = { added: 0, already: 0, blocked: 0 };
  const add = senders.filter((sender) => {
    const now = standing.get(sender.senderId);
    if (now === "blocked") counts.blocked += 1;
    else if (now === "approved") counts.already += 1;
    else counts.added += 1;
    return now !== "blocked";
  });
  if (dryRun) return counts;
  const at = on.now;
  const put = on.db.prepare(
    `INSERT INTO sender_access (gateway_id, sender_id, sender_name, status, requested_at, resolved_at, resolved_by)
     VALUES (?, ?, ?, 'approved', ?, ?, ?)
     ON CONFLICT(gateway_id, sender_id) DO UPDATE SET
       status = 'approved',
       code = NULL,
       expires_at = NULL,
       sender_name = COALESCE(sender_access.sender_name, excluded.sender_name),
       resolved_at = CASE WHEN sender_access.status = 'approved' THEN sender_access.resolved_at ELSE excluded.resolved_at END,
       resolved_by = CASE WHEN sender_access.status = 'approved' THEN sender_access.resolved_by ELSE excluded.resolved_by END`,
  );
  on.db.transaction(() => {
    for (const sender of add) put.run(gatewayId, sender.senderId, sender.name?.trim() || null, at, at, by);
  });
  on.audit?.record({ action: "access_imported", actor: by, gatewayId, details: { ...counts } });
  log.info("a list of senders allowed", { gateway_id: gatewayId, by, ...counts });
  return counts;
}

/**
 * The senders as a page or a terminal lists them: everyone asking, denied or blocked, and of the approved the
 * newest `APPROVED_LISTED`, with how many there are in all. A list let in from a file may be ten thousand, and the
 * dashboard asks again every fifteen seconds. `find` narrows the approved to those whose id or name holds it, which
 * is how one beyond the newest is reached. `on` narrows every row to these connections: a page that shows one agent's
 * (an agent open to everyone) searches its own, so the newest it is sent are not the whole install's, crowding its out.
 * The counts are every connection's either way.
 */
export function listedRows(db: SqliteDb, status?: AccessStatus, find?: string, on?: readonly string[]): { rows: Row[]; approvedTotal: number; approvedOn: Record<string, number> } {
  // How many on each connection too: a page that leaves some connections out (an agent open to everyone, an agent
  // picked) counts the rest from these, not from the newest it was sent.
  const approvedOn = Object.fromEntries(
    db.prepare<{ gateway_id: string; n: number }>("SELECT gateway_id, COUNT(*) AS n FROM sender_access WHERE status = 'approved' GROUP BY gateway_id").all().map((row) => [row.gateway_id, row.n]),
  );
  const approvedTotal = Object.values(approvedOn).reduce((sum, n) => sum + n, 0);
  const needle = find?.trim() ? `%${find.trim().replace(/[\\%_]/g, (mark) => `\\${mark}`)}%` : null;
  // These connections only, where asked; none named is no row.
  const within = on ? (on.length > 0 ? ` AND gateway_id IN (${on.map(() => "?").join(", ")})` : " AND 0") : "";
  const onIds = on ?? [];
  const approved =
    status && status !== "approved"
      ? []
      : needle
        ? db
            .prepare<Row>(`SELECT * FROM sender_access WHERE status = 'approved' AND (sender_id LIKE ? ESCAPE '\\' OR sender_name LIKE ? ESCAPE '\\')${within} ORDER BY resolved_at DESC, sender_id LIMIT ?`)
            .all(needle, needle, ...onIds, APPROVED_LISTED)
        : db.prepare<Row>(`SELECT * FROM sender_access WHERE status = 'approved'${within} ORDER BY resolved_at DESC, sender_id LIMIT ?`).all(...onIds, APPROVED_LISTED);
  const rest =
    status === "approved"
      ? []
      : status
        ? db.prepare<Row>(`SELECT * FROM sender_access WHERE status = ?${within} ORDER BY requested_at DESC`).all(status, ...onIds)
        : db.prepare<Row>(`SELECT * FROM sender_access WHERE status != 'approved'${within} ORDER BY requested_at DESC`).all(...onIds);
  return { rows: [...rest, ...approved], approvedTotal, approvedOn };
}

/** Which of two rows for one person stands: a block before anything, and an answer before a question. */
const STANDS: Record<AccessStatus, number> = { blocked: 3, approved: 2, denied: 1, pending: 0 };

/**
 * Every row kept under an id as somebody typed it (`628…`, `+62 …`) moved to the id a message of theirs carries.
 * Answers given one sender at a time were kept as typed: somebody let in by their phone number was ignored, and somebody
 * blocked by it was not kept out. Where the other id has a row too, both are the same person's: one is left, with
 * the answer that stands (`STANDS`) and the name either has. An id nobody can read stays as it is, to be revoked.
 */
export function readAsSent(on: { db: SqliteDb }): number {
  const rows = on.db.prepare<Row>("SELECT * FROM sender_access").all();
  const under = new Map(rows.map((row) => [`${row.gateway_id} ${row.sender_id}`, row] as const));
  const moves = rows.flatMap((row) => {
    const sent = senderIdWritten(row.gateway_id, row.sender_id);
    return sent === null || sent === row.sender_id ? [] : [{ row, sent }];
  });
  if (moves.length === 0) return 0;
  const drop = on.db.prepare("DELETE FROM sender_access WHERE gateway_id = ? AND sender_id = ?");
  const keep = on.db.prepare("UPDATE sender_access SET sender_id = ?, sender_name = ? WHERE gateway_id = ? AND sender_id = ?");
  on.db.transaction(() => {
    for (const { row, sent } of moves) {
      const there = under.get(`${row.gateway_id} ${sent}`);
      const [stands, goes] = there && STANDS[there.status as AccessStatus] >= STANDS[row.status as AccessStatus] ? [there, row] : [row, there];
      if (goes) drop.run(goes.gateway_id, goes.sender_id);
      const left = { ...stands, sender_id: sent, sender_name: stands.sender_name ?? goes?.sender_name ?? null };
      keep.run(left.sender_id, left.sender_name, stands.gateway_id, stands.sender_id);
      under.set(`${row.gateway_id} ${sent}`, left);
    }
  });
  log.info("senders kept as they were typed are now matched by the id their messages carry", { count: moves.length });
  return moves.length;
}
