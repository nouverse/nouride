/**
 * What an agent is doing right now (0.7.18) — the half of 0.8.0's agent status that needs nothing stored.
 *
 * The state `/status` carried was the pack's — `running`, `paused`, `error` — so an agent mid-answer, one stuck on a
 * question only a person can answer, and one with nothing to do all read `running`. This is worked out from what the
 * daemon already holds in memory: the turns running, the jobs running, the approvals waiting. Nothing is stored and
 * nothing is polled; a caller asks when it draws.
 *
 * The activity is what the agent does, and what waits on a person is counted beside it: `waiting` is only for one with
 * nothing else going on. It once won over `working`, so one open question hid all the work an agent did beside it, and
 * over `asleep`. A turn or a job stopped at an approval is not going on: an agent with nothing but that waits.
 * `unavailable` is not a status but a reason beside one (the agent could not work even if asked), so a fault is never
 * mistaken for a mode. `asleep` is the sleep mark, which the registry keeps.
 */

import { describeStatus, type AgentActivity, type AgentRuntimeStatus, type AgentStatus, type ApprovalRequest, type GatewayPresence } from "@nouride/shared";
import { isDirectChat } from "@/modules/gateways/app.ts";
import type { PipelineDeps } from "./deps.ts";

export { describeStatus };
export type { AgentActivity, AgentStatus };

export function agentStatus(input: {
  state: AgentRuntimeStatus;
  enabled: boolean;
  turns: readonly { gatewayId: string; chatId: string; startedAt?: number }[];
  /** What it has at work in the background: each a row of Helpers, which its card's number opens. */
  jobs: number;
  /** How many of those turns and jobs stand still until a person answers an approval. */
  held?: number;
  /** Its missions at work, those waiting for a person, and those somebody paused. */
  missions: { atWork: number; waiting: number; paused: number };
  waiting: number;
  /** Whether its model's provider holds a credential; null when that is not known. */
  credential: boolean | null;
  /** An external agent's (0.8.1): why its coding CLI cannot answer — not installed, not signed in — or null. */
  cli?: string | null;
  /** When its last turn ended, where that is known. */
  lastWorkedAt?: number | null;
}): AgentStatus {
  const unavailable = !input.enabled
    ? "switched off in its pack"
    : input.state === "error"
      ? "its pack failed to load"
      : input.cli
        ? input.cli
        : input.credential === false
          ? "its model's provider has no credential"
          : null;
  const activity: AgentActivity =
    input.turns.length + input.jobs - (input.held ?? 0) + input.missions.atWork > 0
      ? "working"
      : input.state === "paused"
        ? "asleep"
        : input.waiting > 0 || input.missions.waiting > 0
          ? "waiting"
          : "idle";
  // One entry per conversation: two turns in one chat — a reply and a job's wake-up — are one place.
  const working = [...new Map(input.turns.map((turn) => [`${turn.gatewayId}\u0000${turn.chatId}`, { gatewayId: turn.gatewayId, chatId: turn.chatId }])).values()];
  // For how long it has worked is counted from the oldest turn still running: a second chat does not start the count again.
  const started = input.turns.flatMap((turn) => (turn.startedAt === undefined ? [] : [turn.startedAt]));
  return {
    activity,
    working,
    jobs: input.jobs,
    missions: input.missions.atWork,
    missionsWaiting: input.missions.waiting,
    missionsPaused: input.missions.paused,
    waiting: input.waiting,
    unavailable,
    workingSince: started.length > 0 ? Math.min(...started) : null,
    lastWorkedAt: input.lastWorkedAt ?? null,
  };
}

/** What a bot shows of its agent (0.8.0): online while it works or waits for a person, idle, or do not disturb asleep. */
export function presenceFor(activity: AgentActivity): GatewayPresence {
  return activity === "asleep" ? "dnd" : activity === "idle" ? "idle" : "online";
}

type Asked = Pick<ApprovalRequest, "agentId" | "gateway" | "chatId" | "reason">;

/** Whether a job in the background stands still until a person answers this: the question says which job's it is (`background-turn.ts`). */
export function asksForJob(request: Pick<Asked, "chatId" | "reason">, job: { id: string; chatId: string | null }): boolean {
  return request.chatId === job.chatId && request.reason?.includes(job.id) === true;
}

/**
 * How many of an agent's turns and jobs are stopped at an approval of its own. A job's question is asked in the chat the
 * job reports to, where a turn may be at work: it stops that turn only where the job is what another agent asked of this
 * one, whose turn it is.
 */
function heldAt(agentId: string, asking: readonly Asked[], turns: readonly { gatewayId: string; chatId: string }[], jobs: readonly { id: string; chatId: string | null; ask?: { agent: string } | null }[]): number {
  const jobOf = (request: Asked) => jobs.find((job) => asksForJob(request, job));
  const stopsTurns = asking.filter((request) => {
    const job = jobOf(request);
    return !job || job.ask?.agent === agentId;
  });
  const turnsHeld = turns.filter((turn) => stopsTurns.some((request) => request.gateway === turn.gatewayId && request.chatId === turn.chatId)).length;
  return turnsHeld + jobs.filter((job) => asking.some((request) => asksForJob(request, job))).length;
}

/** What an agent is doing now, read from what the pipeline holds: `/status`'s line, and how a peer stands for another. */
export function statusOf(
  deps: Pick<PipelineDeps, "registry" | "providers" | "jobs" | "externalAgents" | "missionCommands" | "approvals">,
  running: readonly { agentId: string; gatewayId: string; chatId: string; answered?: boolean; startedAt?: number }[],
  agentId: string,
  /** When its last turn ended (`ActiveTurns.lastWorked`). */
  lastWorkedAt: number | null,
): AgentStatus {
  const agent = deps.registry.get(agentId);
  const provider = agent ? deps.providers.available().find((profile) => profile.name === agent.config.llm.provider) : undefined;
  // A turn past its answer only tidies up (its name, a compaction): the bar read at its end said "Working" under it.
  const turns = running.filter((turn) => turn.agentId === agentId && !turn.answered);
  const jobs = deps.jobs?.runningWith(agentId) ?? [];
  // Not what a connected app asks to do by itself as this agent: the app waits for that, and the agent does not.
  const asking = deps.approvals.pending(agentId).filter((request) => !isDirectChat(request.chatId));
  return agentStatus({
    state: deps.registry.status(agentId),
    enabled: agent?.config.enabled ?? false,
    turns,
    // What it started and what it was asked; and what its coding CLI left running, which is work too: Nix's `sleep 30`
    // showed it idle on the sofa. Not a command of a turn's still at work: the turn is counted.
    jobs: jobs.length + (deps.externalAgents?.leftNow?.(agentId).length ?? 0),
    missions: deps.missionCommands?.forStatus(agentId) ?? { atWork: 0, waiting: 0, paused: 0 },
    held: heldAt(agentId, asking, turns, jobs),
    waiting: asking.length,
    // An external agent answers on its CLI's sign-in, not its model profile's credential.
    credential: provider && !agent?.config.external ? provider.hasCredential : null,
    cli: agent?.config.external ? (deps.externalAgents?.unavailable?.(agentId) ?? null) : null,
    lastWorkedAt,
  });
}
