/**
 * A conversation's name (`conversation-name.ts`): a few words a model gives it after its first answer, in place of the
 * first thing asked, cut, which is what the chat list said (a pasted address, half a sentence). Every agent names its
 * own: one on a provider asks its small model, one a coding CLI answers asks its CLI, on the CLI's small model.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { addLogSink, type ChatParams, type ChatResponse, type LLMProvider, type LoadedAgent } from "@nouride/shared";
import type { ExecutorDeps, TurnBrain } from "@/modules/llm/executor/types.ts";
import { SIDE_CALL_FAILED } from "@/modules/llm/side-trouble.ts";
import { asName, NAME_CHARS, NAMING_ASK } from "@/modules/pipeline/conversation-name.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

let bench: Bench | undefined;
afterEach(() => {
  bench?.dispose();
  bench = undefined;
});

const named = (b: Bench) => b.sessions.list({}).find((session) => session.chatId === "chat-1")?.title;
const answers = (b: Bench) => b.gateway.sent.map((message) => message.text);

async function said(b: Bench, id: string, text: string, more: Parameters<typeof envelope>[0] = {}) {
  b.gateway.receive(envelope({ id, text, timestamp: Date.now(), ...more }));
  await eventually(() => b.turns.forChat("telegram:main", more.chatId ?? "chat-1").filter((turn) => turn.status !== "running").length >= Number(id.slice(1)), 4_000, `the answer to ${id}`);
  await b.pipeline.idle();
}

describe("a person's private conversation", () => {
  test("is named after its first answer, by one more call that nobody sees, and not again after the next", async () => {
    bench = await pipelineBench({ turns: [{ text: "Menu hari ini: kopi susu, roti bakar." }, { text: "Ada, 18 ribu." }], names: [{ text: '"Menu Kopi Senja hari ini."\n' }] });
    bench.pipeline.attach();
    await said(bench, "m1", "menu kopi senja hari ini apa aja?");
    await eventually(() => named(bench!) !== undefined, 4_000, "the name");
    expect(named(bench)).toBe("Menu Kopi Senja hari ini");
    const ask = JSON.stringify(bench.namings[0]!.messages);
    expect(ask).toContain(NAMING_ASK);
    expect(ask).toContain("menu kopi senja hari ini apa aja?");
    expect(ask).toContain("Menu hari ini: kopi susu");
    await said(bench, "m2", "roti bakarnya berapa?");
    // Two answers to the person, the name in neither; one call for the name: the second answer asked for none.
    expect(answers(bench)).toEqual(["Menu hari ini: kopi susu, roti bakar.", "Ada, 18 ribu."]);
    expect([bench.requests.length, bench.namings.length]).toEqual([2, 1]);
    expect(named(bench)).toBe("Menu Kopi Senja hari ini");
  });

  test("a name its person gave it while the first answer was written is not written over; theirs taken away, the automatic one is there", async () => {
    const key = { agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" };
    bench = await pipelineBench({ turns: [{ text: "Menu hari ini: kopi susu." }], names: [{ text: "Menu Kopi Senja" }] });
    bench.pipeline.attach();
    bench.sessions.rename(key, "Kopi langganan");
    await said(bench, "m1", "menu kopi senja hari ini apa aja?");
    await eventually(() => bench!.namings.length === 1, 4_000, "the naming call");
    await bench.pipeline.idle();
    expect(named(bench)).toBe("Kopi langganan");
    bench.sessions.rename(key, null);
    await eventually(() => named(bench!) === "Menu Kopi Senja", 4_000, "the automatic name");
  });

  // A small model that thinks by default used its 512 tokens up before the first word: four chats in three days kept the
  // first thing asked, for good, since a name is asked for once.
  test("a model that thought its room away before the name is asked again with more, and the name is there", async () => {
    bench = await pipelineBench({ turns: [{ text: "Done." }], names: [{ cut: true }, { text: "Cek disk" }] });
    bench.pipeline.attach();
    await said(bench, "m1", "cek disk dong");
    await eventually(() => named(bench!) === "Cek disk", 4_000, "the name");
    expect(bench.namings.map((ask) => ask.max_tokens)).toEqual([512, 4_096]);
  });

  test("a name that fails leaves none, and the list keeps the first thing asked", async () => {
    bench = await pipelineBench({ turns: [{ text: "Done." }], names: [{ refuse: 500 }], maxAttempts: 1 });
    bench.pipeline.attach();
    await said(bench, "m1", "cek disk dong");
    await eventually(() => bench!.namings.length === 1, 4_000, "the naming call");
    await bench.pipeline.idle();
    expect(answers(bench)).toEqual(["Done."]);
    expect(named(bench)).toBeUndefined();
  });

  test("a name refused for a reason that will not pass is written down for the agent's page; one that may pass is not", async () => {
    const noted: unknown[] = [];
    addLogSink((entry) => void (entry.component === "llm.side-call" && entry.level === "warn" && noted.push([entry.message, entry.agent_id, entry.data?.job, entry.data?.model])));
    for (const refuse of [401, 500]) {
      bench?.dispose();
      bench = await pipelineBench({ turns: [{ text: "Done." }], names: [{ refuse }], maxAttempts: 1 });
      bench.pipeline.attach();
      await said(bench, "m1", "cek disk dong");
      await eventually(() => bench!.namings.length === 1, 4_000, "the naming call");
      await bench.pipeline.idle();
    }
    expect(noted).toEqual([[SIDE_CALL_FAILED, "nouva", "name", "test-model"]]);
  });

  test("starting again (/new) takes its name away, and its next first answer names it again", async () => {
    bench = await pipelineBench({ turns: [{ text: "Done." }, { text: "Done again." }], names: [{ text: "Cek disk" }, { text: "Resep pempek" }] });
    bench.pipeline.attach();
    await said(bench, "m1", "cek disk dong");
    await eventually(() => named(bench!) === "Cek disk", 4_000, "the first name");
    bench.sessions.clear({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" });
    expect(named(bench)).toBeUndefined();
    await said(bench, "m2", "resep pempek?");
    await eventually(() => named(bench!) === "Resep pempek", 4_000, "the name after /new");
  });
});

describe("what is not named", () => {
  test("a group's conversation keeps the name its platform gave it: no call for one", async () => {
    bench = await pipelineBench({ turns: [{ text: "Done." }] });
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ id: "m1", chatType: "group", chatId: "grp-1", text: "@nouva halo", mentions: ["nouva"], timestamp: Date.now() }));
    await eventually(() => answers(bench!).length === 1, 4_000, "the answer");
    await bench.pipeline.idle();
    expect([bench.requests.length, bench.namings.length]).toEqual([1, 0]);
  });
});

describe("an agent a coding CLI answers, with no model provider", () => {
  const NO_COMPACTION = { threshold: 1e15, limit: 1e15, totalLimit: 1e15, source: "external agent", summaryModel: "", summarizerWindow: 0 };
  const cli = {
    runnerFor: (_agent: LoadedAgent, d: ExecutorDeps): TurnBrain => ({
      run: async (req) => {
        d.onText?.("Done.");
        const said = [req.userMessage, { role: "assistant" as const, content: "Done.", timestamp: Date.now() }];
        return { text: "Done.", messages: [...req.history, ...said], turnMessages: said, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 1, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction: NO_COMPACTION, tokenScale: 1 };
      },
    }),
  };

  test("names it through its CLI, on the CLI's small model", async () => {
    const asked: ChatParams[] = [];
    bench = await pipelineBench({
      config: { providers: {}, llm: { defaults: { provider: "", model: "" } } },
      agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\nmodel = "opus"\nsmall_model = "haiku"\n' }],
      deps: { externalAgents: cli },
    });
    bench.providers.throughCli = () =>
      ({
        kind: "cli",
        chat: async (params: ChatParams): Promise<ChatResponse> => (asked.push(params), { text: "Disk di box", toolCalls: [], stopReason: "stop", usage: { inputTokens: 5, outputTokens: 3 }, model: params.model }),
      }) as unknown as LLMProvider;
    bench.pipeline.attach();
    await said(bench, "m1", "cek disk dong");
    await eventually(() => named(bench!) === "Disk di box", 4_000, "the name");
    expect(asked.map((params) => params.model)).toEqual(["haiku"]);
  });

  // Its pack kept the model that answered it before its CLI did. Nothing is set for it anywhere a person looks, and
  // one its gateway stopped serving left every new conversation unnamed with a line in the log.
  test("on an install that names a model, the name is asked of the install's small model: never of the `[llm]` its pack kept", async () => {
    bench = await pipelineBench({
      config: { providers: { test: { kind: "openai", base_url: "https://fake.test/v1", api_key: "testkey" } }, llm: { defaults: { provider: "test", model: "test-model", small_model: "test-small" } } },
      agents: [{ id: "nouva", configToml: '[llm]\nprovider = "test"\nmodel = "left-over"\nsmall_model = "left-small"\n\n[external]\ncli = "claude-code"\n' }],
      names: [{ text: "Disk di box" }],
      deps: { externalAgents: cli },
    });
    bench.pipeline.attach();
    await said(bench, "m1", "cek disk dong");
    await eventually(() => named(bench!) === "Disk di box", 4_000, "the name");
    expect(bench.namings.map((naming) => naming.model)).toEqual(["test-small"]);
  });

  /** A CLI that never answers the name and never reads the signal it was handed, as a stuck one does. */
  function stuck(b: Bench, asked: ChatParams[]) {
    b.providers.throughCli = () => ({ kind: "cli", chat: (params: ChatParams) => (asked.push(params), new Promise<ChatResponse>(() => {})) }) as unknown as LLMProvider;
  }

  test("a CLI stuck on the name does not hold the turn past a /stop, and leaves no name", async () => {
    const asked: ChatParams[] = [];
    bench = await pipelineBench({ config: { providers: {}, llm: { defaults: { provider: "", model: "" } } }, agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\n' }], deps: { externalAgents: cli } });
    stuck(bench, asked);
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ id: "m1", text: "cek disk dong", timestamp: Date.now() }));
    await eventually(() => asked.length === 1, 4_000, "the naming call");
    expect(asked[0]!.signal).toBeDefined();
    bench.gateway.receive(envelope({ id: "m2", text: "/stop", timestamp: Date.now() }));
    // The slot itself is let go, not only the turn's record: the pipeline goes idle while the CLI still says nothing.
    let idle = false;
    void bench.pipeline.idle().then(() => (idle = true));
    await eventually(() => idle, 4_000, "the turn's slot let go");
    expect(named(bench)).toBeUndefined();
  });

  test("the agent is idle while its name is asked for: the answer is out, and the bar read at the turn's end says so", async () => {
    const asked: ChatParams[] = [];
    bench = await pipelineBench({ config: { providers: {}, llm: { defaults: { provider: "", model: "" } } }, agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\n' }], deps: { externalAgents: cli } });
    stuck(bench, asked);
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ id: "m1", text: "cek disk dong", timestamp: Date.now() }));
    await eventually(() => asked.length === 1, 4_000, "the naming call");
    expect(answers(bench)).toHaveLength(1);
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "idle", working: [] });
    bench.gateway.receive(envelope({ id: "m2", text: "/stop", timestamp: Date.now() }));
    await bench.pipeline.idle();
  });

  test("a name that comes after /new started the conversation again is not given to the new one", async () => {
    let answer: (response: ChatResponse) => void = () => {};
    bench = await pipelineBench({ config: { providers: {}, llm: { defaults: { provider: "", model: "" } } }, agents: [{ id: "nouva", configToml: '[external]\ncli = "claude-code"\n' }], deps: { externalAgents: cli } });
    bench.providers.throughCli = () => ({ kind: "cli", chat: () => new Promise<ChatResponse>((resolve) => (answer = resolve)) }) as unknown as LLMProvider;
    bench.pipeline.attach();
    bench.gateway.receive(envelope({ id: "m1", text: "cek disk dong", timestamp: Date.now() }));
    await eventually(() => answers(bench!).length === 1, 4_000, "the answer");
    const key = { agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" };
    const before = bench.sessions.list({}).find((session) => session.chatId === "chat-1")!.startedAt;
    // Started again while the name was being asked for, a moment later than the conversation it named.
    await eventually(() => Date.now() > before, 1_000, "a later millisecond");
    bench.sessions.clear(key);
    answer({ text: "Cek disk", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "x" });
    await bench.pipeline.idle();
    expect(named(bench)).toBeUndefined();
  });
});

describe("the model's answer, as a name", () => {
  test("its first line, without quotes, marks, a label or a closing stop", () => {
    expect(asName('"Menu Kopi Senja."\nThis names it.')).toBe("Menu Kopi Senja");
    expect(asName("\n\n**Title: Resep pempek**")).toBe("Resep pempek");
    expect(asName("# Judul: Cek disk di box!")).toBe("Cek disk di box");
    expect(asName("   ")).toBe("");
    // Characters that draw nothing or turn the line around: a name that reads backwards is not one.
    expect(asName("Cek\u202e disk\u200b di box")).toBe("Cek disk di box");
  });

  test(`at most ${NAME_CHARS} characters, cut at a word`, () => {
    const long = asName("Merapikan sidebar yang collapsed supaya tidak ada scroll horizontal di jendela pendek Mac");
    expect(long.length).toBeLessThanOrEqual(NAME_CHARS);
    expect("Merapikan sidebar yang collapsed supaya tidak ada scroll horizontal".startsWith(long)).toBe(true);
    expect(long.endsWith(" ")).toBe(false);
  });
});
