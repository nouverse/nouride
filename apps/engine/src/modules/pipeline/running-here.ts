/**
 * What one conversation has running or waiting, a row each: the agents and helpers its turns asked and wait on
 * (`waited.ts`), the background work started from it (a command, a server, a helper, an ask), what an agent's coding CLI
 * left running in it past its answer, and the missions that report to it. And how many more things the same agents
 * have running from other conversations, as a number.
 *
 * One reading for both places that say it: the strip over the dashboard chat's message box (the live reads,
 * `web/control/chat-waits.ts`) and `/status` on every platform (`hooks/builtins/running.ts`). Two readings would
 * drift: a server listed in one and a plain command in the other, a mission counted in one and missing from the other.
 *
 * Scoped to the chat, not the agent: a build started from Discord is not this chat's business, and showing it here
 * would make every window claim every job. Another chat's work is counted and never named, since a command line or a
 * goal can hold what that chat said.
 */

import { oneLine } from "@nouride/shared";
import type { MissionRowState, RunningJob, WaitState } from "@nouride/wire";
import type { JobRecord, JobsPort } from "@/modules/jobs/jobs.store.ts";
import { openQuestion } from "@/modules/missions/asking.ts";
import { isDraft } from "@/modules/missions/drafts.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import { retryAt } from "@/modules/missions/decide.ts";
import { workedMs } from "@/modules/missions/page.ts";
import { isFinal, type Mission } from "@/modules/missions/types.ts";
import { goalLine } from "@/modules/tools/builtins/delegate-brief.ts";
import { cliLeftId, type CliCommandLeft } from "./brain.ts";
import type { WaitedWork } from "./waited.ts";

/** Where each kind is read from. One that is absent has nothing: a process without background jobs, or without missions. */
export interface RunningSources {
  waitedIn?: ((gatewayId: string, chatId: string) => readonly WaitedWork[]) | undefined;
  jobs?: Pick<JobsPort, "running" | "isService"> | undefined;
  missions?: Pick<Missions, "forChat" | "openFor" | "retryAttempt" | "queuedFor" | "now"> | undefined;
  approvals?: { pending(): readonly { agentId: string; chatId: string }[] } | undefined;
  /** What the agents' coding CLIs left running in a chat (`ExternalBrains.leftIn`). */
  cliLeft?: ((gatewayId: string, chatId: string) => readonly CliCommandLeft[]) | undefined;
}

export interface RunningIn {
  /** What the turns wait on first, then the jobs, then the missions: each the oldest first. */
  rows: RunningJob[];
  /** What `agents` have running from other conversations: their jobs, and their missions at work. */
  elsewhere: number;
}

/**
 * `endedFor`: how long a mission that ended stays among the rows, with its end as its state: the dashboard's strip,
 * where it was at work a moment ago. `/status` lists what runs, and passes none.
 *
 * `about`: the mission a chat was opened to ask about, from its page. How it stands is at the head of that chat, so it is
 * not counted as something else that runs: over the one mission at work, the strip said "1 running from other chats".
 */
export function runningIn(from: RunningSources, at: { gatewayId: string; chatId: string; agents: readonly string[]; endedFor?: number; about?: string | null }): RunningIn {
  const here = (one: { gatewayId: string; chatId: string }) => one.gatewayId === at.gatewayId && one.chatId === at.chatId;
  // An asked agent, or a helper's agent, with an approval waiting in this chat needs the person.
  const asking = new Set((from.approvals?.pending() ?? []).filter((request) => request.chatId === at.chatId).map((request) => request.agentId));
  const state = (agentId: string, ended?: "done" | "failed"): WaitState => ended ?? (asking.has(agentId) ? "needs you" : "working");
  const waited = (from.waitedIn?.(at.gatewayId, at.chatId) ?? []).map((work): RunningJob => ({
    id: work.id,
    command: work.kind === "ask" ? `ask ${work.agentId}: ${work.task}` : `helper: ${work.task}`,
    startedAt: work.startedAt,
    kind: work.kind,
    agentId: work.agentId,
    task: work.task,
    state: state(work.agentId, work.state === "working" ? undefined : work.state),
    waited: true,
  }));
  const store = from.jobs;
  const jobs = store ? at.agents.flatMap((agentId) => store.running(agentId)) : [];
  const kept = from.missions;
  const now = kept?.now() ?? 0;
  const shown = (mission: Mission) => !isFinal(mission.status) || (at.endedFor !== undefined && mission.endedAt !== null && now - mission.endedAt < at.endedFor);
  const missions = (kept?.forChat(at.gatewayId, at.chatId) ?? []).filter(shown);
  // A job started in a mission's own conversation is that mission's work: the mission is what is listed and counted.
  const jobsElsewhere = jobs.filter((job) => !here(job) && job.gatewayId !== MISSION_GATEWAY_ID).length;
  const missionsElsewhere = at.agents.flatMap((agentId) => from.missions?.openFor(agentId) ?? []).filter((mission) => !here(mission) && mission.id !== at.about && runs(mission)).length;
  return {
    rows: [
      ...waited,
      ...(store ? jobs.filter(here).map((job) => jobRow(job, store.isService(job.id), state)) : []),
      ...(from.cliLeft?.(at.gatewayId, at.chatId) ?? []).filter((left) => at.agents.includes(left.agentId)).map(cliRow),
      ...missions.map((mission) => missionRow(mission, kept!, now)).sort((a, b) => a.startedAt - b.startedAt),
    ],
    elsewhere: jobsElsewhere + missionsElsewhere,
  };
}

/**
 * A command a coding CLI left running: its own, not a job of Nouride's, so nothing here stops it. It ends by itself, or
 * with its CLI, and its row opens what is known of it on the Helpers page. A helper the CLI started itself, at work in
 * its background, is a helper's row by what it was started for, as much the CLI's own.
 */
function cliRow(left: CliCommandLeft): RunningJob {
  const own = { startedAt: left.startedAt ?? Date.now(), agentId: left.agentId, cli: left.cli, stoppable: false } as const;
  if (left.helper !== undefined) return { id: cliLeftId(left), command: `helper: ${left.line}`, kind: "helper", task: left.line, state: "working", ...own };
  return { id: cliLeftId(left), command: left.line, kind: "command", ...own };
}

/** A background job's row. `kind`, so the strip can say a helper is one: its `command` is its goal. */
function jobRow(job: JobRecord, service: boolean, state: (agentId: string) => WaitState): RunningJob {
  const worker = job.ask?.agent ?? (job.kind === "helper" ? job.agentId : undefined);
  const task = job.ask?.task ?? (job.brief ? goalLine(job.brief) : undefined);
  return {
    id: job.id,
    command: job.command,
    startedAt: job.startedAt,
    kind: job.kind,
    ...(worker ? { agentId: worker, state: state(worker) } : {}),
    ...(task ? { task } : {}),
    ...(service ? { service: true } : {}),
  };
}

/**
 * A mission's row: its name as its page says it (its title; its goal on one line where it has none), since it started,
 * and whether it waits for a person. Every wait but the one for its model to answer again, and a pause, is a person's
 * to end. A draft is neither at work nor owed an answer: it is marked as one and given no state. With it, how it stands
 * in the strip's own marks and the clock the strip draws, from the daemon's own times: the page's clock ran from when
 * it opened, and a paused mission's went on counting.
 */
function missionRow(mission: Mission, missions: Pick<Missions, "retryAttempt" | "queuedFor">, now: number): RunningJob {
  const stands = standingOf(mission);
  const triesAt = stands === "held up" ? retryAt(mission, missions.retryAttempt(mission.id)) : null;
  const queuedFor = stands === "queued" ? missions.queuedFor(mission.id) : null;
  return {
    id: mission.id,
    command: mission.title.trim() || oneLine(mission.goal),
    startedAt: mission.startedAt ?? mission.createdAt,
    kind: "mission",
    agentId: mission.agentId,
    ...(isDraft(mission) ? { draft: true } : { state: stands === "needs you" ? "needs you" : "working" }),
    mission: {
      state: stands,
      ...(mission.startedAt !== null ? { workedMs: workedMs(mission, now) } : {}),
      ...(triesAt !== null ? { retryInMs: Math.max(0, triesAt - now) } : {}),
      ...(queuedFor ? { queuedFor } : {}),
      ...(openQuestion(mission) ? { asks: true } : {}),
    },
  };
}

/**
 * Whether it goes on by itself, as the count's "running" says: at work, or trying its model again. The rest wait for
 * somebody, or for their turn: in the chat beside a mission's own page, the one that asked its reader was counted.
 */
function runs(mission: Mission): boolean {
  const stands = standingOf(mission);
  return stands === "working" || stands === "held up";
}

/** Which of the strip's marks a mission takes. Checking its work is at work; a wait to follow another, a person's. */
function standingOf(mission: Mission): MissionRowState {
  if (isDraft(mission)) return "draft";
  switch (mission.status) {
    case "queued":
      return "queued";
    case "waiting":
      return mission.waitKind === "paused" ? "paused" : mission.waitKind === "retry" ? "held up" : "needs you";
    case "done":
    case "failed":
    case "stopped":
      return mission.status;
    default:
      return "working";
  }
}
