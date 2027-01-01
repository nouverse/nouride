/**
 * Migration 124 (`mission_cards`) on a database as the release before it left it (schema 123): every mission comes
 * through as it was, a draft that waits with no message known as its own, and one kept from then on is found again.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { DraftCardStore } from "@/modules/missions/draft-cards.store.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

describe("upgrading a database from before a draft's messages were kept", () => {
  test("keeps its missions as they were, and a draft from before keeps its next message", async () => {
    const dir = tempDir("mission-cards-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 123));
    expect(old.userVersion()).toBe(123);
    const insert = old.prepare(
      `INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, title, checks, review_on, status, wait_kind, files, answers, told,
         workdir, untrusted, reviewed, limit_hours, limit_turns, limit_tokens, turns_used, tokens_used, resumes, waited_ms, progress_done, created_at, started_at, updated_at)
       VALUES (?, 'nova', '8142', 'telegram:nova', '8142', 'make the sheet', 'The sheet', '["true"]', 0, ?, ?, '[]', '[]', '[]', '/work/sheet', 0, 0, 8, 50, 50000000, 0, 0, 0, 0, 0, 1000, ?, 3000)`,
    );
    insert.run("msn_draft", "waiting", "accept", null);
    insert.run("msn_done", "done", null, 2000);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 124)?.name).toBe("124_mission_cards.sql");
      expect(MIGRATIONS.find((one) => one.version === 126)?.name).toBe("126_mission_card_asks.sql");
      expect(db.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all()).toMatchObject(before);
      expect(new DraftCardStore(db).of("msn_draft")).toEqual([]);
      const card = { gatewayId: "telegram:nova", chatId: "8142", messageId: "41", buttons: true, whole: true };
      new DraftCardStore(db).add("msn_draft", card);
      expect(new DraftCardStore(db).of("msn_draft")).toEqual([card]);
      // One of a mission at work is kept with what it asks (migration 126).
      const asks = { ...card, messageId: "42", asks: "wait:limit" };
      new DraftCardStore(db).add("msn_done", asks);
      expect(new DraftCardStore(db).of("msn_done")).toEqual([asks]);
      new MissionStore(db).remove("msn_draft");
      expect(new DraftCardStore(db).of("msn_draft")).toEqual([]);
    } finally {
      db.close();
    }
  });
});
