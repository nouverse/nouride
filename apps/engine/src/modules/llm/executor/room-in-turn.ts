/**
 * Room made when a turn's own steps fill the window: its oldest are summed up in one model call, and the turn goes on
 * from the notes and its newest steps (`llm/summarize-steps.ts`).
 *
 * Asked before every request, after old tool output was cleared, and it is the summing up that decides there is
 * nothing to do: under the line that starts it, a turn that never fills the window makes no such call. What the model
 * holds afterwards is what the journal holds too, so a turn cut off by a restart is closed into one a request can
 * carry again.
 */

import { createLogger, type ChatMessage } from "@nouride/shared";
import { formatTokens } from "@/modules/hooks/format.ts";
import { sumUpOldSteps } from "@/modules/llm/summarize-steps.ts";
import type { TurnCeilings, TurnPlan } from "./prepare.ts";
import { keptOf } from "./turn-only.ts";
import { TRIM_TO_SHARE, type ExecutorDeps, type TurnRequest } from "./types.ts";

const log = createLogger("llm.executor");

/**
 * How it went: `failed` is not asked for again in the same turn, and one that was done says what it left
 * (`left`, in the estimator's tokens), which the next one is held against.
 */
export type RoomInTurn = "failed" | "none" | { left: number };

/**
 * The line the working set has to pass before its steps are summed up again.
 *
 * The line it started at, where the last summing-up brought the set under its target: the stretch between the two is
 * what the turn then works in. Where it could not, because what fills the window came before the turn and no notes
 * on its steps reach that, the set is over the line again with the very next step, and it was summed up before every
 * request for a request no smaller. So the next one waits until the set has grown by that stretch again.
 */
export function startLine(line: number, target: number, last: RoomInTurn): number {
  return typeof last === "object" ? Math.max(line, last.left + (line - target)) : line;
}

export async function roomInTurn(o: {
  deps: Pick<ExecutorDeps, "onActivity">;
  req: TurnRequest;
  plan: Pick<TurnPlan, "summarizer">;
  /** What is sent, changed in place: the same list the loop appends to. */
  working: ChatMessage[];
  /** How many of its messages came before the turn's own. */
  turnStart: number;
  ceilings: TurnCeilings;
  /** How the turn's last asking went: `startLine`. */
  last: RoomInTurn;
}): Promise<RoomInTurn> {
  const { req, plan, working, ceilings } = o;
  // The line a summary is asked for at, which is the trim's own unless the window leaves that one next to nothing
  // (`ceilingsAt`), and how far under it the set is brought, by the trim's share.
  const line = ceilings.compaction.threshold;
  const target = Math.floor(line * TRIM_TO_SHARE);
  const say = (text: string, detail: Record<string, unknown>) => void o.deps.onActivity?.("compact", text, detail);
  try {
    // What is the turn's alone is summed up as the line the conversation keeps of it: a summary is kept, and is read by
    // whoever speaks next. Summed up, the turn goes on without those results and can ask for them again.
    const room = await sumUpOldSteps(working.map(keptOf), o.turnStart, {
      provider: plan.summarizer.provider,
      model: plan.summarizer.model,
      summarizerWindow: ceilings.compaction.summarizerWindow,
      startTokens: startLine(line, target, o.last),
      fitTokens: target,
      ...(req.signal ? { signal: req.signal } : {}),
      onStart: ({ steps, tokens }) => say(`context full: summing up ${steps} earlier step(s) of this turn, ~${formatTokens(tokens)} tokens`, { phase: "start", tokens }),
    });
    // Nothing to do now: what an earlier summing-up of this turn left still holds the next one's line.
    if (!room) return o.last;
    working.splice(0, working.length, ...room.messages);
    // The journal holds what the model now holds: closed for a restart, the turn is one a request can carry again.
    req.journal?.rewritten(working.slice(o.turnStart));
    say(`summed up ${room.steps} earlier step(s) of this turn, now ~${formatTokens(room.tokens)} tokens`, { phase: "done", tokens: room.tokens });
    return { left: room.tokens };
  } catch (err) {
    // A stop or a deadline cut the summary short: the loop's own check ends the turn. Anything else is said, and the
    // turn goes on as it is: it may still fit, and failing it here would be failing it for tidying up.
    if (!req.signal?.aborted) {
      log.warn("summing up a running turn's steps failed", { agent_id: req.agent.config.id, turn_id: req.turnId, error: String(err), model: plan.summarizer.model });
      say("could not sum up this turn's earlier steps: carrying on as it is", { phase: "failed" });
    }
    return "failed";
  }
}
