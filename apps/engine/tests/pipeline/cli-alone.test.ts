/**
 * An agent a coding CLI answers on an install with no model provider: a subscription and no API key. Seen on a real
 * first run: every turn answered, then was logged as failed one millisecond later ("provider profile \"\" is not
 * defined"), because the client a summary would be asked of was looked up after each reply, with nothing to summarize.
 * The person read "My configuration is invalid" under each answer.
 */

import { describe, expect, test } from "bun:test";
import type { LoadedAgent, ToolContext } from "@nouride/shared";
import type { ExecutorDeps, TurnBrain, TurnRequest } from "@/modules/llm/executor/types.ts";
import { helperRole } from "@/modules/tools/builtins/delegate.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const NO_COMPACTION = { threshold: 1e15, limit: 1e15, totalLimit: 1e15, source: "external agent", summaryModel: "", summarizerWindow: 0 };

/** A CLI that answers "Done." and keeps the conversation, as the runner does. */
const cli = {
  runnerFor: (_agent: LoadedAgent, d: ExecutorDeps): TurnBrain => ({
    run: async (req) => {
      d.onText?.("Done.");
      const said = [req.userMessage, { role: "assistant" as const, content: "Done.", timestamp: Date.now() }];
      return { text: "Done.", messages: [...req.history, ...said], turnMessages: said, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 1, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction: NO_COMPACTION, tokenScale: 1, answeredBy: "Claude Code · sonnet" };
    },
  }),
};

const alone = () =>
  pipelineBench({
    config: { providers: {}, llm: { defaults: { provider: "", model: "" } } },
    agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\n' }],
    deps: { externalAgents: cli },
  });

describe("an agent on a coding CLI, on an install with no model provider", () => {
  test("answers, and its turn ends as answered: nothing is said under the answer", async () => {
    const b = await alone();
    expect(b.registry.get("nouva")?.config.llm.provider).toBe("");
    b.pipeline.attach();
    b.gateway.receive(envelope({ id: "m1", text: "halo", timestamp: Date.now() }));
    await eventually(() => b.turns.forChat("telegram:main", "chat-1").some((turn) => turn.status !== "running"), 4_000, "the turn's end");
    await b.pipeline.idle();
    expect(b.turns.forChat("telegram:main", "chat-1").map((turn) => turn.status)).toEqual(["done"]);
    expect(b.gateway.sent.map((message) => message.text)).toEqual(["Done."]);
    b.dispose();
  });

  test("/compact says it could not summarize, in its own words, and the conversation is kept", async () => {
    const b = await alone();
    b.pipeline.attach();
    for (const id of ["m1", "m2"]) {
      b.gateway.receive(envelope({ id, text: `message ${id}`, timestamp: Date.now() }));
      await eventually(() => b.gateway.sent.filter((message) => message.text === "Done.").length === (id === "m1" ? 1 : 2), 4_000, `the answer to ${id}`);
      await b.pipeline.idle();
    }
    b.gateway.receive(envelope({ id: "m3", text: "/compact", timestamp: Date.now() }));
    await eventually(() => b.gateway.sent.length === 3, 4_000, "the command's reply");
    expect(b.gateway.sent[2]?.text).toBe("Could not summarize just now. The conversation is unchanged.");
    b.dispose();
  });
});

describe("a helper of an agent whose coding CLI is its only model", () => {
  const BRIEF = { goal: "Check the free disk on the box.", context: "The data lives under /srv.", deliverable: "Free space, in GB." };
  const ctxOf = (signal: AbortSignal) => ({ agentId: "nouva", gateway: "telegram", gatewayId: "telegram:main", chatId: "chat-1", chatType: "dm", senderId: "555", sessionId: "ses_1", signal }) as unknown as ToolContext;

  test("runs through that CLI as a turn of its own: its role said with the brief, in a session beside the chat's, and its report comes back", async () => {
    const seen: { agent: string; req: TurnRequest }[] = [];
    const b = await pipelineBench({
      config: { providers: {}, llm: { defaults: { provider: "", model: "" } } },
      agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\n' }],
      deps: {
        externalAgents: {
          runnerFor: (agent: LoadedAgent): TurnBrain => ({
            run: async (req) => {
              seen.push({ agent: agent.config.id, req });
              const said = [req.userMessage, { role: "assistant" as const, content: "40 GB free.", timestamp: Date.now() }];
              return { text: "40 GB free.", messages: said, turnMessages: said, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 1, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction: NO_COMPACTION, tokenScale: 1 };
            },
          }),
        },
      },
    });
    const result = await b.pipeline.subagentRunner()({ brief: BRIEF, ctx: ctxOf(new AbortController().signal) });
    expect(result).toMatchObject({ status: "success", summary: "40 GB free." });
    expect(seen).toHaveLength(1);
    const { agent, req } = seen[0]!;
    expect(agent).toBe("nouva");
    // A conversation of its own in the CLI, named by the helper's session: the chat's is where its parent's prompt waits.
    expect(req.cliSession).toStartWith("helper|");
    expect(req.cliSession).toBe(`helper|${req.sessionId}`);
    expect(req.helper).toBe(true);
    // The role a model's helper has as its persona, said first: the CLI reads the agent's own instruction file.
    const content = String(req.userMessage.content);
    expect(content.startsWith(helperRole({ background: false }))).toBe(true);
    expect(content).toContain("Check the free disk on the box.");
    // No helper starts a helper, on a CLI as on a model.
    expect(req.toolset.definitions.map((definition) => definition.name)).not.toContain("delegate");
    b.dispose();
  });

  // A helper on `small` was handed `[llm.defaults] small_model`, a provider's model, for the CLI to switch to; and an
  // agent's page had no lighter model to name.
  test("on a tier, it runs on the CLI's own model of that tier, set on its own session; a tier with none, or `default`, names no model at all", async () => {
    const models: (string | undefined)[] = [];
    const b = await pipelineBench({
      // What a subscription-alone install can have left of the provider it once had.
      config: { providers: {}, llm: { defaults: { provider: "", model: "", small_model: "left-small", high_model: "left-high" } } },
      agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\nmodel = "opus"\nsmall_model = "haiku"\n' }],
      deps: {
        externalAgents: {
          runnerFor: (): TurnBrain => ({
            run: async (req) => {
              models.push(req.model);
              const said = [req.userMessage, { role: "assistant" as const, content: "40 GB free.", timestamp: Date.now() }];
              return { text: "40 GB free.", messages: said, turnMessages: said, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 1, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction: NO_COMPACTION, tokenScale: 1 };
            },
          }),
        },
      },
    });
    const run = b.pipeline.subagentRunner();
    for (const tier of ["small", "high", "default", undefined] as const) await run({ brief: BRIEF, ctx: ctxOf(new AbortController().signal), ...(tier ? { tier } : {}) });
    // `high` has no model of its own: the one the agent runs on, which its CLI is on already.
    expect(models).toEqual(["haiku", undefined, undefined, undefined]);
    b.dispose();
  });

  test("an agent on a coding CLI that has a model keeps its helper on that model, in Nouride's own loop", async () => {
    const through: string[] = [];
    const b = await pipelineBench({
      turns: [{ text: "40 GB free." }],
      agents: [{ id: "nouva", configToml: '[llm]\nprovider = "test"\n\n[external]\ncli = "claude-code"\n' }],
      deps: { externalAgents: { runnerFor: (agent: LoadedAgent): TurnBrain => ({ run: async () => (through.push(agent.config.id), Promise.reject(new Error("not the CLI's"))) }) } },
    });
    const result = await b.pipeline.subagentRunner()({ brief: BRIEF, ctx: ctxOf(new AbortController().signal) });
    expect(result).toMatchObject({ status: "success", summary: "40 GB free." });
    expect(through).toEqual([]);
    expect(b.requests).toHaveLength(1);
    b.dispose();
  });
});

describe("an agent a coding CLI answers, asked by another agent on a tier", () => {
  const peerBench = async (noxToml: string, seen: { agent: string; model: string | undefined }[]) => {
    const b = await pipelineBench({
      turns: [],
      config: { daemon: { orchestrator: "nouva" }, agents: { mentions_enabled: true }, llm: { defaults: { provider: "test", model: "test-model", small_model: "m-small", high_model: "m-high" } } },
      agents: [
        { id: "nouva", configToml: '[llm]\nprovider = "test"\n' },
        { id: "nox", configToml: noxToml },
      ],
      deps: {
        externalAgents: {
          runnerFor: (agent: LoadedAgent): TurnBrain => ({
            run: async (req) => {
              seen.push({ agent: agent.config.id, model: req.model });
              const said = [req.userMessage, { role: "assistant" as const, content: "yes", timestamp: Date.now() }];
              return { text: "yes", messages: said, turnMessages: said, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 1, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction: NO_COMPACTION, tokenScale: 1 };
            },
          }),
        },
      },
    });
    const ctx = { agentId: "nouva", gateway: "telegram", gatewayId: "telegram:main", chatId: "chat-1", chatType: "dm", senderId: "555", sessionId: "ses_1", signal: new AbortController().signal } as unknown as ToolContext;
    const ask = (tier?: "small" | "default" | "high") => b.pipeline.peerTurnRunner()({ to: "nox", from: "nouva", task: "Is the build green?", ctx, ...(tier ? { tier } : {}) });
    return { b, ask };
  };

  // Nox on a coding CLI and on the install's provider too: its `[llm]` tiers are the provider's, m-small and m-high.
  test("answers on its CLI's own model of that tier, never on its provider's: `small` handed the CLI the install's small model's name", async () => {
    const seen: { agent: string; model: string | undefined }[] = [];
    const { b, ask } = await peerBench('[llm]\nprovider = "test"\n\n[external]\ncli = "claude-code"\nmodel = "opus"\nhigh_model = "opus-max"\n', seen);
    for (const tier of ["small", "high", "default", undefined] as const) expect(await ask(tier)).toMatchObject({ status: "success", summary: "yes" });
    // `small` has no model of its own: the one it runs on, which its CLI is on already, so none is named.
    expect(seen).toEqual([
      { agent: "nox", model: undefined },
      { agent: "nox", model: "opus-max" },
      { agent: "nox", model: undefined },
      { agent: "nox", model: undefined },
    ]);
    b.dispose();
  });

  test("one that names no model of its CLI at all is asked for none, on any tier", async () => {
    const seen: { agent: string; model: string | undefined }[] = [];
    const { b, ask } = await peerBench('[llm]\nprovider = "test"\n\n[external]\ncli = "claude-code"\n', seen);
    for (const tier of ["small", "high"] as const) await ask(tier);
    expect(seen.map((turn) => turn.model)).toEqual([undefined, undefined]);
    b.dispose();
  });
});

describe("a level its coding CLI names itself, chosen in a chat", () => {
  /** What each turn's request carried of an effort, as its runner read it. */
  const carried: Pick<TurnRequest, "effort" | "cliEffort">[] = [];
  const seeing = {
    ...cli,
    offeredEfforts: () => ["low", "high", "ultra"],
    runnerFor: (agent: LoadedAgent, d: ExecutorDeps): TurnBrain => ({
      run: async (req) => {
        carried.push({ ...(req.effort ? { effort: req.effort } : {}), ...(req.cliEffort ? { cliEffort: req.cliEffort } : {}) });
        return cli.runnerFor(agent, d).run(req);
      },
    }),
  };
  const say = async (b: Awaited<ReturnType<typeof pipelineBench>>, id: string, text: string, replies: number) => {
    b.gateway.receive(envelope({ id, text, timestamp: Date.now() }));
    await eventually(() => b.gateway.sent.length === replies, 4_000, `the reply to ${text}`);
    await b.pipeline.idle();
    return b.gateway.sent.at(-1)?.text;
  };

  test("reaches its turn as the CLI's own, apart from what a model would be sent; a level of Nouride's is the one for both", async () => {
    // Codex offered `ultra` for one of its models: `/effort ultra` was refused as no level at all.
    carried.length = 0;
    const b = await pipelineBench({
      config: { providers: {}, llm: { defaults: { provider: "", model: "" } } },
      agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\n' }],
      deps: { externalAgents: seeing },
    });
    b.pipeline.attach();
    expect(await say(b, "m1", "/effort ultra", 1)).toBe("Effort for this chat is now `ultra`, from the next message.");
    await say(b, "m2", "halo", 2);
    expect(await say(b, "m3", "/effort high", 3)).toBe("Effort for this chat is now `high`, from the next message.");
    await say(b, "m4", "halo again", 4);
    expect(await say(b, "m5", "/effort default", 5)).toBe("Back to the CLI's own effort.");
    await say(b, "m6", "and again", 6);
    expect(carried).toEqual([{ cliEffort: "ultra" }, { effort: "high" }, {}]);
    b.dispose();
  });
});
