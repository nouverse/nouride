/**
 * `work` — what an agent can see and do about what it has running: its background jobs, its approvals, and the session
 * it is answering in. Answered by the daemon from its own tables, scoped to the calling agent: a job whose row is its
 * own (its `ask_agent` asks included), an approval it raised. Nothing here reads a config file, and nothing reaches
 * another agent's items: an id that is not the caller's reads as one that does not exist. Neither does what a connected
 * app asked to do by itself as the agent, which raised none of it.
 *
 * Before it, an agent that wanted to know how its job stood read `config.toml` for the control token and called the
 * API with it, or asked a person to look.
 *
 * Its missions were here too, and are `mission`'s now (`mission-own.ts`): a call by one of those actions is answered
 * with the action it became there. The session's own state was a tool of its own, `session_status`, sent with every
 * request for a question asked once in a long while.
 */

import { type ApprovalRequest, clip, type Tool, type ToolContext, type ToolResult } from "@nouride/shared";
import { isDirectChat } from "@/modules/gateways/app.ts";
import type { JobRecord, JobsPort } from "@/modules/jobs/jobs.store.ts";
import { describeApprovalParams } from "@/modules/pipeline/messages.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import type { LinkFor } from "@/modules/web/links.ts";

/** A session as the daemon keeps it: what `status` says. */
export interface SessionStatus {
  agent: string;
  model: string;
  provider: string;
  gateway: string;
  chatId: string;
  turns: number;
  contextTokens: number;
  toolNames: string[];
  /** When the current conversation began — reset by `/new` and the rollover. */
  startedAt?: number;
}

export interface WorkToolDeps {
  /** The daemon's clock, for how long ago a job started or an approval was asked. */
  now: () => number;
  jobs: Pick<JobsPort, "list" | "get" | "tail" | "kill">;
  approvals: Pick<SqliteApprovalGate, "pending" | "settled" | "get">;
  /** A dashboard link for this chat (`web/links.ts`): where an approval is answered. */
  linkFor?: LinkFor;
  /** Live facts of the session a call is made in. Absent where nothing keeps them: `status` then says so. */
  status?: (ctx: { agentId: string; chatId: string; gatewayId: string }) => SessionStatus | undefined;
}

const ACTIONS = ["jobs", "job", "kill", "approvals", "approval", "status"] as const;
type Action = (typeof ACTIONS)[number];

/** The actions that were a mission's here, and what each is on `mission` now. */
const NOW_MISSIONS: Readonly<Record<string, string>> = {
  missions: "list",
  mission: "show",
  start: "run",
  stop: "stop",
  pause: "pause",
  resume: "resume",
  answer: "answer",
  accept_outside: "accept_outside",
  tell: "tell",
};

const LISTED = 20;
/** How far back its answered approvals are looked for: a connected app's own stand between them. */
const LOOKED_AT = 200;
const raisedByIt = (request: Pick<ApprovalRequest, "chatId">): boolean => !isDirectChat(request.chatId);
const LOG_BYTES = 4_000;

function ok(content: string): ToolResult {
  return { content, isError: false };
}

function refused(content: string): ToolResult {
  return { content, isError: true };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function ago(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m ago` : `${minutes}m ago`;
}

function jobLine(job: JobRecord, now: number): string {
  const what = job.kind === "ask" && job.ask ? `ask ${job.ask.agent}: ${clip(job.ask.task, 100)}` : job.kind === "helper" && job.brief ? `helper: ${clip(job.brief.goal, 100)}` : clip(job.command, 100);
  return `${job.id} · ${job.kind} · ${job.status} · ${ago(job.startedAt, now)} · ${what}`;
}

/** The brief a job was given, whole — what a helper or an asked agent was told, to hold its report against. */
function jobBrief(job: JobRecord): string {
  if (job.kind === "ask" && job.ask) return `Asked ${job.ask.agent}:\n${job.ask.task}`;
  if (job.kind === "helper" && job.brief) {
    const { goal, context, constraints, deliverable } = job.brief;
    return [`Goal: ${goal}`, `Context: ${context}`, ...(constraints ? [`Constraints: ${constraints}`] : []), `Deliverable: ${deliverable}`].join("\n");
  }
  return `Command: ${job.command}\nIn: ${job.cwd}`;
}

function approvalLine(request: ApprovalRequest, now: number): string {
  const what = describeApprovalParams(request);
  const how = request.status === "pending" ? `pending, ${ago(request.requestedAt, now)}` : `${request.decision ?? request.status}${request.resolvedBy ? ` by ${request.resolvedBy}` : ""}, ${ago(request.resolvedAt ?? request.requestedAt, now)}`;
  return `${request.id} · ${request.tool}${what ? ` ${clip(what, 160)}` : ""} · ${how}`;
}

function approvalDetail(request: ApprovalRequest, now: number, answerAt: string | null): string {
  return [
    approvalLine(request, now),
    ...(answerAt ? [`Answer it: ${answerAt}`] : []),
    `Asked in: ${request.gateway} ${request.chatId}`,
    ...(request.reason ? [`Why it asked: ${request.reason}`] : []),
    `Parameters: ${JSON.stringify(request.params)}`,
  ].join("\n");
}

/**
 * The session a call is made in, as the daemon keeps it. A coding CLI keeps its own session, with its own model and
 * context: what the daemon holds of that conversation is none of them, so a call it makes is told where to look.
 */
function sessionSaid(deps: WorkToolDeps, ctx: ToolContext): ToolResult {
  if (ctx.lent) return refused("Your session is your coding CLI's own: its model and how full its context is are its to say, not Nouride's.");
  const status = deps.status?.({ agentId: ctx.agentId, chatId: ctx.chatId, gatewayId: ctx.gatewayId });
  if (!status) return refused("This session's state is not kept here.");
  return ok(
    [
      `Agent: ${status.agent}`,
      `Model: ${status.model} (${status.provider})`,
      `Chat: ${status.gateway}:${status.chatId}`,
      `Turns in context: ${status.turns} (~${status.contextTokens} tokens)`,
      `Tools: ${status.toolNames.join(", ") || "none"}`,
    ].join("\n"),
  );
}

export function createWorkTool(deps: WorkToolDeps): Tool {
  const now = () => deps.now();

  const ownJob = (id: string, ctx: ToolContext): JobRecord | ToolResult => {
    const job = id ? deps.jobs.get(id) : null;
    return job && job.agentId === ctx.agentId ? job : refused(id ? `No job ${id} of yours.` : "Name the job: `id`.");
  };

  const act = async (action: Action, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> => {
    const id = text(args.id);
    const by = `agent ${ctx.agentId}`;
    switch (action) {
      case "jobs": {
        const mine = deps.jobs.list({ agentId: ctx.agentId, limit: LISTED });
        return ok(mine.length === 0 ? "You have no background jobs." : mine.map((job) => jobLine(job, now())).join("\n"));
      }
      case "job": {
        const job = ownJob(id, ctx);
        if (!("id" in job)) return job;
        const log = await deps.jobs.tail(job.id, LOG_BYTES);
        const report = job.report ? `\nReport (${job.report.status}): ${job.report.summary}` : "";
        return ok(`${jobLine(job, now())}\n${jobBrief(job)}${report}\n--- log ---\n${log || "(empty)"}`);
      }
      case "kill": {
        const job = ownJob(id, ctx);
        if (!("id" in job)) return job;
        return deps.jobs.kill(job.id, by) ? ok(`Job ${job.id} stopped.`) : refused(`Job ${job.id} is not running (${job.status}).`);
      }
      case "approvals": {
        const pending = deps.approvals.pending(ctx.agentId).filter(raisedByIt);
        const settled = deps.approvals.settled({ agentId: ctx.agentId, limit: LOOKED_AT }).filter(raisedByIt).slice(0, LISTED);
        const lines = [
          pending.length > 0 ? "Pending:" : "Pending: none.",
          ...pending.map((request) => approvalLine(request, now())),
          settled.length > 0 ? "Answered:" : "Answered: none kept.",
          ...settled.map((request) => approvalLine(request, now())),
        ];
        return ok(lines.join("\n"));
      }
      case "approval": {
        const request = id ? deps.approvals.get(id) : null;
        if (!request || request.agentId !== ctx.agentId || !raisedByIt(request)) return refused(id ? `No approval ${id} of yours.` : "Name the approval: `id`.");
        // A call a mission parked is answered on its page; any other, on Overview.
        const askedOn: string = request.gateway;
        const answerAt = deps.linkFor?.(ctx, askedOn === MISSION_GATEWAY_ID ? { kind: "mission", id: request.chatId } : { kind: "overview" }) ?? null;
        return ok(approvalDetail(request, now(), answerAt));
      }
      case "status":
        return sessionSaid(deps, ctx);
    }
  };

  return {
    requiresApproval: false,
    definition: {
      name: "work",
      description:
        "What you have running, as the daemon knows it, and only yours: your background jobs (`ask_agent` asks included), the " +
        'approvals you raised, and this session. "jobs" lists jobs; "job" shows one with its brief and log; "kill" stops one. ' +
        '"approvals" lists pending and answered; "approval" shows one. "status" is this session: its model, its chat, its ' +
        "turns and how full its context is. Use this rather than reading config files or calling the API. Your missions are `mission`'s.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: [...ACTIONS] },
          id: { type: "string", description: "The job or approval id." },
        },
        required: ["action"],
      },
    },
    async execute(args, ctx) {
      const action = ACTIONS.find((one) => one === args.action);
      if (action) return await act(action, args, ctx);
      const moved = typeof args.action === "string" ? NOW_MISSIONS[args.action] : undefined;
      if (moved) return refused(`A mission is \`mission\`'s now: call \`mission\` with action "${moved}"${args.id ? " and the same `id`" : ""}. Nothing was done.`);
      return refused(`\`action\` is one of ${ACTIONS.join(", ")}.`);
    },
  };
}
