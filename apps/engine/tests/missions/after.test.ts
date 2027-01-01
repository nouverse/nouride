/**
 * A mission told to start after another (`Mission.after`, `decide.ts` `follows`).
 *
 * Two missions on one repository were started an hour apart, and the second was held back by a sentence in its brief
 * alone. Told to follow the first, a started mission is queued and not running: it takes no turn, holds no slot and
 * makes no folder, and its notice names the one it waits for. When that one ends done it starts by itself and says
 * so; when that one fails or is stopped it does not start, and its person is asked once whether to start it anyway or
 * drop it. It cannot follow itself, one that follows it, or one that ended failed; one already done is followed by
 * starting at once.
 */

import { describe, expect, test } from "bun:test";
import { afterRefusal, follows, heldBack } from "@/modules/missions/decide.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { missionsHarness, SETTINGS } from "./harness.ts";

type Harness = Awaited<ReturnType<typeof missionsHarness>>;
const short = (mission: Pick<Mission, "id">) => mission.id.slice(0, 10);
const now = (h: Harness, mission: Mission) => h.store.get(mission.id)!;
const turnsOf = (h: Harness, mission: Mission) => h.queued.filter((one) => one.chatId === mission.id).length;
const saidTo = (h: Harness, mission: Mission) => h.told.filter((one) => one.mission === mission.id).map((one) => one.text);

describe("started while the one it follows is open", () => {
  test("it is queued, named for what it waits for, and takes no turn, no folder and no slot", async () => {
    const prepared: string[] = [];
    const h = await missionsHarness({ settings: { perAgent: 1, maxRunning: 2 }, agents: ["nova", "claude"], prepare: async (mission) => void prepared.push(mission.id) });
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });

    expect(now(h, second)).toMatchObject({ status: "queued", after: first.id, startedAt: null });
    expect(saidTo(h, second)).toEqual([`⏳ The release (${short(second)}) is queued: waits for The gate. It starts by itself.`]);
    expect(turnsOf(h, second)).toBe(0);
    expect(prepared).toEqual([first.id]);

    // The box runs two at once and one is at work: were the queued one holding a slot, a third would wait behind it.
    const third = await h.start("something else", { agentId: "claude" });
    expect(now(h, third).status).toBe("running");
    expect(h.missions.load()).toMatchObject({ running: 2 });

    // Every pass of the dispatcher after that says nothing more: the notice is once.
    h.missions.schedule();
    h.missions.schedule();
    expect(saidTo(h, second)).toHaveLength(1);
  });

  test("the one it follows waiting for a person, or not started itself, is still open: it goes on waiting", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    h.missions.pause(first.id, "Gading");
    await h.settle();
    // Its agent's slot is free now, and it still does not start: it waits for the first, not for a slot.
    expect(now(h, first)).toMatchObject({ status: "waiting", waitKind: "paused" });
    expect(now(h, second).status).toBe("queued");
    expect(turnsOf(h, second)).toBe(0);
  });
});

describe("when the one it follows ends done", () => {
  test("it starts by itself, and its start notice says the first is done", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    h.missions.end(now(h, first), "done");
    await h.settle();

    expect(now(h, second)).toMatchObject({ status: "running", after: first.id });
    expect(now(h, second).startedAt).not.toBeNull();
    expect(turnsOf(h, second)).toBe(1);
    const started = saidTo(h, second).find((text) => text.startsWith("▶"))!;
    expect(started).toStartWith(`▶ The release (${short(second)})\n\nIt was to start after The gate, which is done.\n\nship the release`);
    // Nobody was asked anything.
    expect(now(h, second).waitKind).toBeNull();
    expect(saidTo(h, second).some((text) => text.includes("has not started"))).toBe(false);
  });

  test("one told to follow a mission already done starts at once, as if it followed none", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    h.missions.end(now(h, first), "done");
    await h.settle();
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    expect(now(h, second).status).toBe("running");
    expect(saidTo(h, second).some((text) => text.includes("is queued"))).toBe(false);
  });

  test("it still waits its turn for a slot then, and says that in its place", async () => {
    const h = await missionsHarness({ settings: { perAgent: 1, maxRunning: 2 } });
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    // Another of the same agent wants its one slot the moment the first is done, and was started a minute later.
    h.tick(60_000);
    const other = await h.start("a later piece of work", { title: "Later" });
    expect(now(h, other).status).toBe("queued");
    h.missions.end(now(h, first), "done");
    await h.settle();
    // Oldest first: the second was started before the other, so it is the one that runs.
    expect(now(h, second).status).toBe("running");
    expect(now(h, other).status).toBe("queued");
  });
});

describe("when the one it follows fails or is stopped", () => {
  for (const [how, said] of [["failed", "failed"], ["stopped", "was stopped"]] as const) {
    test(`${how}: it does not start, and its person is asked once whether to start it anyway or drop it`, async () => {
      const h = await missionsHarness();
      const first = await h.start("ship the gate", { title: "The gate" });
      const second = await h.start("ship the release", { title: "The release", after: first.id });
      h.missions.end(now(h, first), how, "it could not be done");
      await h.settle();

      expect(now(h, second)).toMatchObject({ status: "waiting", waitKind: "after", startedAt: null, reason: `The gate, which it was to start after, ${said}` });
      expect(turnsOf(h, second)).toBe(0);
      const asked = h.told.filter((one) => one.mission === second.id && one.text.includes("has not started"));
      expect(asked).toHaveLength(1);
      expect(asked[0]!.text).toBe(`⚠ The release (${short(second)}) has not started: The gate, which it was to start after, ${said}.\n\n/mission continue ${short(second)} starts it anyway, by itself · /mission stop ${short(second)} drops it.`);
      expect(asked[0]!.buttons!.map((button) => button.label)).toEqual(["Start it anyway", "Drop it"]);

      // Asked once: the dispatcher's later passes and a restart of the daemon ask nothing more.
      h.missions.schedule();
      h.restart();
      h.missions.afterRestart();
      await h.settle();
      expect(h.told.filter((one) => one.mission === second.id && one.text.includes("has not started"))).toHaveLength(1);
      expect(now(h, second)).toMatchObject({ status: "waiting", waitKind: "after" });
    });
  }

  // Seen live: the question reached the chat before the notice that the first was stopped, which waits on its folder
  // being read for what it left uncommitted. The cause is said first.
  test("the question comes after the notice that the first ended, however long that notice takes", async () => {
    let read: (files: string[]) => void = () => {};
    const h = await missionsHarness({ leftUncommitted: () => new Promise<string[]>((resolve) => (read = resolve)) });
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    h.missions.end(now(h, first), "stopped", "stopped by Gading");
    await h.settle();
    // Decided already: nothing of it runs while the notices are on their way.
    expect(now(h, second)).toMatchObject({ status: "waiting", waitKind: "after" });
    expect(saidTo(h, second).some((text) => text.includes("has not started"))).toBe(false);

    read([]);
    await h.settle();
    const order = h.told.map((one) => (one.mission === first.id && one.text.includes("stopped") ? "first ended" : one.mission === second.id && one.text.includes("has not started") ? "asked" : null)).filter(Boolean);
    expect(order).toEqual(["first ended", "asked"]);
  });

  test("start it anyway: it follows nothing from there, and starts as any mission does", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    h.missions.end(now(h, first), "failed", "it could not be done");
    await h.settle();
    h.tick(3 * 60 * 60_000);
    expect(h.missions.continueMission(second.id, { name: "Gading" })).toMatchObject({ mission: { status: "running", after: null } });
    await h.settle();
    expect(now(h, second)).toMatchObject({ status: "running", after: null, waitKind: null, reason: null });
    expect(turnsOf(h, second)).toBe(1);
    // The hours it waited to be asked are not hours it worked or waited while working.
    expect(now(h, second).waitedMs).toBe(0);
    // Started by a person's word now: its notice says nothing of the one it no longer follows.
    expect(saidTo(h, second).find((text) => text.startsWith("▶"))).not.toContain("was to start after");
  });

  test("drop it: stopped, never started; and accepting it as it stands is refused, since nothing of it ran", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    h.missions.end(now(h, first), "stopped", "stopped by Gading");
    await h.settle();
    expect(h.missions.accept(second.id, "Gading")).toMatchObject({ why: "not-started", refused: `Mission ${short(second)} has not started, so there is nothing to accept. To start it anyway: /mission continue ${short(second)}; to drop it: /mission stop ${short(second)}.` });
    expect(h.missions.pause(second.id, "Gading")).toMatchObject({ why: "not-started" });
    expect(h.missions.stop(second.id, "Gading")).toMatchObject({ mission: { status: "stopped" } });
    expect(now(h, second)).toMatchObject({ status: "stopped", startedAt: null });
    expect(turnsOf(h, second)).toBe(0);
  });

  test("ended while the daemon was down: asked when it is back", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    // The first's end as another process would have left it: on the record, with no pass of this dispatcher after it.
    h.store.save({ ...now(h, first), status: "failed", endedAt: h.now() });
    h.restart();
    h.missions.afterRestart();
    await h.settle();
    expect(now(h, second)).toMatchObject({ status: "waiting", waitKind: "after" });
  });

  test("two that follow one first are each asked once, and neither is started by the other's question", async () => {
    const h = await missionsHarness({ settings: { perAgent: 2, maxRunning: 3 } });
    const first = await h.start("ship the gate", { title: "The gate" });
    const second = await h.start("ship the release", { title: "The release", after: first.id });
    const third = await h.start("update the pods", { title: "The pods", after: first.id });
    const beside = await h.start("unrelated work", { title: "Beside" });
    h.missions.end(now(h, first), "failed", "it could not be done");
    await h.settle();
    for (const one of [second, third]) {
      expect(now(h, one)).toMatchObject({ status: "waiting", waitKind: "after" });
      expect(h.told.filter((told) => told.mission === one.id && told.text.includes("has not started"))).toHaveLength(1);
    }
    // The one beside them began once: a pass inside a pass would have begun it twice.
    expect(turnsOf(h, beside)).toBe(1);
  });
});

describe("what a mission may not follow", () => {
  test("one that is not there, one that ended failed or stopped, and for a parent's piece, any", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    const refusedFor = (extra: Parameters<Harness["start"]>[1]) => h.missions.start({ agentId: "nova", goal: "ship the release", startedBy: "8142", gatewayId: "telegram:nova", chatId: "8142", ...extra });
    expect(refusedFor({ after: "msn_nothere" })).toEqual({ refused: "There is no mission msn_nothere to start after." });
    expect(refusedFor({ after: first.id, parentId: first.id })).toEqual({ refused: "A mission handed out from inside another starts when it is handed out: its parent orders its pieces, so it follows none." });
    h.missions.end(now(h, first), "failed", "it could not be done");
    await h.settle();
    expect(refusedFor({ after: first.id })).toEqual({ refused: "The gate ended failed, so nothing can start after it. Start this one by itself, or after another." });
    // Nothing was made by a refused start.
    expect(h.store.open()).toEqual([]);
  });

  test("itself, and one that follows it, directly or through another: a ring in which none would start", async () => {
    const h = await missionsHarness();
    const get = (id: string) => h.store.get(id);
    const a = await h.start("a", { title: "A", proposed: true });
    const b = await h.start("b", { title: "B", proposed: true, after: a.id });
    const c = await h.start("c", { title: "C", proposed: true, after: b.id });
    expect(afterRefusal(a, a.id, get)).toBe("A mission cannot start after itself.");
    expect(afterRefusal(a, b.id, get)).toBe("B starts after this mission, directly or through another, so neither would ever start.");
    expect(afterRefusal(a, c.id, get)).toBe("C starts after this mission, directly or through another, so neither would ever start.");
    // The other way round is a line, not a ring.
    expect(afterRefusal(c, a.id, get)).toBeNull();
    // Through the draft's own edit, which is how a ring could be written.
    expect(await h.missions.edit(a.id, { after: c.id }, {})).toEqual({ refused: "C starts after this mission, directly or through another, so neither would ever start." });
    expect(now(h, a).after).toBeNull();
    // A ring already on the record, however it came to be, ends the walk.
    h.store.save({ ...now(h, a), after: c.id });
    const d = await h.start("d", { title: "D", proposed: true });
    expect(afterRefusal(d, a.id, get)).toBeNull();
  });
});

describe("a draft that names the one it follows", () => {
  test("says where a start would put it, starts into the queue, and can be told to start by itself", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate", { title: "The gate" });
    const draft = await h.start("ship the release", { title: "The release", proposed: true, byAgent: "nova", after: first.id });
    expect(now(h, draft)).toMatchObject({ status: "waiting", waitKind: "accept", after: first.id });
    expect(saidTo(h, draft)[0]).toContain("Started now, it waits its turn: waits for The gate. It then starts by itself.");

    expect(h.missions.accept(draft.id, "Gading")).toMatchObject({ mission: { status: "queued" } });
    await h.settle();
    expect(saidTo(h, draft).at(-1)).toBe(`⏳ The release (${short(draft)}) is queued: waits for The gate. It starts by itself.`);
    expect(turnsOf(h, draft)).toBe(0);

    const other = await h.start("update the pods", { title: "The pods", proposed: true, byAgent: "nova", after: first.id });
    const edited = await h.missions.edit(other.id, { after: null }, {});
    expect(edited).toMatchObject({ changed: ["it starts by itself"], mission: { after: null } });
    const again = await h.missions.edit(other.id, { after: first.id }, {});
    expect(again).toMatchObject({ changed: ["it starts after The gate"], mission: { after: first.id } });
    expect(await h.missions.edit(other.id, { after: first.id }, {})).toEqual({ refused: "Nothing in the draft changes." });
  });
});

describe("the decision alone", () => {
  const mission = (id: string, more: Partial<Mission> = {}): Mission => ({ id, title: id, agentId: "nova", status: "queued", after: null, parentId: null, workdir: `/work/${id}`, startedAt: null, ...more }) as Mission;

  test("how the one it follows stands: none, open, done, ended, gone", () => {
    const all = [mission("msn_open", { status: "running" }), mission("msn_draft", { status: "waiting", waitKind: "accept" }), mission("msn_done", { status: "done" }), mission("msn_failed", { status: "failed" }), mission("msn_stopped", { status: "stopped" })];
    const get = (id: string) => all.find((one) => one.id === id) ?? null;
    const state = (after: string | null) => follows({ after }, get).state;
    expect([state(null), state("msn_open"), state("msn_draft"), state("msn_done"), state("msn_failed"), state("msn_stopped"), state("msn_gone")]).toEqual(["none", "open", "open", "done", "ended", "ended", "ended"]);
    expect(follows({ after: "msn_gone" }, get)).toEqual({ state: "ended", first: null });
  });

  test("what holds it back is the one it follows, before any slot or folder is counted", () => {
    const first = mission("msn_first", { status: "waiting", waitKind: "input", title: "The gate", agentId: "claude" });
    const second = mission("msn_second", { after: "msn_first" });
    const get = (id: string) => (id === first.id ? first : null);
    // Every slot is free and no folder is shared: it is held back by the first alone.
    expect(heldBack(second, [first, second], SETTINGS, get)).toBe("waits for The gate");
    expect(heldBack({ ...second, after: null }, [first, second], SETTINGS, get)).toBeNull();
    expect(heldBack(second, [second], SETTINGS, () => ({ ...first, status: "done" }))).toBeNull();
  });
});

describe("the one it followed removed after it ended done", () => {
  async function doneFirst() {
    const h = await missionsHarness({ settings: { perAgent: 1, maxRunning: 2 } });
    const first = await h.start("ship the gate");
    h.turn(first, {}, () => h.missions.claim(first.id, { kind: "done", summary: "s", report: "r", files: [] }));
    await h.settle();
    expect(now(h, first).status).toBe("done");
    const busy = await h.start("something else");
    const second = await h.start("ship the release", { after: first.id });
    expect(now(h, second).status).toBe("queued");
    return { h, first, busy, second };
  }

  test.each([
    { how: "deleted by a person", remove: (h: Harness, first: Mission) => h.missions.delete(first.id, "Sam") },
    { how: "swept by retention", remove: (h: Harness) => (h.tick(40 * 24 * 60 * 60_000), h.store.sweep(30, h.now())) },
  ])("one queued behind it starts all the same: $how", async ({ remove }) => {
    const { h, first, busy, second } = await doneFirst();
    await remove(h, first);
    h.missions.stop(busy.id, "Sam");
    await h.settle();
    expect(now(h, second)).toMatchObject({ status: "running", after: null, reason: null });
  });

  test("one removed before it ended done still holds those that follow it", async () => {
    const h = await missionsHarness();
    const first = await h.start("ship the gate");
    const second = await h.start("ship the release", { after: first.id });
    h.missions.forget(first.id, "Sam");
    await h.settle();
    h.missions.schedule();
    expect(now(h, second)).toMatchObject({ status: "waiting", waitKind: "after", after: first.id });
  });
});
