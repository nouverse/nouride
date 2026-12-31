/**
 * The access store's operations over many senders at once: a whole list let in ahead, the listing a page or a
 * terminal reads, bounded, and the rows kept as somebody typed them read again. Apart from `access.store.ts`, which
 * is about one sender and one answer, and reached through it.
 */

import { senderIdWritten } from "@nouride/gateways";
import { createLogger } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";
import type { AuditPort } from "@/commons/audit.store.ts";
import { forgetNoes, nameGiven, namesBefore, stands, toldNo } from "./access-name.store.ts";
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
  // By the name an account wrote under too, whose answer is the account's by now: the same list sent again adds nobody
  // twice. Nor does it let in whoever has a name on it by now, though they asked: a list says who was meant when it was
  // written, and the one who had the name then was answered. Where the account that has it now was answered as well, theirs
  // is read last and holds.
  const rows = on.db
    .prepare<Pick<Row, "sender_id" | "known_as" | "known_before" | "status">>("SELECT sender_id, known_as, known_before, status FROM sender_access WHERE gateway_id = ?")
    .all(gatewayId);
  const isAnswered = ({ status }: (typeof rows)[number]) => status === "approved" || status === "blocked";
  const answered = rows.filter(isAnswered);
  const byName = (of: typeof rows) => [...of.map((row) => [row.known_as, row] as const), ...of.map((row) => [row.sender_id, row] as const)];
  const before = answered.flatMap((row) => namesBefore(row).map((name) => [name, row] as const));
  const standing = new Map([...byName(rows.filter((row) => !isAnswered(row))), ...before, ...byName(answered)]);
  const counts = { added: 0, already: 0, blocked: 0 };
  const add = senders.flatMap(({ senderId, name }) => {
    const row = standing.get(senderId);
    if (row?.status === "blocked") counts.blocked += 1;
    else if (row?.status === "approved") counts.already += 1;
    else counts.added += 1;
    return row?.status === "blocked" ? [] : [{ senderId: row?.sender_id ?? senderId, name }];
  });
  if (dryRun) return counts;
  const at = on.now;
  const put = on.db.prepare(
    `INSERT INTO sender_access (gateway_id, sender_id, known_as, sender_name, status, requested_at, resolved_at, resolved_by)
     VALUES (?, ?, ?, ?, 'approved', ?, ?, ?)
     ON CONFLICT(gateway_id, sender_id) DO UPDATE SET
       status = 'approved',
       code = NULL,
       expires_at = NULL,
       sender_name = COALESCE(sender_access.sender_name, excluded.sender_name),
       resolved_at = CASE WHEN sender_access.status = 'approved' THEN sender_access.resolved_at ELSE excluded.resolved_at END,
       resolved_by = CASE WHEN sender_access.status = 'approved' THEN sender_access.resolved_by ELSE excluded.resolved_by END`,
  );
  // A yes said again is newer than any no since the first: only those that have one, or a whole list would read as let in today.
  const again = on.db.prepare(
    `UPDATE sender_access SET resolved_at = ?1, resolved_by = ?2
     WHERE gateway_id = ?3 AND sender_id = ?4 AND known_as = sender_id AND EXISTS (SELECT 1 FROM access_told_no WHERE gateway_id = ?3 AND at > sender_access.resolved_at)`,
  );
  on.db.transaction(() => {
    for (const { senderId, name } of add) {
      put.run(gatewayId, senderId, nameGiven(gatewayId, senderId), name?.trim() || null, at, at, by);
      again.run(at, by, gatewayId, senderId);
    }
  });
  on.audit?.record({ action: "access_imported", actor: by, gatewayId, details: { ...counts } });
  log.info("a list of senders allowed", { gateway_id: gatewayId, by, ...counts });
  return counts;
}

/**
 * The senders as a page or a terminal lists them: everyone asking, denied or blocked, and of the approved the
 * newest `APPROVED_LISTED`, with how many there are in all. A list let in from a file may be ten thousand, and the
 * dashboard asks again every fifteen seconds. `find` narrows the approved to those whose id or name holds it, or the
 * username or number they were let in by, which is how one beyond the newest is reached. `on` narrows every row to these connections: a page that shows one agent's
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
  // A number as a person writes it begins with a `+` that no id has.
  const wanted = find?.trim().replace(/^\+(?=\d)/, "");
  const needle = wanted ? `%${wanted.replace(/[\\%_]/g, (mark) => `\\${mark}`)}%` : null;
  // These connections only, where asked; none named is no row.
  const within = on ? (on.length > 0 ? ` AND gateway_id IN (${on.map(() => "?").join(", ")})` : " AND 0") : "";
  const onIds = on ?? [];
  const approved =
    status && status !== "approved"
      ? []
      : needle
        ? db
            .prepare<Row>(`SELECT * FROM sender_access WHERE status = 'approved' AND (sender_id LIKE ?1 ESCAPE '\\' OR sender_name LIKE ?1 ESCAPE '\\' OR known_as LIKE ?1 ESCAPE '\\')${within} ORDER BY resolved_at DESC, sender_id LIMIT ?`)
            .all(needle, ...onIds, APPROVED_LISTED)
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
function toldNoes(audit: AuditPort | undefined, connections: readonly string[]): Map<string, Map<string, number>> {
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

/**
 * Every row an older version kept under a name: as somebody typed it (`628…`, `+62 …`), moved to the id a message of
 * theirs carries, and marked as waiting for its account (`known_as`).
 *
 * Answers given one sender at a time were kept as typed: somebody let in by their phone number was ignored, and somebody
 * blocked by it was not kept out. Where the other id has a row too, both are the same person's: one is left, with
 * the answer that stands (`stands`) and the name either has. An id nobody can read stays as it is, to be revoked.
 *
 * A yes is not let past a no said since. Under the same id, it goes. Under any other on that connection nobody can say
 * yet whose it is (WhatsApp's hidden ids have no number in them), so the no is remembered (`toldNo`), and the first
 * message that shows both ids tells. Each one that lets somebody in or keeps somebody out from now on, where no message
 * matched it before, is a line in the history, by name: whoever runs the install may have forgotten them.
 */
export function readAsSent(on: { db: SqliteDb; audit?: AuditPort | undefined }): number {
  forgetNoes(on.db);
  const rows = on.db.prepare<Row>("SELECT * FROM sender_access").all();
  const under = new Map(rows.map((row) => [`${row.gateway_id} ${row.sender_id}`, row] as const));
  const moves = rows.flatMap((row) => {
    const sent = senderIdWritten(row.gateway_id, row.sender_id);
    return sent === null || sent === row.sender_id ? [] : [{ row, sent }];
  });
  const waiting = rows.filter((row) => row.known_as === null && nameGiven(row.gateway_id, row.sender_id));
  if (moves.length + waiting.length === 0) return 0;
  const told = toldNoes(on.audit, [...moves.map(({ row }) => row), ...waiting].map((row) => row.gateway_id));
  const drop = on.db.prepare("DELETE FROM sender_access WHERE gateway_id = ? AND sender_id = ?");
  const keep = on.db.prepare("UPDATE sender_access SET sender_id = ?, sender_name = ? WHERE gateway_id = ? AND sender_id = ?");
  const wait = on.db.prepare("UPDATE sender_access SET known_as = sender_id WHERE gateway_id = ? AND sender_id = ?");
  const changed: Row[] = [];
  on.db.transaction(() => {
    for (const { row, sent } of moves) {
      const there = under.get(`${row.gateway_id} ${sent}`);
      const no = there?.status === "approved" ? undefined : told.get(row.gateway_id)!.get(sent);
      if (row.status === "approved" && no !== undefined && no > (row.resolved_at ?? row.requested_at)) {
        drop.run(row.gateway_id, row.sender_id);
        continue;
      }
      const [left, goes] = there && stands(there, row) ? [there, row] : [row, there];
      if (goes) drop.run(goes.gateway_id, goes.sender_id);
      const now = { ...left, sender_id: sent, sender_name: left.sender_name ?? goes?.sender_name ?? null };
      keep.run(sent, now.sender_name, left.gateway_id, left.sender_id);
      if (nameGiven(row.gateway_id, sent)) wait.run(row.gateway_id, sent);
      under.set(`${row.gateway_id} ${sent}`, now);
      if (left === row && there?.status !== row.status) changed.push(now);
    }
    for (const row of waiting) wait.run(row.gateway_id, row.sender_id);
    for (const [gatewayId, noes] of told) for (const [id, at] of noes) toldNo(on.db, gatewayId, id, at);
  });
  for (const row of changed) {
    if (row.status !== "approved" && row.status !== "blocked") continue;
    on.audit?.record({ action: "access_matched", actor: "system", gatewayId: row.gateway_id, details: { sender: row.sender_id, sender_name: row.sender_name, now: row.status } });
  }
  if (moves.length > 0) log.info("senders kept as they were typed are now matched by the id their messages carry", { count: moves.length });
  return moves.length;
}
