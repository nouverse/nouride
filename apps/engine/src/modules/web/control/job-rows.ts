/**
 * The rows of Helpers (`GET /jobs`), and one of them whole (`GET /jobs/:id`): what agents handed to each other or left
 * running, as its page says it. A job's own row knows what it was given and how it ended; what a person asks of it is
 * around it, and is read here once for every page that says it:
 *
 * - **What came of it**: a helper's or an asked agent's last words, and for a command what its agent said when it ended,
 *   which was in a chat and nowhere near the job.
 * - **What it says so far**, while it runs.
 * - **Whether somebody should look**: it waits for a person, or it did not get to its end. One rule clears it: somebody
 *   has written since, in the chat it reported to or to its agent from its own page. A mission and an automation say how
 *   theirs ended on their own page.
 * - **Who stopped it**, in words for whoever reads.
 * - **What an agent's coding CLI left running**, which Nouride did not start and has no job of (`left-running.ts`): a row
 *   while it runs. The number on an agent's card is counted from these same rows.
 */

import { readHeadBytes } from "@nouride/runtime";
import { clip, type AgentStatus } from "@nouride/shared";
import type { BackgroundJob, BackgroundJobDetail, JobStep } from "@nouride/wire";
import type { ActivityKind } from "@/commons/activity.ts";
import { cronJobOfChat } from "@/modules/cron/session.ts";
import { DEADLINE } from "@/modules/jobs/deadline.ts";
import type { JobSnapshot } from "@/modules/jobs/jobs.store.ts";
import { logLines } from "@/modules/jobs/wake-text.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { asksForJob } from "@/modules/pipeline/agent-status.ts";
import { logLine } from "@/modules/pipeline/background-turn.ts";
import { cliLeftId, type CliCommandLeft } from "@/modules/pipeline/brain.ts";
import { blockedBy, isBlocked } from "@/modules/tools/handoff.ts";
import type { TurnStep } from "@/modules/turns/turns.store.ts";
import { newestOf, openingOf } from "./opening-words.ts";
import type { ControlDeps } from "./types.ts";
import { mayOpen, Spoke, type Reader } from "./whose.ts";

type JobDeps = Pick<ControlDeps, "jobs" | "backgroundTurns" | "externalAgents" | "approvals" | "registry" | "sessions" | "rooms" | "roomMessages" | "cron" | "missions" | "pipeline">;

/** How much of what a job was given a list carries: a brief and a script are thousands of characters, and the list is polled. */
const LISTED = 500;
/** How much of an answer is read to find its first paragraph, and of one being written its newest. */
const READ_FOR_WORDS = 4_000;
/** The most of what came of a command that its page is sent. */
const TOLD_WHOLE = 60_000;
/** What its page shows of a command's output, in place: the log has the rest. */
const PRINTED = { chars: 6_000, lines: 12 };
/** One step's line on its page: the log has it whole. */
const STEP_LINE = 600;
/** How much of a log is read for what it begins with (`beganWith`). */
const LOG_HEAD_BYTES = 128_000;

/**
 * Whether the reader may read of this job: whoever may open its chat (`whose.ts`), since its command and what it printed
 * are part of that conversation. One the daemon started for no chat is everyone's; what a coding CLI left running that
 * may be any chat's is an admin's alone.
 */
export function readsJob(deps: JobDeps, reader: Reader, job: Pick<BackgroundJob, "gatewayId" | "chatId" | "cli">, spoke?: Spoke): boolean {
  if (reader.everyone) return true;
  if (!job.gatewayId || !job.chatId) return job.cli === undefined;
  return mayOpen(deps, reader, { gatewayId: job.gatewayId, chatId: job.chatId, openedBy: deps.sessions?.openerOfChat(job.gatewayId, job.chatId) }, spoke);
}

/** What an agent's coding CLI left running, as a row: no log, no stop, and nothing left of it once it ends. */
function cliRow(left: CliCommandLeft): BackgroundJob {
  const helper = left.helper !== undefined;
  return {
    id: cliLeftId(left),
    agentId: left.agentId,
    gatewayId: left.place?.gatewayId ?? "",
    chatId: left.place?.chatId ?? "",
    command: helper ? `helper: ${left.line}` : left.line,
    kind: helper ? "helper" : "command",
    ...(helper ? { brief: { goal: left.line } } : {}),
    cli: left.cli,
    cwd: "",
    status: "running",
    pid: null,
    exitCode: null,
    startedAt: left.startedAt ?? Date.now(),
    endedAt: null,
    logBytes: 0,
    logUpdatedAt: null,
    processAlive: true,
  };
}

const cliRows = (deps: JobDeps, agentId?: string): BackgroundJob[] => (deps.externalAgents?.leftNow(agentId) ?? []).map(cliRow);

/**
 * What each agent is doing, as `/status` tells one account: the number of its background jobs is a link to them, so it
 * counts those the account may read. That the agent is at work is said either way.
 */
export function doingFor(deps: JobDeps, reader: Reader): (agentId: string) => AgentStatus {
  const spoke = new Spoke(deps, reader);
  return (agentId) => {
    const doing = deps.pipeline.agentStatus(agentId);
    if (reader.everyone || doing.jobs === 0) return doing;
    const running = [...(deps.jobs?.runningWith(agentId) ?? []), ...cliRows(deps, agentId)];
    return { ...doing, jobs: running.filter((job) => readsJob(deps, reader, job, spoke)).length };
  };
}

/** What an ended job leaves to a person: an answer it waits for, a look at why it did not get to its end, or nothing. */
function leaves(job: JobSnapshot): "answer" | "look" | null {
  // A stop is somebody's own word, and a mission's or an automation's end is said on its page.
  if (job.status === "running" || job.status === "killed" || !job.gatewayId || !job.chatId || job.gatewayId === MISSION_GATEWAY_ID || cronJobOfChat(job.chatId) !== null) return null;
  if (job.report && (job.report.status === "requires_human" || isBlocked(job.report.summary))) return "answer";
  return job.status === "succeeded" ? null : "look";
}

/** The address of one job's page, as a message written there names it (`OpenPage.path`). */
const ITS_PAGE = /^[^?#]*\/jobs\/([^/?#]+)/;

/**
 * A person wrote to an agent, from a page: where that is the page of one of its jobs, they have answered it. The chat it
 * reported to may be one nobody can write in from here, a Telegram one.
 */
export function wroteFrom(deps: JobDeps, reader: Reader, agentId: string, path: string | undefined): void {
  const id = ITS_PAGE.exec(path ?? "")?.[1];
  const job = id ? deps.jobs?.getSnapshot(id) : undefined;
  if (job?.agentId === agentId && readsJob(deps, reader, job)) deps.jobs?.keepAnswered(job.id);
}

/** Who stopped it, in words that follow "Stopped by": whom the stop was asked by, as it was written down (`JobStore.kill`). */
function stopperOf(deps: JobDeps, reader: Reader, by: string): string {
  if (by === DEADLINE) return "its time limit";
  if (by === "cli") return "the command line";
  if (by === "/stop") return "/stop in its chat";
  if (by.startsWith("mission ")) return "its mission";
  const agent = /^agent (\S+)/.exec(by)?.[1];
  if (agent) return deps.registry.get(agent)?.config.displayName ?? agent;
  return by === reader.username ? "you" : by;
}

/** Each job as its page says it, with what is around all of them read once. `whole`: one job's page, nothing cut. */
async function said(deps: JobDeps, reader: Reader, jobs: readonly JobSnapshot[], whole: boolean): Promise<BackgroundJob[]> {
  const ended = jobs.filter((job) => job.status !== "running");
  const again = new Map(jobs.flatMap((job) => (job.again ? [[job.again, job.id] as const] : [])));
  const written = deps.backgroundTurns?.writtenSince(ended.filter((job) => leaves(job) !== null).map((job) => job.id)) ?? new Set<string>();
  const told = deps.backgroundTurns?.told(ended.filter((job) => job.kind === "command").map((job) => job.id), READ_FOR_WORDS);
  const saying = ended.length < jobs.length ? deps.backgroundTurns?.saying(READ_FOR_WORDS) : undefined;
  const asking = ended.length < jobs.length ? (deps.approvals?.pending() ?? []) : [];
  const cut = (text: string) => (whole ? text : clip(text, LISTED));

  const soFar = async (job: JobSnapshot): Promise<string> =>
    job.kind === "command" ? clip(logLines((await deps.jobs?.tail(job.id, PRINTED.chars)) ?? "").at(-1) ?? "", LISTED) : newestOf(saying?.get(job.id) ?? "");

  return await Promise.all(
    jobs.map(async (job): Promise<BackgroundJob> => {
      const running = job.status === "running";
      const left = job.answeredAt !== undefined || written.has(job.id) ? null : leaves(job);
      const next = again.get(job.id);
      const asks = running && asking.some((request) => asksForJob(request, job));
      const answer = told?.get(job.id);
      const now = running ? await soFar(job) : "";
      return {
        id: job.id,
        agentId: job.agentId,
        gatewayId: job.gatewayId,
        chatId: job.chatId,
        command: cut(job.command),
        kind: job.kind,
        cwd: job.cwd,
        status: job.status,
        pid: job.pid,
        exitCode: job.exitCode,
        startedAt: job.startedAt,
        endedAt: job.endedAt,
        logBytes: job.logBytes,
        logUpdatedAt: job.logUpdatedAt,
        processAlive: job.processAlive,
        service: job.service,
        turnId: job.turnId,
        brief: job.brief && (whole ? job.brief : { goal: cut(job.brief.goal) }),
        ask: job.ask && { agent: job.ask.agent, task: cut(job.ask.task) },
        report: job.report && (whole ? job.report : { ...job.report, summary: openingOf(blockedBy(job.report.summary) ?? job.report.conclusion ?? job.report.summary), conclusion: undefined }),
        ...(job.title ? { title: job.title } : {}),
        ...(asks || left === "answer" ? { needsYou: true } : {}),
        ...(asks || (left !== null && next === undefined) ? { look: true } : {}),
        ...(answer ? { told: openingOf(answer) } : {}),
        ...(now ? { soFar: now } : {}),
        ...(job.stoppedBy ? { stoppedBy: stopperOf(deps, reader, job.stoppedBy) } : {}),
        ...(next ? { startedAgain: next } : {}),
      };
    }),
  );
}

/** The rows a reader may read, the newest first, what a coding CLI left running before them: those `agentId` has a part in, or every agent's. */
export async function listJobs(deps: JobDeps, reader: Reader, options: { agentId?: string; limit?: number; all?: boolean }): Promise<BackgroundJob[]> {
  const spoke = new Spoke(deps, reader);
  const { agentId, ...most } = options;
  const jobs = (deps.jobs?.listSnapshots({ ...(agentId ? { with: agentId } : {}), ...most }) ?? []).filter((job) => readsJob(deps, reader, job, spoke));
  return [...cliRows(deps, agentId).filter((job) => readsJob(deps, reader, job, spoke)), ...(await said(deps, reader, jobs, false))];
}

/** One job's row, nothing cut, or null where there is none of that id for this reader. */
export async function jobRow(deps: JobDeps, reader: Reader, id: string): Promise<BackgroundJob | null> {
  const job = deps.jobs?.getSnapshot(id);
  return job && readsJob(deps, reader, job) ? (await said(deps, reader, [job], true))[0]! : null;
}

/** One job whole, or null where there is none of that id for this reader. */
export async function jobWhole(deps: JobDeps, reader: Reader, id: string): Promise<BackgroundJobDetail | null> {
  const left = cliRows(deps).find((job) => job.id === id);
  if (left) return readsJob(deps, reader, left) ? { job: left, steps: [] } : null;
  const job = deps.jobs?.getSnapshot(id);
  if (!job || !readsJob(deps, reader, job)) return null;
  const [row] = await said(deps, reader, [job], true);
  // The job that started it again is another row: looked for only where a restart cut this one off.
  const next = job.status === "interrupted" ? deps.jobs?.list({ agentId: job.agentId, all: true }).find((one) => one.again === id)?.id : undefined;
  const { look: _look, ...taken } = row!;
  const detail = { job: next ? { ...taken, startedAgain: next } : row! };
  if (job.kind === "command") {
    const told = deps.backgroundTurns?.told([id], TOLD_WHOLE).get(id);
    const printed = logLines((await deps.jobs?.tail(id, PRINTED.chars)) ?? "").slice(-PRINTED.lines).join("\n");
    return { ...detail, steps: [], ...(told ? { told } : {}), ...(printed ? { printed } : {}) };
  }
  const work = deps.backgroundTurns?.workOf(job);
  const waited = work ? await itsOwn(job, work.waited) : [];
  // One that was stopped, or cut off, handed nothing back: what it had written by then is in its turn.
  if (work?.said && job.status !== "running" && !job.report?.summary) detail.job = { ...detail.job, soFar: clip(work.said, TOLD_WHOLE) };
  return { ...detail, ...(work?.turnId ? { turnId: work.turnId } : {}), steps: [...waited, ...(work?.steps ?? [])].map(stepShown) };
}

/** A step as the page is sent it: numbered on from the first, whichever turn's row it is, its line cut. */
const stepShown = ({ at, kind, text, callId, name, about, error, outcome, page }: TurnStep, index: number): JobStep => ({
  seq: index + 1,
  at,
  kind,
  text: clip(text, STEP_LINE),
  ...(callId ? { callId } : {}),
  ...(name ? { name } : {}),
  ...(about ? { about: clip(about, STEP_LINE) } : {}),
  ...(error === undefined ? {} : { error }),
  ...(outcome ? { outcome } : {}),
  ...(page ? { page } : {}),
});

/**
 * Of the steps taken while its turn was waited on, this job's own. An asked agent's are marked as its. A helper's are
 * marked as its parent's, which any other helper that turn waited on beside it is too: its log begins with its own, each
 * line once for each time it did that. What came of a call goes with the call: "Read ok" is a line of both their logs.
 */
async function itsOwn(job: JobSnapshot, waited: readonly TurnStep[]): Promise<TurnStep[]> {
  if (job.kind === "ask" || waited.length === 0) return [...waited];
  const began = await beganWith(job.logPath);
  const calls = new Set<string>();
  return waited.filter((step) => {
    if (step.callId && step.kind === "tool_done") return calls.delete(step.callId);
    if (step.callId && step.kind === "waiting") return calls.has(step.callId);
    const line = startOf(logLine(step.kind as ActivityKind, step.text) ?? "");
    const left = began.get(line) ?? 0;
    if (left === 0) return false;
    began.set(line, left - 1);
    if (step.callId) calls.add(step.callId);
    return true;
  });
}

/** Enough of a line to know it by: its first line, as long as a step's text is kept whole. */
const startOf = (line: string): string => (line.split("\n")[0] ?? "").slice(0, 200);

/** The lines a job's log begins with, up to where its own turn began, and how often each is there: what it had done by then. */
async function beganWith(logPath: string): Promise<Map<string, number>> {
  const head = new TextDecoder().decode(await readHeadBytes(logPath, LOG_HEAD_BYTES).catch(() => new Uint8Array()));
  const lines = head.split("\n").map((line) => line.replace(/^\d\d:\d\d:\d\d /, ""));
  const own = lines.findIndex((line) => line.startsWith("· its turn is "));
  const times = new Map<string, number>();
  for (const line of (own < 0 ? lines : lines.slice(0, own)).map(startOf)) times.set(line, (times.get(line) ?? 0) + 1);
  return times;
}
