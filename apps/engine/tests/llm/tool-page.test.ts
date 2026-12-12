/**
 * A call that made or changed something with a dashboard page says which (`ToolResult.page`), and the executor
 * writes it on the call's `tool_done` (`page`, stream 1.9). A chat in the dashboard reads it there: it opens what the
 * agent made and refreshes the page under it, without reading the tool's words for an address.
 */

import { expect, test } from "bun:test";
import type { ChatResponse, LLMProvider, Tool } from "@nouride/shared";
import type { ActivityKind } from "@/commons/activity.ts";
import { TurnExecutor } from "@/modules/llm/executor/index.ts";
import { ProjectNotes } from "@/modules/llm/project-notes.ts";
import type { AgentToolset } from "@/modules/tools/registry.ts";
import { AutoApprovalGate, fakeAgent } from "../helpers.ts";

/** One turn whose model calls `names` in order, a call a round, then answers; each call's `tool_done` detail. */
async function turnCalling(tools: Record<string, Tool>, names: readonly string[], projects?: ProjectNotes): Promise<Record<string, unknown>[]> {
  let round = 0;
  const provider = {
    kind: "openai",
    async chat(): Promise<ChatResponse> {
      round += 1;
      const name = names[round - 1];
      return name
        ? { text: "", toolCalls: [{ id: `call_${round}`, name, arguments: name === "exec" ? { command: "python3 diagram.py --page" } : {} }], stopReason: "tool_calls", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" }
        : { text: "done", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" };
    },
  } as unknown as LLMProvider;
  const toolset = {
    definitions: Object.values(tools).map((tool) => tool.definition),
    get: (name: string) => tools[name],
    requiresApproval: () => false,
    parallelSafe: () => true,
    gate: () => ({ action: "run", via: "allowlist" }),
    blockedPatterns: [],
  } as unknown as AgentToolset;
  const done: Record<string, unknown>[] = [];
  const executor = new TurnExecutor({
    llm: {
      streaming: { enabled: false, typingIndicator: false, progressInChat: false },
      limits: { maxToolIterations: 8, maxTokensPerTurn: 1024 },
      context: { maxContextRatio: 0.8, truncationStrategy: "drop", preserveRecentTurns: 2, compactAtRatio: 0.9, preserveRecentToolResults: 3 },
    } as never,
    approvals: new AutoApprovalGate(),
    timezone: "UTC",
    commands: [],
    onActivity: (kind: ActivityKind, _text, detail) => void (kind === "tool_done" && detail ? done.push(detail) : undefined),
    ...(projects ? { projects } : {}),
  });
  await executor.run({
    agent: fakeAgent(),
    provider,
    toolset,
    history: [],
    userMessage: { role: "user", content: "make one", timestamp: 1 },
    gateway: "web",
    gatewayId: "web:dashboard",
    chatId: "web-1",
    chatType: "dm",
    sessionId: "s1",
    senderId: "u1",
  });
  return done;
}

const tool = (name: string, execute: Tool["execute"]): Tool => ({ definition: { name, description: "", parameters: {} }, requiresApproval: false, execute });

test("the page a call says is on its `tool_done`; a call that failed, or made nothing with a page, has none", async () => {
  const tools: Record<string, Tool> = {
    propose: tool("propose", async () => ({ content: "Proposed as cron_1.", isError: false, page: "/automations/cron_1" })),
    refused: tool("refused", async () => ({ content: "Not proposed.", isError: true, page: "/automations/cron_2" })),
    read: tool("read", async () => ({ content: "a file", isError: false })),
  };
  const done = await turnCalling(tools, ["propose", "refused", "read"]);
  expect(done.map((detail) => [detail.name, detail.page])).toEqual([
    ["propose", "/automations/cron_1"],
    ["refused", undefined],
    ["read", undefined],
  ]);
});

test("a command names no file it writes: it carries the page of the artifact changed while it ran, looked for from when it began", async () => {
  // Nova drew a diagram with the diagrams skill's script (`diagram.py --page`) through `exec`: the page was there and
  // the reply said its card was under it, but no step carried the page, so neither the card nor "Open page" came.
  let wroteAt = 0;
  const asked: { since: number }[] = [];
  const projects = new ProjectNotes({ ofRoot: async () => [] } as never, undefined, undefined, (_req, since) => {
    asked.push({ since });
    return since <= wroteAt ? "/artifacts/nova/artifacts/flow/index.html" : null;
  });
  const tools: Record<string, Tool> = {
    exec: tool("exec", async () => {
      wroteAt = Date.now();
      return { content: "wrote artifacts/flow/index.html", isError: false };
    }),
    read: tool("read", async () => ({ content: "a file", isError: false })),
  };
  const before = Date.now();
  const done = await turnCalling(tools, ["exec", "read"], projects);
  expect(done.map((detail) => [detail.name, detail.page])).toEqual([
    ["exec", "/artifacts/nova/artifacts/flow/index.html"],
    ["read", undefined],
  ]);
  // Asked once, for the command, from a moment before it wrote; never for a read.
  expect(asked).toHaveLength(1);
  expect(asked[0]!.since).toBeGreaterThanOrEqual(before);
  expect(asked[0]!.since).toBeLessThanOrEqual(wroteAt);
});

test("a command that failed after it wrote its page carries the page; one that never ran is not looked for", async () => {
  // `cat > page && render`, the render failing: the command's result is an error and the page is on disk.
  const asked: number[] = [];
  const projects = new ProjectNotes({ ofRoot: async () => [] } as never, undefined, undefined, (_req, since) => (asked.push(since), "/artifacts/nova/artifacts/kopi/index.html"));
  const failed = await turnCalling({ exec: tool("exec", async () => ({ content: "render: no browser here", isError: true })) }, ["exec"], projects);
  expect(failed.map((detail) => [detail.name, detail.error, detail.page])).toEqual([["exec", true, "/artifacts/nova/artifacts/kopi/index.html"]]);
  expect(asked).toHaveLength(1);
  // A call to a tool the agent does not hold is answered before anything runs: it began at no time.
  const never = await turnCalling({ read: tool("read", async () => ({ content: "a file", isError: false })) }, ["exec"], projects);
  expect(never.map((detail) => [detail.name, detail.error, detail.page])).toEqual([["exec", true, undefined]]);
  expect(asked).toHaveLength(1);
  // And one its gate refused: it passed its checks and never began, so nothing on disk is its own.
  const refused = { content: "Refused: asks first.", isError: true };
  expect(await projects.noted({ agent: { config: { id: "nova" } } } as never, { call: { id: "c1", name: "exec", arguments: {} }, ctx: {} as never }, refused)).toBe(refused);
  expect(asked).toHaveLength(1);
});

test("a command that changed no artifact carries no page", async () => {
  const projects = new ProjectNotes({ ofRoot: async () => [] } as never, undefined, undefined, () => null);
  const done = await turnCalling({ exec: tool("exec", async () => ({ content: "graphviz: here", isError: false })) }, ["exec"], projects);
  expect(done.map((detail) => [detail.name, detail.page])).toEqual([["exec", undefined]]);
});
