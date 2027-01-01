/**
 * The migration that brings the chats a platform gave another id, on a database as the release before it left it
 * (schema 132): it writes nothing of what is there, and a chat told of from then on is kept over a restart.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { ChatMoveStore } from "@/modules/gateways/chat-moves.store.ts";
import { movedChatsOf } from "@/modules/gateways/chat-moves.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { tempDir } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

const everyRow = (db: SqliteDb) =>
  db.prepare<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%fts%' ORDER BY name").all()
    .filter(({ name }) => !["chat_moves", "schema_migrations"].includes(name))
    .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]);

test("a group from before is as it was, and the word for its move is kept from then on", async () => {
  const dir = tempDir("chat-moves-upgrade");
  cleanup.push(() => removePath(dir));
  const path = join(dir, "nouride.db");
  const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 132));
  new SessionStore(old).save({ agentId: "nouva", gatewayId: "telegram:main", chatId: "-5100" }, [{ role: "user", content: "the tap is behind the shed" }], 10);
  const before = everyRow(old);
  old.close();

  const db = await openAndMigrate(path);
  expect(everyRow(db)).toEqual(before);
  expect(new ChatMoveStore(db).unfinished()).toEqual([]);
  movedChatsOf(new ChatMoveStore(db))("telegram").told("-5100", "-1006035");
  db.close();

  const next = await openAndMigrate(path);
  cleanup.push(() => next.close());
  expect(new ChatMoveStore(next).unfinished()).toEqual([{ platform: "telegram", from: "-5100", to: "-1006035", knownAs: "-5100" }]);
  expect(movedChatsOf(new ChatMoveStore(next))("telegram").knownAs("-1006035")).toBe("-5100");
});

test("the connections of one platform share its moves: told twice or to two bots it is one, filed where an agent has talked", async () => {
  const dir = tempDir("chat-moves");
  cleanup.push(() => removePath(dir));
  const db = await openAndMigrate(join(dir, "nouride.db"));
  cleanup.push(() => db.close());
  const store = new ChatMoveStore(db);
  const of = movedChatsOf(store);
  const [one, other] = [of("telegram"), of("telegram")];
  expect(other).toBe(one);
  one.told("-5100", "-1006035");
  other.told("-5100", "-1006035");
  expect(store.unfinished()).toHaveLength(1);
  // Another platform's chat with the same id is none of it.
  expect(of("discord").knownAs("-1006035")).toBe("-1006035");

  // The word came late for this one: an agent has a conversation under its new id. On another platform it says nothing.
  const sessions = new SessionStore(db);
  sessions.save({ agentId: "nouva", gatewayId: "telegram:main", chatId: "-1006099" }, [{ role: "user", content: "hi" }], 1);
  sessions.save({ agentId: "nouva", gatewayId: "discord:main", chatId: "-1006077" }, [{ role: "user", content: "hi" }], 1);
  one.told("-52", "-1006099");
  one.told("-53", "-1006077");
  expect([one.knownAs("-52"), one.knownAs("-53"), one.knownAs("-1006077")]).toEqual(["-1006099", "-53", "-53"]);
  expect(store.on("telegram").map(({ knownAs }) => knownAs).sort()).toEqual(["-1006099", "-5100", "-53"]);

  // Moved and done with, it is still known: a button pressed under an old message says the old id for as long as it stands.
  store.filedUnderNew({ platform: "telegram", from: "-5100", to: "-1006035", knownAs: "-5100" });
  store.finished({ platform: "telegram", from: "-5100", to: "-1006035", knownAs: "-1006035" }, 9);
  expect(store.unfinished().map(({ from }) => from)).toEqual(["-52", "-53"]);
  expect(movedChatsOf(store)("telegram").knownAs("-5100")).toBe("-1006035");
});
