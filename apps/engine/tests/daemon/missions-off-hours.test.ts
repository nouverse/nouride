/**
 * The boot asks for the hours the daemon was off to be left out of a mission's work (`missions/off-hours.ts`), and keeps
 * the minute it was last at work: with either call gone from `boot/missions.ts`, a box off for a night came back to a
 * mission at its time limit, and every test of the module itself stayed green.
 */

import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { buildMissions } from "@/boot/missions.ts";
import { missionsHarness } from "../missions/harness.ts";

const MINUTE = 60_000;
const NIGHT = 9 * 60 * MINUTE;

afterEach(() => void setSystemTime());

test("the boot leaves the night a daemon was off out of a mission's hours, and keeps the minute at each tick", async () => {
  const h = await missionsHarness();
  const mission = await h.start("long work");
  const before = h.store.get(mission.id)!.waitedMs;
  const kept = new DaemonStateStore(h.db);
  const lastAlive = Math.max(h.now(), mission.updatedAt);
  kept.set("missions-alive", JSON.stringify(lastAlive));
  setSystemTime(lastAlive + NIGHT);

  const timers = spyOn(globalThis, "setInterval").mockImplementation(() => 0 as never);
  try {
    const none = () => undefined;
    const boot = buildMissions({ db: h.db, config: () => ({ daemon: { workspaceDir: "/nowhere" }, agents: {}, people: [], missions: {} }), machine: { cpus: 1, memoryBytes: 0 }, registry: { get: none, enabled: () => [], isPaused: () => true, onWoke: none }, notes: { plan: () => null }, jobs: { runningWithService: () => [] }, approvals: () => ({ pending: () => [], recentlySettledForChat: () => [], expireAll: none }), notifier: { ask: async () => null }, chatEvents: { record: none }, fileChecks: () => ({}) } as never);
    boot.begin([], () => [], () => false);
    expect(h.store.get(mission.id)!.waitedMs - before).toBe(NIGHT);

    const [tick, every] = timers.mock.calls[0]! as unknown as [() => void, number];
    setSystemTime(lastAlive + NIGHT + every);
    tick();
    expect([every, kept.get("missions-alive")]).toEqual([MINUTE, JSON.stringify(lastAlive + NIGHT + MINUTE)]);
  } finally {
    timers.mockRestore();
  }
});
