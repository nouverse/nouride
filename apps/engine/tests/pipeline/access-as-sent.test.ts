/**
 * Rows of the access list kept under an id as somebody typed it: `628…` where a message carries `628…@s.whatsapp.net`.
 *
 * An answer about one sender was kept as it was typed, so the list held people who were said to be let in and were
 * ignored, and blocks that kept nobody out. An update reads each again, and a person ends with one row.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { AccessStore, type AccessStatus } from "@/modules/access/access.store.ts";
import { tempDir } from "../helpers.ts";

let dir: string;
let db: SqliteDb;
let access: AccessStore;

beforeEach(async () => {
  dir = tempDir("access-as-sent");
  db = await openAndMigrate(join(dir, "test.db"));
  access = new AccessStore({ db, codeTtlMs: 1, notifyCooldownMs: 1, denyCooldownMs: 1, now: () => 5_000 });
});

afterEach(() => {
  db.close();
  removePath(dir);
});

const NUMBER = "6281234567890";
const ADDRESS = `${NUMBER}@s.whatsapp.net`;

/** A row as an older version kept it: under whatever was typed. */
function kept(gatewayId: string, senderId: string, status: AccessStatus, name: string | null = null): void {
  db.prepare(
    "INSERT INTO sender_access (gateway_id, sender_id, sender_name, status, requested_at, resolved_at, resolved_by) VALUES (?, ?, ?, ?, 1000, 2000, 'owner')",
  ).run(gatewayId, senderId, name, status);
}

/** Whether a message from `senderId` is let in, on a connection where only who is known by name is. */
const lets = (gatewayId: string, senderId: string, also: string[] = []) =>
  access.check({ gatewayId, senderId, chatId: senderId, mode: "allowlist", staticAllowlist: [], alsoKnownAs: also }).action === "allow";

const rows = () => access.list().map((row) => [row.gatewayId, row.senderId, row.status, row.senderName]).sort();

describe("rows kept as they were typed", () => {
  test("somebody let in by a phone number, or by a username, is let in from the next start on, with nothing done by hand", () => {
    kept("whatsapp:main", NUMBER, "approved", "Mira");
    kept("whatsapp:shop", "+62 812-3456-7890", "approved");
    kept("telegram:main", "Sam_Lee", "approved");
    kept("discord:main", "sam.lee", "approved");
    expect(lets("whatsapp:main", ADDRESS)).toBe(false);

    expect(access.readAsSent()).toBe(4);
    expect(lets("whatsapp:main", ADDRESS)).toBe(true);
    // Delivered under a hidden id, with the number beside it.
    expect(lets("whatsapp:shop", "100000000000001@lid", [ADDRESS])).toBe(true);
    expect(lets("telegram:main", "5550001111", ["@sam_lee"])).toBe(true);
    expect(lets("discord:main", "1111111111111111111", ["@sam.lee"])).toBe(true);
    // Who let them in and when is what it was.
    expect(access.get("whatsapp:main", ADDRESS)).toMatchObject({ senderName: "Mira", requestedAt: 1000, resolvedAt: 2000, resolvedBy: "owner" });
    expect(access.readAsSent()).toBe(0);
  });

  test("a block by a phone number holds, which it did not while it was kept as typed", () => {
    kept("whatsapp:main", NUMBER, "blocked");
    access.readAsSent();
    expect(access.check({ gatewayId: "whatsapp:main", senderId: ADDRESS, chatId: ADDRESS, mode: "open", staticAllowlist: [] })).toMatchObject({ action: "ignore", reason: "sender is blocked" });
  });

  test("two rows for one person become one: a block wins whichever way it was written, then being let in, and a name is kept", () => {
    type Kept = [status: AccessStatus, name: string | null];
    const pairs: [typed: Kept, sent: Kept, left: Kept][] = [
      [["blocked", null], ["approved", "Mira"], ["blocked", "Mira"]],
      [["approved", "Typed"], ["blocked", null], ["blocked", "Typed"]],
      [["approved", "Typed"], ["pending", "Mira"], ["approved", "Typed"]],
      [["approved", null], ["denied", null], ["approved", null]],
      [["denied", "Typed"], ["approved", "Mira"], ["approved", "Mira"]],
    ];
    for (const [at, [typed, sent]] of pairs.entries()) {
      kept(`whatsapp:c${at}`, NUMBER, ...typed);
      kept(`whatsapp:c${at}`, ADDRESS, ...sent);
    }
    access.readAsSent();
    expect(rows()).toEqual(pairs.map(([, , left], at) => [`whatsapp:c${at}`, ADDRESS, ...left]));
  });

  test("three ways of writing one number are one row", () => {
    for (const typed of [NUMBER, `+${NUMBER}`, "+62 812 3456 7890"]) kept("whatsapp:main", typed, "approved");
    expect(access.readAsSent()).toBe(3);
    expect(rows()).toEqual([["whatsapp:main", ADDRESS, "approved", null]]);
  });

  test("an id nobody can read, an address, a hidden id and a platform that writes ids its own way stay as they are", () => {
    const left = [["plain:main", "u-1"], ["telegram:main", "5550001111"], ["whatsapp:main", "0812-3456-7890"], ["whatsapp:main", "100000000000001@lid"], ["whatsapp:main", ADDRESS]] as const;
    for (const [gatewayId, senderId] of left) kept(gatewayId, senderId, "approved");
    expect(access.readAsSent()).toBe(0);
    expect(rows().map(([gatewayId, senderId]) => [gatewayId, senderId]) as unknown).toEqual(left.map((row) => [...row]).sort());
    expect(access.revoke("whatsapp:main", "0812-3456-7890", "owner")).toBe(true);
  });
});
