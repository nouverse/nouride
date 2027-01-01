/**
 * An agent has one turn at a time in a conversation, however close together two reasons for one arrive.
 *
 * Both turns would write one session: the later end saves over the earlier, and the table of running turns holds only
 * the second, so `/stop` and a steer reach one of the two. A room's queue runs several messages at once and a scheduled
 * run goes around the queue, so the check that the agent is free is what holds this, and nothing may happen between
 * that check and the turn it lets through.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { JobTurns } from "@/modules/pipeline/job-turns.ts";
import type { TurnContext } from "@/modules/pipeline/turn-context.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

const ROOM = "room-9";

/** Three agents, each on a coding CLI whose turns the test holds. */
async function agents(config: Record<string, unknown> = {}) {
  const turns: CliTurn[] = [];
  const made = await pipelineBench({ agents: ["nouva", "nox", "nero"], agentToml: ON_A_CLI, config, deps: { externalAgents: standInCli(turns) } });
  benches.push(made);
  made.pipeline.attach();
  const say = (id: string, text: string, over: Parameters<typeof envelope>[0] = {}) => made.gateway.receive(envelope({ id, chatType: "group", chatId: ROOM, text, timestamp: Date.now(), ...over }));
  /** The turns under way by their records, which the table of running turns may not hold all of. */
  const running = () => made.db.prepare<{ n: number }>("SELECT count(*) AS n FROM turn_records WHERE status = 'running'").get()!.n;
  return { made, turns, say, running, asked: (at: number) => String(turns[at]!.req.userMessage.content) };
}

const KEY = { agentId: "nouva", gatewayId: "telegram:main", chatId: ROOM };

/** Nouva's conversation in the room, last written in a week ago. */
function lastWeeks(made: Bench): void {
  made.sessions.save(KEY, [{ role: "user", content: "last week's question" }, { role: "assistant", content: "last week's answer" }], 10);
  made.db.prepare("UPDATE sessions SET updated_at = ? WHERE agent_id = 'nouva'").run(Date.now() - 7 * 24 * 3_600_000);
}

const IDLE = { rollover: { mode: "idle", idle_minutes: 60 } };

describe("in a room", () => {
  test("two people who tag an agent at the same moment: one is answered, the other is told it is at work", async () => {
    const { made, turns, say, running, asked } = await agents();
    say("m1", "nouva: build it", { senderId: "user-1", senderName: "Mira" });
    say("m2", "nouva: what is the time?", { senderId: "user-2", senderName: "Adi" });
    await eventually(() => made.gateway.sent.length === 1, 4_000, "the other told");
    expect(turns).toHaveLength(1);
    expect(asked(0)).toContain("build it");
    expect(running()).toBe(1);
    expect(made.gateway.sent[0]!.text).toContain(`is still working on "build it"`);
    turns[0]!.end("Built.");
    await made.pipeline.idle();
    expect(turns).toHaveLength(1);
  });

  test("two messages of one person at the same moment: the second is read by the turn the first began", async () => {
    const { made, turns, say, running } = await agents();
    say("m1", "nouva: build it");
    say("m2", "nouva: for staging");
    await eventually(() => made.gateway.sent.length === 1, 4_000, "the acknowledgement");
    expect(turns).toHaveLength(1);
    expect(running()).toBe(1);
    expect(made.gateway.sent[0]!.text).toContain("Got it");
    turns[0]!.end("Built.");
    // Never read by a turn that ended at once, so it is the next one's: said, not lost.
    await eventually(() => turns.length === 2, 4_000, "the second message's turn");
    expect(running()).toBe(1);
    turns[1]!.end("For staging.");
    await made.pipeline.idle();
  });

  test("two agents tagged at the same moment still work side by side", async () => {
    const { made, turns, say, running } = await agents();
    say("m1", "nouva: build it");
    say("m2", "nox: test it");
    await eventually(() => turns.length === 2, 4_000, "a turn for each");
    expect(running()).toBe(2);
    for (const turn of turns) turn.end("Done.");
    await made.pipeline.idle();
  });

  test("a conversation gone stale is closed once for both, and holds only what came after", async () => {
    const { made, turns, say, running } = await agents(IDLE);
    lastWeeks(made);
    say("m1", "nouva: build it", { senderId: "user-1" });
    say("m2", "nouva: what is the time?", { senderId: "user-2" });
    await eventually(() => made.gateway.sent.length === 1, 4_000, "the other told");
    expect(running()).toBe(1);
    expect(turns[0]!.req.history).toEqual([]);
    turns[0]!.end("Built.");
    await made.pipeline.idle();
    expect(JSON.stringify(made.sessions.load(KEY).messages)).not.toContain("last week");
  });
});

describe("a scheduled run in a chat its agent is asked something in", () => {
  const job = {
    id: "job_report", name: "report", agentId: "nouva", session: "chat", trigger: { kind: "cron", expr: "0 7 * * *" },
    payload: { kind: "agentTurn", message: "send the daily report" }, target: { gatewayId: "telegram:main", chatId: ROOM }, delivery: { mode: "none" }, enabled: true,
  };

  const request = (signal = new AbortController().signal) => ({ job, session: { gatewayId: "telegram:main", chatId: ROOM }, message: "send the daily report", signal }) as never;
  const due = (made: Bench, signal?: AbortSignal) => made.pipeline.cronExecutors().runTurn(request(signal));

  test("starts from a fresh conversation where the last one had gone stale", async () => {
    const { made, turns } = await agents(IDLE);
    lastWeeks(made);
    const report = due(made);
    await eventually(() => turns.length === 1, 4_000, "the run");
    expect(turns[0]!.req.history).toEqual([]);
    turns[0]!.end("The report.");
    expect((await report).text).toBe("The report.");
  });

  test("passed over once its agent is at work there, it closes nothing on its way out", async () => {
    const made = await agents(IDLE).then((all) => all.made);
    const agent = made.registry.get("nouva")!;
    const closed: string[] = [];
    let atWork = false;
    const ctx = { deps: { registry: made.registry }, isBusy: () => atWork } as unknown as TurnContext;
    const turns = (o: { slot?: () => void; closing?: () => void }) =>
      new JobTurns(ctx, () => true, async (who) => (closed.push(who.config.id), o.closing?.()), async (work) => (o.slot?.(), await work()), () => false);
    const passedOver = { text: "", skipped: `agent busy: ${agent.config.id} was in a turn in that chat` };
    // While it waited for a slot: the conversation of a turn at work stays open.
    expect(await turns({ slot: () => (atWork = true) }).runCronTurn(request())).toEqual(passedOver);
    expect(closed).toEqual([]);
    // And while a stale one was being closed.
    atWork = false;
    expect(await turns({ closing: () => (atWork = true) }).runCronTurn(request())).toEqual(passedOver);
    expect(closed).toEqual(["nouva"]);
  });

  /** What the run answered, or that it is at work: a run that began waits for its CLI. */
  const orAtWork = (run: Promise<unknown>, begun: () => boolean) => Promise.race([run, eventually(begun, 4_000, "a run").then(() => "at work", () => "neither")]);
  const STOPPED = { text: "", interrupted: "interrupted by a daemon restart" };

  test("deleted while it waited for a slot, or the daemon ending: it never begins, and closes nothing", async () => {
    const { made, turns, say } = await agents({ queue: { max_concurrent_turns: 1 }, ...IDLE });
    lastWeeks(made);
    say("m1", "nox: test it");
    await eventually(() => turns.length === 1, 4_000, "the one turn there is room for");
    const stop = new AbortController();
    const report = due(made, stop.signal);
    stop.abort();
    turns[0]!.end("Tested.");
    expect(await orAtWork(report, () => turns.length > 1)).toEqual(STOPPED);
    expect(JSON.stringify(made.sessions.load(KEY).messages)).toContain("last week");
  });

  test("deleted while a conversation gone stale was being closed: it never begins", async () => {
    const { made, turns } = await agents(IDLE);
    lastWeeks(made);
    const stop = new AbortController();
    const clear = made.sessions.clear.bind(made.sessions);
    made.sessions.clear = (...given) => (stop.abort(), clear(...given));
    expect(await orAtWork(due(made, stop.signal), () => turns.length > 0)).toEqual(STOPPED);
  });

  test("never works beside the answer to a message, at whatever moment the two meet", async () => {
    const { made, turns, say, running } = await agents();
    let passedOver = 0;
    const MOMENTS = 24;
    // The run begun that many moments after the message, then before it: whichever asks last finds the other at work.
    for (let after = MOMENTS; after > -MOMENTS; after -= 1) {
      const before = turns.length;
      let ran: Promise<{ skipped?: string }> | undefined;
      let ended = false;
      const run = () => {
        ran = due(made);
        void ran.then(() => (ended = true));
      };
      // A person each, or the sender is told to slow down.
      const ask = () => say(`m${after}`, "nouva: build it", { senderId: `user-${after}` });
      const [first, second] = after > 0 ? [ask, run] : [run, ask];
      first();
      for (let i = 0; i < Math.abs(after); i += 1) await Promise.resolve();
      second();
      // The run is passed over in a chat at work, and the message refused by a run at work. Both at work is neither.
      await eventually(() => turns.length > before && (ended || made.gateway.sent.length > 0 || running() > 1), 4_000, "one of them at work and the other not");
      expect({ after, running: running(), begun: turns.length - before }).toEqual({ after, running: 1, begun: 1 });
      turns.at(-1)!.end("Done.");
      if ((await ran!).skipped) passedOver += 1;
      await made.pipeline.idle();
      made.gateway.sent.length = 0;
    }
    // Both ways round were met, or the moments tried lie on one side of the one this is about.
    expect(passedOver).toBeGreaterThan(0);
    expect(passedOver).toBeLessThan(2 * MOMENTS);
  });
});
