/**
 * A turn's helpers and peers inside the ceiling, and its peers at work in the chat they run in.
 *
 * `delegate` ran four helpers and `ask_agent` a peer per call, none of them counted: eight turns each delegating four
 * was forty provider streams with `max_concurrent_turns` reading eight. And a peer was invisible to `isBusy`, so a
 * person addressing it in the room started a second turn of the same agent beside it. The property that matters most
 * is the one a naive fix breaks — eight turns at a ceiling of eight, each waiting on its helpers, still finish.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { KeyedQueue } from "@nouride/queue";
import type { ToolContext } from "@nouride/shared";
import { TurnLanes } from "@/modules/pipeline/lanes.ts";
import { busyNotice, whileBusy } from "@/modules/pipeline/steering.ts";
import { TurnContext } from "@/modules/pipeline/turn-context.ts";
import { envelope, sleep } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

/** A brief with nothing in it but its goal — what these helpers do is not the question here. */
const brief = (goal: string) => ({ goal, context: "a lane test", deliverable: "done" });

/** Runs `work` while counting how many are inside at once. */
function meter() {
  let now = 0;
  let peak = 0;
  return {
    get peak() {
      return peak;
    },
    async inside(ms: number): Promise<void> {
      now += 1;
      peak = Math.max(peak, now);
      await sleep(ms);
      now -= 1;
    },
  };
}

describe("a turn's lanes", () => {
  test("its own first, more only where the ceiling has room", async () => {
    let room = 2;
    const lanes = new TurnLanes(() => (room > 0 ? (room--, () => void room++) : null));
    const m = meter();
    await Promise.all([1, 2, 3, 4].map(() => lanes.run(() => m.inside(20))));
    // Its own lane and the two the ceiling had: three at once, the fourth after.
    expect(m.peak).toBe(3);
    expect(room).toBe(2);
    expect(lanes.idle).toBe(true);
  });

  test("at the ceiling, one after another on its own — every one done, none failed for want of a slot", async () => {
    const lanes = new TurnLanes(() => null);
    const m = meter();
    const done = await Promise.all([1, 2, 3, 4].map((n) => lanes.run(async () => (await m.inside(5), n))));
    expect(done).toEqual([1, 2, 3, 4]);
    expect(m.peak).toBe(1);
  });

  test("eight turns each delegating four, at a ceiling of eight: all finish, and never more than eight at once", async () => {
    const m = meter();
    let finished = 0;
    const queue: KeyedQueue<{ chat: string }> = new KeyedQueue({
      key: (item) => item.chat,
      maxConcurrentTotal: 8,
      handler: async () => {
        const lanes = new TurnLanes(() => queue.borrow());
        // The turn waits on its helpers, holding its slot — the case that stops a daemon whose helpers wait on one.
        await Promise.all([1, 2, 3, 4].map(() => lanes.run(() => m.inside(10))));
        finished += 1;
      },
    });
    for (let i = 0; i < 8; i++) queue.push({ chat: `chat-${i}` });
    await Promise.race([queue.idle(), sleep(5_000).then(() => Promise.reject(new Error("the turns never finished")))]);
    expect(finished).toBe(8);
    expect(m.peak).toBeLessThanOrEqual(8);
    expect(queue.stats().running).toBe(0);
  });
});

/** A `TurnContext` with nothing behind it: what is tested here touches none of its collaborators. */
const bare = () => new TurnContext({ tools: new Map() } as never, {} as never, {} as never);

describe("a peer turn, at work in the chat it runs in", () => {
  test("its agent is busy there for as long as it runs, and a second hold is refused", () => {
    const ctx = bare();
    const release = ctx.holdPeer("nox", "c1", "telegram:main");
    expect(release).not.toBeNull();
    expect(ctx.isBusy("nox", "c1", "telegram:main")).toBe(true);
    expect(ctx.isBusy("nox", "c2", "telegram:main")).toBe(false);
    expect(ctx.holdPeer("nox", "c1", "telegram:main")).toBeNull();
    release!();
    release!();
    expect(ctx.isBusy("nox", "c1", "telegram:main")).toBe(false);
  });

  test("who asked and what are kept with it: the agent's own list of whom it is working for, the oldest first", () => {
    const ctx = bare();
    // Held second and begun first: the list is by when each began, not by the order they were held in.
    const later = ctx.holdPeer("nox", "c2", "telegram:nexa", { by: "nexa", task: "read the logs", senderId: null })!;
    ctx.holdPeer("nox", "c1", "telegram:nouva", { by: "nouva", task: "check the backups", senderId: "u1" });
    ctx.turnIn("nox", "c2", "telegram:nexa")!.startedAt = 2_000;
    ctx.turnIn("nox", "c1", "telegram:nouva")!.startedAt = 1_000;
    ctx.holdPeer("nera", "c1", "telegram:nouva", { by: "nouva", task: "draw the chart", senderId: "u1" });
    // One held with nobody named, as before this was kept, is no one's ask to list.
    ctx.holdPeer("nox", "c3", "telegram:nouva");
    expect(ctx.atWorkForOthers("nox").map((turn) => [turn.asked, turn.gatewayId, turn.chatId])).toEqual([
      [{ by: "nouva", task: "check the backups", senderId: "u1" }, "telegram:nouva", "c1"],
      [{ by: "nexa", task: "read the logs", senderId: null }, "telegram:nexa", "c2"],
    ]);
    expect(ctx.atWorkForOthers("nouva")).toEqual([]);
    later();
    expect(ctx.atWorkForOthers("nox").map((turn) => turn.asked?.by)).toEqual(["nouva"]);
  });

  test("a person addressing it is told it is busy — quoting nothing the room never saw, offering nothing to steer", () => {
    const ctx = bare();
    ctx.holdPeer("nox", "c1", "telegram:main");
    const turn = ctx.turnIn("nox", "c1", "telegram:main");
    const asked = envelope({ chatId: "c1", chatType: "group", senderId: "ana", text: "@nox what's the status?" });
    expect(whileBusy(turn, asked, { addressed: true, fromPerson: true, steer: true })).toBe("tell");
    expect(busyNotice({ id: "nox", displayName: "Nox" }, turn, { parked: false, now: turn!.startedAt! + 12_000 })).toBe(
      "⏳ Nox is still working (12s so far): ask again once it's done.",
    );
  });

  test("a job's wake-up waits for it to end, as it waits for the agent's own turn — not dropped as busy", async () => {
    const ctx = bare();
    const release = ctx.holdPeer("nox", "c1", "telegram:main")!;
    let woke = false;
    const wake = ctx.waitUntilFree("nox", "c1", "telegram:main").then(() => void (woke = true));
    await sleep(5);
    expect(woke).toBe(false);
    release();
    await wake;
    expect(woke).toBe(true);
  });

  test("a turn's lanes are forgotten once nothing it started runs or waits", async () => {
    const ctx = bare();
    await Promise.all([ctx.inLane("turn_1", () => sleep(5)), ctx.inLane("turn_1", () => sleep(5))]);
    expect((ctx as unknown as { lanes: Map<string, unknown> }).lanes.size).toBe(0);
  });
});

describe("through the pipeline", () => {
  const benches: Bench[] = [];
  afterEach(() => {
    for (const bench of benches.splice(0)) bench.dispose();
  });

  /** Two agents behind one bot, a provider whose answers are held until let go, and the ceiling given. */
  async function daemon(maxConcurrentTurns: number) {
    let held: Promise<void> = Promise.resolve();
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      await sleep(5);
      await held;
      if (init.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
      return Response.json({ model: "test-model", choices: [{ message: { content: "done" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    }) as unknown as typeof fetch;
    let inFlight = 0;
    let peak = 0;
    const counted = (async (url: string, init: RequestInit) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        return await fetchImpl(url, init);
      } finally {
        inFlight -= 1;
      }
    }) as unknown as typeof fetch;

    const bench = await pipelineBench({
      agents: ["nouva", "nox"],
      config: {
        llm: { defaults: { provider: "test", model: "test-model" }, streaming: { enabled: false } },
        gateways: { telegram: { main: { enabled: false, token: "telegram-main" } } },
        queue: { max_concurrent_turns: maxConcurrentTurns },
      },
      fetch: () => counted,
    });
    benches.push(bench);
    const { pipeline, gateway, dataDir } = bench;
    pipeline.setTools(new Map());
    const asking = (signal = new AbortController().signal): ToolContext =>
      ({ agentId: "nouva", sessionId: "ses_nouva:c1", turnId: "turn_1", chatId: "c1", chatType: "group", gateway: "telegram", gatewayId: gateway.id, senderId: "ana", workspaceDir: dataDir, agentDir: dataDir, workspaceRoots: [dataDir], signal }) as ToolContext;
    return {
      pipeline,
      asking,
      peak: () => peak,
      hold(): () => void {
        let open!: () => void;
        held = new Promise<void>((resolve) => (open = resolve));
        return open;
      },
    };
  }

  test("a delegated batch takes the turn's own lane and what the ceiling has free — the wiring to the queue", async () => {
    const one = await daemon(1);
    // Nothing else running: the ceiling of one has one slot free, the turn's own lane is the other.
    const results = await Promise.all(["a", "b", "c"].map((goal) => one.pipeline.subagentRunner()({ brief: brief(goal), ctx: one.asking() })));
    expect(results.map((r) => r.status)).toEqual(["success", "success", "success"]);
    expect(one.peak()).toBe(2);

    const roomy = await daemon(8);
    await Promise.all(["a", "b", "c"].map((goal) => roomy.pipeline.subagentRunner()({ brief: brief(goal), ctx: roomy.asking() })));
    expect(roomy.peak()).toBe(3);
  });

  test("a second ask to an agent at work for another waits its turn in that chat, and starts when the first ends", async () => {
    // It was refused with "ask again once it is done", and the asking agent had to: seen live, two things asked of
    // one agent a minute apart.
    const d = await daemon(8);
    const open = d.hold();
    const first = d.pipeline.peerTurnRunner()({ to: "nox", from: "nouva", task: "check the build", ctx: d.asking() });
    await eventually(() => d.peak() === 1, 2_000, "nox at its model on the first ask");

    const second = d.pipeline.peerTurnRunner()({ to: "nox", from: "nouva", task: "and the tests", ctx: d.asking() });
    const third = d.pipeline.peerTurnRunner()({ to: "nox", from: "nouva", task: "and the lint", ctx: d.asking() });
    // Not refused: a refusal is an answer at once, and neither has one a step later.
    const answered: string[] = [];
    void second.then(() => answered.push("second"));
    void third.then(() => answered.push("third"));
    await new Promise((resolve) => setImmediate(resolve));
    expect(answered).toEqual([]);

    open();
    expect((await first).status).toBe("success");
    expect((await second).status).toBe("success");
    expect((await third).status).toBe("success");
    // Each in its turn, in the order asked, and never two of them at nox's model at once.
    expect(answered).toEqual(["second", "third"]);
    expect(d.peak()).toBe(1);
  });

  test("a waiting ask ends with the turn that asked: stopped, it never starts", async () => {
    const d = await daemon(8);
    const open = d.hold();
    const first = d.pipeline.peerTurnRunner()({ to: "nox", from: "nouva", task: "check the build", ctx: d.asking() });
    await eventually(() => d.peak() === 1, 2_000, "nox at its model on the first ask");
    const asker = new AbortController();
    const second = d.pipeline.peerTurnRunner()({ to: "nox", from: "nouva", task: "and the tests", ctx: d.asking(asker.signal) });
    asker.abort();
    expect(await second).toMatchObject({ status: "incomplete", reason: "it was stopped before it finished" });
    open();
    expect((await first).status).toBe("success");
    expect(d.peak()).toBe(1);
  });
});
