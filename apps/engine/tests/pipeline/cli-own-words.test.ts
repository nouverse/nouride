/**
 * What an external agent's CLI says by itself, between turns (0.8.6), as the pipeline carries it: the wake-up is a turn
 * of the agent's in its chat, through the queue, which its runner is told to read rather than prompt — and a turn the
 * agent answers for another, asked with `ask_agent`, says so, so what the CLI says there wakes no chat of its own.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { LoadedAgent } from "@nouride/shared";
import type { ExecutorDeps, TurnBrain, TurnRequest } from "@/modules/llm/executor/types.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

/** A coding CLI's runner that answers every turn of `ids` with `said`, keeping each request it was handed. */
function cli(ids: string[], said: string, seen: TurnRequest[]) {
  return {
    runnerFor: (agent: LoadedAgent, d: ExecutorDeps): TurnBrain | null =>
      ids.includes(agent.config.id)
        ? {
            run: async (req) => {
              seen.push(req);
              d.onText?.(said);
              const turn = [req.userMessage, { role: "assistant" as const, content: said, timestamp: Date.now() }];
              const compaction = { threshold: 1e9, limit: 1e9, totalLimit: 1e9, source: "test", summaryModel: "", summarizerWindow: 0 };
              return { text: said, messages: [...req.history, ...turn], turnMessages: turn, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 0, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction, tokenScale: 1 };
            },
          }
        : null,
  };
}

const COMPACTION = { threshold: 1e9, limit: 1e9, totalLimit: 1e9, source: "test", summaryModel: "", summarizerWindow: 0 };

/**
 * A coding CLI's runner whose turn writes `first`, runs a step, then `report` — handed on as `ExternalAgentRunner`
 * hands a CLI's messages on (`runner.test.ts`, "words it writes before a step"): the first offered as a message of its
 * own before the step, the turn's text what the chat was not given yet, and all of it told where some went out.
 */
function reporting(first: string, report: string, seen: TurnRequest[]) {
  return {
    runnerFor: (_agent: LoadedAgent, d: ExecutorDeps): TurnBrain | null => ({
      run: async (req) => {
        seen.push(req);
        d.onText?.(first);
        const said = (await d.onPreamble?.(first, { own: true })) === true;
        await d.onActivity?.("tool", "cat full.out", { callId: "c1", name: "Bash", like: "exec" });
        await d.onActivity?.("tool_done", "Bash ok", { callId: "c1", name: "Bash", error: false, outcome: "ok" });
        d.onText?.(`\n\n${report}`);
        const whole = `${first}\n\n${report}`;
        const turn = [req.userMessage, { role: "assistant" as const, content: whole, timestamp: Date.now() }];
        return { text: said ? report : whole, ...(said ? { told: whole } : {}), messages: [...req.history, ...turn], turnMessages: turn, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 1, iterations: 0, approvalsRefused: 0, toolSteps: [{ name: "Bash", ok: true }], stopReason: "stop", contextTokens: 0, truncated: false, compaction: COMPACTION, tokenScale: 1 };
      },
    }),
  };
}

describe("what a coding CLI says by itself (0.8.6)", () => {
  // Nix's Claude Code on the live box, once a test run it had left in the background ended: it read the
  // results, wrote the first line, checked two more things, then reported. Telegram had both in one bubble, the first
  // line 33 seconds after it was written: a turn the daemon starts had nothing to say a line before its answer with.
  const FIRST = "Hasil matriksnya udah keluar. Gw cek dua hal kecil dulu sebelum laporan.";
  const REPORT = "Udah dites ulang, Ding. Semuanya lulus kecuali satu kasus.\n\n- 91 dari 92 lulus.";
  const sentTo = (bench: Bench) => bench.gateway.sent.map((message) => message.text.replace(/ · \d+s$/, ""));
  const ended = (bench: Bench, turns: number) => () => bench.turns.forChat("telegram:main", "chat-1").length === turns && bench.turns.forChat("telegram:main", "chat-1").every((turn) => turn.status !== "running");

  test("its words before a step are a message of their own in the turn woken for them, then the steps' line and the answer", async () => {
    const seen: TurnRequest[] = [];
    const bench = await pipelineBench({ deps: { externalAgents: reporting(FIRST, REPORT, seen) } });
    benches.push(bench);
    bench.pipeline.attach();
    bench.pipeline.wakeForOwnWords({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" });
    await bench.pipeline.idle();
    await eventually(ended(bench, 1), 4_000, "the woken turn");
    expect(seen[0]).toMatchObject({ ownWords: true, systemEvent: true });
    expect(sentTo(bench)).toEqual([FIRST, "[nouva] ✓ 1 step", REPORT]);
    // The record holds all of it, as a person's turn does: the dashboard shows what the chat was told.
    expect(bench.turns.forChat("telegram:main", "chat-1")[0]?.reply).toBe(`${FIRST}\n\n${REPORT}`);
  });

  test("so are a CLI agent's in a turn woken for a job's end: every turn the daemon starts in a chat", async () => {
    const bench = await pipelineBench({ deps: { externalAgents: reporting(FIRST, REPORT, []) } });
    benches.push(bench);
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ senderId: SYSTEM_SENDER, text: "Background job job_7 finished", timestamp: Date.now(), raw: { via: "job completion", job: "job_7", outcome: "ok" } }));
    await bench.pipeline.idle();
    await eventually(ended(bench, 1), 4_000, "the woken turn");
    expect(sentTo(bench)).toEqual([FIRST, "[nouva] ✓ 1 step", REPORT]);
  });

  test("where the chat is told nothing of the work, they stay with the answer: one message, as before", async () => {
    const bench = await pipelineBench({ config: { llm: { streaming: { progress_in_chat: false } } }, deps: { externalAgents: reporting(FIRST, REPORT, []) } });
    benches.push(bench);
    bench.pipeline.attach();
    bench.pipeline.wakeForOwnWords({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" });
    await bench.pipeline.idle();
    await eventually(ended(bench, 1), 4_000, "the woken turn");
    expect(sentTo(bench)).toEqual([`${FIRST}\n\n${REPORT}`]);
  });

  test("wakes the agent in its chat with a turn the runner reads it in, headed as such — a person's turn is not one", async () => {
    const seen: TurnRequest[] = [];
    const bench = await pipelineBench({ deps: { externalAgents: cli(["nouva"], "Finished: the build passed.", seen) } });
    benches.push(bench);
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ id: "m1", text: "build it", timestamp: Date.now() }));
    await eventually(() => seen.length === 1 && bench.turns.forChat("telegram:main", "chat-1").every((turn) => turn.status !== "running"), 4_000, "the person's turn");
    bench.pipeline.wakeForOwnWords({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" });
    await bench.pipeline.idle();
    await eventually(() => seen.length === 2, 4_000, "the woken turn");
    expect(seen[0]!.ownWords).toBeUndefined();
    expect(seen[1]).toMatchObject({ ownWords: true, systemEvent: true, gatewayId: "telegram:main", chatId: "chat-1" });
    await eventually(() => bench.turns.forChat("telegram:main", "chat-1").length === 2 && bench.turns.forChat("telegram:main", "chat-1").every((turn) => turn.status !== "running"), 4_000, "its record");
    expect(bench.turns.forChat("telegram:main", "chat-1").map((turn) => turn.cause?.via ?? null)).toEqual([null, "cli own words"]);
    expect(bench.gateway.sent.map((message) => message.text)).toContain("Finished: the build passed.");
  });

  test("a turn of an agent another one asked says it was asked; the agent's own turn does not", async () => {
    const seen: TurnRequest[] = [];
    const pack = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["ask_agent"]\n';
    const bench = await pipelineBench({
      turns: [{ toolCalls: [{ id: "a1", name: "ask_agent", args: { agent: "nox", task: "check the build" } }] }, { text: "done" }],
      agents: [{ id: "nouva", configToml: pack }, { id: "nox", configToml: pack }],
      config: { daemon: { orchestrator: "nouva" }, agents: { mentions_enabled: true } },
      configure: (config) => void (config.queue.steerReply = false),
      deps: { externalAgents: cli(["nox"], "the build is green", seen) },
    });
    benches.push(bench);
    bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, askAgent: { run: bench.pipeline.peerTurnRunner(), peers: (caller) => ["nouva", "nox"].filter((id) => id !== caller) } }));
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ id: "m1", text: "ask nox", timestamp: Date.now() }));
    await eventually(() => seen.length === 1, 4_000, "nox asked");
    expect(seen[0]!.asked).toBe(true);
    bench.gateway.receive(envelope({ id: "m2", text: "@nox hi", timestamp: Date.now(), mentions: ["nox"] }));
    await eventually(() => seen.length === 2, 4_000, "nox's own turn");
    expect(seen[1]!.asked).toBeUndefined();
  });

  test("a restart is told what the CLIs left running in the background, to wait for as for a job", async () => {
    const left = [{ id: "cli:nix", command: "nix's Claude Code", startedAt: 1 }];
    const bench = await pipelineBench({ deps: { externalAgents: { runnerFor: () => null, working: () => left } } });
    benches.push(bench);
    expect(bench.pipeline.cliCommands()).toEqual(left);
  });

  test("a command the last process was stopped with wakes its chat with a prompt to the CLI, headed as such", async () => {
    const seen: TurnRequest[] = [];
    const bench = await pipelineBench({ deps: { externalAgents: cli(["nouva"], "It was cut off: the build did not finish.", seen) } });
    benches.push(bench);
    bench.pipeline.attach();
    bench.pipeline.wakeForCliStopped({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" });
    await bench.pipeline.idle();
    await eventually(() => seen.length === 1, 4_000, "the woken turn");
    expect(seen[0]).toMatchObject({ systemEvent: true, chatId: "chat-1" });
    expect(seen[0]!.ownWords).toBeUndefined();
    expect(String(seen[0]!.userMessage.content)).toContain("a command you had left running in the background may have been cut off");
    await eventually(() => bench.turns.forChat("telegram:main", "chat-1").some((turn) => turn.status !== "running"), 4_000, "its record");
    expect(bench.turns.forChat("telegram:main", "chat-1").map((turn) => turn.cause?.via)).toEqual(["cli stopped"]);
  });
});
