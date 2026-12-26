/**
 * What a conversation has running or waiting, as the chat's strip draws it: the agents and helpers its turns asked and
 * wait on, the background work started there, the missions that report to it, and a count of what its agents have
 * running elsewhere. The live reads of a conversation and of a room hand these (`routes/chat.ts`).
 *
 * What is listed is the pipeline's reading (`pipeline/running-here.ts`), the one `/status` says in a chat. This adds
 * what only a route knows: who asks, and so which rows they may not stop.
 */

import type { RunningHere, RunningJob } from "@nouride/wire";
import { runningIn } from "@/modules/pipeline/running-here.ts";
import { atLeast, type Principal } from "@/modules/users/auth.ts";
import type { ControlDeps } from "./types.ts";
import { thingOfMission, thingsFor } from "./whose.ts";

/**
 * How long a mission that ended stays in its chat's strip, marked done, failed or stopped: it was at work there a moment
 * ago, and gone at once it read as never having been. Its notice in the chat and Work say it after.
 */
const ENDED_SHOWN_MS = 60 * 60_000;

/** What one conversation has running: what its turns wait for, its background jobs, then its missions, the oldest first. */
export function runningJobs(
  deps: ControlDeps, principal: Principal, sessionId: string,
  /**
   * Who and where, from the turn, for a conversation whose session is not stored yet.
   *
   * A new conversation's session is written when its first turn ends. Looked up by session alone,
   * every job that first turn started was invisible until the turn finished — so the strip "appeared
   * out of nowhere" exactly when the agent stopped, and only in new conversations.
   */
  fallback?: { agentId: string; gatewayId: string; chatId: string },
): RunningHere {
  const session = deps.sessions?.find(sessionId) ?? fallback;
  // A side question being answered is no row of the strip: said apart, and of a conversation that has no session or
  // turn yet too, so the page that sent it knows an answer is on its way (`RunningHere.aside`).
  const aside = deps.pipeline?.asideIn(sessionId) ? { aside: true as const } : {};
  if (!session) return { jobs: [], ...aside };
  const waiting = deps.pipeline?.messagesWaiting(session) ?? [];
  const foldedInto = deps.pipeline?.messagesFolded(session.gatewayId, session.chatId) ?? {};
  return {
    ...runningFor(deps, principal, session.gatewayId, session.chatId, [session.agentId]),
    ...aside,
    ...(waiting.length > 0 ? { waiting } : {}),
    ...(Object.keys(foldedInto).length > 0 ? { foldedInto } : {}),
  };
}

/**
 * The same question for a room: every member's running jobs in this chat.
 *
 * A room has no single session to look up, and a job belongs to the agent that started it. Asked per
 * member and filtered on the chat, so a build one agent started from Discord does not appear in a
 * dashboard room that happens to contain it — the same scoping the per-session version does, said
 * once per member.
 */
export function roomJobs(deps: ControlDeps, principal: Principal, gatewayId: string, chatId: string, members: string[]): RunningHere {
  return runningFor(deps, principal, gatewayId, chatId, members);
}

/**
 * The strip's rows for one chat, each marked where its Stop would be refused, so the page draws no button that does
 * nothing. The routes decide, and this asks as they do: an account that only reads stops nothing (`guard.ts`), and a
 * mission is stopped by whoever may change it (`routes/missions.ts`). A job and a wait are stopped by whoever may open
 * their chat, which the reader of this answer does.
 */
function runningFor(deps: ControlDeps, principal: Principal, gatewayId: string, chatId: string, agents: string[]): RunningHere {
  const { rows, elsewhere } = runningIn(
    { waitedIn: (gateway, chat) => deps.pipeline?.waitedIn(gateway, chat) ?? [], jobs: deps.jobs, missions: deps.missions, approvals: deps.approvals, cliLeft: (gateway, chat) => deps.externalAgents?.leftIn(gateway, chat) ?? [] },
    { gatewayId, chatId, agents, endedFor: ENDED_SHOWN_MS },
  );
  const writes = atLeast(principal, "operator");
  const changes = (missionId: string): boolean => {
    const mission = deps.missions?.get(missionId);
    return mission ? thingsFor(deps, principal).changes(thingOfMission(mission)) : false;
  };
  const stops = (row: RunningJob): boolean => writes && (row.kind !== "mission" || changes(row.id));
  return { jobs: rows.map((row) => (stops(row) ? row : { ...row, stoppable: false as const })), ...(elsewhere > 0 ? { elsewhere } : {}) };
}
