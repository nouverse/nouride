/**
 * Somebody who writes to a connection that answers only who is let in, and is not (`mode = "allowlist"`).
 *
 * They were dropped without a trace: whoever runs the install could not see that a relative had written, nor that
 * WhatsApp had brought them under a hidden id with no number beside it, which no list of numbers holds. They are kept
 * for the Access page now, and hear as little as before.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import type { MessageEnvelope } from "@nouride/shared";
import { AuditLog } from "@/commons/audit.store.ts";
import { openAndMigrate } from "@/db/index.ts";
import { AccessStore } from "@/modules/access/access.store.ts";
import { Admission } from "@/modules/pipeline/admission.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import { envelope, tempDir } from "../helpers.ts";

const HIDDEN = "100000000000001@lid";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let dir: string;
let db: SqliteDb;
let access: AccessStore;
let audit: AuditLog;
let now: number;
let sent: string[];

beforeEach(async () => {
  dir = tempDir("access-unlisted");
  db = await openAndMigrate(join(dir, "test.db"));
  now = 1_700_000_000_000;
  sent = [];
  audit = new AuditLog(db);
  access = new AccessStore({ db, audit, codeTtlMs: 15 * MINUTE, notifyCooldownMs: 1, denyCooldownMs: DAY, now: () => now });
});

afterEach(() => {
  db.close();
  removePath(dir);
});

function door(mode: "allowlist" | "pair" = "allowlist", allowlist: string[] = []): Admission {
  const tell = { toChat: async (_to: unknown, text: string) => void sent.push(text), alertAsk: async (_key: string, text: (buttons: boolean) => string) => void sent.push(text(false)) };
  const config = { people: [], gateways: [{ id: "whatsapp:main" }], security: { access: { mode, allowlist } } };
  return new Admission({ config, access, notifier: tell, registry: { byGateway: () => undefined, get: () => undefined, enabled: () => [], all: () => [] } } as unknown as PipelineDeps);
}

const from = (senderId: string, over: Partial<MessageEnvelope> = {}): MessageEnvelope => envelope({ gateway: "whatsapp", gatewayId: "whatsapp:main", chatId: senderId, senderId, senderName: "Bude", ...over });
const waiting = () => access.list("pending").map((row) => [row.senderId, row.senderName, row.told]);

test("is kept for the Access page and told nothing, also under a hidden id with no number, and let in by the answer given there", () => {
  const admission = door();
  expect(admission.admit(from(HIDDEN))).toBe(false);
  expect(waiting()).toEqual([[HIDDEN, "Bude", false]]);
  expect(sent).toEqual([]);
  expect(audit.recent()).toEqual([]);

  const row = access.get("whatsapp:main", HIDDEN)!;
  expect(row).toMatchObject({ chatId: HIDDEN, requestedAt: now, expiresAt: now + 7 * DAY });
  expect(access.approveByCode(row.code!, "gading")?.senderId).toBe(HIDDEN);
  expect(admission.admit(from(HIDDEN))).toBe(true);
});

test("only by the connection the message was for, and never by asking who is let in by name", () => {
  const admission = door();
  const room = { chatId: "group@g.us", chatType: "group" as const };
  expect(admission.admit(from(HIDDEN, room))).toBe(false);
  expect(admission.admitsByName(from(HIDDEN))).toBe(false);
  expect(waiting()).toEqual([]);
  expect(admission.admit(from(HIDDEN, { ...room, mentionsSelf: true }))).toBe(false);
  expect(waiting()).toEqual([[HIDDEN, "Bude", false]]);
});

test("one line for one person, moved to what they last wrote at most once a minute, and gone a week after it without a word in the history", () => {
  const admission = door();
  admission.admit(from(HIDDEN));
  const first = access.get("whatsapp:main", HIDDEN)!;
  now += MINUTE - 1;
  admission.admit(from(HIDDEN, { senderName: "Bude Rina" }));
  expect(access.get("whatsapp:main", HIDDEN)).toEqual(first);
  now += 1;
  admission.admit(from(HIDDEN, { senderName: "Bude Rina" }));
  expect(access.get("whatsapp:main", HIDDEN)).toEqual({ ...first, senderName: "Bude Rina", requestedAt: now, expiresAt: now + 7 * DAY });

  now += 7 * DAY + 1;
  expect(access.tidy()).toBe(1);
  expect(waiting()).toEqual([]);
  expect(audit.recent()).toEqual([]);
});

test("the newest fifty on one connection: strangers who find a bot do not fill the list, nor push out those of another", () => {
  const admission = door();
  for (let i = 1; i <= 53; i++) {
    now += 1;
    for (const gatewayId of ["whatsapp:main", "whatsapp:office"]) admission.admit(from(`${i}@lid`, { gatewayId }));
  }
  for (const gatewayId of ["whatsapp:main", "whatsapp:office"]) {
    const kept = access.list("pending").filter((row) => row.gatewayId === gatewayId).map((row) => row.senderId);
    expect([kept.length, kept.includes("3@lid"), kept.includes("4@lid")]).toEqual([50, false, true]);
  }
});

test("nobody blocked or just denied, and nobody who holds a code from before the door was locked", () => {
  access.block("whatsapp:main", "1@lid", "gading");
  door("pair").admit(from("2@lid"));
  access.resolve("whatsapp:main", "2@lid", "denied", "gading");
  door("pair").admit(from("3@lid"));
  const given = access.get("whatsapp:main", "3@lid")!;
  expect(given).toMatchObject({ told: true, expiresAt: now + 15 * MINUTE });
  now += 2 * MINUTE;
  const locked = door();
  for (const id of ["1@lid", "2@lid", "3@lid"]) expect(locked.admit(from(id))).toBe(false);
  expect(["1@lid", "2@lid"].map((id) => access.get("whatsapp:main", id)?.status)).toEqual(["blocked", "denied"]);
  expect(access.get("whatsapp:main", "3@lid")).toEqual(given);
});

test("with the door open to asking again, their next message gets a code of its own, good for as long as any", () => {
  door().admit(from(HIDDEN));
  const before = access.get("whatsapp:main", HIDDEN)!;
  expect(door("pair").admit(from(HIDDEN))).toBe(false);
  const after = access.get("whatsapp:main", HIDDEN)!;
  expect(after).toMatchObject({ told: true, expiresAt: now + 15 * MINUTE });
  expect(after.code).not.toBe(before.code);
  expect(sent.some((text) => text.includes(after.code!))).toBe(true);
});

test("let in since by the file's list, they wait for nobody any more", () => {
  door().admit(from(HIDDEN));
  expect(door("allowlist", [HIDDEN]).admit(from(HIDDEN))).toBe(true);
  expect(access.get("whatsapp:main", HIDDEN)).toBeNull();
});
