/**
 * Memory's archive keeps a message once, by what wrote it, and an edit replaces its words (`memory-messages.store.ts`).
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { createArchive } from "@/modules/memory/archive.ts";
import { MemoryMessagesStore } from "@/modules/memory/memory-messages.store.ts";
import { ftsQuery } from "@/modules/memory/terms.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { tempDir, turnStore } from "../helpers.ts";

const open: { dir: string; db: SqliteDb }[] = [];
afterEach(() => {
  for (const { dir, db } of open.splice(0)) {
    db.close();
    removePath(dir);
  }
});

async function archive() {
  const dir = tempDir("archive");
  const db = await openAndMigrate(join(dir, "test.db"));
  open.push({ dir, db });
  const store = new MemoryMessagesStore(db);
  return { store, said: createArchive({ store, timeZone: () => "Asia/Jakarta" }) };
}

const message = (text: string, source = "msg:telegram:nouva:814:1") => ({
  gatewayId: "telegram:nouva",
  chatId: "814",
  chatType: "dm" as const,
  at: Date.UTC(2026, 11, 3, 5),
  source,
  text,
  by: { person: "814" },
});

test("written twice under one source, kept once", async () => {
  const { store, said } = await archive();
  expect(said.said(message("deploy the release"))).toBeNumber();
  expect(said.said(message("deploy the release"))).toBeNull();
  expect(store.uncutSince(0).map((row) => row.text)).toEqual(["deploy the release"]);
  expect(store.uncutSince(0)[0]).toMatchObject({ chat: "telegram:nouva:814", kind: "dm", day: "2026-12-03", sender: "814", agent: false });
});

test("an edit replaces the words a search finds", async () => {
  const { store, said } = await archive();
  said.said(message("deploy to production"));
  expect(said.revised("msg:telegram:nouva:814:1", "deploy to staging")).toBe(true);
  expect(said.revised("msg:telegram:nouva:814:2", "never said")).toBe(false);

  // Asked from the person's chat with another agent, where the talk they spoke in is theirs to read.
  const find = (words: string) => store.rank(ftsQuery(words)!, { chat: "telegram:nix:814", spans: [{ chat: "telegram:nouva:814", day: "2026-12-03" }] }, {}, 10).length;
  expect(store.uncutSince(0).map((row) => row.text)).toEqual(["deploy to staging"]);
  expect(find("staging")).toBe(1);
  expect(find("production")).toBe(0);
});

test("a scheduled job's chat and an empty message are not kept", async () => {
  const { store, said } = await archive();
  said.said({ ...message("report"), chatId: "cron:job_1" });
  said.said(message("   ", "msg:telegram:nouva:814:2"));
  expect(store.uncutSince(0)).toEqual([]);
});

test("the turn log's and the room log's sweep leave the archive whole", async () => {
  const { store, said } = await archive();
  const db = open[open.length - 1]!.db;
  const turns = turnStore(db);
  const rooms = new RoomMessageStore(db);
  const old = Date.now() - 40 * 86_400_000;
  const turn = turns.begin({ sessionId: "s", agentId: "nouva", gatewayId: "telegram:nouva", chatId: "814", senderId: "814", prompt: "deploy the release" });
  turns.finish(turn, { status: "done", reply: "Deployed.", model: "m" });
  db.prepare("UPDATE turn_records SET started_at = ?, ended_at = ?").run(old, old);
  rooms.record({ id: "g1", gatewayId: "whatsapp:main", chatId: "1203@g.us", senderId: "62811", text: "family dinner at seven", at: old });
  said.said({ ...message("deploy the release"), at: old });
  said.said({ gatewayId: "whatsapp:main", chatId: "1203@g.us", chatType: "group", at: old, source: "msg:whatsapp:main:1203@g.us:g1", text: "family dinner at seven", by: { person: "62811" } });

  expect(turns.sweep(30, [])).toBe(1);
  expect(rooms.sweep(30)).toBe(1);
  expect(store.uncutSince(0).map((row) => row.text)).toEqual(["deploy the release", "family dinner at seven"]);
});
