/**
 * What the turns say of the background jobs, for the page that lists them (`web/control/job-rows.ts`): what a helper or
 * an asked agent has written so far, what the agent said of a command that ended, whether somebody has written in its
 * chat since, and the steps the work took.
 *
 * A store that only reads, as `inspection.store.ts` is: the records are `turns.store.ts`'s and the steps the event
 * stream's. Every read starts from the jobs asked about and goes to a chat's turns by its index: a page polls it.
 */

import type { SqliteDb } from "@nouride/runtime";
import { childSessionsOf, sessionIdFor } from "@nouride/shared";
import { stepsOfTurn, stepsWaitedOn } from "@/modules/events/turn-events.store.ts";
import type { TurnStep } from "./turns.store.ts";

/**
 * How long after its wake-up was taken from the queue a job's turn may begin, and still be the one: what is between them
 * is the same handler getting to it. And how far before, for the clock read twice.
 */
const WAKE_TAKEN = { before: 1_000, after: 60_000 };

/** A background job, as far as its work's turns are found from it. */
interface JobAt {
  id: string;
  agentId: string;
  gatewayId: string;
  chatId: string;
  /** The turn that started it. */
  turnId: string | null;
  startedAt: number;
  /** Set where it is another agent's work: whom it was asked of. */
  ask: { agent: string } | null;
}

/** The turn a helper's or an asked agent's job is. */
export interface JobWork {
  /** The record of its own it has from when it works in the background, and what it has written there. */
  turnId?: string;
  said?: string;
  steps: TurnStep[];
  /**
   * What was done for the asking turn before that by the same agent in the same way, while it waited: this job's steps,
   * where it was waited on first, and for a helper those of any other the turn waited on beside it.
   */
  waited: TurnStep[];
}

export class BackgroundTurns {
  constructor(private readonly db: SqliteDb) {}

  /** The end of what each helper and asked agent at work has written, by its job: `chars` of it. */
  saying(chars: number): Map<string, string> {
    return new Map(
      this.db
        .prepare<{ job: string; said: string }>(
          `SELECT json_extract(cause, '$.job') AS job, substr(reply, -?) AS said FROM turn_records
            WHERE status = 'running' AND json_extract(cause, '$.via') IN ('delegate', 'ask_agent') AND json_extract(cause, '$.job') IS NOT NULL`,
        )
        .all(chars)
        .map((row) => [row.job, row.said] as const),
    );
  }

  /** What the agent each of these jobs reported to answered its end with, by job: the first `chars` of the turn it woke. */
  told(ids: readonly string[], chars: number): Map<string, string> {
    if (ids.length === 0) return new Map();
    return new Map(
      this.db
        .prepare<{ id: string; reply: string }>(
          `SELECT j.id, substr(t.reply, 1, ?) AS reply
             FROM json_each(?) AS asked
             JOIN jobs j ON j.id = asked.value
             JOIN turn_records t ON t.gateway_id = j.gateway_id AND t.chat_id = j.chat_id
                                AND t.started_at >= j.woke_at - ? AND t.started_at <= j.woke_at + ?
            WHERE json_extract(t.cause, '$.via') = 'job completion' AND json_extract(t.cause, '$.job') = j.id AND t.reply <> ''`,
        )
        .all(chars, JSON.stringify(ids), WAKE_TAKEN.before, WAKE_TAKEN.after)
        .map((row) => [row.id, row.reply] as const),
    );
  }

  /**
   * Which of these jobs somebody has written after, in the chat they reported to: a message the agent was given, or an
   * edit of one, and not a command the daemon answered by itself. They read how it ended there, and went on.
   */
  writtenSince(ids: readonly string[]): Set<string> {
    if (ids.length === 0) return new Set();
    return new Set(
      this.db
        .prepare<{ id: string }>(
          `SELECT j.id FROM json_each(?) AS asked
             JOIN jobs j ON j.id = asked.value
            WHERE EXISTS (
              SELECT 1 FROM turn_records t
               WHERE t.gateway_id = j.gateway_id AND t.chat_id = j.chat_id AND t.started_at > j.ended_at
                 AND (t.cause IS NULL OR json_extract(t.cause, '$.via') = 'edit') AND NOT (t.status = 'done' AND t.model IS NULL))`,
        )
        .all(JSON.stringify(ids))
        .map((row) => row.id),
    );
  }

  /** The work of a helper's or an asked agent's job, step by step. */
  workOf(job: JobAt): JobWork {
    const asking = job.turnId ? this.db.prepare<{ session_id: string }>("SELECT session_id FROM turn_records WHERE id = ?").get(job.turnId)?.session_id : undefined;
    const own = this.db
      .prepare<{ id: string; reply: string; started_at: number }>(
        `SELECT id, reply, started_at FROM turn_records
          WHERE session_id > ? AND session_id < ? AND json_extract(cause, '$.job') = ? AND json_extract(cause, '$.update') IS NULL
          ORDER BY started_at DESC LIMIT 1`,
      )
      .get(...childSessionsOf(asking ?? sessionIdFor(job)), job.id);
    const as = job.ask ? { via: "ask_agent", by: job.ask.agent } : { via: "delegate", by: job.agentId };
    return {
      ...(own ? { turnId: own.id, said: own.reply } : {}),
      steps: own ? stepsOfTurn(this.db, own.id) : [],
      waited: job.turnId ? stepsWaitedOn(this.db, job.turnId, { ...as, from: job.startedAt, to: own?.started_at ?? Number.MAX_SAFE_INTEGER }) : [],
    };
  }
}
