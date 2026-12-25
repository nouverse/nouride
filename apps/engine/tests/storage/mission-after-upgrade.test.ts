/**
 * Migration 101 (`after_id` on `missions`) on a database as the release before it left it (schema 100): every mission
 * comes through as it was, following nothing, and one told to start after another from then on keeps that across a
 * store opened again. The migration only adds a column; no row is changed.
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

describe("upgrading a database from before a mission could follow another", () => {
  test("keeps its missions as they were, following nothing, and takes the one a mission follows from then on", async () => {
    const dir = tempDir("after-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 100));
    expect(old.userVersion()).toBe(100);
    // Two rows as that release wrote them, with the columns it had: one at work, one queued behind it for a slot.
    const insert = old.prepare(
      `INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, title, checks, review_on, accept, status, wait_kind, reason, files, answers, told,
         workdir, untrusted, reviewed, limit_hours, limit_turns, limit_tokens, turns_used, tokens_used, resumes, waited_ms, progress_done, created_at, started_at, updated_at)
       VALUES (?, 'nova', '8142', 'telegram:nova', '8142', ?, ?, '["true"]', 1, 0, ?, NULL, NULL, '[]', '[]', '[]', ?, 0, 0, 8, 50, 50000000, ?, 12000, 0, 0, 0, ?, ?, 3000)`,
    );
    insert.run("msn_first", "ship the gate", "The gate", "running", "/work/gate", 3, 1000, 2000);
    insert.run("msn_second", "ship the release", "The release", "queued", "/work/release", 0, 1500, null);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
    expect(before.every((row) => !("after_id" in row))).toBe(true);
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(db.userVersion()).toBe(MIGRATIONS.at(-1)!.version);
      expect(MIGRATIONS.find((one) => one.version === 101)?.name).toBe("101_mission_after.sql");
      // Every column that was there holds what it held, but the one a later migration took away; the new one is empty.
      const after = db.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
      expect(after.map(({ after_id: _after, ...row }) => row)).toEqual(before.map(({ accept: _gone, ...row }) => row));
      expect(after.map((row) => row.after_id)).toEqual([null, null]);

      const store = new MissionStore(db);
      const second = store.get("msn_second")!;
      expect(second).toMatchObject({ status: "queued", title: "The release", after: null });
      expect(store.get("msn_first")).toMatchObject({ status: "running", turnsUsed: 3, after: null });
      // Told to follow the first from here on: kept, and read back by a store opened again; and taken back again.
      store.save({ ...second, after: "msn_first" });
      expect(new MissionStore(db).get("msn_second")).toMatchObject({ status: "queued", after: "msn_first" });
      store.save({ ...second, after: null });
      expect(new MissionStore(db).get("msn_second")!.after).toBeNull();
    } finally {
      db.close();
    }
  });
});
