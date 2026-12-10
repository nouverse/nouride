/**
 * Migration 102 (a mission's files each `{ path, send }`) on a database as the release before it left it (schema 101):
 * a mission's list of paths, all of which its chat was sent, is read as files that were sent; an empty list stays
 * empty; and a file kept from then on with `send` off is read back so.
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

describe("upgrading a database from before a mission's files said whether each is sent", () => {
  test("each path it had is a file that was sent; none stays none; one kept with send off is read so", async () => {
    const dir = tempDir("files-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 101));
    const insert = old.prepare(
      `INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, title, checks, review_on, accept, status, wait_kind, reason, files, answers, told,
         workdir, untrusted, reviewed, limit_hours, limit_turns, limit_tokens, turns_used, tokens_used, resumes, waited_ms, progress_done, created_at, started_at, updated_at)
       VALUES (?, 'nova', '8142', 'telegram:nova', '8142', 'make the sheet', 'The sheet', '[]', 1, 0, 'done', NULL, NULL, ?, '[]', '[]', '/work/sheet', 0, 0, 8, 50, 50000000, 3, 12000, 0, 0, 0, 1000, 2000, 3000)`,
    );
    insert.run("msn_files", JSON.stringify(["/work/sheet/sheet.xlsx", "/work/sheet/chart.png"]));
    insert.run("msn_none", "[]");
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 102)?.name).toBe("102_mission_files_send.sql");
      const store = new MissionStore(db);
      expect(store.get("msn_files")!.files).toEqual([{ path: "/work/sheet/sheet.xlsx", send: true }, { path: "/work/sheet/chart.png", send: true }]);
      expect(store.get("msn_none")!.files).toEqual([]);
      const kept = store.get("msn_files")!;
      store.save({ ...kept, files: [{ path: "/work/sheet/shot.png", send: false }] });
      expect(new MissionStore(db).get("msn_files")!.files).toEqual([{ path: "/work/sheet/shot.png", send: false }]);
    } finally {
      db.close();
    }
  });
});
