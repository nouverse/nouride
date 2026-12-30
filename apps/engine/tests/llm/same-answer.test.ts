/**
 * The same call answered the same, again and again, inside one turn (`executor/nudges.ts`, `SameAnswers`).
 *
 * A mission on the live box ran `nouride approvals` 40 times in one turn, waiting for an answer that comes as a message
 * of its own. At the third same answer the result says it will not change; at the fifth the turn ends. A call whose
 * answer changes — a service coming up — is never counted.
 */

import { describe, expect, test } from "bun:test";
import type { ChatMessage, ChatResponse, LLMProvider, Tool } from "@nouride/shared";
import { TurnExecutor } from "@/modules/llm/executor/index.ts";
import type { AgentToolset } from "@/modules/tools/registry.ts";
import { AutoApprovalGate, fakeAgent } from "../helpers.ts";

type Call = { name: string; arguments: Record<string, unknown> };
const POLL: Call = { name: "poll", arguments: { what: "approvals" } };

/** A turn whose model makes `calls` of each round, `poll` every round it may where none is said, then answers; what each request carried is kept. */
async function turn(answer: (n: number, call: Call) => string, calls: (round: number) => Call | null = () => POLL) {
  const requests: ChatMessage[][] = [];
  let n = 0;
  const provider = {
    kind: "openai",
    async chat(params: { tools?: unknown[]; toolChoice?: string; messages: ChatMessage[] }): Promise<ChatResponse> {
      requests.push(params.messages);
      // The wrap-up offers the tools with `none` (kept for the prompt cache) — or none at all.
      if (!params.tools || params.tools.length === 0 || params.toolChoice === "none") return { text: "still waiting on the approval", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" };
      const call = calls(requests.length - 1);
      if (!call) return { text: "all of it done", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" };
      return { text: "", toolCalls: [{ id: `c${requests.length}`, ...call }], stopReason: "tool_calls", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" };
    },
  } as unknown as LLMProvider;
  const tool = (name: string): Tool => ({ definition: { name, description: "", parameters: {} }, requiresApproval: false, execute: async (args) => ({ content: answer(++n, { name, arguments: args }), isError: false }) });
  const held = new Map(["poll", "edit", "exec"].map((name) => [name, tool(name)]));
  const toolset = {
    definitions: [...held.values()].map((one) => one.definition),
    get: (name: string) => held.get(name),
    requiresApproval: () => false,
    parallelSafe: () => true,
    gate: () => ({ action: "run", via: "allowlist" }),
    blockedPatterns: [],
  } as unknown as AgentToolset;
  const executor = new TurnExecutor({
    llm: {
      streaming: { enabled: false, typingIndicator: false, progressInChat: false },
      limits: { maxToolIterations: 30, maxTokensPerTurn: 1024 },
      context: { maxContextRatio: 0.8, truncationStrategy: "drop", preserveRecentTurns: 2, compactAtRatio: 0.9, preserveRecentToolResults: 3 },
    } as never,
    approvals: new AutoApprovalGate(),
    timezone: "UTC",
    commands: [],
  });
  const result = await executor.run({
    agent: fakeAgent(),
    provider,
    toolset,
    history: [],
    userMessage: { role: "user", content: "go", timestamp: 1 },
    gateway: "telegram",
    gatewayId: "telegram:main",
    chatId: "chat-1",
    chatType: "dm",
    sessionId: "s1",
    senderId: "u1",
    turnId: "turn_same",
  });
  const results = result.turnMessages.filter((m) => m.role === "tool").map((m) => String(m.content));
  return { result, requests, results };
}

describe("the same call answered the same", () => {
  test("is told at the third that it will not change, and ends the turn at the fifth", async () => {
    const { result, requests, results } = await turn(() => "1 waiting: apr_1 nouride agent sleep nox");
    expect(results).toHaveLength(5);
    expect(results[1]).not.toContain("[harness]");
    expect(results[2]).toContain("It will not change by asking again");
    expect(results[2]).toContain("come to you as a message of their own");
    // Five rounds, then the wrap-up: no sixth call.
    expect(requests).toHaveLength(6);
    expect(result.wrappedUp).toBe("same_answer");
    expect(result.text).toBe("still waiting on the approval");
  });

  test("a call whose answer changes is never counted", async () => {
    const { result, results } = await turn((n) => `${n * 5}s in: not up yet`);
    expect(results).toHaveLength(30);
    expect(results.some((text) => text.includes("[harness] The same call"))).toBe(false);
    expect(result.wrappedUp).toBe("iteration cap");
  });

  test("a check made again after each new piece of work is not one: eight files edited, each checked, are all done", async () => {
    // Every check says the same, that there is nothing wrong: it is the answer looked for, and the work goes on.
    const work = (round: number): Call | null =>
      round >= 16 ? null : round % 2 === 0 ? { name: "edit", arguments: { path: `src/${round / 2}.ts`, old: "a", new: "b" } } : { name: "poll", arguments: { command: "tsc --noEmit" } };
    const { result, results } = await turn((_n, call) => (call.name === "edit" ? "Edited." : "[no output, exit code 0]"), work);
    expect(results).toHaveLength(16);
    expect(results.some((text) => text.includes("[harness] The same call"))).toBe(false);
    expect(result.text).toBe("all of it done");
  });

  test("two calls made in turns, a wait and a look, are repeats as one alone is: told, then ended", async () => {
    const waits = (round: number): Call => (round % 2 === 0 ? { name: "poll", arguments: { command: "sleep 20" } } : POLL);
    const { result, results } = await turn((_n, call) => (call === POLL || call.arguments.what ? "1 waiting" : ""), waits);
    expect(results.filter((text) => text.includes("It will not change by asking again")).length).toBeGreaterThan(0);
    expect(result.wrappedUp).toBe("same_answer");
    expect(results.length).toBeLessThanOrEqual(12);
  });

  test("a wait of another length each time is no new work: the look between them is told, then ended", async () => {
    for (const waited of [
      ["sleep 1", "sleep 2s && echo still waiting", "sleep 3; date", "sleep 4\ntrue"],
      ["/bin/sleep 1", "sleep 2 >/dev/null 2>&1; date +%s", "sleep 3 2> /dev/null && date -u '+%H:%M:%S'", "/usr/bin/sleep 4 # for the build"],
      ['echo "still #1" # it is not done', "sleep 2 # that's the second", "echo 'a # b'", "true # x"],
      ['echo "it runs; not done"', "sleep 2 # it's not done\ndate", "echo 'one\ntwo'", 'echo "a \\" b"'],
    ]) {
      const waits = (round: number): Call => (round % 2 === 0 ? { name: "exec", arguments: { command: waited[round / 2] ?? `sleep ${round}` } } : POLL);
      const { result, results } = await turn((n, call) => (call.name === "poll" ? "1 waiting" : `waited ${n}`), waits);
      expect(results.filter((text) => text.includes("It will not change by asking again"))).toHaveLength(1);
      expect(result.wrappedUp).toBe("same_answer");
      expect(results).toHaveLength(10);
    }
  });

  /** Each writes a file, and holds in its quotes what ends a command or begins a note. */
  const QUOTED = ['echo "intro\n# Part N" > src/N.md', 'echo "a; # N" > src/N.md', 'echo "a && # N" > src/N.md', 'echo "a \\" # N" > src/N.md', "echo a\\ #N > src/N.md", "sleep 1 # it's\nrm src/N.ts # don't", 'echo "$(touch src/N.ts)"'];

  test("a command that says nothing and does something is new work each time it is another", async () => {
    // What a wait stands beside is work too, and so are `echo` and `date` into a file or around a command.
    for (const line of ["sed -i s/a/b/ src/N.ts", "sleep 1; sed -i s/a/b/ src/N.ts", "echo b > src/N.ts", "echo $(touch src/N.ts)", "date > src/N.ts", "date +%s > src/N.ts", "sleep 1 2>/dev/null; touch src/N.ts", "sleep 1 > /dev/null/../src/N.ts", 'echo "a # b" > src/N.md', "echo 'issue #N done' >> log-N.txt", ...QUOTED]) {
      const work = (round: number): Call | null => (round >= 12 ? null : { name: "exec", arguments: { command: round % 2 === 0 ? line.replace("N", String(round)) : "tsc --noEmit" } });
      const { result, results } = await turn(() => "", work);
      expect([line, results.some((text) => text.includes("[harness] The same call"))]).toEqual([line, false]);
      expect(result.text).toBe("all of it done");
    }
  });

  test("the same few files read over and over are repeats too", async () => {
    const { result, results } = await turn((_n, call) => `picture ${String(call.arguments.path)}`, (round) => ({ name: "poll", arguments: { path: `still-${round % 4}.png` } }));
    expect(result.wrappedUp).toBe("same_answer");
    expect(results.length).toBeLessThanOrEqual(24);
  });
});
