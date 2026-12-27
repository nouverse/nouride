/**
 * Migration 113 on a database as the release before it left it (schema 112), where a mission could ask its person to
 * accept it once its checks had passed. The column that said so goes; an open mission with neither a check nor the
 * reviewer gets the reviewer; one that waits for its accept at the update still waits for it, and is accepted. One that
 * has ended stays as it was.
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

/** Four rows as that release wrote them: their id, checks, whether the reviewer was on, the accept, and how each stood. */
const ROWS = [
  ["msn_accept", '["true"]', 0, 1, "waiting", "accept", 2000],
  ["msn_ended", "[]", 0, 1, "done", null, 2000],
  ["msn_judged", "[]", 0, 1, "running", null, 2000],
  ["msn_working", '["true"]', 0, 1, "running", null, 2000],
] as const;

async function upgraded(): Promise<{ before: Record<string, unknown>[]; db: Awaited<ReturnType<typeof openAndMigrate>> }> {
  const dir = tempDir("no-accept-upgrade");
  dirs.push(dir);
  const path = join(dir, "nouride.db");
  const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 112));
  expect(old.userVersion()).toBe(112);
  const insert = old.prepare(
    `INSERT INTO missions (id, agent_id, started_by, gateway_id, chat_id, goal, title, checks, review_on, accept, status, wait_kind, summary, report, files, answers, told,
       workdir, untrusted, reviewed, limit_hours, limit_turns, limit_tokens, turns_used, tokens_used, resumes, waited_ms, progress_done, created_at, started_at, updated_at)
     VALUES (?, 'nova', '8142', 'telegram:nova', '8142', 'make the sheet', 'The sheet', ?, ?, ?, ?, ?, 'It is made.', 'Made it.', '[]', '[]', '[]', '/work/sheet', 0, 0, 8, 50, 50000000, 3, 12000, 0, 0, 0, 1000, ?, 3000)`,
  );
  for (const row of ROWS) insert.run(...row);
  const before = old.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
  old.close();
  return { before, db: await openAndMigrate(path) };
}

describe("upgrading a database from before a mission was done once its checks passed", () => {
  test("the accept goes, an open mission nothing would judge has the reviewer, and every other value stays", async () => {
    const { before, db } = await upgraded();
    try {
      expect(MIGRATIONS.find((one) => one.version === 113)?.name).toBe("113_mission_no_accept.sql");
      const after = db.prepare<Record<string, unknown>>("SELECT * FROM missions ORDER BY id").all();
      expect(after.some((row) => "accept" in row)).toBe(false);
      expect(after).toMatchObject(before.map(({ accept: _gone, ...row }) => (row.id === "msn_judged" ? { ...row, review_on: 1 } : row)));
    } finally {
      db.close();
    }
  });

  test("one that waits for its accept keeps it, and is done once its person gives it", async () => {
    const { db } = await upgraded();
    const store = new MissionStore(db);
    const waiting = store.get("msn_accept")!;
    db.close();
    expect(waiting).toMatchObject({ status: "waiting", waitKind: "accept", reviewOn: false });
    const h = await missionsHarness();
    h.store.save(waiting);
    h.missions.accept("msn_accept", "Sam");
    await h.settle();
    expect(h.store.get("msn_accept")).toMatchObject({ status: "done", waitKind: null });
    expect(h.told.at(-1)!.text).toStartWith("✓ The sheet (msn_accept) done (checks passed, accepted).");
  });
});
