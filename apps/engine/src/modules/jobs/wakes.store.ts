/**
 * Whether a finished job's result reached its agent — the one fact about a wake-up that has to survive
 * a restart (`069_baseline.sql`).
 *
 * Kept apart from `JobStore`, which owns the rest of the row: this is the wake-up's bookkeeping, read at
 * one moment (boot) and written at one other (a wake-up taken from the queue).
 */

import type { SqliteDb } from "@nouride/runtime";
import type { Port } from "@nouride/shared";

export class JobWakeStore {
  constructor(private readonly db: SqliteDb) {}

  /** The wake-up for this job has been taken: its result is in front of the agent. Only the first counts. */
  markWoken(jobId: string, at: number): void {
    this.db.prepare("UPDATE jobs SET woke_at = ? WHERE id = ? AND woke_at IS NULL").run(at, jobId);
  }

  /** Taken, and then kept: its agent is at work in a room, or asleep, and has not read it. Owed until it does. */
  stillOwed(jobId: string): void {
    this.db.prepare("UPDATE jobs SET woke_at = NULL WHERE id = ?").run(jobId);
  }

  /**
   * Jobs that ended since `since` and never woke their agent — a wake-up lost to a restart.
   *
   * `interrupted` too: the wake-up for a job a restart cut off waits in the same queue, and a second restart loses it
   * the same way. The boot that cut it off reports it itself, and leaves it out of this list (`boot/jobs.ts`).
   */
  unwoken(since: number, limit: number): string[] {
    return this.db
      .prepare<{ id: string }>(
        `SELECT id FROM jobs
          WHERE woke_at IS NULL AND ended_at >= ? AND status IN ('succeeded', 'failed', 'killed', 'interrupted')
          ORDER BY ended_at DESC LIMIT ?`,
      )
      .all(since, limit)
      .map((row) => row.id);
  }
}

export type JobWakePort = Port<JobWakeStore>;
