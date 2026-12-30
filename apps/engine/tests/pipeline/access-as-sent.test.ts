/**
 * Rows of the access list kept under an id as somebody typed it: `628…` where a message carries `628…@s.whatsapp.net`.
 *
 * An answer about one sender was kept as it was typed, so the list held people who were said to be let in and were
 * ignored, and blocks that kept nobody out. An update reads each again, and a person ends with one row.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { AuditLog } from "@/commons/audit.store.ts";
import { openAndMigrate } from "@/db/index.ts";
import { ACCESS_ACTIONS, AccessStore, type AccessStatus } from "@/modules/access/access.store.ts";
import { tempDir } from "../helpers.ts";

let dir: string;
let db: SqliteDb;
let audit: AuditLog;
let access: AccessStore;

beforeEach(async () => {
  dir = tempDir("access-as-sent");
  db = await openAndMigrate(join(dir, "test.db"));
  audit = new AuditLog(db, () => 5_000);
  access = new AccessStore({ db, audit, codeTtlMs: 1, notifyCooldownMs: 1, denyCooldownMs: 1, now: () => 5_000 });
});

afterEach(() => {
  db.close();
  removePath(dir);
});

const NUMBER = "6281234567890";
const ADDRESS = `${NUMBER}@s.whatsapp.net`;

/** A row as an older version kept it: under whatever was typed. */
function kept(gatewayId: string, senderId: string, status: AccessStatus, name: string | null = null, at = 2000): void {
  db.prepare(
    "INSERT INTO sender_access (gateway_id, sender_id, sender_name, status, requested_at, resolved_at, resolved_by) VALUES (?, ?, ?, ?, 1000, ?, 'owner')",
  ).run(gatewayId, senderId, name, status, status === "pending" ? null : at);
}

/** A line of the history as an older version left it. */
const history = (action: "access_revoked" | "access_denied" | "access_blocked", sender: string, at: number, gatewayId = "whatsapp:main") => {
  const then = new AuditLog(db, () => at);
  then.record({ action, actor: "owner", gatewayId, details: { sender, sender_name: "Mira" } });
  then.flush();
};
const HIDDEN = "100000000000001@lid";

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

  test("two rows for one person become one: a block wins whichever way it was written, an answer over a question, and a name is kept", () => {
    type Kept = [status: AccessStatus, name: string | null];
    const pairs: [typed: Kept, sent: Kept, left: Kept][] = [
      [["blocked", null], ["approved", "Mira"], ["blocked", "Mira"]],
      [["approved", "Typed"], ["blocked", null], ["blocked", "Typed"]],
      [["approved", "Typed"], ["pending", "Mira"], ["approved", "Typed"]],
    ];
    for (const [at, [typed, sent]] of pairs.entries()) {
      kept(`whatsapp:c${at}`, NUMBER, ...typed);
      kept(`whatsapp:c${at}`, ADDRESS, ...sent);
    }
    access.readAsSent();
    expect(rows()).toEqual(pairs.map(([, , left], at) => [`whatsapp:c${at}`, ADDRESS, ...left]));
  });

  test("of a yes and a no the later stands, whichever of the two was typed", () => {
    const pairs: [typed: [AccessStatus, number], sent: [AccessStatus, number], left: AccessStatus][] = [
      [["approved", 2000], ["denied", 3000], "denied"],
      [["approved", 3000], ["denied", 2000], "approved"],
      [["denied", 2000], ["approved", 3000], "approved"],
      [["denied", 3000], ["approved", 2000], "denied"],
    ];
    for (const [at, [typed, sent]] of pairs.entries()) {
      kept(`whatsapp:c${at}`, NUMBER, typed[0], null, typed[1]);
      kept(`whatsapp:c${at}`, ADDRESS, sent[0], null, sent[1]);
    }
    access.readAsSent();
    expect(rows()).toEqual(pairs.map(([, , left], at) => [`whatsapp:c${at}`, ADDRESS, left, null]));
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

describe("a yes that let nobody in until now, and a no said since", () => {
  const said = () => audit.ofActions(ACCESS_ACTIONS).map((line) => [line.action, line.actor, line.details?.sender, line.details?.now ?? line.details?.overruled]);

  test("under the same number, however it is written: the no stands, and nobody is let in", () => {
    for (const [at, [action, sender]] of ([["access_revoked", ADDRESS], ["access_denied", ADDRESS], ["access_blocked", ADDRESS], ["access_revoked", "+62 812-3456-7890"]] as const).entries()) {
      kept(`whatsapp:c${at}`, NUMBER, "approved");
      history(action, sender, 3000, `whatsapp:c${at}`);
    }
    kept("whatsapp:again", NUMBER, "approved", null, 4000);
    history("access_revoked", ADDRESS, 3000, "whatsapp:again");
    // Another connection's no is another connection's.
    kept("whatsapp:other", NUMBER, "approved");
    access.readAsSent();
    expect(rows().map(([gatewayId]) => gatewayId)).toEqual(["whatsapp:again", "whatsapp:other"]);
  });

  test("under a hidden id nobody can match yet: the first message that shows both is not let in, whichever it comes from, and the yes goes", () => {
    for (const [gatewayId, from, also] of [["whatsapp:main", HIDDEN, ADDRESS], ["whatsapp:shop", ADDRESS, HIDDEN]] as const) {
      kept(gatewayId, NUMBER, "approved", "Mira");
      kept(gatewayId, "6289999999999", "approved", "Rio");
      history("access_revoked", HIDDEN, 3000, gatewayId);
      access.readAsSent();
      expect(access.get(gatewayId, ADDRESS)?.status).toBe("approved");
      expect(lets(gatewayId, from, [also])).toBe(false);
      expect(access.get(gatewayId, ADDRESS)).toBeNull();
      // The page says why, since nobody pressed anything.
      expect(said()[0]).toEqual(["access_revoked", "nouride", ADDRESS, true]);
      // Somebody else on the same connection, let in the same way, is let in.
      expect(lets(gatewayId, "100000000000002@lid", ["6289999999999@s.whatsapp.net"])).toBe(true);
    }
  });

  test("a yes said after that no lets them in: to the hidden id before the update, or to the number after it", () => {
    kept("whatsapp:main", NUMBER, "approved");
    kept("whatsapp:main", HIDDEN, "approved", "Mira", 4000);
    history("access_revoked", HIDDEN, 3000);
    kept("whatsapp:shop", NUMBER, "approved");
    kept("whatsapp:list", NUMBER, "approved");
    for (const gatewayId of ["whatsapp:shop", "whatsapp:list"]) history("access_denied", HIDDEN, 3000, gatewayId);
    access.readAsSent();
    expect(lets("whatsapp:main", ADDRESS, [HIDDEN])).toBe(true);
    expect(access.get("whatsapp:main", ADDRESS)?.status).toBe("approved");
    access.allow("whatsapp:shop", ADDRESS, "owner");
    expect(lets("whatsapp:shop", HIDDEN, [ADDRESS])).toBe(true);
    access.allowMany("whatsapp:list", [{ senderId: ADDRESS }], "owner");
    expect(lets("whatsapp:list", HIDDEN, [ADDRESS])).toBe(true);
  });

  test("one number typed in two ways is held to it by both", () => {
    kept("whatsapp:main", NUMBER, "approved");
    kept("whatsapp:main", `+${NUMBER}`, "approved", null, 1500);
    history("access_revoked", HIDDEN, 3000);
    access.readAsSent();
    expect(lets("whatsapp:main", HIDDEN, [ADDRESS])).toBe(false);
  });

  test("the history names each one the start lets in or keeps out, and nobody for whom nothing changed", () => {
    kept("whatsapp:main", NUMBER, "approved", "Mira");
    kept("whatsapp:main", "6289999999999", "blocked", "Rio");
    kept("whatsapp:main", "6287777777777", "approved");
    kept("whatsapp:main", "6287777777777@s.whatsapp.net", "approved");
    access.readAsSent();
    expect(said().sort()).toEqual([
      ["access_matched", "system", ADDRESS, "approved"],
      ["access_matched", "system", "6289999999999@s.whatsapp.net", "blocked"],
    ].sort());
    expect(audit.ofActions(["access_matched"]).map((line) => line.details?.sender_name).sort()).toEqual(["Mira", "Rio"]);
  });
});
