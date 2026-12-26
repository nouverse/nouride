/**
 * A turn's clock in a chat and a schedule (`pipeline/turn-clock.ts`), and what becomes of the turn it stops.
 *
 * One message may be hours of work, for a coding CLI's agent and for one of Nouride's own alike. A turn was stopped an
 * hour after it began, in the middle of its steps, while the same work in a mission went on: the hour is of silence,
 * whichever agent answers and wherever the turn is.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { Tool } from "@nouride/shared";
import { droppedNotice } from "@/modules/pipeline/messages.ts";
import { envelope } from "../helpers.ts";
import { HOUR, MINUTE, handClock } from "../hand-clock.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

/** A chat with an agent on a coding CLI, its turns held by the test and its clock wound by hand. */
async function cliChat(options: BenchOptions = {}) {
  const turns: CliTurn[] = [];
  const clock = handClock();
  const { deps, ...rest } = options;
  const made = await pipelineBench({ agentToml: ON_A_CLI, ...rest, deps: { externalAgents: standInCli(turns), turnTimers: clock.timers, ...(deps as object | undefined) } });
  benches.push(made);
  made.pipeline.attach();
  const ask = async (id: string, text: string, over: Partial<Parameters<typeof envelope>[0]> = {}) => {
    const before = turns.length;
    made.gateway.receive(envelope({ id, text, timestamp: Date.now(), ...over }));
    await eventually(() => turns.length > before, 4_000, `the turn for ${id}`);
    return turns.at(-1)!;
  };
  return { made, clock, turns, ask };
}

const sent = (bench: Bench) => bench.gateway.sent.map((message) => message.text);
const recorded = (bench: Bench, messageId: string) =>
  bench.db.prepare<{ status: string; error: string | null }>("SELECT status, error FROM turn_records WHERE message_id = ?").get(messageId)!;

describe("a coding CLI's turn in a chat", () => {
  test("goes on past the hour while it takes steps, and is answered as any other", async () => {
    const { made, clock, ask } = await cliChat();
    const turn = await ask("m1", "port the whole suite");
    for (let i = 0; i < 4; i += 1) {
      clock.advance(50 * MINUTE);
      expect(turn.stopped()).toBe(false);
      // What an approval asked now may wait for, before the turn would be stopped: an hour from this step.
      await turn.step();
      expect(turn.req.clock!.deadlineAt).toBe(clock.timers.now() + HOUR);
    }
    turn.end("All of it is ported.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toContain("All of it is ported.");
    expect(recorded(made, "m1").status).toBe("done");
    // Nothing left to ring for a turn that is over.
    expect(clock.standing()).toBe(0);
  });

  test("goes on while it writes, an answer that takes longer than that to write", async () => {
    const { made, clock, ask } = await cliChat();
    const turn = await ask("m1", "write the manual");
    for (let i = 0; i < 3; i += 1) {
      clock.advance(50 * MINUTE);
      turn.write(`Chapter ${i + 1}. `);
    }
    expect(turn.stopped()).toBe(false);
    turn.end("The end.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toContain("The end.");
  });

  test("is stopped an hour after its last step, not before", async () => {
    const { made, clock, ask } = await cliChat();
    const turn = await ask("m1", "port the whole suite");
    clock.advance(50 * MINUTE);
    await turn.step();
    clock.advance(59 * MINUTE);
    expect(turn.stopped()).toBe(false);
    clock.advance(MINUTE);
    expect(turn.stopped()).toBe(true);
    await made.pipeline.idle();
  });
});

/**
 * An agent of Nouride's own that calls `slow` round after round and then says `last`: each call takes `minutes` of the
 * clock, or hangs until the turn is stopped where `hangs` names it.
 */
async function ownAgent(options: { steps: number; minutes: number; last: string; hangs?: number; bench?: BenchOptions }) {
  const clock = handClock();
  let ran = 0;
  const slow: Tool = {
    requiresApproval: false,
    definition: { name: "slow", description: "takes a while", parameters: { type: "object", properties: { part: { type: "integer" } } } },
    async execute(_args, ctx) {
      ran += 1;
      if (ran === options.hangs) await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve(), { once: true }));
      else clock.advance(options.minutes * MINUTE);
      return { content: `part ${ran} done`, isError: false };
    },
  };
  // A call of its own each round: the same one answered the same ends a turn by itself.
  const rounds = Array.from({ length: options.steps }, (_, part) => ({ toolCalls: [{ id: `c${part}`, name: "slow", args: { part } }] }));
  const made = await pipelineBench({
    turns: [...rounds, { text: options.last }],
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["slow"]\n',
    ...options.bench,
    deps: { turnTimers: clock.timers },
  });
  benches.push(made);
  made.pipeline.setTools(new Map([["slow", slow]]));
  made.pipeline.attach();
  return { made, clock, ran: () => ran, say: (id: string, text: string) => made.gateway.receive(envelope({ id, text, timestamp: Date.now() })) };
}

describe("a turn of Nouride's own agent", () => {
  test("goes on past the hour while it takes steps, and is answered", async () => {
    const { made, clock, ran, say } = await ownAgent({ steps: 4, minutes: 40, last: "Finished." });
    say("m1", "do it");
    await made.pipeline.idle();
    expect(ran()).toBe(4);
    expect(sent(made).at(-1)).toContain("Finished.");
    expect(recorded(made, "m1").status).toBe("done");
    expect(clock.standing()).toBe(0);
  });

  test("is stopped an hour after its last step, not before", async () => {
    const { made, clock, ran, say } = await ownAgent({ steps: 3, minutes: 40, hangs: 2, last: "Finished." });
    say("m1", "do it");
    await eventually(() => ran() === 2, 4_000, "the call that hangs");
    clock.advance(59 * MINUTE);
    expect(made.pipeline.runningTurns()).toHaveLength(1);
    expect(made.pipeline.runningTurns()[0]!.controller.signal.aborted).toBe(false);
    clock.advance(MINUTE);
    await made.pipeline.idle();
    expect(ran()).toBe(2);
    expect(sent(made).join("\n")).not.toContain("Finished.");
    expect(recorded(made, "m1").status).toBe("cancelled");
  });

  test("is stopped at its 250 round trips as before, whatever its clock says: asked what it did, it says so", async () => {
    const { made, ran, say } = await ownAgent({ steps: 250, minutes: 1, last: "Two hundred and fifty parts are done, the rest is left." });
    say("m1", "do it");
    await made.pipeline.idle();
    expect(ran()).toBe(250);
    expect(made.requests).toHaveLength(251);
    expect(sent(made).at(-1)).toContain("Two hundred and fifty parts are done");
    expect(recorded(made, "m1").status).toBe("done");
  });
});

describe("what waits behind a turn", () => {
  /** Nothing joins the running turn, and a message may wait a millisecond for a slot: each one here waits longer. */
  const impatient = (slots?: number): BenchOptions["configure"] => (config) => {
    config.queue.steer = false;
    config.queue.queueTimeoutMs = 1;
    if (slots) config.queue.maxConcurrentTurns = slots;
  };
  const waiting = (made: Bench, text: string) =>
    eventually(() => made.inbox.open(Date.now() + 1).some((row) => row.envelope.text === text), 4_000, "the message waiting");

  test("is answered however long the turn before it worked: a coding CLI's", async () => {
    const { made, turns, ask } = await cliChat({ configure: impatient() });
    const first = await ask("m1", "port the whole suite");
    made.gateway.receive(envelope({ id: "m2", text: "and the docs", timestamp: Date.now() }));
    await waiting(made, "and the docs");
    first.end("Ported.");
    await eventually(() => turns.length === 2, 4_000, "the message that waited, taken");
    turns[1]!.end("Docs too.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toContain("Docs too.");
  });

  /** A bench whose model answers nothing until it is let. */
  async function heldModel(options: BenchOptions) {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const made = await pipelineBench({ ...options, fetch: (scripted) => (async (...args: Parameters<typeof fetch>) => (await held, scripted(...args))) as typeof fetch });
    benches.push(made);
    made.pipeline.attach();
    made.gateway.receive(envelope({ id: "m1", text: "port the whole suite", timestamp: Date.now() }));
    await eventually(() => made.turns.runningForChat("telegram:main", "chat-1").length === 1, 4_000, "the first turn");
    return { made, release: () => release() };
  }

  test("and one of Nouride's own", async () => {
    const { made, release } = await heldModel({ turns: [{ text: "Ported." }, { text: "Docs too." }], configure: impatient() });
    made.gateway.receive(envelope({ id: "m2", text: "and the docs", timestamp: Date.now() }));
    await waiting(made, "and the docs");
    release();
    await made.pipeline.idle();
    expect(sent(made)).toEqual(["Ported.", "Docs too."]);
  });

  test("in another chat, it is let go once it waited too long for a free slot, and its sender is told", async () => {
    const { made, release } = await heldModel({ turns: [{ text: "Ported." }, { text: "never asked" }], configure: impatient(1) });
    made.gateway.receive(envelope({ id: "m2", chatId: "chat-2", text: "and the docs", timestamp: Date.now() }));
    await waiting(made, "and the docs");
    release();
    await made.pipeline.idle();
    expect(made.requests).toHaveLength(1);
    await eventually(() => made.gateway.sent.some((message) => message.chatId === "chat-2"), 4_000, "the sender told");
    expect(made.gateway.sent.filter((message) => message.chatId === "chat-2").map((message) => message.text)).toEqual([droppedNotice("timeout")!]);
    expect(droppedNotice("timeout")).toContain("everything I can work on at once was busy for too long");
  });
});

describe("a scheduled run", () => {
  const job = {
    id: "job_report", name: "report", agentId: "nouva", session: "isolated", trigger: { kind: "cron", expr: "0 7 * * *" },
    payload: { kind: "agentTurn", message: "send the daily report" }, target: { gatewayId: "telegram:main", chatId: "chat-1" }, delivery: { mode: "none" }, enabled: true,
  };
  const run = (made: Bench) => made.pipeline.cronExecutors().runTurn({ job, session: { gatewayId: "telegram:main", chatId: "cron:job_report" }, message: "send the daily report", signal: new AbortController().signal } as never);

  test("of an agent of Nouride's own has the same clock: an hour from its last step", async () => {
    const { made, clock, ran } = await ownAgent({ steps: 6, minutes: 40, hangs: 5, last: "never said" });
    // Four steps of forty minutes, then one that hangs.
    const report = run(made);
    await eventually(() => ran() === 5, 4_000, "the call that hangs");
    let over = false;
    void report.then(() => (over = true));
    clock.advance(59 * MINUTE);
    expect(over).toBe(false);
    clock.advance(MINUTE);
    expect((await report).text).not.toContain("never said");
    expect(ran()).toBe(5);
    expect(clock.standing()).toBe(0);
  });

  test("on a coding CLI too: stopped when it takes no step for an hour, not when it is long", async () => {
    const { made, clock, turns } = await cliChat();
    const long = run(made);
    await eventually(() => turns.length === 1, 4_000, "the run");
    for (let i = 0; i < 3; i += 1) {
      clock.advance(50 * MINUTE);
      await turns[0]!.step();
      // What it asks a person waits for the time it has, as in a chat.
      expect(turns[0]!.req.clock!.deadlineAt).toBe(clock.timers.now() + HOUR);
      clock.advance(50 * MINUTE);
      turns[0]!.write("Part of the report. ");
    }
    expect(turns[0]!.stopped()).toBe(false);
    turns[0]!.end("The report.");
    expect((await long).text).toBe("The report.");
    expect(clock.standing()).toBe(0);

    const silent = run(made);
    await eventually(() => turns.length === 2, 4_000, "the next run");
    clock.advance(HOUR);
    expect(turns[1]!.stopped()).toBe(true);
    await silent;
  });
});

describe("a turn that began long before it was cut", () => {
  test("is read back all the same: one a coding CLI answers began hours before", async () => {
    const { made } = await cliChat();
    const now = Date.now();
    const chat = { sessionId: "nouva:telegram:main:chat-1", agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1", senderId: "user-1" };
    const began = (id: string, finish: Parameters<typeof made.turns.finish>[1]) => {
      const turn = made.turns.begin({ ...chat, messageId: id, prompt: id });
      made.turns.finish(turn, finish);
      made.db.prepare("UPDATE turn_records SET started_at = ? WHERE id = ?").run(now - 9 * HOUR, turn);
      return turn;
    };
    const cut = began("m1", { status: "interrupted", error: "the daemon restarted while this turn was running" });
    const promised = began("m2", { status: "failed", error: "the model is not responding", retryPromised: true });
    const held = began("m3", { status: "failed", error: "at its limit", retryPromised: true, retryAt: now + HOUR });
    const ids = (turns: { id: string }[]) => turns.map((turn) => turn.id).sort();
    const since = now - MINUTE;
    expect(ids(made.turns.interruptedSince(since))).toEqual([cut]);
    expect(ids(made.turns.interruptedBetween(since, now + MINUTE))).toEqual([cut]);
    expect(ids(made.turns.retryPromisedSince(since))).toEqual([promised, held].sort());
    expect(ids(made.turns.heldSince(since))).toEqual([held]);
    expect(ids(made.turns.failedSince(since))).toEqual([promised, held].sort());
  });
});
