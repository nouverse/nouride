/**
 * What an agent is doing right now, as `/status` carries it, and the few words that say it: the same in the chat's
 * status and in `nouride agents`. How it is worked out is the daemon's (`pipeline/agent-status.ts`).
 */

import { plural } from "./text.ts";

export type AgentActivity = "waiting" | "working" | "asleep" | "idle";

export interface AgentStatus {
  activity: AgentActivity;
  /** The conversations it has a turn running in. */
  working: { gatewayId: string; chatId: string }[];
  /** Its background jobs running: commands and helpers, and a command its coding CLI left running (0.8.15). */
  jobs: number;
  /** Its missions at work, between their turns too (0.8.15). */
  missions: number;
  /** Its missions waiting for a person: a question (one it asked and works on beside, too), stuck, a limit, a result to accept. */
  missionsWaiting: number;
  /** Its missions somebody paused: they wait on nobody, and say nothing of what the agent does. */
  missionsPaused: number;
  /** Its approvals waiting on a person. */
  waiting: number;
  /** Why it could not work if asked, or null. */
  unavailable: string | null;
  /** When the oldest of the turns it has running began, in milliseconds, or null with none running: for how long it has worked. */
  workingSince: number | null;
  /** When its last turn ended, or null with none on record: since when it has had nothing to do. */
  lastWorkedAt: number | null;
}

/**
 * The status in a few words, the same in `/status` and `nouride agents`: "working (in 2 chats, 1 job)", and after it what
 * waits for a person meanwhile and what is paused: "working (1 job) · 1 approval waiting for you · 2 missions paused".
 */
export function describeStatus(status: AgentStatus): string {
  const count = (n: number, one: string) => `${n} ${plural(n, one)}`;
  const waits = [status.waiting > 0 ? count(status.waiting, "approval") : "", status.missionsWaiting > 0 ? count(status.missionsWaiting, "mission") : ""].filter(Boolean).join(", ");
  const detail =
    status.activity === "waiting"
      ? ` (${waits})`
      : status.activity === "working"
        ? ` (${[status.working.length > 0 ? `in ${count(status.working.length, "chat")}` : "", status.jobs > 0 ? count(status.jobs, "job") : "", status.missions > 0 ? count(status.missions, "mission") : ""].filter(Boolean).join(", ")})`
        : "";
  const word = status.activity === "waiting" ? "waiting for you" : status.activity;
  const besides = [
    status.activity !== "waiting" && waits ? `${waits} waiting for you` : "",
    status.missionsPaused > 0 ? `${count(status.missionsPaused, "mission")} paused` : "",
    status.unavailable ? `unavailable: ${status.unavailable}` : "",
  ].filter(Boolean);
  return [`${word}${detail}`, ...besides].join(" · ");
}
