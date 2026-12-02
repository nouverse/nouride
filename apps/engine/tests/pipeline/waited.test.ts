/**
 * What a chat waits on (`pipeline/waited.ts`), through the real pipeline: a person's message, Nouva's turn, the agents
 * it asks. The chat's strip draws these from the first second, before anything moves to the background.
 *
 * The first 45 seconds of an ask were a step of the asking turn and nothing else. What each test holds: an ask waited
 * on is there while it runs and gone once answered; of two asked at once, the one that answered first shows done while
 * the other works; Stop ends one, the asking turn reads it stopped and goes on; one that moves to the background leaves
 * for its job; another chat's asks are not this one's.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { GlobalConfig } from "@nouride/shared";
import { AuditLog } from "@/commons/audit.store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

interface Said {
  text?: string;
  toolCalls?: { id: string; name: string; args: unknown }[];
}
interface Body {
  messages: { role: string; content: unknown }[];
}

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "";
const whoAsks = (body: Body): string => /\(agent id: ([^)]+)\)/.exec(textOf(body.messages[0]?.content))?.[1] ?? "?";
const toolResults = (body: Body): string[] => body.messages.filter((message) => message.role === "tool").map((message) => textOf(message.content));

function provider(answer: (who: string, body: Body) => Said | Promise<Said>) {
  return (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Body;
    // As a real request is: ended by its signal, so a stop reaches a call that would never answer.
    const aborted = new Promise<never>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true }));
    const said = await Promise.race([answer(whoAsks(body), body), aborted]);
    const calls = (said.toolCalls ?? []).map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }));
    return Response.json({
      model: "test-model",
      choices: [{ message: { content: said.text ?? "", ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: calls.length ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  }) as unknown as typeof fetch;
}

/** A promise the test opens. */
function gate() {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

const benches: Bench[] = [];
const stores: JobStore[] = [];
afterEach(async () => {
  for (const jobs of stores.splice(0)) await jobs.killAll();
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

const PACK = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["ask_agent"]\napproval_required = []\n';
const WEB = "web:dashboard";
const TASK = "Check why the build failed and say which step it was.";

async function daemon(answer: (who: string, body: Body) => Said | Promise<Said>, waitMs = 10_000) {
  const local = new LocalGateway();
  let jobs!: JobStore;
  const bench = await pipelineBench({
    fetch: () => provider(answer),
    gateways: [local],
    agents: ["nouva", "nox", "nera"].map((id) => ({ id, configToml: PACK })),
    config: { daemon: { orchestrator: "nouva" }, llm: { streaming: { enabled: false } } },
    configure: (config: GlobalConfig) => {
      config.queue.steerReply = false;
    },
    deps: ({ db, dataDir, config }) => {
      jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 4, maxMs: () => config.security.jobMaxMs });
      return { jobs };
    },
  });
  benches.push(bench);
  stores.push(jobs);
  bench.pipeline.setTools(
    createBuiltinTools({
      security: bench.config.security,
      askAgent: { run: bench.pipeline.peerTurnRunner(), start: bench.pipeline.askRunner(), waitMs, ...peersFrom(bench.registry, () => true) },
      audit: new AuditLog(bench.db),
    }),
  );
  bench.pipeline.attach();
  jobs.setOnComplete((completion) => bench.pipeline.wakeForJob(completion));
  return {
    bench,
    jobs,
    say: (text: string, chatId = "web-1") => local.dispatch({ text, chatId, chatType: "dm", agentId: "nouva" } as never),
    waits: (chatId = "web-1") => bench.pipeline.waitedIn(WEB, chatId).map((work) => ({ kind: work.kind, agentId: work.agentId, task: work.task, state: work.state })),
  };
}

const ask = (agent: string): Said => ({ toolCalls: [{ id: `a-${agent}`, name: "ask_agent", args: { agent, task: TASK } }] });

describe("what a chat waits on, while it waits", () => {
  test("an ask waited on is there from its start, with what it was asked, and gone once answered", async () => {
    const answers = gate();
    let told = "";
    const d = await daemon(async (who, body) => {
      if (who === "nox") {
        await answers.opened;
        return { text: "Lint failed." };
      }
      if (toolResults(body).length === 0) return ask("nox");
      told = toolResults(body)[0]!;
      return { text: "Nox says lint." };
    });
    d.say("why did the build fail?");
    await eventually(() => d.waits().length > 0, 4_000, "the ask listed");
    expect(d.waits()).toEqual([{ kind: "ask", agentId: "nox", task: TASK, state: "working" }]);
    // Another chat's asks are not this one's.
    expect(d.waits("web-2")).toEqual([]);
    answers.open();
    await d.bench.pipeline.idle();
    expect(told).toContain("Lint failed.");
    expect(d.waits()).toEqual([]);
  });

  test("of two asked at once, the one that answered shows done while the other works; both go with the last", async () => {
    const nera = gate();
    const d = await daemon(async (who, body) => {
      if (who === "nox") return { text: "Lint failed." };
      if (who === "nera") {
        await nera.opened;
        return { text: "Tests passed." };
      }
      if (toolResults(body).length === 0) return { toolCalls: [{ id: "a1", name: "ask_agent", args: { asks: [{ agent: "nox", task: TASK }, { agent: "nera", task: "And the tests?" }] } }] };
      return { text: "Both answered." };
    });
    d.say("why did the build fail?");
    await eventually(() => d.waits().some((work) => work.state === "done"), 4_000, "nox done");
    expect(d.waits()).toEqual([
      { kind: "ask", agentId: "nox", task: TASK, state: "done" },
      { kind: "ask", agentId: "nera", task: "And the tests?", state: "working" },
    ]);
    nera.open();
    await d.bench.pipeline.idle();
    expect(d.waits()).toEqual([]);
  });

  test("Stop ends one: the asking turn reads it stopped and goes on", async () => {
    let told = "";
    const d = await daemon(async (who, body) => {
      // Nox would never answer: only its Stop ends it.
      if (who === "nox") return new Promise<Said>(() => {});
      if (toolResults(body).length === 0) return ask("nox");
      told = toolResults(body)[0]!;
      return { text: "Nox was stopped, so I could not check." };
    });
    d.say("why did the build fail?");
    await eventually(() => d.waits().length > 0, 4_000, "the ask listed");
    const id = d.bench.pipeline.waitedIn(WEB, "web-1")[0]!.id;
    expect(d.bench.pipeline.stopWaited(id)).toBe(true);
    await d.bench.pipeline.idle();
    expect(told).toContain("it was stopped before it finished");
    expect(d.bench.turns.forChat(WEB, "web-1").map((turn) => [turn.agentId, turn.status, turn.reply])).toEqual([["nouva", "done", "Nox was stopped, so I could not check."]]);
    expect(d.waits()).toEqual([]);
    // Stopped already: a second press stops nothing.
    expect(d.bench.pipeline.stopWaited(id)).toBe(false);
  });

  test("of two asked at once, one stopped from its row leaves the list at once while the other still works", async () => {
    const nera = gate();
    const d = await daemon(async (who, body) => {
      if (who === "nox") return new Promise<Said>(() => {});
      if (who === "nera") {
        await nera.opened;
        return { text: "Tests passed." };
      }
      if (toolResults(body).length === 0) return { toolCalls: [{ id: "a1", name: "ask_agent", args: { asks: [{ agent: "nox", task: TASK }, { agent: "nera", task: "And the tests?" }] } }] };
      return { text: "Nera answered; Nox was stopped." };
    });
    d.say("why did the build fail?");
    await eventually(() => d.waits().length === 2, 4_000, "both listed");
    const nox = d.bench.pipeline.waitedIn(WEB, "web-1").find((work) => work.agentId === "nox")!;
    d.bench.pipeline.stopWaited(nox.id);
    await eventually(() => d.waits().length === 1, 4_000, "nox's row gone");
    expect(d.waits()).toEqual([{ kind: "ask", agentId: "nera", task: "And the tests?", state: "working" }]);
    nera.open();
    await d.bench.pipeline.idle();
    expect(d.waits()).toEqual([]);
  });

  test("one that moves to the background leaves for its job", async () => {
    const answers = gate();
    const d = await daemon(async (who, body) => {
      if (who === "nox") {
        await answers.opened;
        return { text: "Lint failed." };
      }
      if (toolResults(body).length === 0) return ask("nox");
      return { text: "Nox is still looking; I will tell you." };
    }, 300);
    d.say("why did the build fail?");
    await eventually(() => d.jobs.running("nouva").length > 0, 4_000, "the ask's job");
    expect(d.jobs.running("nouva").map((job) => job.ask)).toEqual([{ agent: "nox", task: TASK }]);
    expect(d.waits()).toEqual([]);
    answers.open();
    await eventually(() => d.jobs.running("nouva").length === 0, 4_000, "the job's end");
  });
});
