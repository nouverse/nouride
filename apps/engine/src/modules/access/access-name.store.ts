/**
 * An answer given to a name, and the account it turns out to be about.
 *
 * Somebody is let in, or kept out, by a username or a phone number before they have written: that is what people know of
 * each other. A platform hands both on. Whoever asks for a username that was let go gets it, and a number goes to its next
 * owner. Kept under the name alone, a yes let that next one in, and a block missed its person once they had taken another
 * name. So the first account that writes under a name is taken for the person meant, and the answer is that account's from
 * then on. `known_as` keeps the name, and the answer is still found by it until somebody else writes under it: what a
 * person says of the name after that is about whoever has it now.
 *
 * On WhatsApp a message can come under the number alone, with nothing in it to say whose account that is. It is read as
 * the account that last wrote from the number.
 */

import { senderNameKind } from "@nouride/gateways";
import type { SqliteDb } from "@nouride/runtime";
import type { Row } from "./access.store.ts";

interface On {
  db: SqliteDb;
  /** A line of the history: `overruled` for a yes that a later no takes back, `taken` for an answer an account took up. */
  record: (what: "overruled" | "taken", row: Row) => void;
  /** What the message's sender is called on the platform now. */
  called?: string | undefined;
}

/** The names an answer was given to or found by, beside the one it is found by now. None of them has a comma in it. */
export const namesBefore = (row: Pick<Row, "known_before">): string[] => row.known_before?.split(",") ?? [];

/** `known_before` of an answer found by `name` from now on, or by none: every other name of these rows. */
function besides(name: string | null, ...rows: (Row | null)[]): string | null {
  const all = new Set(rows.flatMap((row) => (row ? [row.known_as, ...namesBefore(row)] : [])));
  return [...all].filter((one) => one !== null && one !== name).join(",") || null;
}

/** What a row keeps as `known_as` when an answer is given to this id: the id, where it is a name. */
export const nameGiven = (gatewayId: string, senderId: string): string | null => (senderNameKind(gatewayId, senderId) ? senderId : null);

const exactly = (db: SqliteDb, gatewayId: string, senderId: string): Row | null =>
  db.prepare<Row>("SELECT * FROM sender_access WHERE gateway_id = ? AND sender_id = ?").get(gatewayId, senderId) ?? null;

/** The row an id or a name stands for: the one under it, else that of the account that wrote under the name, while no other has. */
export function rowOf(db: SqliteDb, gatewayId: string, said: string): Row | null {
  return exactly(db, gatewayId, said) ?? db.prepare<Row>("SELECT * FROM sender_access WHERE gateway_id = ? AND known_as = ? ORDER BY resolved_at DESC LIMIT 1").get(gatewayId, said) ?? null;
}

/** Of two rows for one person, whether `one` stands: a block before anything, and of two answers the later. A question has none. */
export function stands(one: Row, other: Row): boolean {
  if ((one.status === "blocked") !== (other.status === "blocked")) return one.status === "blocked";
  return (one.resolved_at ?? 0) >= (other.resolved_at ?? 0);
}

/** The ids of a message's sender: the account's own, where the message shows it, and the phone number it came from. */
export function idsIn(gatewayId: string, ids: readonly string[]): { account: string | undefined; number: string | undefined } {
  return { account: ids.find((id) => !senderNameKind(gatewayId, id)), number: ids.find((id) => senderNameKind(gatewayId, id) === "number") };
}

/**
 * The answer about whoever sent a message, by every id the message shows. One given to a name that comes here with an
 * account for the first time becomes that account's.
 */
export function answerFor(on: On, gatewayId: string, ids: readonly string[]): Row | null {
  const { account } = idsIn(gatewayId, ids);
  if (account === undefined) return rowOf(on.db, gatewayId, ids[0]!);
  let theirs = exactly(on.db, gatewayId, account);
  for (const name of ids) {
    if (name === account) continue;
    const given = exactly(on.db, gatewayId, name);
    if (given) theirs = on.db.transaction(() => takenUp(on, given, theirs, account));
    theirs = heldBy(on, gatewayId, name, account, theirs);
  }
  return theirs;
}

/** `given` stands under a name, `theirs` under the account that now writes under it: one is left, the account's. */
function takenUp(on: On, given: Row, theirs: Row | null, account: string): Row | null {
  const { gateway_id: gatewayId, sender_id: name } = given;
  const later = theirs !== null && stands(theirs, given);
  // A no given to the name was given to this account, and is one also once it is lifted: that lets them ask, not in.
  if (given.status === "blocked" || given.status === "denied") toldNo(on.db, gatewayId, account, given.resolved_at ?? given.requested_at);
  // A yes from before a no to that account lets nobody back in, whether the no is still listed or was taken off since.
  const overruled = given.status === "approved" && (later ? theirs.status !== "approved" : toldNoSince(on.db, gatewayId, account, given.resolved_at ?? given.requested_at));
  const left = later || overruled ? theirs : given;
  const goes = left === given ? theirs : given;
  if (goes) on.db.prepare("DELETE FROM sender_access WHERE gateway_id = ? AND sender_id = ?").run(gatewayId, goes.sender_id);
  if (overruled) on.record("overruled", given);
  if (!left) return null;
  const now: Row = { ...left, sender_id: account, sender_name: on.called ?? left.sender_name ?? goes?.sender_name ?? null, known_as: name, known_before: besides(name, left, goes) };
  on.db
    .prepare("UPDATE sender_access SET sender_id = ?, sender_name = ?, known_as = ?, known_before = ? WHERE gateway_id = ? AND sender_id = ?")
    .run(now.sender_id, now.sender_name, now.known_as, now.known_before, gatewayId, left.sender_id);
  // A username is anybody's who asks for it, so who took it up is a line of the history. A number is its owner's, and ten
  // thousand of them let in from a list would bury every answer that a person gave.
  if (!overruled && given.status !== "pending" && senderNameKind(gatewayId, name) === "username") on.record("taken", now);
  return now;
}

/**
 * A message that shows a name and whose it is: the name stands for no other account from here on. One that had it keeps it
 * beside its answer (`known_before`), as it does every name it is found by no more, so a list of names sent again counts
 * each as answered and lets nobody else in.
 *
 * A number is learned beside any answer. A username is only what an answer was given to: people change theirs, and the
 * one they were let in by is the one that is looked for.
 */
function heldBy(on: On, gatewayId: string, name: string, account: string, theirs: Row | null): Row | null {
  const found = on.db.prepare("UPDATE sender_access SET known_as = ?, known_before = ? WHERE gateway_id = ? AND sender_id = ?");
  for (const had of on.db.prepare<Row>("SELECT * FROM sender_access WHERE gateway_id = ? AND known_as = ? AND sender_id <> ?").all(gatewayId, name, account)) {
    found.run(null, besides(null, had), gatewayId, had.sender_id);
  }
  if (!theirs || theirs.known_as === name) return theirs;
  if (senderNameKind(gatewayId, name) !== "number" && !namesBefore(theirs).includes(name)) return theirs;
  const now: Row = { ...theirs, known_as: name, known_before: besides(name, theirs) };
  found.run(now.known_as, now.known_before, gatewayId, account);
  return now;
}

function toldNoSince(db: SqliteDb, gatewayId: string, account: string, since: number): boolean {
  return Boolean(db.prepare("SELECT 1 FROM access_told_no WHERE gateway_id = ? AND sender_id = ? AND at > ?").get(gatewayId, account, since));
}

/**
 * An account was told no. Kept where a yes from before it waits under a name on that connection, which may turn out to be
 * this person's: taking an approval back leaves no row to compare with, and the history goes after `audit_days`.
 */
export function toldNo(db: SqliteDb, gatewayId: string, senderId: string, at: number): void {
  if (senderNameKind(gatewayId, senderId)) return;
  db.prepare(
    `INSERT INTO access_told_no (gateway_id, sender_id, at)
     SELECT ?1, ?2, ?3 WHERE EXISTS (
       SELECT 1 FROM sender_access WHERE gateway_id = ?1 AND known_as = sender_id AND status = 'approved' AND resolved_at < ?3)
     ON CONFLICT(gateway_id, sender_id) DO UPDATE SET at = MAX(at, excluded.at)`,
  ).run(gatewayId, senderId, at);
}

/** Each no that no such yes is older than any more, let go. At boot. */
export function forgetNoes(db: SqliteDb): void {
  db.prepare(
    `DELETE FROM access_told_no WHERE NOT EXISTS (
       SELECT 1 FROM sender_access AS yes
       WHERE yes.gateway_id = access_told_no.gateway_id AND yes.known_as = yes.sender_id AND yes.status = 'approved' AND yes.resolved_at < access_told_no.at)`,
  ).run();
}
