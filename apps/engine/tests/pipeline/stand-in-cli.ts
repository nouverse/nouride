/**
 * A coding CLI's turns, held open by a test: each takes a step or says something when told, and ends when told, when it
 * dies, or when it is stopped. In the runner's place (`external-agents/runner.ts`), so a test of the pipeline decides
 * what the CLI does and when.
 */

import type { ChatMessage, LoadedAgent } from "@nouride/shared";
import type { ExecutorDeps, TurnBrain, TurnRequest, TurnResult } from "@/modules/llm/executor/types.ts";

/** A pack answered by a coding CLI. */
export const ON_A_CLI = '[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\n';

const COMPACTION = { threshold: 1e9, limit: 1e9, totalLimit: 1e9, source: "test", summaryModel: "", summarizerWindow: 0 };

export interface CliTurn {
  req: TurnRequest;
  stopped: () => boolean;
  step: () => Promise<void>;
  /** Words of the answer as it is written, with nothing else said of them. */
  write: (words: string) => void;
  /** Words before a step, which go to the chat as a message of their own where they are offered to it. */
  say: (words: string) => Promise<void>;
  end: (words: string) => void;
  die: (error: Error) => void;
}

/**
 * A coding CLI's runner, for the agents whose pack names one: it hands its turn back as the real one does, so one that
 * is stopped is a result with what it said so far, marked as paused where its turn is not to go on.
 */
export function standInCli(turns: CliTurn[]) {
  const runnerFor = (agent: LoadedAgent, d: ExecutorDeps): TurnBrain | null => agent.config.external === undefined ? null : ({
    run: (req) =>
      new Promise<TurnResult>((resolve, reject) => {
        const told: string[] = [];
        let out = 0;
        let calls = 0;
        let writing = "";
        // Stopped, it has what it was writing as well: nobody was sent that yet.
        const over = (last = writing.trim()) => {
          const said = [...told, ...(last ? [last] : [])];
          const whole = said.join("\n\n");
          const turn: ChatMessage[] = [req.userMessage, ...(whole ? [{ role: "assistant" as const, content: whole, timestamp: Date.now() }] : [])];
          const text = said.slice(out).join("\n\n") || (told.at(-1) ?? "");
          resolve({ text, ...(out > 0 ? { told: whole } : {}), messages: [...req.history, ...turn], turnMessages: turn, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: calls, iterations: 1, approvalsRefused: 0, toolSteps: Array.from({ length: calls }, () => ({ name: "Bash", ok: true })), stopReason: "stop", contextTokens: 0, truncated: false, compaction: COMPACTION, tokenScale: 1, ...(req.pause?.() === true ? { paused: true } : {}) });
        };
        if (req.signal?.aborted) return over();
        req.signal?.addEventListener("abort", () => over(), { once: true });
        turns.push({
          req,
          stopped: () => req.signal?.aborted === true,
          step: async () => {
            const callId = `c${(calls += 1)}`;
            await d.onActivity?.("tool", "bun test", { callId, name: "Bash", like: "exec" });
            await d.onActivity?.("tool_done", "Bash ok", { callId, name: "Bash", error: false, outcome: "ok" });
          },
          write: (words) => ((writing += words), d.onText?.(words)),
          say: async (words) => {
            writing = "";
            told.push(words);
            d.onText?.(words);
            if ((await d.onPreamble?.(words, { own: true })) === true) out = told.length;
          },
          end: (words) => (d.onText?.(words), over(words)),
          die: reject,
        });
      }),
  });
  return { runnerFor };
}
