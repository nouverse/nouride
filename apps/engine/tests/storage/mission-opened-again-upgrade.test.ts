/**
 * Migration 114 (`opened_again` on `missions`) on a database as the release before it left it (schema 113): every mission
 * comes through as it was, with nobody having opened it again, and one that had ended there is opened again afterwards,
 * kept with who did. The migration only adds a column; no row is changed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { missionsHarness } from "../missions/harness.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

describe("upgrading a database from before an ended mission could be opened again", () => {
  test("keeps its missions as they were, and one that had ended there can be opened again", async () => {
    const dir = tempDir("again-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 113));
    expect(old.userVersion()).toBe(113);
    const insert = old.prepare(
      `INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, title, checks, review_on, status, summary, report, files, answers, told,
         workdir, untrusted, reviewed, limit_hours, limit_turns, limit_tokens, turns_used, tokens_used, resumes, waited_ms, progress_done, created_at, started_at, updated_at, ended_at)
       VALUES (?, 'nova', '8142', 'telegram:nova', '8142', 'make the sheet', 'The sheet', '["true"]', 0, ?, 'It is made.', 'Made it.', '[]', '[]', '[]', '/work/sheet', 0, 0, 8, 50, 50000000, 3, 12000, 0, 0, 0, 1000, 2000, 3000, ?)`,
    );
    insert.run("msn_done", "done", 3000);
    insert.run("msn_running", "running", null);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 114)?.name).toBe("114_mission_opened_again.sql");
      const after = db.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
      expect(after).toMatchObject(before.map((row) => ({ ...row, opened_again: null })));
      const ended = new MissionStore(db).get("msn_done")!;
      const h = await missionsHarness();
      h.store.save(ended);
      await h.start("write the news");
      h.missions.continueMission("msn_done", { name: "Sam" }, { note: "Add the totals." });
      // Read back by a store of its own, as a daemon started again reads it.
      expect(new MissionStore(h.db).get("msn_done")).toMatchObject({ status: "queued", endedAt: null, again: { by: "Sam", was: "done" } });
    } finally {
      db.close();
    }
  });
});
