/**
 * The two lists of people kept in a file, `[security.access] allowlist` and an agent's `sender_allowlist`, at the door.
 *
 * An entry was held against a sender's id letter by letter: a phone number as a person writes it named nobody, and an
 * install that listed its people so ignored them without a word. An entry is read as one written on the Access page is
 * (`listedOn` in `@nouride/gateways`, where the reading itself is tested).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import type { LoadedAgent, MessageEnvelope } from "@nouride/shared";
import { openAndMigrate } from "@/db/index.ts";
import { AccessStore } from "@/modules/access/access.store.ts";
import { Admission } from "@/modules/pipeline/admission.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import { envelope, tempDir } from "../helpers.ts";

const ADDRESS = "6281234567890@s.whatsapp.net";
const HIDDEN = "100000000000001@lid";

let dir: string;
let db: SqliteDb;
let access: AccessStore;

beforeEach(async () => {
  dir = tempDir("access-list");
  db = await openAndMigrate(join(dir, "test.db"));
  access = new AccessStore({ db, codeTtlMs: 1, notifyCooldownMs: 1, denyCooldownMs: 1 });
});

afterEach(() => {
  db.close();
  removePath(dir);
});

function door(allowlist: string[]): Admission {
  const config = { people: [], gateways: [{ id: "whatsapp:main" }, { id: "telegram:main" }], security: { access: { mode: "allowlist", allowlist } } };
  return new Admission({ config, access, registry: { byGateway: () => undefined, all: () => [] } } as unknown as PipelineDeps);
}

const from = (gatewayId: string, senderId: string, senderAlso?: string[]): MessageEnvelope =>
  envelope({ gateway: gatewayId.split(":")[0] as MessageEnvelope["gateway"], gatewayId, chatId: senderId, senderId, ...(senderAlso ? { senderAlso } : {}) });

describe("config.toml's list", () => {
  test("a phone number is let in however it is written there, under the number itself and under the hidden id WhatsApp delivers it by", () => {
    for (const entry of ["6281234567890", "+62 812-3456-7890", "whatsapp:main:6281234567890", `whatsapp:main:${ADDRESS}`]) {
      const admission = door([entry]);
      for (const message of [from("whatsapp:main", ADDRESS), from("whatsapp:main", HIDDEN, [ADDRESS])]) {
        expect([entry, admission.admit(message), admission.admitsByName(message)]).toEqual([entry, true, true]);
      }
      expect(admission.admit(from("whatsapp:main", "6289999999999@s.whatsapp.net"))).toBe(false);
      expect(admission.admit(from("whatsapp:main", HIDDEN))).toBe(false);
    }
  });

  test("an entry for one connection counts on no other, and a block beats every way of writing it", () => {
    const admission = door(["telegram:main:5550001111", "+62 812-3456-7890"]);
    expect(admission.admit(from("telegram:main", "5550001111"))).toBe(true);
    expect(admission.admit(from("whatsapp:main", "5550001111@s.whatsapp.net"))).toBe(false);
    access.block("whatsapp:main", ADDRESS, "owner");
    expect(admission.admit(from("whatsapp:main", ADDRESS))).toBe(false);
  });
});

describe("an agent's own list", () => {
  const takes = (list: string[], message: MessageEnvelope) => door([]).senderAuthorized({ config: { senderAllowlist: list } } as unknown as LoadedAgent, message);

  test("is read the same way, and by any id the message carries", () => {
    for (const entry of ["+62 812-3456-7890", "whatsapp:main:6281234567890", "whatsapp:6281234567890"]) {
      expect([entry, takes([entry], from("whatsapp:main", ADDRESS)), takes([entry], from("whatsapp:main", HIDDEN, [ADDRESS])), takes([entry], from("whatsapp:main", HIDDEN))]).toEqual([entry, true, true, false]);
    }
    expect(takes(["telegram:main:@Sam_Lee"], from("telegram:main", "5550001111", ["@sam_lee"]))).toBe(true);
    expect(takes(["telegram:main:@Sam_Lee"], from("telegram:main", "5550001111", ["@somebody_else"]))).toBe(false);
    expect(takes([], from("telegram:main", "5550001111"))).toBe(true);
  });
});
