/**
 * Migration 116 (`word_owed_at` on `missions`) on a database as the release before it left it (schema 115): every mission
 * comes through as it was, with no word owed on any, since what happened then was told as it was told then. So a daemon
 * that starts on it wakes no agent about a mission that had ended before. The migration only adds a column and its index.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

describe("upgrading a database from before an agent said its own word on a mission", () => {
  test("keeps its missions as they were with nothing owed, and one owed from then on is found after a restart", async () => {
    const dir = tempDir("word-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 115));
    expect(old.userVersion()).toBe(115);
    const insert = old.prepare(
      `INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, title, checks, review_on, status, wait_kind, files, answers, told,
         workdir, untrusted, reviewed, limit_hours, limit_turns, limit_tokens, turns_used, tokens_used, resumes, waited_ms, progress_done, created_at, started_at, updated_at, ended_at)
       VALUES (?, 'nova', '8142', 'telegram:nova', '8142', 'make the sheet', 'The sheet', '["true"]', 0, ?, ?, '[]', '[]', '[]', '/work/sheet', 0, 0, 8, 50, 50000000, 0, 0, 0, 0, 0, 1000, 2000, 3000, ?)`,
    );
    insert.run("msn_asks", "waiting", "input", null);
    insert.run("msn_done", "done", null, 3000);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 116)?.name).toBe("116_mission_word.sql");
      expect(db.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all()).toMatchObject(before.map((row) => ({ ...row, word_owed_at: null })));
      const store = new MissionStore(db);
      expect(store.wordsOwed(0, 10)).toEqual([]);
      store.save({ ...store.get("msn_done")!, wordOwedAt: 4_000 });
      // Read back by a store of its own, as a daemon started again reads it.
      const again = new MissionStore(db);
      expect(again.wordsOwed(4_000, 10).map((one) => [one.id, one.wordOwedAt])).toEqual([["msn_done", 4_000]]);
      expect(again.wordsOwed(4_001, 10)).toEqual([]);
    } finally {
      db.close();
    }
  });
});
