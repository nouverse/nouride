/**
 * A turn's clock in a chat (`pipeline/turn-clock.ts`), and what becomes of the turn it stops.
 *
 * A coding CLI's one prompt may be hours of work. Its turn in a chat was stopped an hour after it began, in the middle
 * of its steps, while the same work in a mission went on: the hour is of silence, wherever the turn is.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ChatMessage, LoadedAgent, Tool } from "@nouride/shared";
import type { ExecutorDeps, TurnBrain, TurnRequest, TurnResult } from "@/modules/llm/executor/types.ts";
import { droppedNotice } from "@/modules/pipeline/messages.ts";
import { envelope } from "../helpers.ts";
import { HOUR, MINUTE, handClock } from "../hand-clock.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

const COMPACTION = { threshold: 1e9, limit: 1e9, totalLimit: 1e9, source: "test", summaryModel: "", summarizerWindow: 0 };
const ON_A_CLI = '[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\n';

/** A coding CLI's turn, held open by the test: it takes a step or says something when told, and ends when told or stopped. */
interface CliTurn {
  req: TurnRequest;
  stopped: () => boolean;
  step: () => Promise<void>;
  /** Words before a step, which go to the chat as a message of their own where they are offered to it. */
  say: (words: string) => Promise<void>;
  end: (words: string) => void;
  die: (error: Error) => void;
}

/** A coding CLI's runner, which hands its turn back as one: stopped, that is an ordinary result with what it said so far. */
function standInCli(turns: CliTurn[]) {
  const runnerFor = (_agent: LoadedAgent, d: ExecutorDeps): TurnBrain => ({
    run: (req) =>
      new Promise<TurnResult>((resolve, reject) => {
        const told: string[] = [];
        let out = 0;
        let calls = 0;
        const over = (last?: string) => {
          const whole = [...told, ...(last ? [last] : [])].join("\n\n");
          const turn: ChatMessage[] = [req.userMessage, ...(whole ? [{ role: "assistant" as const, content: whole, timestamp: Date.now() }] : [])];
          const text = last ?? (out === told.length ? (told.at(-1) ?? "") : told.slice(out).join("\n\n"));
          resolve({ text, ...(out > 0 ? { told: whole } : {}), messages: [...req.history, ...turn], turnMessages: turn, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: calls, iterations: 1, approvalsRefused: 0, toolSteps: Array.from({ length: calls }, () => ({ name: "Bash", ok: true })), stopReason: "stop", contextTokens: 0, truncated: false, compaction: COMPACTION, tokenScale: 1 });
        };
        req.signal?.addEventListener("abort", () => over(), { once: true });
        turns.push({
          req,
          stopped: () => req.signal?.aborted === true,
          step: async () => {
            const callId = `c${(calls += 1)}`;
            await d.onActivity?.("tool", "bun test", { callId, name: "Bash", like: "exec" });
            await d.onActivity?.("tool_done", "Bash ok", { callId, name: "Bash", error: false, outcome: "ok" });
          },
          say: async (words) => {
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

/** A chat with an agent on a coding CLI, its turns held by the test and its clock wound by hand. */
async function cliChat(options: BenchOptions = {}) {
  const turns: CliTurn[] = [];
  const clock = handClock();
  const { deps, ...rest } = options;
  const made = await pipelineBench({ agentToml: ON_A_CLI, ...rest, deps: { externalAgents: standInCli(turns), turnTimers: clock.timers, ...(deps as object | undefined) } });
  benches.push(made);
  made.pipeline.attach();
  const ask = async (id: string, text: string, over: Partial<Parameters<typeof envelope>[0]> = {}) => {
    const before = turns.length;
    made.gateway.receive(envelope({ id, text, timestamp: Date.now(), ...over }));
    await eventually(() => turns.length > before, 4_000, `the turn for ${id}`);
    return turns.at(-1)!;
  };
  return { made, clock, turns, ask };
}

const sent = (bench: Bench) => bench.gateway.sent.map((message) => message.text);
const recorded = (bench: Bench, messageId: string) =>
  bench.db.prepare<{ status: string; error: string | null }>("SELECT status, error FROM turn_records WHERE message_id = ?").get(messageId)!;

describe("a coding CLI's turn in a chat", () => {
  test("goes on past the hour while it takes steps, and is answered as any other", async () => {
    const { made, clock, ask } = await cliChat();
    const turn = await ask("m1", "port the whole suite");
    for (let i = 0; i < 4; i += 1) {
      clock.advance(50 * MINUTE);
      expect(turn.stopped()).toBe(false);
      // What an approval asked now may wait for, before the turn would be stopped: an hour from this step.
      await turn.step();
      expect(turn.req.deadlineAt).toBe(clock.timers.now() + HOUR);
    }
    turn.end("All of it is ported.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toContain("All of it is ported.");
    expect(recorded(made, "m1").status).toBe("done");
    // Nothing left to ring for a turn that is over.
    expect(clock.standing()).toBe(0);
  });

  test("is stopped an hour after its last step, not before", async () => {
    const { made, clock, ask } = await cliChat();
    const turn = await ask("m1", "port the whole suite");
    clock.advance(50 * MINUTE);
    await turn.step();
    clock.advance(59 * MINUTE);
    expect(turn.stopped()).toBe(false);
    clock.advance(MINUTE);
    expect(turn.stopped()).toBe(true);
    await made.pipeline.idle();
  });
});

describe("a turn of Nouride's own agent", () => {
  test("is stopped at its time, steps or not", async () => {
    const clock = handClock();
    let ran = 0;
    const slow: Tool = {
      requiresApproval: false,
      definition: { name: "slow", description: "takes a while", parameters: { type: "object", properties: {} } },
      execute: async () => ((ran += 1), clock.advance(40 * MINUTE), { content: "done", isError: false }),
    };
    const step = { toolCalls: [{ id: "c1", name: "slow", args: {} }] };
    const made = await pipelineBench({ turns: [step, step, step, step, { text: "Finished." }], agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["slow"]\n', deps: { turnTimers: clock.timers } });
    benches.push(made);
    made.pipeline.setTools(new Map([["slow", slow]]));
    made.pipeline.attach();
    made.gateway.receive(envelope({ id: "m1", text: "do it", timestamp: Date.now() }));
    await made.pipeline.idle();
    // The second step went past its hour.
    expect(ran).toBe(2);
    expect(sent(made).join("\n")).not.toContain("Finished.");
  });
});

describe("what waits behind a turn", () => {
  /** Nothing joins the running turn, and a message may wait a millisecond: each one here waits longer. */
  const impatient: BenchOptions["configure"] = (config) => {
    config.queue.steer = false;
    config.queue.queueTimeoutMs = 1;
  };

  test("is answered however long it waited, where the turn was a coding CLI's: that has no longest time", async () => {
    const { made, turns, ask } = await cliChat({ configure: impatient });
    const first = await ask("m1", "port the whole suite");
    made.gateway.receive(envelope({ id: "m2", text: "and the docs", timestamp: Date.now() }));
    await eventually(() => made.inbox.open(Date.now() + 1).some((row) => row.envelope.text === "and the docs"), 4_000, "the second message waiting");
    first.end("Ported.");
    await eventually(() => turns.length === 2, 4_000, "the message that waited, taken");
    turns[1]!.end("Docs too.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toContain("Docs too.");
  });

  test("is let go past its time behind any other agent's, and said", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const made = await pipelineBench({
      turns: [{ text: "Ported." }, { text: "Docs too." }],
      configure: impatient,
      fetch: (scripted) => (async (...args: Parameters<typeof fetch>) => (await held, scripted(...args))) as typeof fetch,
    });
    benches.push(made);
    made.pipeline.attach();
    made.gateway.receive(envelope({ id: "m1", text: "port the whole suite", timestamp: Date.now() }));
    await eventually(() => made.turns.runningForChat("telegram:main", "chat-1").length === 1, 4_000, "the first turn");
    made.gateway.receive(envelope({ id: "m2", text: "and the docs", timestamp: Date.now() }));
    await eventually(() => made.inbox.open(Date.now() + 1).some((row) => row.envelope.text === "and the docs"), 4_000, "the second message waiting");
    release();
    await made.pipeline.idle();
    expect(made.requests).toHaveLength(1);
    expect(sent(made).join("\n")).not.toContain("Docs too.");
    expect(sent(made)).toContain(droppedNotice("timeout")!);
  });
});

describe("a scheduled run on a coding CLI", () => {
  const job = {
    id: "job_report", name: "report", agentId: "nouva", session: "isolated", trigger: { kind: "cron", expr: "0 7 * * *" },
    payload: { kind: "agentTurn", message: "send the daily report" }, target: { gatewayId: "telegram:main", chatId: "chat-1" }, delivery: { mode: "none" }, enabled: true,
  };
  const run = (made: Bench) => made.pipeline.cronExecutors().runTurn({ job, session: { gatewayId: "telegram:main", chatId: "cron:job_report" }, message: "send the daily report", signal: new AbortController().signal } as never);

  test("has the same clock: stopped when it takes no step for an hour, not when it is long", async () => {
    const { made, clock, turns } = await cliChat();
    const long = run(made);
    await eventually(() => turns.length === 1, 4_000, "the run");
    for (let i = 0; i < 3; i += 1) {
      clock.advance(50 * MINUTE);
      await turns[0]!.step();
    }
    expect(turns[0]!.stopped()).toBe(false);
    turns[0]!.end("The report.");
    expect((await long).text).toBe("The report.");
    expect(clock.standing()).toBe(0);

    const silent = run(made);
    await eventually(() => turns.length === 2, 4_000, "the next run");
    clock.advance(HOUR);
    expect(turns[1]!.stopped()).toBe(true);
    await silent;
  });
});

describe("a turn that began long before it was cut", () => {
  test("is read back all the same: one a coding CLI answers began hours before", async () => {
    const { made } = await cliChat();
    const now = Date.now();
    const chat = { sessionId: "nouva:telegram:main:chat-1", agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1", senderId: "user-1" };
    const began = (id: string, finish: Parameters<typeof made.turns.finish>[1]) => {
      const turn = made.turns.begin({ ...chat, messageId: id, prompt: id });
      made.turns.finish(turn, finish);
      made.db.prepare("UPDATE turn_records SET started_at = ? WHERE id = ?").run(now - 9 * HOUR, turn);
      return turn;
    };
    const cut = began("m1", { status: "interrupted", error: "the daemon restarted while this turn was running" });
    const promised = began("m2", { status: "failed", error: "the model is not responding", retryPromised: true });
    const held = began("m3", { status: "failed", error: "at its limit", retryPromised: true, retryAt: now + HOUR });
    const ids = (turns: { id: string }[]) => turns.map((turn) => turn.id).sort();
    const since = now - MINUTE;
    expect(ids(made.turns.interruptedSince(since))).toEqual([cut]);
    expect(ids(made.turns.interruptedBetween(since, now + MINUTE))).toEqual([cut]);
    expect(ids(made.turns.retryPromisedSince(since))).toEqual([promised, held].sort());
    expect(ids(made.turns.heldSince(since))).toEqual([held]);
    expect(ids(made.turns.failedSince(since))).toEqual([promised, held].sort());
  });
});
