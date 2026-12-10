/**
 * The small and the high tier each keep their own effort (`[llm] small_effort` / `high_effort`, and the install's in
 * `[llm.defaults]`), through the real pipeline: a helper on a tier and an agent asked on one think at that tier's
 * effort, a chat's turn at the agent's own. A mission's turns (its high tier) are `missions/tier-effort.test.ts`'s.
 * Before, every piece of work was sent the agent's one effort: a stronger model for hard work thought no longer than a
 * chat.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { ConfigError } from "@nouride/shared";
import { parseAgentConfig } from "@nouride/persona";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { envelope } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";

const TOOLS = '\n\n[tools]\nenabled = ["delegate", "ask_agent"]\napproval_required = []\n';
/** Nouva thinks at medium in its chats, low on small work and xhigh on high work, on one model. */
const NOUVA = `[llm]\nprovider = "test"\neffort = "medium"\nsmall_effort = "low"\nhigh_effort = "xhigh"${TOOLS}`;
/** Nox names no tier effort: the install's high is its high. */
const NOX = `[llm]\nprovider = "test"\neffort = "medium"${TOOLS}`;

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

async function daemon(turns: NonNullable<BenchOptions["turns"]>): Promise<Bench> {
  const bench = await pipelineBench({
    turns,
    agents: [
      { id: "nouva", configToml: NOUVA },
      { id: "nox", configToml: NOX },
    ],
    config: {
      daemon: { orchestrator: "nouva" },
      agents: { mentions_enabled: true },
      llm: { defaults: { provider: "test", model: "test-model", high_effort: "high" } },
    },
  });
  benches.push(bench);
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, runSubagent: bench.pipeline.subagentRunner(), askAgent: { run: bench.pipeline.peerTurnRunner(), ...peersFrom(bench.registry, () => true) } }));
  bench.pipeline.attach();
  return bench;
}

const BRIEF = { goal: "Check the free disk on the box.", context: "The data lives under /srv.", deliverable: "Free space, in GB." };
const efforts = (bench: Bench) => bench.requests.map((request: { reasoning_effort?: string }) => request.reasoning_effort ?? null);

async function ask(bench: Bench, text: string, answer: string): Promise<void> {
  bench.gateway.receive(envelope({ id: `m-${text}`, text, timestamp: Date.now() }));
  await eventually(() => bench.gateway.sent.some((message) => message.text === answer), 5_000, "the agent's answer");
}

describe("the work an agent starts on a tier", () => {
  test("a helper on `small` thinks at the agent's small effort, on `high` at its high; the chat at its own", async () => {
    const bench = await daemon([
      { toolCalls: [{ id: "d1", name: "delegate", args: { tasks: [BRIEF], tier: "small" } }] },
      { text: "40 GB free." },
      { toolCalls: [{ id: "d2", name: "delegate", args: { tasks: [BRIEF], tier: "high" } }] },
      { text: "40 GB, checked twice." },
      { text: "Masih 40 GB." },
    ]);
    await ask(bench, "disk masih lega?", "Masih 40 GB.");
    expect(efforts(bench)).toEqual(["medium", "low", "medium", "xhigh", "medium"]);
  });

  test("an agent asked on `high` that names none thinks at the install's high effort; unsaid, at its own", async () => {
    const bench = await daemon([
      { toolCalls: [{ id: "a1", name: "ask_agent", args: { agent: "nox", task: "Review the release notes for mistakes.", tier: "high" } }] },
      { text: "two typos" },
      { toolCalls: [{ id: "a2", name: "ask_agent", args: { agent: "nox", task: "Is the build green? Say yes or no." } }] },
      { text: "yes" },
      { text: "Notes ada dua typo, build hijau." },
    ]);
    await ask(bench, "cek notes sama build", "Notes ada dua typo, build hijau.");
    expect(efforts(bench)).toEqual(["medium", "high", "medium", "medium", "medium"]);
  });
});

describe("a tier's effort in a pack", () => {
  const load = (llm: Record<string, unknown>, external = false) => parseAgentConfig("nix", { llm, ...(external ? { external: { cli: "claude-code" } } : {}) } as never, { defaults: DEFAULT_CONFIG.llm.defaults });

  test("a level, kept as written; one that is no level refused at load with the levels named", () => {
    expect(load({ high_effort: "xhigh" }).llm).toMatchObject({ highEffort: "xhigh" });
    expect(load({}).llm.highEffort).toBeUndefined();
    expect(() => load({ small_effort: "turbo" })).toThrow(ConfigError);
    expect(() => load({ small_effort: "turbo" })).toThrow("[llm] small_effort must be one of low, medium, high, xhigh, max");
  });

  test("for an agent a coding CLI answers, a word its CLI names a level by too", () => {
    expect(load({ high_effort: "ultra" }, true).llm).toMatchObject({ highEffort: "ultra" });
    expect(() => load({ high_effort: "ultra" })).toThrow("[llm] high_effort must be one of");
  });
});
