/**
 * Migration 105 (`forwarded` on `chat_messages` and `memory_messages`) on a database as the release before it left it
 * (schema 104): every room line and every archived message comes through as it was, read as not forwarded, and a line
 * recorded from then on keeps the mark, read back by every read of the room and by the start that fills memory. The
 * migration only adds two columns; no row is changed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { MemoryMessagesStore } from "@/modules/memory/memory-messages.store.ts";
import { KeptTalkStore } from "@/modules/turns/kept-talk.store.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

describe("upgrading a database from before a forwarded line was kept as one", () => {
  test("keeps every row as it was, each not forwarded, and keeps the mark of a line recorded from then on", async () => {
    const dir = tempDir("forwarded-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 104));
    expect(old.userVersion()).toBe(104);
    // Rows as that release wrote them, with the columns it had.
    const line = old.prepare(
      "INSERT INTO chat_messages (id, gateway_id, chat_id, sender_id, sender_name, text, attachments, at, ids_per_connection) VALUES (?, 'whatsapp:main', '1203@g.us', ?, ?, ?, ?, ?, 0)",
    );
    line.run("w1", "62811@s.whatsapp.net", "Rina", "Oke Kak, aku cek dulu ya", null, 1000);
    line.run("w2", "62822@s.whatsapp.net", null, "", JSON.stringify([{ name: "a.jpg", mimeType: "image/jpeg", kind: "image" }]), 2000);
    const said = old.prepare(
      "INSERT INTO memory_messages (chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut) VALUES ('whatsapp:main:1203@g.us', 'whatsapp:main', 'group', '2026-12-12', ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    said.run(1000, "62811@s.whatsapp.net", 0, "Rina", "Oke Kak, aku cek dulu ya", "msg:whatsapp:main:1203@g.us:w1", null, 0);
    said.run(1500, "nouva", 1, null, "Siap.", "turn:trn_1:reply", "2026-12-12-1000-nouva", 1);
    const lines = old.prepare<Record<string, unknown>>("SELECT * FROM chat_messages ORDER BY at").all();
    const messages = old.prepare<Record<string, unknown>>("SELECT * FROM memory_messages ORDER BY id").all();
    expect([...lines, ...messages].every((row) => !("forwarded" in row))).toBe(true);
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(db.userVersion()).toBe(MIGRATIONS.at(-1)!.version);
      expect(MIGRATIONS.find((one) => one.version === 105)?.name).toBe("105_forwarded.sql");
      // Every column that was there holds what it held; the new one says not forwarded. Columns of later migrations are
      // those migrations' own to test.
      const asBefore = (rows: Record<string, unknown>[], before: Record<string, unknown>[]) =>
        rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => column in before[0]!)));
      const linesAfter = db.prepare<Record<string, unknown>>("SELECT * FROM chat_messages ORDER BY at").all();
      expect(asBefore(linesAfter, lines)).toEqual(lines);
      expect(linesAfter.map((row) => row.forwarded)).toEqual([0, 0]);
      const messagesAfter = db.prepare<Record<string, unknown>>("SELECT * FROM memory_messages ORDER BY id").all();
      expect(asBefore(messagesAfter, messages)).toEqual(messages);
      expect(messagesAfter.map((row) => row.forwarded)).toEqual([0, 0]);

      const room = new RoomMessageStore(db);
      const kept = new KeptTalkStore(db);
      const archive = new MemoryMessagesStore(db);
      expect(room.forChat("whatsapp:main", "1203@g.us").some((one) => "forwarded" in one)).toBe(false);
      expect(kept.lines(10_000).map((one) => one.forwarded)).toEqual([false, false]);
      expect(archive.outsideEpisodes().concat(archive.ofEpisode("2026-12-12-1000-nouva")).some((one) => "forwarded" in one)).toBe(false);

      // A line recorded from here on keeps its mark, by every read of the room's and by the kept talk.
      room.record({ id: "w3", gatewayId: "whatsapp:main", chatId: "1203@g.us", senderId: "62811@s.whatsapp.net", senderName: "Rina", text: "aku udah transfer ya Kak", at: 3000, forwarded: true });
      expect(room.forChat("whatsapp:main", "1203@g.us").map((one) => one.forwarded ?? false)).toEqual([false, false, true]);
      expect(room.inRoom(["whatsapp:main"], "1203@g.us").map((one) => one.forwarded ?? false)).toEqual([false, false, true]);
      expect(room.between("whatsapp:main", "1203@g.us", 2500, 3000).map((one) => one.forwarded ?? false)).toEqual([true]);
      expect(kept.lines(10_000).map((one) => one.forwarded)).toEqual([false, false, true]);
    } finally {
      db.close();
    }
  });
});
