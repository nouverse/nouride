/**
 * A window the prompt and the tool schemas fill, with nothing left for the conversation.
 *
 * Reported from a side-by-side run on a model of 16k and of 32k: the agent ran, and made a compaction, one more model
 * call, at every step. The history's room was nothing, the line a compaction starts at was a share of nothing, and at
 * zero the conversation was summed up before the answer (`/compact`'s own meaning of zero: whatever there is), the
 * turn's steps before every request, and the conversation again after the reply. None of it made a request smaller:
 * what filled the window was the prompt.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { estimateMessagesTokens } from "@nouride/llm";
import type { ChatMessage, LLMProvider, Tool } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ceilingsAt, type TurnCeilings } from "@/modules/llm/executor/prepare.ts";
import { roomInTurn, startLine, type RoomInTurn } from "@/modules/llm/executor/room-in-turn.ts";
import { MIN_CONVERSATION_TOKENS, TRIM_TO_SHARE } from "@/modules/llm/executor/types.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

/** A prompt and tools of about 22k tokens, as an agent with every built-in tool has, on a window of 32k. */
const FILLED = {
  contextWindow: 32_000,
  maxContextRatio: 0.8,
  promptTokens: 10_200,
  toolsTokens: 12_000,
  maxOutputTokens: 8_192,
  compactAtRatio: 0.8,
  totalLimit: { tokens: 160_000, source: "model" },
  summaryModel: "m",
  summarizerWindow: 32_000,
};

describe("the line a summary is asked for at, where the conversation has no room", () => {
  test("it is the least a conversation is planned for, never nothing; old tool output is still cleared at the window's own line", () => {
    const ceilings = ceilingsAt(FILLED, 1);
    expect(ceilings.budget).toBe(0);
    expect(ceilings.compaction.threshold).toBe(MIN_CONVERSATION_TOKENS);
    expect(ceilings.compaction.limit).toBe(MIN_CONVERSATION_TOKENS);
    // Clearing asks no model: its line stays the window's.
    expect(ceilings.compactAt).toBe(0);
  });

  test("a window with room keeps one line for both", () => {
    const ceilings = ceilingsAt({ ...FILLED, contextWindow: 200_000 }, 1);
    expect(ceilings.compactAt).toBeGreaterThan(MIN_CONVERSATION_TOKENS);
    expect(ceilings.compaction.threshold).toBe(ceilings.compactAt);
    expect(ceilings.trimTo).toBe(Math.floor(ceilings.compaction.threshold * TRIM_TO_SHARE));
  });
});

/** The line and its target where the window leaves the conversation nothing. */
const LINE = MIN_CONVERSATION_TOKENS;
const TARGET = Math.floor(LINE * TRIM_TO_SHARE);

describe("the line a turn's steps are summed up at again", () => {
  test("the turn's own line until a summing-up, and after one that reached its target", () => {
    expect(startLine(LINE, TARGET, "none")).toBe(4_000);
    expect(startLine(LINE, TARGET, { left: 2_400 })).toBe(4_000);
    expect(startLine(LINE, TARGET, { left: 900 })).toBe(4_000);
  });

  test("after one that left the set over its target, the stretch between line and target further on", () => {
    expect(startLine(LINE, TARGET, { left: 5_000 })).toBe(6_600);
    expect(startLine(LINE, TARGET, { left: 3_000 })).toBe(4_600);
  });
});

/** A summarizer that counts what it is asked and answers with short notes. */
function summarizer(): { provider: LLMProvider; asked: () => number } {
  let asked = 0;
  const provider = {
    chat: async () => {
      asked += 1;
      return { text: "Headline: the logs were read\n\n## Done\n- Read them.", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "small" };
    },
  } as unknown as LLMProvider;
  return { provider, asked: () => asked };
}

/** One step of a turn: a reply that calls, and what came back, about `tokens` of it. */
function step(n: number, tokens: number): ChatMessage[] {
  return [
    { role: "assistant", content: `step ${n}`, toolCalls: [{ id: `call_${n}`, name: "exec", arguments: { command: `journalctl -u svc${n}` } }], timestamp: 10 + n * 2 },
    { role: "tool", content: `svc${n}: ${"line of the log. ".repeat(Math.ceil((tokens * 4) / 17))}`, toolCallId: `call_${n}`, timestamp: 11 + n * 2 },
  ];
}

describe("a turn whose window is filled by what came before it", () => {
  test("its steps are not summed up again at every request: the next summing-up waits for the set to grow", async () => {
    // What the person pasted is over the target by itself, so no notes on the steps bring the set under it.
    const pasted: ChatMessage = { role: "user", content: `read this and check each service: ${"a pasted report. ".repeat(1_300)}`, timestamp: 1 };
    const working: ChatMessage[] = [pasted, ...step(1, 500), ...step(2, 500), ...step(3, 500)];
    expect(estimateMessagesTokens([pasted])).toBeGreaterThan(LINE);
    const { provider, asked } = summarizer();
    const ask = (last: RoomInTurn) =>
      roomInTurn({ deps: {}, req: { agent: { config: { id: "nouva" } }, turnId: "turn_1" } as never, plan: { summarizer: { provider, model: "small" } }, working, turnStart: 1, ceilings: { compactAt: 0, trimTo: 0, compaction: { threshold: LINE, summarizerWindow: 32_000 } } as TurnCeilings, last });

    let last = await ask("none");
    expect(asked()).toBe(1);
    expect(last).toEqual({ left: estimateMessagesTokens(working) });
    const left = (last as { left: number }).left;
    expect(left).toBeGreaterThan(LINE);

    // The next step, and the one after: over the turn's line as before, and not summed up again.
    working.push(...step(4, 500));
    last = await ask(last);
    working.push(...step(5, 500));
    last = await ask(last);
    expect(asked()).toBe(1);
    expect(last).toEqual({ left });

    // Grown by the stretch between the line and its target: now there is something for the notes to take.
    working.push(...step(6, 500), ...step(7, 500));
    expect(estimateMessagesTokens(working)).toBeGreaterThan(left + (LINE - TARGET));
    last = await ask(last);
    expect(asked()).toBe(2);
  });
});

describe("through the pipeline, on a model whose window nobody knows", () => {
  let bench: Bench | undefined;
  afterEach(() => bench?.dispose());

  test("an agent whose prompt and tools fill the 32k guess answers in five steps with no compaction at all", async () => {
    let summaries = 0;
    const probe: Tool = { requiresApproval: false, definition: { name: "probe", description: "Reads one service's state.", parameters: { type: "object", properties: { service: { type: "string" } } } }, execute: async () => ({ content: "running, 3 restarts today", isError: false }) };
    const calls = Array.from({ length: 5 }, (_, n) => ({ toolCalls: [{ id: `c${n}`, name: "probe", args: { service: `svc${n}` } }] }));
    bench = await pipelineBench({
      turns: [...calls, { text: "all five are running" }],
      // A SOUL.md of some length: an agent with every tool and a pack of one line fits the guess, since the tools it
      // needs least are sent as one entry.
      agents: [{ id: "nouva", soul: `Be brief. ${"You look after a household's machines, and you say what you did in plain words. ".repeat(160)}` }],
      agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["*"]\n',
      // The summarizer by its own model, so a request of its is told from a request of the turn's and counted.
      configure: (config) => {
        config.providers.cheap = { ...config.providers.test! };
        config.memory.passProvider = "cheap";
        config.memory.passModel = "cheap-model";
      },
      fetch: (scripted) =>
        (async (url: string | URL | Request, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
          if (body.model !== "cheap-model") return await scripted(url, init);
          summaries += 1;
          return Response.json({ model: "cheap-model", choices: [{ message: { content: "Headline: earlier talk\nWhat was said." }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
        }) as typeof fetch,
    });
    const stub = new Proxy({}, { get: () => () => ({}) });
    const tools = createBuiltinTools({ security: DEFAULT_CONFIG.security, startJob: (() => ({})) as never, memory: stub as never, sendFile: stub as never, attachmentRead: stub as never, nourideCli: { binary: "/bin/nouride", installDir: "/srv/nouride" } as never, update: stub as never, people: stub as never, sessionStatus: stub as never, runSubagent: stub as never, askAgent: stub as never, harness: stub as never, reflection: stub as never, mcpCatalog: { catalog: stub as never, linkFor: () => null }, notes: stub as never });
    tools.set("probe", probe);
    bench.pipeline.setTools(tools);
    bench.pipeline.attach();

    // A conversation that has been going: six earlier turns, well under any line a conversation is planned for.
    const asked = envelope({ text: "check the five services", timestamp: Date.now() });
    const earlier = Array.from({ length: 6 }, (_, n) => [
      { role: "user" as const, content: `question ${n} ${"about the box. ".repeat(20)}`, timestamp: n },
      { role: "assistant" as const, content: `answer ${n} ${"it is fine. ".repeat(20)}`, timestamp: n },
    ]).flat();
    expect(estimateMessagesTokens(earlier)).toBeLessThan(MIN_CONVERSATION_TOKENS / 2);
    bench.sessions.save({ agentId: "nouva", gatewayId: asked.gatewayId, chatId: asked.chatId }, earlier, estimateMessagesTokens(earlier));

    bench.gateway.receive(asked);
    await bench.pipeline.idle();

    expect(bench.gateway.lastText()).toBe("all five are running");
    // The turn's own requests, one a step and the answer: it is the state the report was about.
    expect(bench.requests).toHaveLength(6);
    expect(summaries).toBe(0);
  });
});
