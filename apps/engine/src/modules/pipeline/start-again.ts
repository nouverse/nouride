/**
 * An ask or a helper a restart cut off, started again at boot — once.
 *
 * A job the restart killed was marked interrupted and its agent woken to say so and offer to ask again
 * (`jobs/ask-wake-text.ts`, `jobs/helper-wake-text.ts`): nothing went on by itself. Now each is started again, as the
 * same agent with the same task, in the chat that started it, handed its log to where it stopped and told to check what
 * is done before doing anything again (`jobs/again-text.ts`). Its row keeps the job it starts again, and that is what
 * holds the "once": a job that is itself a second try, cut off again, takes the road it always took, and its agent tells
 * the person.
 *
 * On the conditions a turn a restart cut off is taken up on (`restart-resume.ts`): its work stopped within the last
 * quarter of an hour, by its log's last line, since a daemon down longer was stopped on purpose or something is wrong.
 * Not a background command (`exec`): a process is not a turn, and a command run twice is the very thing this guards
 * against. Not where it cannot run as it did: its agent gone or off, its connection gone, or no room for it under the
 * agent's one limit (`[delegate] max_background`) or the day's spend. Each of those is told as before.
 */

import { createLogger, sessionIdFor, type ToolContext } from "@nouride/shared";
import { statFile } from "@nouride/runtime";
import type { JobCompletion, JobRecord } from "@/modules/jobs/jobs.store.ts";
import type { StartedAgain } from "@/modules/jobs/again-text.ts";
import { startAsk } from "./background-ask.ts";
import { startBackgroundHelper } from "./background-helper.ts";
import { INBOX_FRESH_MS } from "./inbox.store.ts";
import type { TurnContext } from "./turn-context.ts";

const log = createLogger("pipeline.start-again");

/** Whether a job the restart cut off is started again: a helper or an ask, a first try, stopped within the window. */
export function mayStartAgain(job: Pick<JobRecord, "kind" | "status" | "again">, cutAt: number, now: number): boolean {
  if (job.kind === "command" || job.status !== "interrupted" || job.again) return false;
  return now - cutAt <= INBOX_FRESH_MS;
}

/** When its work stopped: its log's last line, or its start when it wrote none. */
function cutAtOf(job: Pick<JobRecord, "logPath" | "startedAt">): number {
  return Math.max(job.startedAt, statFile(job.logPath)?.mtimeMs ?? 0);
}

/**
 * Start it again, or say it was not: then its agent is woken about the interruption, as before. Synchronous, so the
 * boot's caller decides at once which of the two each job gets.
 */
export function startAgain(ctx: TurnContext, { job, tail }: JobCompletion, now = Date.now()): boolean {
  const cutAt = cutAtOf(job);
  if (!mayStartAgain(job, cutAt, now)) return false;
  const at = contextOf(ctx, job);
  if (!at) return false;
  const again: StartedAgain = { job: job.id, log: tail, ranMs: Math.max(0, cutAt - job.startedAt) };
  const started = job.kind === "ask" ? askAgain(ctx, job, at, again) : helperAgain(ctx, job, at, again);
  if (started) log.info("started again a job a restart cut off", { job: job.id, started, kind: job.kind, agent_id: job.agentId, chat_id: job.chatId });
  else log.info("a job a restart cut off could not start again; its agent is told", { job: job.id, kind: job.kind, agent_id: job.agentId });
  return started !== null;
}

/** The ask again, moved to the background as it starts: its answer wakes the agent that asked, as the first one's would. */
function askAgain(ctx: TurnContext, job: JobRecord, at: ToolContext, again: StartedAgain): string | null {
  const asked = job.ask;
  if (!asked || !ctx.deps.registry.enabled().some((agent) => agent.config.id === asked.agent)) return null;
  const started = startAsk(ctx, { to: asked.agent, from: job.agentId, task: asked.task, ctx: at, again }, true);
  if ("refused" in started) return null;
  const moved = started.run.detach();
  return "job" in moved ? moved.job : null;
}

/** The helper again, with the brief it had. */
function helperAgain(ctx: TurnContext, job: JobRecord, at: ToolContext, again: StartedAgain): string | null {
  if (!job.brief) return null;
  const started = startBackgroundHelper(ctx, { brief: job.brief, ctx: at, again });
  return "started" in started ? started.started.id : null;
}

/**
 * The call's context the job was started from, made again from its row: its agent, its chat and the person its turn
 * answered, the agent's own folders. Null where that cannot be: the agent gone or off, or its connection gone.
 */
function contextOf(ctx: TurnContext, job: JobRecord): ToolContext | null {
  const agent = ctx.deps.registry.enabled().find((one) => one.config.id === job.agentId);
  const gateway = ctx.deps.gateways.get(job.gatewayId);
  if (!agent || !gateway) return null;
  const { shared, own } = ctx.workspaceFor(job.agentId);
  return {
    agentId: job.agentId,
    sessionId: sessionIdFor({ agentId: job.agentId, gatewayId: job.gatewayId, chatId: job.chatId }),
    chatId: job.chatId,
    ...(job.turnId ? { turnId: job.turnId } : {}),
    gateway: gateway.platform,
    gatewayId: job.gatewayId,
    senderId: job.senderId ?? "",
    chatType: ctx.chatTypes.of(job.gatewayId, job.chatId) ?? "dm",
    workspaceDir: shared,
    agentDir: agent.dir,
    workspaceRoots: [shared, own, agent.dir, ...agent.config.workspaceRoots],
    ownFolders: [shared, own, ...agent.config.workspaceRoots],
    privateDir: own,
    signal: new AbortController().signal,
  };
}
