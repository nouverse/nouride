/**
 * An agent whose prompt and tools leave its model's window no room for a conversation (`modules/llm/window-fit.ts`).
 *
 * It used to run: every request over what the window was planned for, the history cut to nothing, each round's tool
 * output cleared, which read as a model that forgets what it just did. Three cases now. A window the whole prompt
 * fits gets it. One it does not gets the compact profile: the short harness, the tools worked with at every step
 * sent whole and every other behind `use_tool` (`executor/profile.ts`). One even that does not fit is refused
 * before the turn starts, the person told why with the numbers; whoever runs the daemon reads the same numbers on
 * `/status` (the agent's Model tab) and in `nouride doctor`. Only a window somebody stated is refused over: one that
 * is a guess refuses nothing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { NourideError, toUserMessage } from "@nouride/shared";
import { smallWindows } from "@/cli/commands/doctor-checks.ts";
import type { DaemonContext } from "@/commons/context.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { MIN_CONVERSATION_TOKENS } from "@/modules/llm/executor/types.ts";
import { windowFit, windowTooSmall } from "@/modules/llm/window-fit.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { envelope } from "../helpers.ts";
import { BENCH_MACHINE, pipelineBench, type Bench } from "../pipeline-bench.ts";

/** An agent with every built-in tool, as one first request of its was measured: about 10.2k tokens of prompt and 12k of schemas. */
const EVERY_TOOL = { promptTokens: 10_182, toolsTokens: 12_012, replyTokens: 8_192, maxContextRatio: 0.8 };

describe("whether a prompt and its tools leave a window room for a conversation", () => {
  test("a window of 32k does not hold an agent with every tool: the numbers, and how far over", () => {
    const fit = windowFit({ model: "qwen-small", window: 32_000, stated: true, ...EVERY_TOOL });
    expect(fit).toEqual({ model: "qwen-small", window: 32_000, stated: true, usable: 25_600, prompt: 10_182, tools: 12_012, reply: 8_192, room: -4_786, compact: false, fits: false });
  });

  test("the line is nothing left at all: an agent with little room is cramped and runs, one token over does not", () => {
    const needs = EVERY_TOOL.promptTokens + EVERY_TOOL.toolsTokens + EVERY_TOOL.replyTokens;
    const at = (usable: number) => windowFit({ model: "m", window: usable, stated: true, ...EVERY_TOOL, maxContextRatio: 1 });
    expect(at(needs)).toMatchObject({ room: 0, fits: true });
    expect(at(needs - 1)).toMatchObject({ room: -1, fits: false });
    // Less than a conversation is planned for, and still not stopped: it answers short messages.
    expect(at(needs + MIN_CONVERSATION_TOKENS - 1)).toMatchObject({ room: MIN_CONVERSATION_TOKENS - 1, fits: true });
    expect(windowFit({ model: "claude", window: 200_000, stated: true, ...EVERY_TOOL })).toMatchObject({ usable: 160_000, room: 129_614, fits: true });
  });

  test("the refusal tells the person the window and what the agent takes of it, with nothing of the machine in it", () => {
    const refusal = windowTooSmall("nouva", windowFit({ model: "qwen-small", window: 32_000, stated: true, ...EVERY_TOOL }));
    expect(refusal).toBeInstanceOf(NourideError);
    expect(refusal.code).toBe("window_too_small");
    expect(toUserMessage(refusal)).toBe(
      "I cannot answer on qwen-small: its context window is 32,000 tokens, and my instructions and tools alone take about 22,194 of the 25,600 I may use, before the 8,192 kept for a reply. That leaves no room for a conversation. An admin can give me a model with a larger window, or fewer tools.",
    );
    // The log's line names the agent and every number.
    expect(refusal.message).toBe(
      "nouva refused on qwen-small: its instructions (about 10,182 tokens) and tools (about 12,012), with 8,192 kept for a reply, need 30,386 of the 25,600 tokens a request may use on qwen-small (a window of 32,000)",
    );
  });

  test("refused on the compact profile, the person is told these are its instructions at their shortest", () => {
    const refusal = windowTooSmall("nouva", windowFit({ model: "tiny", window: 14_000, stated: true, promptTokens: 2_900, toolsTokens: 4_300, replyTokens: 8_192, maxContextRatio: 0.8, compact: true }));
    expect(toUserMessage(refusal)).toStartWith("I cannot answer on tiny: its context window is 14,000 tokens, and my instructions and tools alone, at their shortest, take about 7,200 of the 11,200 I may use");
    expect(refusal.message).toEndWith("(a window of 14,000), on the compact profile");
  });
});

describe("what doctor says of an agent refused on its model", () => {
  test("the agent, the model and the numbers, as a problem, with what to change", () => {
    const checks = smallWindows([
      { id: "nouva", windowFit: { model: "qwen-small", usable: 25_600, prompt: 10_182, tools: 12_012, reply: 8_192, refused: true } },
      { id: "nero", windowFit: { model: "claude", usable: 160_000, prompt: 10_182, tools: 12_012, reply: 8_192, refused: false } },
      { id: "kuro" },
    ]);
    expect(checks).toHaveLength(1);
    expect(checks[0]!.level).toBe("bad");
    expect(checks[0]!.message).toBe("nouva: refused on qwen-small. Its instructions (about 10,182 tokens) and tools (about 12,012), with 8,192 kept for a reply, need 30,386 of the 25,600 a request may use");
    expect(checks[0]!.hint).toContain("agents/nouva/config.toml");
    expect(checks[0]!.hint).toContain("context_window");
  });

  test("one that works on the compact profile is a warning, with the same numbers and what to change", () => {
    const checks = smallWindows([{ id: "nouva", windowFit: { model: "qwen-small", usable: 25_600, prompt: 5_100, tools: 4_300, reply: 8_192, refused: false, compact: true } }]);
    expect(checks).toHaveLength(1);
    expect(checks[0]!.level).toBe("warn");
    expect(checks[0]!.message).toBe(
      "nouva: on the compact profile on qwen-small, whose window the whole prompt leaves no room in. Its instructions (about 5,100 tokens) and tools (about 4,300), with 8,192 kept for a reply, need 17,592 of the 25,600 a request may use",
    );
    expect(checks[0]!.hint).toContain("context_window");
  });
});

describe("through the pipeline", () => {
  let bench: Bench | undefined;
  afterEach(() => bench?.dispose());

  /**
   * An agent with every built-in tool and a long SOUL.md, its pack saying `window` where one is given, asked one
   * thing. The SOUL is what makes it too heavy for 32k: with the tools needed least sent as one entry, an agent with
   * every tool and a pack of one line fits there.
   */
  async function asked(window?: number): Promise<Bench> {
    const soul = `Be brief. ${"You look after a household's machines, and you say what you did in plain words. ".repeat(160)}`;
    bench = await pipelineBench({ turns: [{ text: "here I am" }], agents: [{ id: "nouva", soul }], agentToml: `[llm]\nprovider = "test"\n${window ? `context_window = ${window}\n` : ""}\n[tools]\nenabled = ["*"]\n` });
    const stub = new Proxy({}, { get: () => () => ({}) });
    bench.pipeline.setTools(createBuiltinTools({ security: DEFAULT_CONFIG.security, startJob: (() => ({})) as never, memory: stub as never, sendFile: stub as never, attachmentRead: stub as never, nourideCli: { binary: "/bin/nouride", installDir: "/srv/nouride" } as never, update: stub as never, people: stub as never, sessionStatus: stub as never, runSubagent: stub as never, askAgent: stub as never, harness: stub as never, reflection: stub as never, mcpCatalog: { catalog: stub as never, linkFor: () => null }, notes: stub as never }));
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ text: "are you there?", timestamp: Date.now() }));
    await bench.pipeline.idle();
    return bench;
  }

  /** `/status` as the dashboard and `doctor` read it, over the bench's own agents and pipeline. */
  async function statusOf(b: Bench): Promise<{ agents: { id: string; windowFit?: Record<string, unknown> }[] }> {
    const anything: unknown = new Proxy(function () {}, { get: (_target, key) => (key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : anything), apply: () => anything });
    const token = "control-token-for-tests-0000000000";
    const app = new Hono();
    mountControlRoutes(app, {
      ctx: { config: b.config, machine: BENCH_MACHINE, gateways: new Map(), startedAt: Date.now(), status: "ready", providerErrors: new Map() } as unknown as DaemonContext,
      token,
      registry: b.registry,
      pipeline: b.pipeline,
      providers: b.providers,
      approvals: anything,
    } as unknown as ControlDeps);
    const response = await app.request("/api/control/status", { headers: { "x-nouride-token": token } }, { clientAddress: "203.0.113.10" });
    expect(response.status).toBe(200);
    return (await response.json()) as { agents: { id: string; windowFit?: Record<string, unknown> }[] };
  }

  type Sent = { messages: { content: string }[]; tools: { function: { name: string; parameters: { properties: { tool?: { enum: string[] } } } } }[] };
  type Fit = { model: string; usable: number; prompt: number; tools: number; reply: number; room: number; refused: boolean; compact?: boolean };
  const fitOf = async (b: Bench) => (await statusOf(b)).agents.find((agent) => agent.id === "nouva")?.windowFit as Fit;
  /** What marks each harness: a line only the compact one has, and a heading of the whole one it leaves out. */
  const COMPACT_LINE = "- The rest of your tools are behind `use_tool`";
  const WHOLE_LINE = "**Who does the work**";

  test("on a window its pack states at 32k it answers on the compact profile: the short harness, the core tools whole, every other behind use_tool", async () => {
    const b = await asked(32_000);
    expect(b.gateway.lastText()).toBe("here I am");
    const sent = b.requests[0] as Sent;
    const system = sent.messages[0]!.content;
    expect(system).toContain(COMPACT_LINE);
    expect(system).not.toContain(WHOLE_LINE);
    const names = sent.tools.map((tool) => tool.function.name);
    expect(names).toEqual(expect.arrayContaining(["read", "write", "edit", "glob", "grep", "exec", "use_tool"]));
    // Held all the same, a round trip away: named by the one entry, not sent whole.
    for (const behind of ["delegate", "memory_write", "send_file", "plan", "notes"]) expect(names).not.toContain(behind);
    expect(sent.tools.find((tool) => tool.function.name === "use_tool")!.function.parameters.properties.tool!.enum).toEqual(expect.arrayContaining(["delegate", "memory_write", "send_file", "plan", "notes"]));

    // Whoever runs the daemon reads that it is on it, with the numbers of what was sent.
    const fit = await fitOf(b);
    expect(fit).toMatchObject({ model: "test-model", usable: 25_600, reply: 8_192, refused: false, compact: true });
    expect(fit.room).toBe(25_600 - fit.prompt - fit.tools - 8_192);
    expect(fit.room).toBeGreaterThan(MIN_CONVERSATION_TOKENS);
    expect(smallWindows([{ id: "nouva", windowFit: fit }]).map((check) => check.level)).toEqual(["warn"]);
  });

  test("on a window its pack states that even the compact profile does not fit, the turn is refused before any model is asked, and the person is told the numbers", async () => {
    const b = await asked(14_000);
    expect(b.requests).toHaveLength(0);
    const said = b.gateway.lastText() ?? "";
    expect(said).toStartWith("I cannot answer on test-model: its context window is 14,000 tokens, and my instructions and tools alone, at their shortest, take about ");
    expect(said).toContain(" of the 11,200 I may use, before the 8,192 kept for a reply. That leaves no room for a conversation.");

    // And whoever runs the daemon reads it where they look: `/status`, which the agent's Model tab and doctor print.
    const fit = await fitOf(b);
    expect(fit).toMatchObject({ model: "test-model", usable: 11_200, reply: 8_192, refused: true, compact: true });
    expect(fit.room).toBe(11_200 - fit.prompt - fit.tools - 8_192);
    expect(fit.room).toBeLessThan(0);
    expect(smallWindows([{ id: "nouva", windowFit: fit }]).map((check) => check.level)).toEqual(["bad"]);
  });

  test("on a window nobody stated, the same agent is planned at the 32k guess: it answers on the compact profile, and nothing says refused", async () => {
    const b = await asked();
    expect(b.requests).toHaveLength(1);
    expect(b.gateway.lastText()).toBe("here I am");
    expect((b.requests[0] as Sent).messages[0]!.content).toContain(COMPACT_LINE);
    expect(await fitOf(b)).toMatchObject({ refused: false, compact: true });
  });

  test("on a window that holds it, it answers on the whole prompt, and its numbers are there with room left", async () => {
    const b = await asked(200_000);
    expect(b.gateway.lastText()).toBe("here I am");
    // The whole harness and every tool by its own name or its usual entry: nothing of the compact profile.
    const sent = b.requests[0] as Sent;
    expect(sent.messages[0]!.content).toContain(WHOLE_LINE);
    expect(sent.messages[0]!.content).not.toContain(COMPACT_LINE);
    expect(sent.tools.map((tool) => tool.function.name)).toEqual(expect.arrayContaining(["delegate", "memory_write", "send_file", "plan", "notes"]));
    const fit = await fitOf(b);
    expect(fit).toMatchObject({ usable: 160_000, refused: false });
    expect(fit).not.toHaveProperty("compact");
    expect(fit.room).toBeGreaterThan(100_000);
  });
});
