/**
 * A turn that cannot start ends, says so, and does not hold the conversation, on whichever road it came: a message, one
 * handed back by the turn before, a stranger's to an open agent, a scheduled run, a mission's own.
 *
 * On 0.8.14, a fresh Docker install under Nix's benchmark (2026-11-02): the first message came before the provider's key
 * was set. Building the turn read the provider eagerly for the second look, threw there — before the turn's own failure
 * path — and the conversation stayed held by a turn that never ran. Every later message, the key set by then, was
 * steered into it: "↪ Got it" and a line from the steer reply, never an answer, until a restart.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { SecretError } from "@nouride/secrets";
import type { LoadedAgent } from "@nouride/shared";
import type { ExecutorDeps, TurnBrain } from "@/modules/llm/executor/types.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { missionBench } from "../missions/turn-bench.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

describe("a provider whose key is not set yet", () => {
  test("the turn ends, the person is told, and the next message — the key set — is answered as a turn of its own", async () => {
    let keySet = false;
    const bench: Bench = await pipelineBench({
      turns: [{ text: "Halo! Saya Nouva." }],
      deps: (made) => ({
        providers: new Proxy(made.providers, {
          get(target, prop, receiver) {
            if (prop === "get") {
              return (name: string) => {
                if (!keySet) throw new SecretError('[providers.test] needs the secret "test_key", which is not set. Add TEST_KEY to .env, or set it from the dashboard.');
                return target.get(name);
              };
            }
            const value = Reflect.get(target, prop, receiver) as unknown;
            return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
          },
        }),
      }),
    });
    cleanups.push(bench.dispose);
    bench.pipeline.attach();

    bench.gateway.receive(envelope({ id: "m1", text: "halo, kamu siapa?", timestamp: Date.now() }));
    await eventually(() => bench.gateway.sent.length > 0, 5_000, "a word for the first message");
    expect(bench.gateway.lastText()).toContain("A credential is missing or misconfigured.");
    // Its record closed, and nothing left at work in the chat.
    expect(bench.turns.runningFor("nouva", "telegram:main", "chat-1")).toBeNull();

    keySet = true;
    bench.gateway.receive(envelope({ id: "m2", text: "halo lagi", timestamp: Date.now() }));
    await eventually(() => bench.gateway.sent.some((sent) => sent.text.includes("Halo! Saya Nouva.")), 5_000, "the second message answered");
    expect(bench.gateway.sent.map((sent) => sent.text).join("\n")).not.toContain("Got it");
  });

  test("anything else that throws before the turn runs gives its place back the same way", async () => {
    let unreachable = true;
    // An external agent's runner is made while the turn is built — where the provider was read — and here fails once.
    const cli = {
      runnerFor: (_agent: LoadedAgent, d: ExecutorDeps): TurnBrain => {
        if (unreachable) {
          unreachable = false;
          throw new Error("the CLI could not be reached");
        }
        return {
          run: async (req) => {
            d.onText?.("answered");
            const turn = [req.userMessage, { role: "assistant" as const, content: "answered", timestamp: Date.now() }];
            const compaction = { threshold: 1e9, limit: 1e9, totalLimit: 1e9, source: "test", summaryModel: "", summarizerWindow: 0 };
            return { text: "answered", messages: [...req.history, ...turn], turnMessages: turn, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 0, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction, tokenScale: 1 };
          },
        };
      },
    };
    const bench: Bench = await pipelineBench({ agentToml: '[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\n', deps: { externalAgents: cli } });
    cleanups.push(bench.dispose);
    bench.pipeline.attach();

    bench.gateway.receive(envelope({ id: "m1", text: "halo", timestamp: Date.now() }));
    await eventually(() => bench.gateway.sent.length > 0, 5_000, "a word for the first message");
    expect(bench.gateway.lastText()).toContain("Something went wrong on my side.");
    expect(bench.turns.runningFor("nouva", "telegram:main", "chat-1")).toBeNull();

    bench.gateway.receive(envelope({ id: "m2", text: "halo lagi", timestamp: Date.now() }));
    await eventually(() => bench.gateway.sent.some((sent) => sent.text.includes("answered")), 5_000, "the second message answered");
    expect(bench.gateway.sent.map((sent) => sent.text).join("\n")).not.toContain("Got it");
  });
});

const FAILED = "Something went wrong on my side.";

/** A stand-in coding CLI that cannot be reached while `down` says so: what its turn is built on throws there. */
function cliThat(down: () => boolean) {
  const turns: CliTurn[] = [];
  const cli = standInCli(turns);
  return {
    turns,
    runnerFor: (agent: LoadedAgent, deps: ExecutorDeps): TurnBrain | null => {
      if (down()) throw new Error("the CLI could not be reached");
      return cli.runnerFor(agent, deps);
    },
  };
}

async function bench(options: BenchOptions): Promise<Bench> {
  const made = await pipelineBench(options);
  cleanups.push(made.dispose);
  made.pipeline.attach();
  return made;
}

describe("a turn that cannot start, on every road into it", () => {
  test("a message whose conversation cannot be read", async () => {
    const h = await bench({ turns: [{ text: "I am." }] });
    const load = h.sessions.load.bind(h.sessions);
    h.sessions.load = () => { throw new Error("database is locked"); };
    h.gateway.receive(envelope({ id: "m1", text: "hi", timestamp: Date.now() }));
    await h.pipeline.idle();
    expect(h.gateway.sent.map((sent) => sent.text)).toEqual([FAILED]);

    h.sessions.load = load;
    h.gateway.receive(envelope({ id: "m2", text: "are you there?", timestamp: Date.now() }));
    await h.pipeline.idle();
    expect(h.gateway.sent.map((sent) => sent.text)).toEqual([FAILED, "I am."]);
  });

  test("a message the turn before handed back unread", async () => {
    let down = false;
    const cli = cliThat(() => down);
    const h = await bench({ agentToml: ON_A_CLI, configure: (config) => void (config.queue.steerReply = false), deps: { externalAgents: cli } });
    h.gateway.receive(envelope({ id: "m1", text: "build it", timestamp: Date.now() }));
    await eventually(() => cli.turns.length === 1, 4_000, "the first turn");
    h.gateway.receive(envelope({ id: "m2", text: "for staging", timestamp: Date.now() }));
    await eventually(() => h.gateway.sent.length === 1, 4_000, "the acknowledgement");
    down = true;
    cli.turns[0]!.end("Built.");
    await eventually(() => h.gateway.sent.some((sent) => sent.text === "Built."), 4_000, "the first answer");
    await h.pipeline.idle();
    expect(h.gateway.sent.at(-1)!.text).toBe(FAILED);
    expect(h.turns.runningFor("nouva", "telegram:main", "chat-1")).toBeNull();

    down = false;
    h.gateway.receive(envelope({ id: "m3", text: "are you there?", timestamp: Date.now() }));
    await eventually(() => cli.turns.length === 2, 2_000, "a turn for the next message");
    cli.turns[1]!.end("I am.");
    await h.pipeline.idle();
    expect(h.gateway.lastText()).toBe("I am.");
  });

  test("a stranger's message to an agent open to everyone", async () => {
    let down = true;
    const cli = cliThat(() => down);
    const bot = new FakeGateway("telegram:nora", "telegram");
    const h = await bench({
      turns: [{ text: "We open at nine." }],
      agents: [{ id: "nora", configToml: '[agent]\ndisplay_name = "Nora"\naccess = "open"\n\n[open]\nmax_daily_tokens = 1000000\nmax_daily_messages_per_person = 100\n\n[llm]\nprovider = "test"\n' }],
      config: { security: { access: { mode: "pair", allowlist: ["owner-1"] } }, gateways: { telegram: { nora: { enabled: true, token: "t", agent: "nora" } } } },
      gateways: [bot],
      deps: { externalAgents: cli },
    });
    const say = (id: string, text: string) => bot.receive(envelope({ id, text, timestamp: Date.now(), gatewayId: "telegram:nora", chatId: "dm-7", senderId: "stranger-7", senderName: "A stranger" }));
    say("m1", "what are your opening hours?");
    await h.pipeline.idle();
    expect(bot.sent.map((sent) => sent.text)).toEqual([FAILED]);

    down = false;
    say("m2", "hello?");
    await h.pipeline.idle();
    expect(bot.lastText()).toBe("We open at nine.");
  });

  for (const what of ["its coding CLI cannot be reached", "its journal cannot be opened"] as const) {
    test(`a scheduled run in a chat, where ${what}`, async () => {
      let down = what === "its coding CLI cannot be reached";
      const cli = cliThat(() => down);
      const h = await bench({ agentToml: ON_A_CLI, deps: { externalAgents: cli } });
      const open = h.journal.open.bind(h.journal);
      if (!down) h.journal.open = () => { throw new Error("database is locked"); };
      const job = { id: "job_report", name: "report", agentId: "nouva", session: "chat", trigger: { kind: "cron", expr: "0 7 * * *" }, payload: { kind: "agentTurn", message: "send the daily report" }, target: { gatewayId: "telegram:main", chatId: "chat-1" }, delivery: { mode: "none" }, enabled: true };
      const run = await h.pipeline
        .cronExecutors()
        .runTurn({ job, session: { gatewayId: "telegram:main", chatId: "chat-1" }, message: "send the daily report", signal: new AbortController().signal } as never)
        .catch((err: unknown) => ({ text: "", threw: String(err) }));
      expect(run).toEqual({ text: "", error: FAILED });
      expect(h.turns.runningFor("nouva", "telegram:main", "chat-1")).toBeNull();

      down = false;
      h.journal.open = open;
      h.gateway.receive(envelope({ id: "m1", text: "are you there?", timestamp: Date.now() }));
      await eventually(() => cli.turns.length === 1, 2_000, "a turn for the message");
      cli.turns[0]!.end("I am.");
      await h.pipeline.idle();
      expect(h.gateway.lastText()).toBe("I am.");
    });
  }

  for (const [what, breaks] of [
    ["its coding CLI cannot be reached", (h: Awaited<ReturnType<typeof missionBench>>) => {
      const deps = (h.bench.pipeline as unknown as { deps: { externalAgents?: unknown } }).deps;
      deps.externalAgents = { runnerFor: () => { throw new Error("the CLI could not be reached"); } };
    }],
    ["the database does not answer", (h: Awaited<ReturnType<typeof missionBench>>) => {
      h.bench.sessions.load = () => { throw new Error("database is locked"); };
    }],
  ] as const) {
    test(`a mission's, where ${what}: it hears that its turn failed, and is tried again`, async () => {
      const h = await missionBench({ turns: [{ text: "Looked around." }] });
      cleanups.push(h.dispose);
      breaks(h);
      const id = h.start();
      await eventually(() => h.missions().get(id)?.status === "waiting", 2_000, "the mission held up");
      expect(h.missions().get(id)).toMatchObject({ waitKind: "retry" });
      expect(h.missions().inFlight(h.missions().get(id)!)).toBe(false);
    });
  }
});

describe("a command that fails", () => {
  test("is said: whoever typed it used to be answered by nothing at all", async () => {
    const h = await bench({ turns: [{ text: "Hello." }] });
    h.gateway.receive(envelope({ id: "m1", text: "hi", timestamp: Date.now() }));
    await h.pipeline.idle();
    h.sessions.clear = () => { throw new Error("database is locked"); };
    h.gateway.receive(envelope({ id: "m2", text: "/new", timestamp: Date.now() }));
    await h.pipeline.idle();
    expect(h.gateway.lastText()).toBe(FAILED);
  });
});
