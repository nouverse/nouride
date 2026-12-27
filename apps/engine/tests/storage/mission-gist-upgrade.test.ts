/**
 * Migration 115 (`gist` on `missions`) on a database as the release before it left it (schema 114): every mission comes
 * through as it was, with nothing told of it to its person, so its card says its goal; and one drafted afterwards keeps
 * what its agent told. The migration only adds a column; no row is changed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { aboutIt } from "@/modules/missions/cards.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

describe("upgrading a database from before a mission's summary was told to its person", () => {
  test("keeps its missions as they were, each said by its goal, and one saved from then on keeps its summary", async () => {
    const dir = tempDir("gist-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 114));
    expect(old.userVersion()).toBe(114);
    const insert = old.prepare(
      `INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, title, checks, review_on, status, wait_kind, files, answers, told,
         workdir, untrusted, reviewed, limit_hours, limit_turns, limit_tokens, turns_used, tokens_used, resumes, waited_ms, progress_done, created_at, started_at, updated_at)
       VALUES (?, 'nova', '8142', 'telegram:nova', '8142', 'make the sheet', 'The sheet', '["true"]', 0, ?, ?, '[]', '[]', '[]', '/work/sheet', 0, 0, 8, 50, 50000000, 0, 0, 0, 0, 0, 1000, ?, 3000)`,
    );
    insert.run("msn_draft", "waiting", "accept", null);
    insert.run("msn_running", "running", null, 2000);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 115)?.name).toBe("115_mission_gist.sql");
      expect(db.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all()).toMatchObject(before.map((row) => ({ ...row, gist: null })));
      const store = new MissionStore(db);
      const draft = store.get("msn_draft")!;
      expect(aboutIt(draft)).toBe("make the sheet");
      store.save({ ...draft, gist: "Lembar kerjanya dibuat." });
      // Read back by a store of its own, as a daemon started again reads it.
      expect(aboutIt(new MissionStore(db).get("msn_draft")!)).toBe("Lembar kerjanya dibuat.");
      expect(new MissionStore(db).get("msn_running")!.gist).toBeNull();
    } finally {
      db.close();
    }
  });
});
