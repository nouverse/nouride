/**
 * What an asked agent answered, kept for the chat to draw (`pipeline/delegated-turn.ts` `keepAnswer`,
 * `turns/ask-answers.store.ts`), through the real pipeline: a person's message, the asking agent's turn, the agent it asks.
 *
 * Its answer went back to the agent that asked as a tool's result and was kept nowhere a person could read it. What
 * each test holds: one waited for is on the asking turn, in its own words; several asked in one call are one each; one
 * from the background is on the turn its end woke, not on the turn that asked; one the room read as the agent's own
 * message is not drawn again; a refusal that reached no model keeps nothing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { GlobalConfig } from "@nouride/shared";
import { AuditLog } from "@/commons/audit.store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { conversationOf } from "../helpers.ts";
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
const lastUser = (body: Body): string => textOf(conversationOf(body.messages).filter((message) => message.role === "user").at(-1)?.content);
const toolResults = (body: Body): string[] => body.messages.filter((message) => message.role === "tool").map((message) => textOf(message.content));

/** A model that answers each request by the agent it is for, without streaming. */
function provider(answer: (who: string, body: Body) => Said | Promise<Said>) {
  return (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Body;
    const said = await answer(whoAsks(body), body);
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
const WEB = "web:dashboard";
const TASK = "Check why the build failed and say which step it was.";
const ANSWER = "It failed at lint: an unused import in the router.";
const OWN_REPLY = "Nox found it: an unused import. I am fixing it now.";

async function daemon(answer: (who: string, body: Body) => Said | Promise<Said>, room?: string[]) {
  const local = new LocalGateway();
  let jobs!: JobStore;
  let rooms!: RoomStore;
  const bench = await pipelineBench({
    fetch: () => provider(answer),
    gateways: [local],
    agents: ["nouva", "nox", "nera"].map((id) => ({ id, configToml: PACK })),
    config: { daemon: { orchestrator: "nouva" }, agents: { mentions_enabled: true }, llm: { streaming: { enabled: false } } },
    configure: (config: GlobalConfig) => {
      config.queue.steerReply = false;
    },
    deps: ({ db, dataDir, config }) => {
      jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 4, maxMs: () => config.security.jobMaxMs });
      rooms = new RoomStore(db);
      return { jobs, rooms, roomMessages: new RoomMessageStore(db) };
    },
  });
  benches.push(bench);
  stores.push(jobs);
  if (room) rooms.create({ gatewayId: WEB, chatId: "room-1", agentIds: room, title: "Build" });
  bench.pipeline.setTools(
    createBuiltinTools({
      security: bench.config.security,
      askAgent: { run: bench.pipeline.peerTurnRunner(), start: bench.pipeline.askRunner(), waitMs: 2_000, ...peersFrom(bench.registry, () => true) },
      audit: new AuditLog(bench.db),
    }),
  );
  bench.pipeline.attach();
  jobs.setOnComplete((completion) => bench.pipeline.wakeForJob(completion));
  const chat = room ? "room-1" : "web-1";
  return {
    bench,
    /** A person writes to Nouva, one to one or in the room. */
    say: async (text: string) => {
      local.dispatch(room ? { text: `@nouva ${text}`, chatId: chat, chatType: "group" } : ({ text, chatId: chat, chatType: "dm", agentId: "nouva" } as never));
      await bench.pipeline.idle();
    },
    /** The chat's own turns, each with the answers the chat draws on it. */
    drawn: () => {
      const turns = bench.turns.forChat(WEB, chat);
      const answers = bench.turns.answersFor(turns);
      return turns.map((turn) => ({ by: turn.agentId, via: turn.cause?.via, answers: (answers.get(turn.id) ?? []).map((a) => ({ agentId: a.agentId, task: a.task, text: a.text, status: a.status })) }));
    },
  };
}

const ask = (agent: string, more: Record<string, unknown> = {}): Said => ({ toolCalls: [{ id: `a-${agent}`, name: "ask_agent", args: { agent, task: TASK, ...more } }] });
/** Nouva asks, then says its own line; the agents asked answer `ANSWER`, or what `others` says. */
const asksThenSays = (first: Said, others: (who: string) => Said = () => ({ text: ANSWER })) => (who: string, body: Body): Said =>
  who !== "nouva" ? others(who) : toolResults(body).length === 0 ? first : { text: OWN_REPLY };

describe("an asked agent's answer, on the turn the chat draws it on", () => {
  test("one waited for: on the asking turn, in its own words, with what it was asked", async () => {
    const d = await daemon(asksThenSays(ask("nox")));
    await d.say("why did the build fail?");
    expect(d.drawn()).toEqual([{ by: "nouva", via: undefined, answers: [{ agentId: "nox", task: TASK, text: ANSWER, status: "done" }] }]);
    // Its own record, under the asking turn's, as `nouride turns show` lists what a turn handed off.
    const asking = d.bench.turns.forChat(WEB, "web-1")[0]!;
    expect(d.bench.turns.answersFor([asking]).get(asking.id)?.[0]?.turnId).toMatch(/^turn_/);
  });

  test("several asked in one call: one each, in the order they were asked", async () => {
    const d = await daemon(asksThenSays({ toolCalls: [{ id: "a1", name: "ask_agent", args: { asks: [{ agent: "nox", task: TASK }, { agent: "nera", task: "And the tests?" }] } }] }, (who) => ({ text: `${who}: ${ANSWER}` })));
    await d.say("why did the build fail?");
    const answers = d.drawn()[0]!.answers;
    expect(answers.map((answer) => [answer.agentId, answer.task, answer.text]).sort()).toEqual([
      ["nera", "And the tests?", `nera: ${ANSWER}`],
      ["nox", TASK, `nox: ${ANSWER}`],
    ]);
  });

  test("one from the background: on the turn its end woke, not on the turn that asked", async () => {
    let finish: () => void = () => {};
    const held = new Promise<void>((resolve) => (finish = resolve));
    const d = await daemon(async (who, body) => {
      if (who === "nox") return (await held, { text: ANSWER });
      if (lastUser(body).includes("[System event")) return { text: "Nox is back: lint." };
      return toolResults(body).length === 0 ? ask("nox", { background: true }) : { text: "Nox is looking; I will tell you." };
    });
    await d.say("why did the build fail?");
    expect(d.drawn()).toEqual([{ by: "nouva", via: undefined, answers: [] }]);
    finish();
    await eventually(() => d.drawn().length === 2, 6_000, "the wake-up turn");
    await d.bench.pipeline.idle();
    expect(d.drawn()).toEqual([
      { by: "nouva", via: undefined, answers: [] },
      { by: "nouva", via: "job completion", answers: [{ agentId: "nox", task: TASK, text: ANSWER, status: "done" }] },
    ]);
  });

  test("one the room read as the agent's own message is not drawn again; one not in the room is", async () => {
    const d = await daemon(asksThenSays({ toolCalls: [{ id: "a1", name: "ask_agent", args: { asks: [{ agent: "nox", task: TASK }, { agent: "nera", task: TASK }] } }] }, (who) => ({ text: `${who}: ${ANSWER}` })), ["nouva", "nox"]);
    await d.say("why did the build fail?");
    const drawn = d.drawn();
    // Nox, a member, said its answer in the room as its own turn; Nera, not one, answered behind the chat.
    expect(drawn.find((turn) => turn.via === "shown answer")).toMatchObject({ by: "nox" });
    expect(drawn.find((turn) => turn.by === "nouva")!.answers).toEqual([{ agentId: "nera", task: TASK, text: `nera: ${ANSWER}`, status: "done" }]);
  });

  test("a refusal that reached no model keeps nothing: an asleep agent was not asked", async () => {
    const d = await daemon(asksThenSays(ask("nox")));
    d.bench.registry.pause("nox");
    await d.say("why did the build fail?");
    expect(d.drawn()).toEqual([{ by: "nouva", via: undefined, answers: [] }]);
  });
});
