/**
 * Migration 122 (`by_app` on `missions`) on a database as the release before it left it (schema 121): every mission
 * comes through as it was, of no app; and one drafted for an app from then on keeps its name across a restart. The
 * migration only adds a column; no row is changed.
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

describe("upgrading a database from before a mission named the app it was drafted for", () => {
  test("keeps its missions as they were, of no app, and one saved from then on keeps the app's name", async () => {
    const dir = tempDir("by-app-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 121));
    expect(old.userVersion()).toBe(121);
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
      expect(MIGRATIONS.find((one) => one.version === 122)?.name).toBe("122_mission_by_app.sql");
      expect(db.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all()).toMatchObject(before.map((row) => ({ ...row, by_app: null })));
      const store = new MissionStore(db);
      const draft = store.get("msn_draft")!;
      expect(draft.byApp).toBeNull();
      store.save({ ...draft, byApp: "Claude Code" });
      // Read back by a store of its own, as a daemon started again reads it; the one beside it is untouched.
      expect(new MissionStore(db).get("msn_draft")).toEqual({ ...draft, byApp: "Claude Code" });
      expect(new MissionStore(db).get("msn_running")!.byApp).toBeNull();
    } finally {
      db.close();
    }
  });
});
