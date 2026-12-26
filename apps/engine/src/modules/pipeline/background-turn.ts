/**
 * What a turn working in the background has, whichever kind it is — a helper `delegate` started there (0.7.15,
 * `background-helper.ts`), or another agent's turn an `ask_agent` moved there (0.7.19, `background-ask.ts`).
 *
 * Nobody is watching either of them, so the same three things hold: each step is a line of its job's log, a stop it
 * did not ask for is said as the stop it was, and a question it puts to a person says whose work it is.
 */

import type { ActivityKind } from "@/commons/activity.ts";
import type { ApprovalGate } from "@/modules/tools/approval.ts";
import type { SubAgentHandoff } from "@/modules/tools/handoff.ts";
import { goalLine } from "@/modules/tools/builtins/delegate-brief.ts";

/** One step as a line of the job's log: what it called, what came back, what it waited on. Thinking is not a step. */
export function logLine(kind: ActivityKind, text: string): string | null {
  switch (kind) {
    case "thinking":
    case "reasoning":
    case "output":
      return null;
    case "tool":
      return `→ ${text}`;
    case "tool_done":
      return `  ${text}`;
    case "waiting":
      return `⏸ ${text}`;
    default:
      return `· ${text}`;
  }
}

/** The abort reason of a turn that took no step for as long as one may (`turn-clock.ts`), told from one past its longest time. */
export const SILENT = "silent";

/** What stopped a turn, by the reason its signal carries, as the agent that asked for the work reads it. */
function whyStopped(why: unknown): string {
  if (why === SILENT) return "it went too long without a step and was stopped before it finished";
  if (why === "deadline") return "it ran out of time before it finished";
  return why === "shutdown" ? "a restart stopped it before it finished" : "it was stopped before it finished";
}

/** A turn stopped before it could say anything: incomplete, with what stopped it — its clock, a restart, or a stop. */
export function stopped(agentId: string, startedAt: number, why: unknown): SubAgentHandoff {
  return {
    agentId,
    status: "incomplete",
    summary: "",
    files: [],
    spills: [],
    metrics: { toolCalls: 0, steps: 0, ms: Math.max(0, Date.now() - startedAt) },
    reason: whyStopped(why),
  };
}

/** What a handoff is told of how its turn ended: whether it was stopped, and what stopped it (`HandoffSource`). */
export function stoppedBy(signal: AbortSignal): { aborted: boolean; why?: string } {
  return signal.aborted ? { aborted: true, why: whyStopped(signal.reason) } : { aborted: false };
}

/** The model's words inside a question's quotes: one line, short, and unable to close them. */
export function quotable(words: string): string {
  return goalLine({ goal: words }, 80).replace(/"/g, "'");
}

/**
 * Who a helper's question is from, once it works in the background: nobody is watching it, and a question with no name on
 * it reads as the parent asking. The goal is the model's words, in a question a person answers: one line, short, and
 * unable to close its own quotes.
 */
export function helperAsking(jobId: string, goal: string): string {
  return `a background task (${jobId}: "${quotable(goal)}") wants to run this`;
}

/**
 * The approval gate, saying whose work a question is for — `who()`, when it has an answer, put in front of the reason,
 * which every surface shows and the row keeps. Read per question: an ask says it only once it is in the background.
 * `askedBy`: the agent that asked for the work, whose chat it is asked in (`ApprovalAsk.askedBy`).
 */
export function sayingWho(gate: ApprovalGate, who: () => string | null, askedBy?: string): ApprovalGate {
  return {
    get available() {
      return gate.available;
    },
    ...(gate.canAsk ? { canAsk: () => gate.canAsk!() } : {}),
    // What a question showed, for a tool whose write depends on it (`persona`): dropped here, a write a person approved
    // went ahead without the check that the file is still the one they were shown.
    ...(gate.previewOf ? { previewOf: (id: string) => gate.previewOf!(id) } : {}),
    pending: (agentId) => gate.pending(agentId),
    expireAll: (agentId, chat) => gate.expireAll(agentId, chat),
    request: (ask) => {
      const said = who();
      return gate.request({ ...ask, ...(askedBy ? { askedBy } : {}), ...(said ? { reason: ask.reason ? `${said}: ${ask.reason}` : said } : {}) });
    },
  };
}
