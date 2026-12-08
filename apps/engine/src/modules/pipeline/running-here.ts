/**
 * What one conversation has running or waiting, a row each: the agents and helpers its turns asked and wait on
 * (`waited.ts`), the background work started from it (a command, a server, a helper, an ask), and the missions that
 * report to it. And how many more things the same agents have running from other conversations, as a number.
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
import type { RunningJob, WaitState } from "@nouride/wire";
import type { JobRecord, JobsPort } from "@/modules/jobs/jobs.store.ts";
import { isDraft } from "@/modules/missions/drafts.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import { isFinal, type Mission } from "@/modules/missions/types.ts";
import { goalLine } from "@/modules/tools/builtins/delegate-brief.ts";
import type { WaitedWork } from "./waited.ts";

/** Where each kind is read from. One that is absent has nothing: a process without background jobs, or without missions. */
export interface RunningSources {
  waitedIn?: ((gatewayId: string, chatId: string) => readonly WaitedWork[]) | undefined;
  jobs?: Pick<JobsPort, "running" | "isService"> | undefined;
  missions?: Pick<Missions, "forChat" | "openFor"> | undefined;
  approvals?: { pending(): readonly { agentId: string; chatId: string }[] } | undefined;
}

export interface RunningIn {
  /** What the turns wait on first, then the jobs, then the missions: each the oldest first. */
  rows: RunningJob[];
  /** What `agents` have running from other conversations: their jobs, and their missions that have started. */
  elsewhere: number;
}

export function runningIn(from: RunningSources, at: { gatewayId: string; chatId: string; agents: readonly string[] }): RunningIn {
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
  const missions = (from.missions?.forChat(at.gatewayId, at.chatId) ?? []).filter((mission) => !isFinal(mission.status));
  // A job started in a mission's own conversation is that mission's work: the mission is what is listed and counted.
  const jobsElsewhere = jobs.filter((job) => !here(job) && job.gatewayId !== MISSION_GATEWAY_ID).length;
  // A draft waits in the backlog for a start: nothing of it runs, so it is no part of what runs elsewhere.
  const missionsElsewhere = at.agents.flatMap((agentId) => from.missions?.openFor(agentId) ?? []).filter((mission) => !here(mission) && !isDraft(mission)).length;
  return {
    rows: [
      ...waited,
      ...(store ? jobs.filter(here).map((job) => jobRow(job, store.isService(job.id), state)) : []),
      ...missions.map(missionRow).sort((a, b) => a.startedAt - b.startedAt),
    ],
    elsewhere: jobsElsewhere + missionsElsewhere,
  };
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
 * and whether it waits for a person. Every wait but the one for its model to answer again is a person's to end. A
 * draft is neither at work nor owed an answer: it is marked as one and given no state.
 */
function missionRow(mission: Mission): RunningJob {
  return {
    id: mission.id,
    command: mission.title.trim() || oneLine(mission.goal),
    startedAt: mission.startedAt ?? mission.createdAt,
    kind: "mission",
    agentId: mission.agentId,
    ...(isDraft(mission) ? { draft: true } : { state: mission.status === "waiting" && mission.waitKind !== "retry" ? "needs you" : "working" }),
  };
}
