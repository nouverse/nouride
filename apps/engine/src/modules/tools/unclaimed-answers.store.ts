/**
 * Answers to approvals that arrived with nobody waiting: the turn that asked had stopped waiting, or a restart had ended
 * it. Each is the answer to that call, taken by the next identical one: once, and only within the window an approval is
 * good for. An "allow-always" that wrote a grant is never taken: the grant runs that call from then on.
 *
 * Marked on the request's row until a call takes it, with a digest of the call: the row has its arguments without the
 * credentials in them by then, and the call comes with them. Its agent is told of it by a message of the daemon's, which
 * waits behind the work that agent is at and is in no inbox: a restart meanwhile lost it, and a person who had pressed
 * Approve saw nothing come of it. The next process finds it by the mark (`left`), and tells the agent (`boot/durable.ts`).
 */

import { sha256Text, type SqliteDb } from "@nouride/runtime";
import type { ApprovalRequest } from "@nouride/shared";
import type { ApprovalOutcome } from "./approval.ts";
import { type ApprovalRow, rowExtras, toRequest } from "./approval-rows.ts";
import { callKey } from "./approvals-kept.ts";

interface Answer {
  id: string;
  outcome: ApprovalOutcome;
  at: number;
}

/** An answer its agent may not have been told of: to what, and by whom, in the words the agent is told it in. */
export interface LateAnswer {
  request: ApprovalRequest;
  by: string;
}

export class UnclaimedAnswers {
  /** By the call each answers: the digest of its `callKey`. */
  private readonly answers = new Map<string, Answer>();

  constructor(
    private readonly db: SqliteDb,
    private readonly windowMs: number,
    private readonly now: () => number,
  ) {}

  keep(call: string, id: string, outcome: ApprovalOutcome, by: string): void {
    for (const [key, answer] of this.answers) if (this.now() - answer.at >= this.windowMs) this.answers.delete(key);
    const digest = sha256Text(call);
    this.answers.set(digest, { id, outcome, at: this.now() });
    this.db.prepare("UPDATE approvals SET extras_json = json_set(COALESCE(extras_json, '{}'), '$.unclaimed', ?, '$.call', ?) WHERE id = ?").run(by, digest, id);
  }

  /** The answer to this call, taken: null when there is none, or it is older than the window. */
  take(call: string): Answer | null {
    const digest = sha256Text(call);
    const answer = this.answers.get(digest);
    if (!answer) return null;
    this.answers.delete(digest);
    this.db.prepare("UPDATE approvals SET extras_json = json_remove(extras_json, '$.unclaimed', '$.call') WHERE id = ?").run(answer.id);
    return this.now() - answer.at < this.windowMs ? answer : null;
  }

  /** What `/reset` and a deleted conversation take with them — `SqliteApprovalGate.expireAll`. */
  drop(agentId?: string, chat?: { gatewayId: string; chatId: string }): void {
    const dropped = this.db
      .prepare<{ id: string }>(
        `UPDATE approvals SET extras_json = json_remove(extras_json, '$.unclaimed', '$.call')
         WHERE json_valid(extras_json) AND json_extract(extras_json, '$.unclaimed') IS NOT NULL
           AND agent_id = COALESCE(?, agent_id) AND gateway = COALESCE(?, gateway) AND chat_id = COALESCE(?, chat_id)
         RETURNING id`,
      )
      .all(agentId ?? null, chat?.gatewayId ?? null, chat?.chatId ?? null);
    const ids = new Set(dropped.map((row) => row.id));
    for (const [key, answer] of this.answers) if (ids.has(answer.id)) this.answers.delete(key);
  }

  /** What the last process left unclaimed, each its call's again for the time it has left. Only an answered row is marked. */
  left(): LateAnswer[] {
    const rows = this.db
      .prepare<ApprovalRow>("SELECT * FROM approvals WHERE json_valid(extras_json) AND json_extract(extras_json, '$.unclaimed') IS NOT NULL ORDER BY resolved_at")
      .all();
    return rows.map((row) => {
      const request = toRequest(row);
      const { call, runs, unclaimed } = rowExtras(row) ?? {};
      // One answered just before the update that brought the digest has its arguments whole, and says it by them.
      const digest = call ?? sha256Text(callKey({ ...request, gatewayId: request.gateway, runs }));
      this.answers.set(digest, { id: request.id, outcome: outcomeOf(request), at: request.resolvedAt ?? 0 });
      return { request, by: unclaimed ?? "" };
    });
  }
}

/** An answered request, as the call it answers is told of it. */
function outcomeOf(request: ApprovalRequest): ApprovalOutcome {
  const by = request.resolvedBy ?? "";
  if (request.status === "denied") return { status: "denied", by };
  return { status: "approved", id: request.id, by, ...(request.decision ? { decision: request.decision } : {}) };
}
