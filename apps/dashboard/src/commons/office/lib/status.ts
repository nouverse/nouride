/**
 * Where an agent's cat is, from its status: the Office and Home's agents read it the same way.
 */

import type { AgentSummary } from "@nouride/wire";
import { agentState, needsWords, statesOf } from "@/commons/components/agents/agent-status-badge";
import type { Status } from "./layout";

/** Whether an agent could not work if asked, read as its pill reads it: the cat the room draws the alert over. */
export function cannotWork(agent: Pick<AgentSummary, "activity" | "state">): boolean {
  return agentState(agent).state === "unavailable";
}

/** Whether something of its waits for a person, whatever else it does: the room draws the question over its cat then. */
export function waitsForYou(agent: Pick<AgentSummary, "activity" | "state">): boolean {
  return statesOf(agent).includes("waiting");
}

/** "1 needs you", for a cat whose status says something else; empty where it says so already, or nothing waits. */
export function besidesSaid(agent: Pick<AgentSummary, "activity" | "state">): string {
  const { needs } = agentState(agent);
  return needs ? `, ${needsWords(needs)}` : "";
}

export function statusOf(agent: Pick<AgentSummary, "activity" | "state">): Status {
  const activity = agent.activity?.activity;
  if (activity === "working" || activity === "waiting" || activity === "asleep") return activity;
  // One that cannot work (its pack failed or is off, its CLI not signed in, no key) is in bed, not on the sofa: it is
  // not there to be asked. The alert over it tells it from one put to sleep; why stays on its card and in its label.
  if (cannotWork(agent)) return "asleep";
  if (activity === "idle") return "idle";
  return agent.state === "paused" ? "asleep" : "idle";
}
