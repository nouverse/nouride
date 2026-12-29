/**
 * A restart that meets a mission while its folder is made (`missions/begin.ts`): the mission has had no turn. Continued
 * like one that had, it worked in the folder it was given, which is a person's own checkout, on their branch.
 */

import { describe, expect, test } from "bun:test";
import { missionsHarness } from "./harness.ts";

const REPO = "/home/sam/repo";
const OWN = "/work/private/nova/worktree";

/** A preparation whose first try never comes back, as one the daemon was stopped in. */
function interrupted() {
  const tries: boolean[] = [];
  const prepare = async (_mission: unknown, cutOff = false): Promise<string> => {
    tries.push(cutOff);
    if (tries.length === 1) await new Promise(() => {});
    return OWN;
  };
  return { tries, prepare };
}

describe("a restart before a mission was ready", () => {
  test("begins it: its folder made, its chat told once, its first turn the first", async () => {
    const { tries, prepare } = interrupted();
    const h = await missionsHarness({ prepare });
    const mission = await h.start("fix the bug", { workdir: REPO });
    h.restart();
    h.missions.afterRestart(new Set(), undefined, () => false);
    await h.settle();

    expect(tries).toEqual([false, true]);
    expect(h.queued).toHaveLength(1);
    expect(h.queued[0]!.text).toStartWith("the mission starts.");
    expect(h.told.filter((one) => one.text.startsWith("▶"))).toHaveLength(1);
    expect(h.turn(mission)!.workdir).toBe(OWN);
  });

  test("one that had a turn is continued, and nothing is made again", async () => {
    let tries = 0;
    const h = await missionsHarness({ prepare: async () => void (tries += 1) });
    await h.start("fix the bug", { workdir: REPO });
    h.restart();
    h.missions.afterRestart(new Set(), undefined, () => true);
    await h.settle();
    expect(tries).toBe(1);
    expect(h.queued.at(-1)!.text).toStartWith("the daemon restarted while this mission was running.");
  });

  test("one paused while its folder was made keeps the folder, and goes on in it", async () => {
    let ready = (_workdir: string) => {};
    const h = await missionsHarness({ prepare: () => new Promise<string>((resolve) => (ready = resolve)) });
    const mission = await h.start("fix the bug", { workdir: REPO });
    h.missions.pause(mission.id, "Sam");
    ready(OWN);
    await h.settle();
    expect(h.store.get(mission.id)).toMatchObject({ status: "waiting", waitKind: "paused", workdir: OWN });
    expect(h.removed).toEqual([]);
    expect(h.queued).toEqual([]);

    h.missions.continueMission(mission.id, { name: "Sam" });
    await h.settle();
    expect(h.turn(mission)!.workdir).toBe(OWN);
  });
});
