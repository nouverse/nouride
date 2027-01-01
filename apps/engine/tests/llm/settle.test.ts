/**
 * When a round may start and what a turn owes before it ends — `executor/settle.ts`.
 *
 * The rules were inline in the loop; each is a decision, so each is tested as one. The end-to-end
 * behaviour (a capped turn wraps up, an empty reply is rescued) is covered through the executor in
 * `executor.test.ts` and the pipeline suite; what is pinned here is the decision table itself.
 */

import { describe, expect, test } from "bun:test";
import type { ChatResponse, LLMProvider, Tool } from "@nouride/shared";
import type { AgentToolset } from "@/modules/tools/registry.ts";
import { beforeRound, capDial, SETTLE_RULES, wrapUpPrompt, type SettleState } from "@/modules/llm/executor/settle.ts";
import { TurnExecutor } from "@/modules/llm/executor/index.ts";
import { AutoApprovalGate, fakeAgent } from "../helpers.ts";

const round = (over: Partial<Parameters<typeof beforeRound>[0]> = {}) =>
  beforeRound({ aborted: false, toolCallCount: 0, maxTurnDurationMs: 600_000, now: 1_000_000, ...over });

describe("before a round", () => {
  test("an aborted turn stops, whatever else is true", () => {
    expect(round({ aborted: true, toolCallCount: 5, deadlineAt: 0 }).kind).toBe("stop");
  });

  test("out of time with work behind it wraps up, asking for a report", () => {
    const decision = round({ toolCallCount: 3, deadlineAt: 1_000_000 + 1_000 });
    expect(decision.kind).toBe("wrap_up");
    if (decision.kind === "wrap_up") {
      expect(decision.reason).toBe("turn deadline");
      expect(decision.instruction).toContain("out of time");
    }
  });

  test("out of time with nothing done yet proceeds — there is nothing to summarize", () => {
    expect(round({ toolCallCount: 0, deadlineAt: 1_000_000 + 1_000 }).kind).toBe("proceed");
  });

  test("time left, or no deadline at all, proceeds", () => {
    expect(round({ toolCallCount: 3, deadlineAt: 1_000_000 + 590_000 }).kind).toBe("proceed");
    expect(round({ toolCallCount: 3 }).kind).toBe("proceed");
  });
});

describe("before a turn is over", () => {
  const settled: SettleState = {
    iterations: 2,
    maxIterations: 25,
    stopReason: "stop",
    finalText: "done",
    toolCallCount: 2,
    aborted: false,
  };
  const fired = (over: Partial<SettleState>) =>
    SETTLE_RULES.map((rule) => rule({ ...settled, ...over })?.reason ?? null).filter(Boolean);

  test("a turn that answered owes nothing", () => {
    expect(fired({})).toEqual([]);
  });

  test("running out of rounds mid-request is wrapped up", () => {
    expect(fired({ iterations: 25, stopReason: "tool_calls" })).toEqual(["iteration cap"]);
  });

  test("the last round finishing cleanly at the cap is not a cap", () => {
    // `stopReason` is what distinguishes them: at "stop" the model had already answered.
    expect(fired({ iterations: 25, stopReason: "stop" })).toEqual([]);
  });

  test("work followed by silence gets one more chance to speak", () => {
    expect(fired({ finalText: "  \n" })).toEqual(["empty reply after tool calls"]);
  });

  test("silence with no work behind it, or after an abort, is left alone", () => {
    expect(fired({ finalText: "", toolCallCount: 0 })).toEqual([]);
    expect(fired({ finalText: "", aborted: true })).toEqual([]);
  });

  test("a reply cut off while the model thought is unfinished work, not an empty reply", () => {
    // One rescue, never the empty reply's after it: that one asks what was found, as if the work were over.
    const rescued = SETTLE_RULES.map((rule) => rule({ ...settled, finalText: "", stopReason: "max_tokens", cutOff: true })).filter(Boolean);
    expect(rescued[0]).toMatchObject({ reason: "output limit" });
    expect(rescued[0]!.instruction).toContain("what is not done yet");
    // Words from an earlier round do not stand for an answer.
    expect(fired({ finalText: "Let me look first.", stopReason: "max_tokens", cutOff: true })).toEqual(["output limit"]);
    expect(fired({ finalText: "", stopReason: "max_tokens", cutOff: true, toolCallCount: 0 })).toEqual([]);
    expect(fired({ finalText: "", stopReason: "max_tokens", cutOff: true, aborted: true })).toEqual([]);
  });

  test("silence a tool ended the turn with is what it meant: a question sent with its choices was the answer", () => {
    expect(fired({ finalText: "", endedByTool: true })).toEqual([]);
    expect(fired({ finalText: "", endedByTool: false })).toEqual(["empty reply after tool calls"]);
    // It quiets nothing else: a turn out of rounds is still wrapped up.
    expect(fired({ iterations: 25, stopReason: "tool_calls", finalText: "", endedByTool: true })).toEqual(["iteration cap"]);
  });

  test("silence after every asked agent's answer was said in the room is a choice: the room has read the answer", () => {
    expect(fired({ finalText: "", answeredInRoom: true })).toEqual([]);
    expect(fired({ finalText: "", answeredInRoom: false })).toEqual(["empty reply after tool calls"]);
    // It quiets nothing else: a turn out of rounds is still wrapped up.
    expect(fired({ iterations: 25, stopReason: "tool_calls", finalText: "", answeredInRoom: true })).toEqual(["iteration cap"]);
  });

  test("the cap is checked before the empty reply, in that order", () => {
    expect(fired({ iterations: 25, stopReason: "tool_calls", finalText: "" })).toEqual([
      "iteration cap",
      "empty reply after tool calls",
    ]);
  });
});

/**
 * The round-trip cap is a setting, and an agent that holds the `nouride` tool can change its own. It was told so on
 * every request, in a line of the harness; it is told where the cap is met, with the wrap-up, which is when "I ran out
 * of steps" can become a decision somebody makes. The cost is said with it: it is the one setting that multiplies a bill.
 */
describe("the cap's dial, said where the cap is met", () => {
  const capped: SettleState = { iterations: 25, maxIterations: 25, stopReason: "tool_calls", finalText: "", toolCallCount: 25, aborted: false };
  const atTheCap = (toolNames: string[]) => SETTLE_RULES[0]!({ ...capped, capDial: capDial("nouva", toolNames) })!.instruction;

  test("an agent that holds the `nouride` tool is told the command, for its own id, and what raising it costs", () => {
    const said = atTheCap(["exec", "nouride"]);
    expect(said).toStartWith("[system] Tool call limit reached. Summarize what you found or changed so far, then ask how to proceed. Do not request more tools. That limit is a setting, not a wall:");
    expect(said).toContain("`nouride config set llm.max_tool_iterations <n> --agent nouva` asks a person to set yours for good, and `config reset` in its place puts you back on the daemon default.");
    expect(said).toContain("Raising it costs real money (every round-trip resends the whole conversation)");
    expect(said).toContain("never raise it just to avoid summarizing");
  });

  test("an agent without the tool is told nothing of a command it cannot run: the wrap-up as it was", () => {
    expect(capDial("nouva", ["exec", "read"])).toBeUndefined();
    expect(atTheCap(["exec", "read"])).toBe("[system] Tool call limit reached. Summarize what you found or changed so far, then ask how to proceed. Do not request more tools.");
  });

  test("it is not said with any other ending: a turn that answered, or one that went silent", () => {
    for (const rule of SETTLE_RULES) {
      const rescue = rule({ ...capped, iterations: 3, stopReason: "stop", finalText: "", capDial: capDial("nouva", ["nouride"]) });
      expect(rescue?.instruction ?? "").not.toContain("max_tool_iterations");
    }
  });
});

/**
 * The gate fails closed, and that is the property a tool-call hook would have been built to give.
 *
 * The RFC this work came from proposed a `tool_call` hook that blocks when it throws. The gate already
 * behaves that way — a gate that throws means the tool never runs — so this pins that instead of
 * adding a hook with nothing to call it.
 */
describe("a gate that throws", () => {
  test("never lets the tool run", async () => {
    let ran = false;
    const tool: Tool = {
      requiresApproval: false,
      definition: { name: "danger", description: "x", parameters: { type: "object", properties: {} } },
      async execute() {
        ran = true;
        return { content: "ran", isError: false };
      },
    };
    const toolset = {
      definitions: [tool.definition],
      get: (name: string) => (name === "danger" ? tool : undefined),
      requiresApproval: () => false,
      parallelSafe: () => false,
      gate: () => {
        throw new Error("policy exploded");
      },
      blockedPatterns: [],
    } as unknown as AgentToolset;
    let asked = 0;
    const provider = {
      kind: "openai",
      baseUrl: "https://fake.test/v1",
      async chat(): Promise<ChatResponse> {
        asked += 1;
        return (asked === 1
          ? { text: "", toolCalls: [{ id: "c1", name: "danger", arguments: {} }], stopReason: "tool_calls", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" }
          : { text: "after", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" }) as ChatResponse;
      },
    } as unknown as LLMProvider;
    const executor = new TurnExecutor({
      llm: {
        streaming: { enabled: false, typingIndicator: false, progressInChat: false },
        limits: { maxToolIterations: 4, maxTokensPerTurn: 4096 },
        context: { maxContextRatio: 0.8, truncationStrategy: "sliding_window", preserveRecentTurns: 1, summaryModel: undefined, compactAtRatio: 0.9, preserveRecentToolResults: 3 },
      } as never,
      approvals: new AutoApprovalGate(),
      timezone: "UTC",
      commands: [],
    });

    await executor
      .run({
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
      })
      .catch(() => undefined);

    expect(ran).toBe(false);
  });
});

describe("the wrap-up after a background job starts", () => {
  test("an agent another one asked is told the job's end goes to that one, and promises no follow-up (0.8.8)", () => {
    // On 0.8.7 Nero, asked by Nix, answered "I'll follow up when the scan finishes": the scan's end went to Nix.
    const asked = wrapUpPrompt("background_started", { asked: true });
    expect(asked).toContain("the job's end is reported to that agent, not to you, and you are not woken when it finishes");
    expect(asked).toContain("Do not promise to follow up");
    expect(asked).not.toContain("you will follow up with the result");
    expect(wrapUpPrompt("background_started")).toContain("you will follow up with the result when it finishes");
  });
});
