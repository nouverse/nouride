/**
 * Migration 119 (`quoted` on `chat_messages` and `turn_records`) on a database as the release before it left it (schema
 * 118): every room line and every turn comes through as it was. A reply from before keeps the quote where that release
 * put it, in front of the words; one recorded from then on keeps it beside them, read back by every read of the two.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { TurnInspector } from "@/modules/turns/inspection.store.ts";
import { tempDir, turnStore } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

const HERE = { gatewayId: "telegram:main", chatId: "-100" };
const SESSION = "ses_nouva:telegram:main:-100";
const QUOTED = [{ id: "q1", name: "Nouva", text: "Which one?" }];

describe("upgrading a database from before a reply's quote was kept beside its words", () => {
  test("keeps every row as it was, and keeps the quote of what is recorded from then on beside it", async () => {
    const dir = tempDir("quoted-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 118));
    expect(old.userVersion()).toBe(118);
    // Rows as that release wrote them, with the columns it had: a turn's question held the quote.
    old.prepare("INSERT INTO chat_messages (id, gateway_id, chat_id, sender_id, sender_name, text, attachments, at, ids_per_connection, forwarded) VALUES ('m1', 'telegram:main', '-100', 'u1', 'Rina', 'the second', NULL, 1000, 0, 0)").run();
    const turn = old.prepare(
      "INSERT INTO turn_records (id, session_id, agent_id, gateway_id, chat_id, message_id, sender_id, status, prompt, reply, started_at, ended_at, model) VALUES (?, ?, 'nouva', 'telegram:main', '-100', ?, 'u1', 'done', ?, 'Done.', ?, ?, 'small')",
    );
    turn.run("turn_1", SESSION, "m1", "> [Nouva]: Which one?\n\nthe second", 1001, 1002);
    turn.run("turn_2", SESSION, "m2", "thanks", 2001, 2002);
    const lines = old.prepare<Record<string, unknown>>("SELECT * FROM chat_messages ORDER BY at").all();
    const turns = old.prepare<Record<string, unknown>>("SELECT * FROM turn_records ORDER BY started_at").all();
    expect([...lines, ...turns].every((row) => !("quoted" in row))).toBe(true);
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(db.userVersion()).toBe(MIGRATIONS.at(-1)!.version);
      expect(MIGRATIONS.find((one) => one.version === 119)?.name).toBe("119_quoted_messages.sql");
      // Every column that was there holds what it held; the new one, nothing. Columns of later migrations are those
      // migrations' own to test.
      for (const [table, order, before] of [["chat_messages", "at", lines], ["turn_records", "started_at", turns]] as const) {
        const rows = db.prepare<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY ${order}`).all();
        expect(rows.map((row) => row.quoted)).toEqual([null, null].slice(0, before.length));
        expect(rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => column in before[0]!)))).toEqual(before);
      }

      const room = new RoomMessageStore(db);
      const store = turnStore(db);
      expect(room.forChat(HERE.gatewayId, HERE.chatId).some((one) => "quoted" in one)).toBe(false);
      expect(store.forSession(SESSION).map((one) => ({ prompt: one.prompt, quoted: one.quoted }))).toEqual([
        { prompt: "> [Nouva]: Which one?\n\nthe second", quoted: undefined },
        { prompt: "thanks", quoted: undefined },
      ]);

      // From here on, by every read of the two.
      room.record({ id: "m3", ...HERE, senderId: "u1", text: "the first, then", at: 3000, quoted: QUOTED });
      expect(room.forChat(HERE.gatewayId, HERE.chatId).at(-1)?.quoted).toEqual(QUOTED);
      expect(room.find(HERE.gatewayId, HERE.chatId, "m3")?.quoted).toEqual(QUOTED);
      expect(room.inRoom([HERE.gatewayId], HERE.chatId).at(-1)?.quoted).toEqual(QUOTED);
      const id = store.begin({ sessionId: SESSION, agentId: "nouva", ...HERE, messageId: "m3", senderId: "u1", prompt: "the first, then", quoted: QUOTED });
      expect(store.runningForChat(HERE.gatewayId, HERE.chatId)[0]?.quoted).toEqual(QUOTED);
      store.finish(id, { status: "done", reply: "Done.", model: "small" });
      expect(store.get(id)?.quoted).toEqual(QUOTED);
      expect(store.exchangesBetween(HERE.gatewayId, HERE.chatId, 2_500, Date.now() + 1).map((one) => one.quoted)).toEqual([QUOTED]);
      expect(new TurnInspector(db).inspect(id)?.turn.quoted).toEqual(QUOTED);
      const note = store.note({ sessionId: SESSION, agentId: "nouva", ...HERE, prompt: "/status", quoted: QUOTED, reply: "idle" });
      expect(store.get(note)?.quoted).toEqual(QUOTED);

      // A column that does not read is a message that answered nothing.
      for (const broken of ["not json", '"words"', "[1, null]", "[]"]) {
        db.prepare("UPDATE turn_records SET quoted = ? WHERE id = ?").run(broken, id);
        db.prepare("UPDATE chat_messages SET quoted = ? WHERE id = 'm3'").run(broken);
        expect(store.get(id)).not.toHaveProperty("quoted");
        expect(room.find(HERE.gatewayId, HERE.chatId, "m3")).not.toHaveProperty("quoted");
      }
    } finally {
      db.close();
    }
  });
});
