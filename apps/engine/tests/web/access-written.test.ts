/**
 * Somebody named by hand on a connection, one at a time (`POST /access/allow`, `/block`, `/revoke`, …): read as a list
 * of them is, so what is kept is what their message carries. `nouride access allow whatsapp:main:62812…` kept the
 * number as it was typed, said "allowed", and the person was ignored for two days: WhatsApp's messages carry
 * `62812…@s.whatsapp.net`, or a hidden id with that beside it.
 *
 * Against the real store and route, with a message at the door after each: "allowed" is what the door does, not what
 * the answer says.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath, type SqliteDb } from "@nouride/runtime";
import type { SenderAnswered } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { AccessStore } from "@/modules/access/access.store.ts";
import { registerAccessRoutes } from "@/modules/web/control/routes/access.ts";
import { tempDir } from "../helpers.ts";

const WA = "whatsapp:main";
const TG = "telegram:main";
const NUMBER = "6281234567890@s.whatsapp.net";
const LID = "100000000000001@lid";

let dir: string;
let db: SqliteDb;
let access: AccessStore;
let app: Hono<{ Variables: { principal: unknown } }>;
let role = "admin";

beforeEach(async () => {
  dir = tempDir("access-written");
  db = await openAndMigrate(join(dir, "test.db"));
  access = new AccessStore({ db, audit: new AuditLog(db), codeTtlMs: 900_000, notifyCooldownMs: 300_000, denyCooldownMs: 86_400_000 });
  role = "admin";
  app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "mira", role });
    await next();
  });
  const connections = [WA, TG, "discord:main"].map((id) => ({ id }));
  registerAccessRoutes(app as never, { access, ctx: { gateways: new Map([["web:mission", { id: "web:mission", internal: true }]]), config: { gateways: connections, security: { access: { mode: "pair", allowlist: [] } } } } } as never);
});

afterEach(() => {
  db.close();
  removePath(dir);
});

async function answer(action: string, gateway: string, sender: string, more: Record<string, string> = {}) {
  const res = await app.request(`/access/${action}?${new URLSearchParams({ gateway, sender, ...more })}`, { method: "POST" });
  return { status: res.status, body: (await res.json()) as Partial<SenderAnswered> & { error?: string; plain?: string } };
}
/** What a message meets where only those let in are answered: under `senderId`, with the platform's other ids beside it. */
const door = (gatewayId: string, senderId: string, alsoKnownAs: string[] = []) => access.check({ gatewayId, senderId, chatId: senderId, mode: "allowlist", staticAllowlist: [], alsoKnownAs }).action;

describe("a phone number on WhatsApp", () => {
  for (const written of ["6281234567890", "+62 812-3456-7890", " +62 (812) 3456.7890", NUMBER]) {
    test(`allow ${JSON.stringify(written)}: their message gets through, under the number and under a hidden id beside it`, async () => {
      const { status, body } = await answer("allow", WA, written, { name: "Bu Rina" });
      expect(status).toBe(200);
      // Who it was, as a person knows them, and what a message is matched by.
      expect(body).toMatchObject({ ok: true, who: "+6281234567890", sender: { senderId: NUMBER, senderName: "Bu Rina", status: "approved" } });
      expect(door(WA, NUMBER)).toBe("allow");
      expect(door(WA, LID, [NUMBER])).toBe("allow");
      expect(access.list()).toHaveLength(1);
    });
  }

  test("written twice in two ways, it is one person; block, unblock and revoke reach them by any of them", async () => {
    await answer("allow", WA, "6281234567890");
    await answer("allow", WA, "+62 812 3456 7890");
    expect(access.list()).toHaveLength(1);

    expect((await answer("block", WA, "+62 812 3456 7890")).body).toEqual({ ok: true, who: "+6281234567890" });
    expect(door(WA, LID, [NUMBER])).toBe("ignore");
    expect((await answer("allow", WA, "6281234567890")).body.error).toBe("+6281234567890 is blocked on whatsapp:main. Unblock them first");
    expect((await answer("unblock", WA, "62 812 3456 7890")).status).toBe(200);

    await answer("allow", WA, NUMBER);
    expect((await answer("revoke", WA, "6281234567890")).status).toBe(200);
    expect(access.list()).toEqual([]);
    expect((await answer("revoke", WA, "6281234567890")).body.error).toBe("+6281234567890 is not listed on whatsapp:main, so there is nothing to revoke");
  });

  test("the local way from 0, and what is no number, are refused with what to write, and nothing is kept", async () => {
    for (const action of ["allow", "block"]) {
      const local = await answer(action, WA, "0812-3456-7890");
      expect(local).toMatchObject({ status: 400, body: { error: '"0812-3456-7890" has no country code. Write the number with it, as in +62 812 3456 7890.' } });
      expect((await answer(action, WA, "Rina")).status).toBe(400);
    }
    expect(access.list()).toEqual([]);
  });

  test("one kept as it was typed that no reading reaches can be taken off by what it says, and is not let in again", async () => {
    access.allow(WA, "081234567890", "cli");
    expect((await answer("allow", WA, "081234567890")).status).toBe(400);
    expect((await answer("revoke", WA, "081234567890")).status).toBe(200);
    expect(access.list()).toEqual([]);
  });
});

describe("Telegram and Discord", () => {
  test("a username, however it is written, is the one their message carries", async () => {
    expect((await answer("allow", TG, "Sam_Lee")).body).toMatchObject({ who: "@sam_lee", sender: { senderId: "@sam_lee" } });
    expect(door(TG, "700700700", ["@sam_lee"])).toBe("allow");
    await answer("block", TG, "t.me/Sam_Lee");
    expect(door(TG, "700700700", ["@sam_lee"])).toBe("ignore");
    expect((await answer("allow", "discord:main", "Sam.Lee")).body.who).toBe("@sam.lee");
    expect(door("discord:main", "2222222222222222222", ["@sam.lee"])).toBe("allow");
  });

  test("a phone number is nobody's there: refused, not kept", async () => {
    expect((await answer("allow", TG, "+62 812 3456 7890")).body.error).toContain("Write its @username, or its id in digits.");
    expect(access.list()).toEqual([]);
  });

  test("somebody who wrote is answered by the id their message carried, whatever it looks like", async () => {
    access.check({ gatewayId: "discord:main", senderId: "5", chatId: "5", mode: "pair", staticAllowlist: [] });
    expect((await answer("allow", "discord:main", "5")).status).toBe(200);
    expect(door("discord:main", "5")).toBe("allow");
  });
});

describe("the connection", () => {
  test("one that is not there lets nobody in and keeps nobody out: refused by name, with the ones there are", async () => {
    for (const [action, gateway] of [["allow", "whatsapp:mian"], ["block", "whatsapp"], ["allow", "web:mission"]] as const) {
      const { status, body } = await answer(action, gateway, "6281234567890");
      expect(status).toBe(404);
      expect(body.error).toBe(`no connection "${gateway}": this install has whatsapp:main, telegram:main, discord:main`);
      expect(body.plain).toBe("There is no connection of that name. Check its name under Connections.");
    }
    expect(access.list()).toEqual([]);
  });

  test("somebody listed on one since removed can still be taken off it", async () => {
    access.allow("telegram:old", "814", "cli");
    expect((await answer("block", "telegram:old", "814")).status).toBe(200);
    expect((await answer("unblock", "telegram:old", "814")).status).toBe(200);
    expect(access.list()).toEqual([]);
  });

  test("an operator lets nobody in by it, and is told no more than that", async () => {
    role = "operator";
    expect(await answer("allow", "whatsapp:mian", "0812")).toEqual({ status: 403, body: { error: "admin only" } });
  });
});
