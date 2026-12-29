/**
 * The output limit, live (2026-10-21, turn 44d1bdd4): three calls in a row stopped at exactly 8192 output tokens — the
 * flat default — and a `write` carrying a whole document arrived as JSON that did not parse. Told only "not valid JSON,
 * send it again", the model sent the same oversized call twice more, then an `exec` with no arguments at all.
 *
 * So: the cap is the model's own unless someone set one; a call the cut left broken is answered with why and how to
 * send big content in parts; and what arrived is kept in the record, capped, so the failure can be read afterwards.
 */

import { describe, expect, test } from "bun:test";
import type { ChatMessage, ChatParams, ChatResponse, LLMProvider, Tool, ToolCall } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { askedAgain } from "@/modules/llm/executor/cut-off.ts";
import { TurnExecutor } from "@/modules/llm/executor/index.ts";
import { outputCap, plannedOutputTokens } from "@/modules/llm/output-cap.ts";
import { compactionLimitInfo, contextWindowInfo, outputLimitInfo } from "@nouride/llm";
import { ceilingsAt, type WindowFacts } from "@/modules/llm/executor/prepare.ts";
import type { AgentToolset } from "@/modules/tools/registry.ts";
import type { TurnJournal } from "@/modules/turns/journal.store.ts";
import { AutoApprovalGate, fakeAgent } from "../helpers.ts";

describe("the room a turn plans for the reply", () => {
  test("is a typical reply's, not the whole cap — the whole cap cleared tool results the agent had only just read", () => {
    // Live, 0.7.25's first run: planning for 32k took the history from ~39k to ~29k on Claude, and the agent's own
    // re-reads of its cleared output were cleared again as they arrived.
    expect(plannedOutputTokens(32_000)).toBe(8_192);
    expect(plannedOutputTokens(4_096)).toBe(4_096);
    const facts = (maxOutputTokens: number): WindowFacts =>
      ({ contextWindow: 200_000, maxContextRatio: 0.9, promptTokens: 30_000, toolsTokens: 10_000, maxOutputTokens, compactAtRatio: 0.8, totalLimit: { tokens: 160_000, source: "model" }, summaryModel: "m", summarizerWindow: 200_000 }) as WindowFacts;
    expect(ceilingsAt(facts(plannedOutputTokens(32_000)), 1.86).compactAt).toBeGreaterThan(ceilingsAt(facts(32_000), 1.86).compactAt);
  });

  test("and the whole cap still fits: each known model's compaction limit plus its cap is inside its window", () => {
    for (const model of ["claude-sonnet-5-5", "claude-opus-5-5", "claude-sonnet-4-6", "claude-haiku-4-5", "gemini-3.8-flash-high", "gemini-2.5-pro", "gpt-5", "gpt-5.6-luna"]) {
      const total = compactionLimitInfo(model).tokens + outputLimitInfo(model).tokens;
      expect({ model, fits: total <= contextWindowInfo(model).tokens }).toEqual({ model, fits: true });
    }
  });
});

describe("outputCap", () => {
  test("a number someone wrote wins; 0 is the model's own; the ceiling is over all of it", () => {
    expect(outputCap(4096, "claude-sonnet-5-5", 32_000)).toBe(4096);
    expect(outputCap(0, "nougate:claude-sonnet-5-5", 32_000)).toBe(32_000);
    expect(outputCap(0, "gemini-3-flash", 32_000)).toBe(32_000);
    expect(outputCap(0, "some-unknown-model", 32_000)).toBe(8192);
    expect(outputCap(0, "claude-sonnet-5-5", 16_384)).toBe(16_384);
    expect(outputCap(64_000, "claude-sonnet-5-5", 32_000)).toBe(32_000);
  });

  test("what the model's own endpoint states is the model's figure, before the table's guess; a number written still wins", () => {
    // Issue #48: a model the table does not know was cut at the flat 8192 while its listing said 384,000.
    expect(outputCap(0, "some-unknown-model", 32_000, 384_000)).toBe(32_000);
    expect(outputCap(0, "some-unknown-model", 32_000, 4_096)).toBe(4_096);
    expect(outputCap(0, "some-unknown-model", 32_000, null)).toBe(8192);
    expect(outputCap(2_048, "some-unknown-model", 32_000, 384_000)).toBe(2_048);
  });

  test("the shipped defaults: by model, under a ceiling that does not cut the model's figure short", () => {
    expect(DEFAULT_CONFIG.llm.defaults.maxTokens).toBe(0);
    expect(DEFAULT_CONFIG.llm.limits.maxTokensPerTurn).toBe(32_000);
    expect(outputCap(DEFAULT_CONFIG.llm.defaults.maxTokens, "claude-sonnet-5-5", DEFAULT_CONFIG.llm.limits.maxTokensPerTurn)).toBe(32_000);
  });
});

const PARAMETERS = { type: "object", properties: { path: { type: "string" }, content: { type: "string" }, command: { type: "string" } } };

type Reply = Omit<ChatResponse, "usage" | "model">;

/** A turn whose replies are `first`, one or several in a row, then "done": what its requests carried, and every `tool_done` row. */
async function turn(first: Reply | Reply[], maxTokens = 0, stated: number | null = null, rounds = 4) {
  const replies = Array.isArray(first) ? first : [first];
  const requests: ChatParams[] = [];
  const notes: string[] = [];
  const journaled: ChatMessage[] = [];
  const ran: Record<string, unknown>[] = [];
  const rows: Array<Record<string, unknown> | undefined> = [];
  const tool = (name: string): Tool => ({
    requiresApproval: false,
    definition: { name, description: name, parameters: PARAMETERS },
    async execute(args) {
      ran.push(args);
      return name === "exec" && typeof args.command !== "string"
        ? { content: "`command` must be a shell command string, e.g. \"git status\".", isError: true }
        : { content: "ok", isError: false };
    },
  });
  const tools = new Map([["write", tool("write")], ["exec", tool("exec")]]);
  const toolset = {
    definitions: [...tools.values()].map((t) => t.definition),
    get: (name: string) => tools.get(name),
    requiresApproval: () => false,
    parallelSafe: () => false,
    gate: () => ({ action: "run", via: "allowlist" }),
    blockedPatterns: [],
  } as unknown as AgentToolset;
  const provider = {
    kind: "openai",
    baseUrl: "https://fake.test/v1",
    async chat(params: ChatParams): Promise<ChatResponse> {
      // As it was sent: the loop goes on writing into the list it handed over.
      requests.push({ ...params, messages: structuredClone(params.messages) });
      const usage = { inputTokens: 1, outputTokens: 1 };
      return { ...(replies[requests.length - 1] ?? { text: "done", toolCalls: [], stopReason: "stop" }), usage, model: "x" };
    },
  } as unknown as LLMProvider;
  const executor = new TurnExecutor({
    llm: {
      streaming: { enabled: false, typingIndicator: false, progressInChat: false },
      limits: { maxToolIterations: rounds, maxTokensPerTurn: 32_000 },
      context: { maxContextRatio: 0.8, truncationStrategy: "sliding_window", preserveRecentTurns: 1, summaryModel: undefined, compactAtRatio: 0.9, preserveRecentToolResults: 3 },
    } as never,
    approvals: new AutoApprovalGate(),
    timezone: "UTC",
    commands: [],
    ...(stated === null ? {} : { outputOf: () => stated }),
    onActivity: (kind, text, detail) => {
      if (kind === "tool_done") rows.push(detail?.audit as Record<string, unknown> | undefined);
      if (kind === "note") notes.push(text);
    },
  });
  const result = await executor.run({
    agent: fakeAgent({ config: { ...fakeAgent().config, llm: { provider: "p", model: "claude-sonnet-5-5", maxTokens, temperature: 0.7 } } }),
    provider,
    toolset,
    history: [],
    userMessage: { role: "user", content: "write the report", timestamp: 1 },
    gateway: "telegram",
    gatewayId: "telegram:main",
    chatId: "chat-1",
    chatType: "dm",
    sessionId: "s1",
    senderId: "u1",
    journal: { record: (message: ChatMessage) => journaled.push(structuredClone(message)), started: () => {} } as unknown as TurnJournal,
  });
  const answers = (requests[1]?.messages ?? []).filter((message: ChatMessage) => message.role === "tool").map((message) => String(message.content));
  return { requests, answers, ran, rows, result, notes, journaled };
}

const document = `{"path":"report.md","content":"${"lorem ipsum ".repeat(400)}`;
const cutWrite: ToolCall = { id: "c1", name: "write", arguments: {}, argumentsError: { raw: document.slice(0, 2048), reason: "not valid JSON (Unterminated string)" } };

describe("a reply cut at the output limit", () => {
  test("the request carries the model's own cap when the agent set none", async () => {
    const { requests } = await turn({ text: "", toolCalls: [], stopReason: "stop" });
    expect(requests[0]?.maxTokens).toBe(32_000);
  });

  test("and the agent's own when it set one", async () => {
    const { requests } = await turn({ text: "", toolCalls: [], stopReason: "stop" }, 4096);
    expect(requests[0]?.maxTokens).toBe(4096);
  });

  test("what the model's endpoint states is the request's cap where the agent set none, and never over a number it set", async () => {
    // Issue #48: the listing's own figure was not read at all.
    expect((await turn({ text: "", toolCalls: [], stopReason: "stop" }, 0, 6_000)).requests[0]?.maxTokens).toBe(6_000);
    expect((await turn({ text: "", toolCalls: [], stopReason: "stop" }, 0, 384_000)).requests[0]?.maxTokens).toBe(32_000);
    expect((await turn({ text: "", toolCalls: [], stopReason: "stop" }, 4096, 384_000)).requests[0]?.maxTokens).toBe(4096);
  });

  test("a call it left broken is told the reply was cut at that limit, and to send big content in parts", async () => {
    const { answers, ran } = await turn({ text: "", toolCalls: [cutWrite], stopReason: "tool_calls", cutAtLimit: true });
    expect(ran).toHaveLength(0);
    expect(answers[0]).toContain("Your reply was cut off at the output limit of 32000 tokens, so this write call arrived incomplete");
    expect(answers[0]).toContain("`write` with `append: true`");
    expect(answers[0]).toContain("Do not send the same call again");
    expect(answers[0]).not.toContain("Send the call again with its arguments as one JSON object");
  });

  test("not cut, the same broken call keeps the plain answer", async () => {
    const { answers } = await turn({ text: "", toolCalls: [cutWrite], stopReason: "tool_calls" });
    expect(answers[0]).toContain("Send the call again with its arguments as one JSON object");
    expect(answers[0]).not.toContain("output limit");
  });

  test("an exec that arrived empty: its own refusal, then why it was empty", async () => {
    const { answers } = await turn({ text: "", toolCalls: [{ id: "c2", name: "exec", arguments: {} }], stopReason: "tool_calls", cutAtLimit: true });
    expect(answers[0]).toContain("`command` must be a shell command string");
    expect(answers[0]).toContain("this call arrived without its arguments");
  });

  test("an exec with its arguments is not told anything about a cut", async () => {
    const { answers } = await turn({ text: "", toolCalls: [{ id: "c3", name: "exec", arguments: { command: "ls" } }], stopReason: "tool_calls", cutAtLimit: true });
    expect(answers[0]).toBe("ok");
  });

  test("what arrived is kept in the record — capped, never `{}`", async () => {
    const { rows } = await turn({ text: "", toolCalls: [cutWrite], stopReason: "tool_calls", cutAtLimit: true });
    expect(rows[0]).toMatchObject({ callId: "c1", tool: "write", error: true, args: { unparsed: document.slice(0, 2048) } });
  });
});

/**
 * The limit reached while the model still thought: no words, no call. Two helpers each spent the whole of
 * one reply on thinking, were taken for models that had finished and said nothing, were closed with a message asked for
 * without tools, and were handed back as `success` with their work half done.
 */
describe("a reply cut off while the model was still thinking", () => {
  const thinking: Reply = { text: "", toolCalls: [], stopReason: "max_tokens", cutAtLimit: true };
  const call = (id: string): Reply => ({ text: "", toolCalls: [{ id, name: "exec", arguments: { command: "ls" } }], stopReason: "tool_calls" });
  const lastText = (request: ChatParams | undefined) => String(request?.messages.at(-1)?.content);

  test("is asked again with its tools, and told what was cut and to take one small step", async () => {
    const { requests, result, ran, notes } = await turn([call("c1"), thinking, call("c2")]);
    expect(requests).toHaveLength(4);
    expect(lastText(requests[2])).toContain("Your last reply was cut off at the output limit of 32000 tokens before any of it arrived: no words and no tool call. The work is not finished");
    expect(lastText(requests[2])).toContain("Go on from here with one small step in this reply: the next tool call, or a few sentences if the work is done.");
    expect(requests[2]?.tools).toHaveLength(2);
    expect(requests[2]?.toolChoice).toBeUndefined();
    // It went on working, and finished as any turn does.
    expect(ran).toHaveLength(2);
    expect(result.text).toBe("done");
    expect(result.stopReason).toBe("stop");
    expect(result.wrappedUp).toBeUndefined();
    expect(notes).toContain("cut off at the output limit of 32,000 tokens while still thinking: asked again");
  });

  test("the note is that request's alone: the next one and what is kept hold neither it nor an empty reply", async () => {
    const { requests, result, journaled } = await turn([call("c1"), thinking, call("c2")]);
    // The same conversation as the request that was cut, but for the note: what the provider has cached of it still holds.
    expect(requests[2]?.messages.slice(0, -1)).toEqual(requests[1]!.messages.slice(0, -1));
    expect(lastText(requests[2])).toStartWith(lastText(requests[1]));
    expect(JSON.stringify(requests[3]?.messages)).not.toContain("cut off at the output limit");
    for (const kept of [result.turnMessages, journaled]) {
      expect(JSON.stringify(kept)).not.toContain("cut off at the output limit");
      expect(kept.filter((message) => message.role === "assistant" && !message.toolCalls?.length && message.content === "")).toEqual([]);
    }
  });

  test("with no tools to go on with, it is told to answer", async () => {
    // An aside, a helper of a pack with none: "the next tool call" would ask for what it does not have.
    const again = askedAgain([{ role: "user", content: "why?" }], 4096, false).at(-1)!;
    expect(again.content).toContain("one small step in this reply: a few sentences, with the most important first.");
    expect(again.content).not.toContain("the next tool call");
  });

  test("twice in a row ends the turn, its last words asked for as unfinished work", async () => {
    const { requests, result, notes } = await turn([call("c1"), thinking, thinking, { text: "Read one file. The rest is not done.", toolCalls: [], stopReason: "stop" }]);
    expect(requests).toHaveLength(4);
    expect(requests[3]?.toolChoice).toBe("none");
    expect(lastText(requests[3])).toContain("What ran out is the room for one reply, not for the conversation.");
    expect(lastText(requests[3])).toContain("Do not call the work finished");
    expect(result.text).toBe("Read one file. The rest is not done.");
    expect(result.wrappedUp).toBe("output limit");
    expect(notes.at(-1)).toBe("cut off at the output limit of 32,000 tokens while still thinking");
  });

  test("a call between two of them starts the count again: only in a row do they end it", async () => {
    const { requests, result } = await turn([call("c1"), thinking, call("c2"), thinking], 0, null, 8);
    expect(requests).toHaveLength(5);
    expect(result.text).toBe("done");
    expect(result.wrappedUp).toBeUndefined();
  });

  test("in the last round there is no other to ask it in: the turn ends, and still not as an empty reply", async () => {
    // Five rounds are the fewest a turn may have: four calls, then the cut in the fifth.
    const { requests, result, notes } = await turn([call("c1"), call("c2"), call("c3"), call("c4"), thinking, { text: "Four files read.", toolCalls: [], stopReason: "stop" }], 0, null, 5);
    expect(requests).toHaveLength(6);
    expect(lastText(requests[5])).toContain("Do not call the work finished");
    expect(result.wrappedUp).toBe("output limit");
    // Its record says no more than what happened: it was not asked again.
    expect(notes).toContain("cut off at the output limit of 32,000 tokens while still thinking");
  });

  test("with no work behind it the turn ends on the cut, with nothing asked for: there is nothing to sum up", async () => {
    const { requests, result } = await turn([thinking, thinking]);
    expect(requests).toHaveLength(2);
    expect(result).toMatchObject({ text: "", stopReason: "max_tokens", toolCalls: 0 });
  });

  test("the closing call cut off too: a person reads that it ran out of room, not that the work was done", async () => {
    const { result } = await turn([call("c1"), thinking, thinking, thinking]);
    expect(result.text).toStartWith("I ran out of room before I could put an answer together");
    expect(result.wordless).toBe(true);
  });

  test("a closing call cut in the middle of its words is one that stopped at the limit", async () => {
    const { result } = await turn([call("c1"), thinking, thinking, { text: "I read the first", toolCalls: [], stopReason: "max_tokens", cutAtLimit: true }]);
    expect(result).toMatchObject({ text: "I read the first", stopReason: "max_tokens" });
    expect(result.wordless).toBeUndefined();
  });

  test("cut in the middle of its words, it is an answer: nothing is asked again", async () => {
    const { requests, result } = await turn([call("c1"), { text: "The first part of", toolCalls: [], stopReason: "max_tokens", cutAtLimit: true }]);
    expect(requests).toHaveLength(2);
    expect(result).toMatchObject({ text: "The first part of", stopReason: "max_tokens" });
  });

  test("an empty reply that was not cut is still an empty reply", async () => {
    const { requests, result } = await turn([call("c1"), { text: "", toolCalls: [], stopReason: "stop" }]);
    expect(lastText(requests[2])).toContain("Your last reply came back empty");
    expect(result.wrappedUp).toBe("empty reply after tool calls");
  });
});
