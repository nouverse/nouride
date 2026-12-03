/**
 * What a conversation waits on, as the chat's strip draws it: the agents and helpers its turns asked and wait on
 * (`pipeline/waited.ts`), then the background jobs started there. The live reads of a conversation and of a room hand
 * these (`routes/chat.ts`).
 */

import type { RunningJob, WaitState } from "@nouride/wire";
import { goalLine } from "@/modules/tools/builtins/delegate-brief.ts";
import type { ControlDeps } from "./types.ts";

/** What one conversation waits on: the asks and helpers its turns wait for, then its background jobs, the oldest first. */
export function runningJobs(
  deps: ControlDeps, sessionId: string,
  /**
   * Who and where, from the turn, for a conversation whose session is not stored yet.
   *
   * A new conversation's session is written when its first turn ends. Looked up by session alone,
   * every job that first turn started was invisible until the turn finished — so the strip "appeared
   * out of nowhere" exactly when the agent stopped, and only in new conversations.
   */
  fallback?: { agentId: string; gatewayId: string; chatId: string },
): RunningJob[] {
  const session = deps.sessions?.find(sessionId) ?? fallback;
  if (!session) return [];
  return waitedOn(deps, session.gatewayId, session.chatId, [session.agentId]);
}

/**
 * The same question for a room: every member's running jobs in this chat.
 *
 * A room has no single session to look up, and a job belongs to the agent that started it. Asked per
 * member and filtered on the chat, so a build one agent started from Discord does not appear in a
 * dashboard room that happens to contain it — the same scoping the per-session version does, said
 * once per member.
 */
export function roomJobs(deps: ControlDeps, gatewayId: string, chatId: string, members: string[]): RunningJob[] {
  return waitedOn(deps, gatewayId, chatId, members);
}

/**
 * The strip's rows for one chat: what its turns wait on (`waited.ts`), then the jobs of `agents` started there. Scoped
 * to the chat, not the agent: a build started from Discord is not this chat's business, and showing it here would make
 * every window claim every job. An asked agent, or a helper's agent, with an approval waiting in this chat needs you.
 */
function waitedOn(deps: ControlDeps, gatewayId: string, chatId: string, agents: string[]): RunningJob[] {
  const asking = new Set((deps.approvals?.pending() ?? []).filter((request) => request.chatId === chatId).map((request) => request.agentId));
  const state = (agentId: string, ended?: "done" | "failed"): WaitState => ended ?? (asking.has(agentId) ? "needs you" : "working");
  const waited = (deps.pipeline?.waitedIn(gatewayId, chatId) ?? []).map((work): RunningJob => ({
    id: work.id,
    command: work.kind === "ask" ? `ask ${work.agentId}: ${work.task}` : `helper: ${work.task}`,
    startedAt: work.startedAt,
    kind: work.kind,
    agentId: work.agentId,
    task: work.task,
    state: state(work.agentId, work.state === "working" ? undefined : work.state),
    waited: true,
  }));
  const jobs = agents.flatMap((agentId) =>
    (deps.jobs?.running(agentId) ?? [])
      .filter((job) => job.gatewayId === gatewayId && job.chatId === chatId)
      // `kind`, so the strip can say a helper is one — its `command` is its goal.
      .map((job): RunningJob => {
        const worker = job.ask?.agent ?? (job.kind === "helper" ? job.agentId : undefined);
        const task = job.ask?.task ?? (job.brief ? goalLine(job.brief) : undefined);
        return {
          id: job.id,
          command: job.command,
          startedAt: job.startedAt,
          kind: job.kind,
          ...(worker ? { agentId: worker, state: state(worker) } : {}),
          ...(task ? { task } : {}),
        };
      }),
  );
  return [...waited, ...jobs];
}
