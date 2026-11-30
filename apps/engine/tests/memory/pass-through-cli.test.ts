/**
 * The nightly pass on an install with no model of Nouride's, set up on a coding CLI alone: an agent with no provider
 * has its conversations filed through its own CLI (`boot/memory-pass.ts`, `external-agents/helper-prompt.ts`). The pass
 * asked a provider that was not there, every conversation it tried to file failed, and the night after tried them again.
 */

import { describe, expect, test } from "bun:test";
import { addLogSink } from "@nouride/shared";
import { startMemoryPass } from "@/boot/memory-pass.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { PASS_CALL_FAILED } from "@/modules/llm/helper-trouble.ts";
import { GADING_DM, at, household } from "./fixture.ts";

const FILED = JSON.stringify({ summary: "Said hello.", tags: [], importance: 2 });

async function night(options: { agent: Record<string, unknown>; cli?: (text: string) => Promise<string>; passProvider?: string; passModel?: string; tokens?: number | null }) {
  const h = await household();
  const asked = { cli: [] as string[], provider: [] as string[], models: [] as (string | undefined)[] };
  const warned: string[] = [];
  addLogSink((entry) => {
    if (entry.level === "warn" && entry.component === "memory.pass") warned.push(entry.message);
  });
  try {
    const config = { ...structuredClone(DEFAULT_CONFIG), memory: { ...h.config.memory, passProvider: options.passProvider ?? "", passModel: options.passModel ?? (options.passProvider ? "m-pass" : "") }, daemon: h.config.daemon };
    h.dm(GADING_DM, "nouva", "halo", "halo", at(9));
    const pass = startMemoryPass({
      config,
      registry: { enabled: () => [{ config: { id: "nouva", ...options.agent } }] as never },
      providers: {
        get: (profile: string) => {
          asked.provider.push(profile);
          if (!profile) throw new Error('provider profile "" is not defined (known: )');
          return { chat: async ({ model }: { model: string }) => ({ text: FILED, model, usage: { inputTokens: 1, outputTokens: 1 } }) } as never;
        },
      },
      memory: h.memory,
      now: () => h.clock.now,
      ...(options.cli ? { cli: async (_agent, text, model) => (asked.cli.push(text), asked.models.push(model), { text: await options.cli!(text), tokens: options.tokens ?? null }) } : {}),
    });
    try {
      const ran = await pass.run();
      return { asked, warned, report: "report" in ran ? { filed: ran.report.filed, failed: ran.report.failed.length } : null, spent: "report" in ran ? ran.report.spent : null };
    } finally {
      clearInterval(pass.timer);
    }
  } finally {
    h.close();
  }
}

const ON_CLI = { external: { cli: "claude-code" }, llm: { provider: "", model: "" } };

describe("the nightly pass for an agent with no model of Nouride's", () => {
  test("files its conversation through its coding CLI, handed the pass's instructions and the conversation, and asks no provider", async () => {
    const { asked, report, warned } = await night({ agent: ON_CLI, cli: async () => FILED });
    expect(report).toEqual({ filed: 1, failed: 0 });
    expect(asked.provider).toEqual([]);
    expect(asked.cli).toHaveLength(1);
    // Both halves of the prompt, in one text: what to write, then the conversation.
    expect(asked.cli[0]).toContain("halo");
    expect(asked.cli[0]!.indexOf("summary")).toBeGreaterThan(-1);
    expect(warned.filter((message) => message === PASS_CALL_FAILED)).toEqual([]);
  });

  // `pass_model = "small"` was resolved from `[llm]`, whose models are a provider's, and then not handed on at all.
  test("the tier `pass_model` names is its CLI's own lighter model, handed to the CLI; with none named, nothing is, and the CLI runs the agent's model", async () => {
    const tiered = { external: { cli: "claude-code", model: "opus", smallModel: "haiku" }, llm: { provider: "", model: "left-over", smallModel: "left-small" } };
    expect((await night({ agent: tiered, cli: async () => FILED, passModel: "small" })).asked.models).toEqual(["haiku"]);
    // A tier it names no model for is the one it runs on.
    expect((await night({ agent: tiered, cli: async () => FILED, passModel: "high" })).asked.models).toEqual(["opus"]);
    expect((await night({ agent: tiered, cli: async () => FILED })).asked.models).toEqual([undefined]);
    expect((await night({ agent: ON_CLI, cli: async () => FILED, passModel: "small" })).asked.models).toEqual([undefined]);
  });

  test("what the CLI says a call took is counted as the run's, and a CLI that says nothing adds nothing: never a guess", async () => {
    expect((await night({ agent: ON_CLI, cli: async () => FILED, tokens: 1234 })).spent).toEqual({ tokens: 1234, estimated: false });
    expect((await night({ agent: ON_CLI, cli: async () => FILED, tokens: null })).spent).toEqual({ tokens: 0, estimated: false });
  });

  test("with no CLI to ask, or one that fails, the conversation is not filed and it is said, as any call that fails", async () => {
    const none = await night({ agent: ON_CLI });
    expect([none.report, none.asked.provider]).toEqual([{ filed: 0, failed: 1 }, [""]]);
    const failing = await night({ agent: ON_CLI, cli: async () => Promise.reject(new Error("Claude Code is not signed in")) });
    // Said in the words the health page reads back, once.
    expect([failing.report, failing.asked.provider, failing.warned.filter((message) => message === PASS_CALL_FAILED).length]).toEqual([{ filed: 0, failed: 1 }, [], 1]);
    // An answer of no words is no answer.
    expect((await night({ agent: ON_CLI, cli: async () => "" })).report).toEqual({ filed: 0, failed: 1 });
  });

  test("an agent on a CLI that has a model, or an install that names one for the pass, is filed by that model: the plan is not spent where a key pays", async () => {
    const own = await night({ agent: { external: { cli: "claude-code" }, llm: { provider: "main", model: "m-default" } }, cli: async () => FILED });
    expect([own.report, own.asked.cli, own.asked.provider]).toEqual([{ filed: 1, failed: 0 }, [], ["main"]]);
    const named = await night({ agent: ON_CLI, cli: async () => FILED, passProvider: "helper" });
    expect([named.report, named.asked.cli, named.asked.provider[0]]).toEqual([{ filed: 1, failed: 0 }, [], "helper"]);
    // And an agent a model answers, with no provider, is not handed to a CLI it does not have.
    const model = await night({ agent: { llm: { provider: "", model: "" } }, cli: async () => FILED });
    expect([model.report, model.asked.cli]).toEqual([{ filed: 0, failed: 1 }, []]);
  });
});
