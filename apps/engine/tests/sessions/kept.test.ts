/**
 * Whether a conversation still holds anything said in it (`SessionStore.kept`). What learning has seen in a conversation
 * is offered to be written now only while that conversation is there (`reflection`'s candidates). The answer was yes for
 * every id there is, one that never was among them: a query with no row gives null, and it was compared with undefined.
 */

import { expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { sessionIdFor } from "@nouride/shared";
import { openAndMigrate } from "@/db/index.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { tempDir } from "../helpers.ts";

test("a conversation is kept from the first thing said in it until it is cleared; one with nothing said, or not there, is not", async () => {
  const dir = tempDir("nouride-kept-");
  const db = await openAndMigrate(join(dir, "test.db"));
  const sessions = new SessionStore(db);
  const key = { agentId: "nouva", gatewayId: "telegram:nouva", chatId: "814" };
  const id = sessionIdFor(key);
  expect(sessions.kept(id)).toBe(false);
  // Its first message taken, and no turn of it yet.
  sessions.keepOpened(key, "telegram:814");
  expect(sessions.kept(id)).toBe(false);
  sessions.save(key, [{ role: "user", content: "cek disk", timestamp: 1 }], 1);
  expect(sessions.kept(id)).toBe(true);
  sessions.clear(key);
  expect(sessions.kept(id)).toBe(false);
  db.close();
  removePath(dir);
});
