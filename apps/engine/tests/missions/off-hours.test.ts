/**
 * The hours the daemon was off are not hours of work (`missions/off-hours.ts`): a mission with a time limit, at work
 * for a minute when the box went off for a night, came back waiting at that limit.
 */

import { describe, expect, test } from "bun:test";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { offHours } from "@/modules/missions/off-hours.ts";
import { workedMs } from "@/modules/missions/page.ts";
import { missionsHarness } from "./harness.ts";

const MINUTE = 60_000;
const NIGHT = 9 * 60 * MINUTE;

async function daemon() {
  const h = await missionsHarness();
  const alive = () => offHours(new DaemonStateStore(h.db), h.store, h.now);
  /** Started again over the same database, as boot does it. */
  const start = () => {
    h.restart();
    alive().leaveOut();
    h.missions.afterRestart();
  };
  const worked = (id: string) => workedMs(h.store.get(id)!, h.now());
  return { h, alive, start, worked };
}

describe("a restart after the daemon was off", () => {
  test("counts none of that time, for a mission at work or being checked", async () => {
    const { h, alive, start, worked } = await daemon();
    h.setChecks(() => new Promise(() => {}));
    const running = await h.start("long work");
    const checking = await h.start("checked work", { agentId: "nox", checks: ["test -f out"] });
    h.turn(checking, {}, () => h.missions.claim(checking.id, { kind: "done", summary: "s", report: "r", files: [] }));
    h.tick(MINUTE);
    alive().beat();
    h.tick(NIGHT);
    start();
    await h.settle();

    expect([worked(running.id), worked(checking.id)]).toEqual([MINUTE, MINUTE]);
    // Started again at once, nothing more is taken off.
    start();
    await h.settle();
    expect(worked(running.id)).toBe(MINUTE);
    h.turn(running);
    expect(h.store.get(running.id)).toMatchObject({ status: "running", waitKind: null });
  });

  test("takes off no more than since the mission last changed, and never adds", async () => {
    const { h, alive, start, worked } = await daemon();
    const mission = await h.start("long work");
    alive().beat();
    h.tick(30 * MINUTE);
    // Changed since the minute kept: it was at work then.
    h.turn(mission);
    h.tick(10 * MINUTE);
    start();
    expect(worked(mission.id)).toBe(30 * MINUTE);

    // A clock set back.
    h.tick(-20 * MINUTE);
    const before = h.store.get(mission.id)!.waitedMs;
    start();
    expect(h.store.get(mission.id)!.waitedMs).toBe(before);
  });

  test("is known from the mission's own start where none was at work before it, and an idle daemon writes nothing", async () => {
    const { h, alive, start, worked } = await daemon();
    const kept = () => new DaemonStateStore(h.db).get("missions-alive");
    alive().beat();
    start();
    expect(kept()).toBeNull();

    const first = await h.start("short work");
    alive().beat();
    h.missions.stop(first.id, "Sam");
    const last = kept();
    h.tick(NIGHT);
    alive().beat();
    expect(kept()).toBe(last!);
    // Off within the minute it started in, before anything was kept of it.
    const second = await h.start("long work");
    h.tick(NIGHT);
    start();
    expect(worked(second.id)).toBeLessThan(MINUTE);
  });
});
