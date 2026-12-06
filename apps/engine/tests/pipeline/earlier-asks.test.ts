/**
 * An asked agent handed the asks the same agent made of it earlier in this conversation (`pipeline/earlier-asks.ts`),
 * through the real pipeline: Nouva asks Nox, then asks again.
 *
 * An asked agent runs with no session of its own: asked "check again" minutes after its first answer, it knew nothing
 * of the first ask. What each test holds: the second ask opens with the first and its answer, as what was said before,
 * and the first opened with nothing; an ask another agent made of it, one made in another conversation, and one this
 * agent made of a third agent are not handed; the bound, with the newest always said; and the words that carry it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GlobalConfig } from "@nouride/shared";
import { bootMemory, checkMemoryVault } from "@/boot/memory.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import type { Memory } from "@/modules/memory/index.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { EARLIER_ASKS_CHARS, EARLIER_ASKS_OPEN, earlierAsksText } from "@/modules/pipeline/earlier-asks.ts";
import type { EarlierAsk } from "@/modules/turns/earlier-asks.store.ts";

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

const benches: Bench[] = [];
const stores: JobStore[] = [];
afterEach(async () => {
  for (const jobs of stores.splice(0)) await jobs.killAll();
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

const PACK = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["ask_agent"]\napproval_required = []\n';

async function daemon(answer: (who: string, body: Body) => Said | Promise<Said>, waitMs = 10_000) {
  const local = new LocalGateway();
  let jobs!: JobStore;
  let memory!: Memory;
  const bench = await pipelineBench({
    fetch: () => provider(answer),
    gateways: [local],
    agents: ["nouva", "nox", "nera"].map((id) => ({ id, configToml: PACK })),
    config: { daemon: { orchestrator: "nouva" }, llm: { streaming: { enabled: false } } },
    configure: (config: GlobalConfig) => {
      config.queue.steerReply = false;
    },
    deps: async ({ db, dataDir, config, turns, providers }) => {
      jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 4, maxMs: () => config.security.jobMaxMs });
      memory = await bootMemory(config, db, { turns, roomMessages: new RoomMessageStore(db), providers, vaultFormat: await checkMemoryVault(config) });
      return { jobs, memory };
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
    memory,
    say: async (text: string, chatId = "web-1", agent = "nouva") => {
      local.dispatch({ text, chatId, chatType: "dm", agent });
      await bench.pipeline.idle();
    },
  };
}


/** What each asked agent was handed, in order, as `<who>: <its message>`. */
function asked(seen: string[]) {
  return (who: string, sent: Body): Said => {
    // The conversation, read past what the daemon sends after it (what was said elsewhere today, who is speaking): a
    // model answers the person's message, and so does this one.
    const body = { messages: sent.messages.filter((message) => !(message.role === "user" && textOf(message.content).startsWith("<<<NOURIDE:"))) };
    const last = textOf(body.messages.filter((message) => message.role === "user").at(-1)?.content);
    // Asked, not asking: the brief another agent's ask hands it.
    if (last.includes("is asking you to do something.")) {
      seen.push(`${who}: ${last}`);
      return { text: `${who} answers: ${/TASK (\d+)/.exec(textOf(body.messages.at(-1)?.content))?.[0] ?? "?"} found in the build log.` };
    }
    const ask = /ASK (\w+) (TASK \d+)/.exec(last);
    // This turn's own tool results: the history holds the earlier turns'.
    const since = body.messages.slice(body.messages.findLastIndex((message) => message.role === "user") + 1);
    if (!since.some((message) => message.role === "tool") && ask) return { toolCalls: [{ id: `a-${ask[2]!.replace(" ", "")}`, name: "ask_agent", args: { agent: ask[1], task: `${ask[2]}: check the build.` } }] };
    return { text: "Done." };
  };
}

describe("an asked agent, asked again in the same conversation", () => {
  test("is handed the earlier ask and its answer, before the new brief; the first ask opened with nothing", async () => {
    const seen: string[] = [];
    const d = await daemon(asked(seen));
    await d.say("ASK nox TASK 1");
    await d.say("ASK nox TASK 2");
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toContain("Earlier in this conversation");
    const second = seen[1]!;
    expect(second).toStartWith(`nox: ${EARLIER_ASKS_OPEN("nouva")}`);
    expect(second).toContain("Asked: TASK 1: check the build.\nYou answered: nox answers: TASK 1 found in the build log.");
    expect(second).toContain("[End of the earlier asks. nouva's new ask follows.]");
    // The earlier asks come before the brief, and the brief is the new ask's.
    expect(second.indexOf("[End of the earlier asks.")).toBeLessThan(second.indexOf("TASK 2: check the build."));
    expect(second.indexOf("TASK 2")).toBeGreaterThan(second.indexOf("[nouva is asking you to do something."));
  });

  test("not another agent's asks of it, not this agent's in another conversation, not its asks of a third agent", async () => {
    const seen: string[] = [];
    const d = await daemon(asked(seen));
    await d.say("ASK nera TASK 1");
    await d.say("ASK nox TASK 2", "web-2");
    await d.say("ASK nox TASK 3", "web-1", "nera");
    await d.say("ASK nox TASK 4");
    const last = seen.at(-1)!;
    expect(last).toStartWith("nox: [nouva is asking you to do something.");
    for (const other of ["TASK 1", "TASK 2", "TASK 3"]) expect(last).not.toContain(other);
    // And Nera's own conversation hands Nox Nera's earlier ask, not Nouva's.
    await d.say("ASK nox TASK 5", "web-1", "nera");
    expect(seen.at(-1)).toContain(EARLIER_ASKS_OPEN("nera"));
    expect(seen.at(-1)).toContain("Asked: TASK 3: check the build.");
    expect(seen.at(-1)).not.toContain("TASK 4");
  });
});

describe("a conversation started over", () => {
  test("with /new, the asks before it are not handed", async () => {
    const seen: string[] = [];
    const d = await daemon(asked(seen));
    await d.say("ASK nox TASK 1");
    await d.say("/new");
    await d.say("ASK nox TASK 2");
    expect(seen.at(-1)).toStartWith("nox: [nouva is asking you to do something.");
    await d.say("ASK nox TASK 3");
    expect(seen.at(-1)).toContain("Asked: TASK 2: check the build.");
    expect(seen.at(-1)).not.toContain("TASK 1");
  });
});

describe("the asks, filed into the chat's memory", () => {
  test("cut with the chat, in the asked agent's name, after what it was asked and by whom", async () => {
    const d = await daemon(asked([]));
    await d.say("ASK nox TASK 1");
    expect(await d.memory.cut("web:dashboard", "web-1")).toBeGreaterThan(0);
    const files = readdirSync(d.bench.config.memory.dir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".md"));
    const filed = files.map((file) => readFileSync(join(d.bench.config.memory.dir, file), "utf8")).find((text) => text.includes("ASK nox TASK 1"));
    expect(filed).toContain("Asked by nouva: TASK 1: check the build.");
    expect(filed).toContain("nox answers: TASK 1 found in the build log.");
  });
});

describe("the earlier asks, said", () => {
  const ask = (n: number, answer = `Answer ${n}.`, status: EarlierAsk["status"] = "done"): EarlierAsk => ({ task: `Task ${n}`, answer, status, endedAt: n });

  test("oldest first; the newest always, the ones before while they fit", () => {
    // Read the newest first, as the store hands them.
    const text = earlierAsksText([ask(3), ask(2), ask(1)], "nouva")!;
    expect(text.indexOf("Task 1")).toBeLessThan(text.indexOf("Task 2"));
    expect(text.indexOf("Task 2")).toBeLessThan(text.indexOf("Task 3"));
    const tight = earlierAsksText([ask(3, "x".repeat(900)), ask(2, "y".repeat(900)), ask(1)], "nouva", 1_000)!;
    expect(tight).toContain("Task 3");
    expect(tight).not.toContain("Task 2");
    expect(earlierAsksText([], "nouva")).toBeNull();
  });

  test("a long answer keeps its head and its end; one stopped says so", () => {
    const long = earlierAsksText([ask(1, `HEAD ${"z".repeat(EARLIER_ASKS_CHARS)} TAIL`)], "nouva")!;
    expect(long).toContain("HEAD");
    expect(long).toContain("TAIL");
    expect(long).toContain("characters here are not shown");
    expect(long.length).toBeLessThan(EARLIER_ASKS_CHARS / 2);
    expect(earlierAsksText([ask(1, "", "cancelled")], "nouva")).toContain("You answered: (You were stopped before you finished.)");
  });

  test("the words that carry the rule: done already, not to answer again, start from it", () => {
    expect(EARLIER_ASKS_OPEN("nouva")).toBe(
      "[Earlier in this conversation nouva asked you these, oldest first, and this is what you answered. That work is done: " +
        "it is here so you know what you found and said, not to answer again. Asked about the same thing now, start from it.]",
    );
  });
});
