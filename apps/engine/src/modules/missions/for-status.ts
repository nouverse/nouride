/** What an agent's missions say of the agent itself: the counts its status is read from (`pipeline/agent-status.ts`). */

import { openQuestion } from "./asking.ts";
import { isDraft } from "./drafts.ts";
import { seenAs, type Mission } from "./types.ts";

export interface ForStatus {
  /** Queued, running, checking, or waiting to try its model again by itself. */
  atWork: number;
  /** Waiting for a person: a question, stuck, a limit, its result to accept. One that asked and works on is in both. */
  waiting: number;
  /** Paused by somebody. It waits on nobody: counted as waiting, two pauses hid an agent's work for days. */
  paused: number;
}

/**
 * One agent's open missions, counted. One waiting on an approval is in none of the three, since the approval counts it,
 * nor is a draft: it waits for someone to start it, and is nothing a person owes.
 */
export function forStatus(open: readonly Mission[]): ForStatus {
  const counts: ForStatus = { atWork: 0, waiting: 0, paused: 0 };
  for (const mission of open) {
    if (mission.waitKind === "approval" || isDraft(mission)) continue;
    if (mission.status === "waiting" && mission.waitKind === "paused") counts.paused += 1;
    else if (seenAs(mission.status) === "working" || mission.waitKind === "retry") {
      counts.atWork += 1;
      if (openQuestion(mission)) counts.waiting += 1;
    } else counts.waiting += 1;
  }
  return counts;
}
