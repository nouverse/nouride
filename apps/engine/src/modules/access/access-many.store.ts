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
       not_for = NULL,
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

/** An answer that turns somebody away, as the history keeps it. */
const NOES = ["access_denied", "access_revoked", "access_blocked"] as const;

/** More of them than any history holds: every one is read, once in an install's life. */
const EVERY_NO = 1_000_000;

/** Who was told no on each connection and when last, by the id a message of theirs carries, as far back as the history goes. */
function toldNo(audit: AuditPort | undefined, connections: readonly string[]): Map<string, Map<string, number>> {
  const told = new Map<string, Map<string, number>>(connections.map((connection) => [connection, new Map()]));
  for (const entry of audit?.ofActions(NOES, EVERY_NO, [...told.keys()]) ?? []) {
    const sender = entry.details?.sender;
    const there = told.get(entry.gatewayId ?? "");
    if (typeof sender !== "string" || !there) continue;
    const id = senderIdWritten(entry.gatewayId!, sender) ?? sender;
    // Newest first, so the first one met is the last that was said.
    if (!there.has(id)) there.set(id, entry.timestamp);
  }
  return told;
}

/** Of two rows for one person, whether `one` stands: a block before anything, and of two answers the later. A question has none. */
function stands(one: Row, other: Row): boolean {
  if ((one.status === "blocked") !== (other.status === "blocked")) return one.status === "blocked";
  return (one.resolved_at ?? 0) >= (other.resolved_at ?? 0);
}

/**
 * Every row kept under an id as somebody typed it (`628…`, `+62 …`) moved to the id a message of theirs carries.
 * Answers given one sender at a time were kept as typed: somebody let in by their phone number was ignored, and somebody
 * blocked by it was not kept out. Where the other id has a row too, both are the same person's: one is left, with
 * the answer that stands (`stands`) and the name either has. An id nobody can read stays as it is, to be revoked.
 *
 * A yes that let nobody in until now is not let past a no said since. Under the same id, it goes. Under any other on
 * that connection nobody can say yet whose it is (WhatsApp's hidden ids have no number in them), so the yes remembers
 * them (`not_for`), and the first message that shows both ids tells. Each one that lets somebody in or keeps somebody
 * out from now on is a line in the history, by name: whoever runs the install may have forgotten them.
 */
export function readAsSent(on: { db: SqliteDb; audit?: AuditPort | undefined }): number {
  const rows = on.db.prepare<Row>("SELECT * FROM sender_access").all();
  const under = new Map(rows.map((row) => [`${row.gateway_id} ${row.sender_id}`, row] as const));
  const moves = rows.flatMap((row) => {
    const sent = senderIdWritten(row.gateway_id, row.sender_id);
    return sent === null || sent === row.sender_id ? [] : [{ row, sent }];
  });
  if (moves.length === 0) return 0;
  const told = toldNo(on.audit, moves.map(({ row }) => row.gateway_id));
  const drop = on.db.prepare("DELETE FROM sender_access WHERE gateway_id = ? AND sender_id = ?");
  const keep = on.db.prepare("UPDATE sender_access SET sender_id = ?, sender_name = ?, not_for = ? WHERE gateway_id = ? AND sender_id = ?");
  const changed: Row[] = [];
  on.db.transaction(() => {
    for (const { row, sent } of moves) {
      const yesSince = (id: string) => under.get(`${row.gateway_id} ${id}`)?.status === "approved";
      const since = row.status === "approved" ? [...told.get(row.gateway_id)!].filter(([id, at]) => at > (row.resolved_at ?? row.requested_at) && !yesSince(id)).map(([id]) => id) : [];
      if (since.includes(sent)) {
        drop.run(row.gateway_id, row.sender_id);
        continue;
      }
      const there = under.get(`${row.gateway_id} ${sent}`);
      const [left, goes] = there && stands(there, row) ? [there, row] : [row, there];
      if (goes) drop.run(goes.gateway_id, goes.sender_id);
      const now = { ...left, sender_id: sent, sender_name: left.sender_name ?? goes?.sender_name ?? null, not_for: left === row && since.length > 0 ? JSON.stringify(since) : left.not_for };
      keep.run(sent, now.sender_name, now.not_for, left.gateway_id, left.sender_id);
      under.set(`${row.gateway_id} ${sent}`, now);
      if (left === row && there?.status !== row.status) changed.push(now);
    }
  });
  for (const row of changed) {
    if (row.status !== "approved" && row.status !== "blocked") continue;
    on.audit?.record({ action: "access_matched", actor: "system", gatewayId: row.gateway_id, details: { sender: row.sender_id, sender_name: row.sender_name, now: row.status } });
  }
  log.info("senders kept as they were typed are now matched by the id their messages carry", { count: moves.length });
  return moves.length;
}
