/**
 * What reaches whoever asked when a provider declines a reply on content grounds as a finish of its own, a success on the
 * wire (`content_filter`, `refusal`), through the real pipeline. It was read as an answer of no words: the person was told
 * that nothing came of it and to rephrase, half an answer was sent as the whole, and a helper that was declined at its
 * first word was asked for its last ones and handed back as `success`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { UsageStore } from "@/modules/llm/usage.store.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

const DECLINED = "The model declined to answer that on content grounds.";

async function daemon(turns: BenchOptions["turns"]) {
  const bench = await pipelineBench({
    turns,
    agentToml: `[llm]\nprovider = "test"\n\n[tools]\nenabled = ["delegate"]\n`,
    configure: (config) => {
      config.queue.steerReply = false;
    },
    deps: ({ db }) => ({ usage: new UsageStore(db) }),
  });
  benches.push(bench);
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, runSubagent: bench.pipeline.subagentRunner() }));
  bench.pipeline.attach();
  return {
    bench,
    say: async (text: string): Promise<string | undefined> => {
      bench.gateway.receive(envelope({ id: text, timestamp: Date.now(), text }));
      await bench.pipeline.idle();
      return bench.gateway.lastText();
    },
  };
}

describe("a reply the provider declined", () => {
  test("before its first word: the person is told so, and it is not asked again", async () => {
    const d = await daemon([{ declined: true }, { text: "never asked for" }]);
    expect(await d.say("hello")).toBe(DECLINED);
    expect(d.bench.requests).toHaveLength(1);
    expect(d.bench.turns.forChat(d.bench.gateway.id, "chat-1")[0]).toMatchObject({ status: "failed" });
  });

  test("part-way: half an answer is not sent as the whole, nor kept as what was said, and what it cost is on record", async () => {
    const d = await daemon([{ text: "The first half of it", declined: true }]);
    expect(await d.say("hello")).toBe(DECLINED);
    const spent = d.bench.db.prepare("SELECT purpose, input_tokens > 0 AS sent, output_tokens > 0 AS written FROM llm_usage").all();
    expect(spent).toEqual([{ purpose: "turn", sent: 1, written: 1 }]);
    const stored = JSON.stringify(d.bench.sessions.load({ agentId: "nouva", gatewayId: d.bench.gateway.id, chatId: "chat-1" }).messages);
    expect(stored).not.toContain("The first half");
  });

  test("a helper's: handed back as failed with why, never as success", async () => {
    const brief = { goal: "Look at the shop", context: "It is open.", deliverable: "What it sells." };
    const d = await daemon([{ toolCalls: [{ id: "d1", name: "delegate", args: { tasks: [brief] } }] }, { declined: true }, { text: "The helper was declined." }]);
    expect(await d.say("what does it sell?")).toBe("The helper was declined.");
    const told = JSON.stringify(d.bench.requests[2].messages.at(-1));
    expect(told).toContain("[nouva · failed]");
    expect(told).toContain(DECLINED);
    expect(told).not.toContain("success");
  });
});
