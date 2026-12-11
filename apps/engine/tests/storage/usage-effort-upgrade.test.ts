/**
 * Migration 104 (`effort` on `llm_usage`) on a database as the release before it left it (schema 103): every usage row
 * comes through as it was, with no effort, a turn's calls still read from the covering index, and a call recorded from
 * then on keeps the effort its request went with. The migration only adds a column and makes that index again; no row
 * is changed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { UsageStore } from "@/modules/llm/usage.store.ts";
import { TurnInspector } from "@/modules/turns/inspection.store.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

describe("upgrading a database from before a call kept its effort", () => {
  test("keeps every usage row as it was, with none, reads a turn's calls from the index, and keeps the effort from then on", async () => {
    const dir = tempDir("effort-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 103));
    expect(old.userVersion()).toBe(103);
    old
      .prepare(
        "INSERT INTO turn_records (id, session_id, agent_id, gateway_id, chat_id, status, prompt, started_at) VALUES ('trn_1', 'ses_1', 'nova', 'telegram:nova', '8142', 'done', 'write the notes', 1000)",
      )
      .run();
    // Rows as that release wrote them, with the columns it had: a turn's two calls and a nightly pass of no turn.
    const insert = old.prepare(
      `INSERT INTO llm_usage (id, agent_id, session_id, turn_id, model, provider, input_tokens, output_tokens, cached_input_tokens,
         cache_creation_input_tokens, estimated_cost_usd, latency_ms, attempts, upstream_provider, upstream_model, upstream_attempts,
         purpose, basis, estimated, duration_ms, stop_reason, timestamp)
       VALUES (?, 'nova', ?, ?, 'claude-sonnet-4-5', 'nougate', ?, ?, NULL, NULL, ?, 900, 1, NULL, NULL, NULL, ?, 'list', 0, NULL, ?, ?)`,
    );
    insert.run("use_1", "ses_1", "trn_1", 1200, 40, 0.0042, "turn", "tool_calls", 1100);
    insert.run("use_2", "ses_1", "trn_1", 1500, 300, 0.0091, "turn", "stop", 1200);
    insert.run("use_3", null, null, 5000, 900, 0.03, "memory", "stop", 1300);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM llm_usage ORDER BY id").all();
    expect(before.every((row) => !("effort" in row))).toBe(true);
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(db.userVersion()).toBe(MIGRATIONS.at(-1)!.version);
      expect(MIGRATIONS.find((one) => one.version === 104)?.name).toBe("104_usage_effort.sql");
      // Every column that was there holds what it held; the new one is empty.
      const after = db.prepare<Record<string, unknown>>("SELECT * FROM llm_usage ORDER BY id").all();
      expect(after.map(({ effort: _effort, ...row }) => row)).toEqual(before);
      expect(after.map((row) => row.effort)).toEqual([null, null, null]);
      expect(new TurnInspector(db).inspect("trn_1")!.calls.map((call) => [call.stopReason, call.effort ?? null])).toEqual([
        ["tool_calls", null],
        ["stop", null],
      ]);
      const plan = db
        .prepare<{ detail: string }>("EXPLAIN QUERY PLAN SELECT timestamp, model, stop_reason, effort FROM llm_usage WHERE turn_id = ? ORDER BY timestamp")
        .all("trn_1")
        .map((row) => row.detail)
        .join(" ");
      expect(plan).toContain("COVERING INDEX idx_llm_usage_turn");

      // A call recorded from here on keeps its effort, read back with its turn.
      new UsageStore(db, () => 1400).record({ agentId: "nova", model: "claude-sonnet-4-5", provider: "nougate", turnId: "trn_1", inputTokens: 10, outputTokens: 2, effort: "high" });
      expect(new TurnInspector(db).inspect("trn_1")!.calls.map((call) => call.effort ?? null)).toEqual([null, null, "high"]);
    } finally {
      db.close();
    }
  });
});
