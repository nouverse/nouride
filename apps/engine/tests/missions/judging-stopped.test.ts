/**
 * A check or a review belongs to the run it was started for (`missions/checking.ts`).
 *
 * It takes minutes, and its mission can be stopped meanwhile and opened again. Left running, the old run went on with
 * its commands and its reviewer, and its verdict judged the new one: done, with its own checks still running.
 */

import { describe, expect, test } from "bun:test";
import type { Tool, ToolContext } from "@nouride/shared";
import { runChecks, type CheckResult } from "@/modules/missions/checks.ts";
import type { Review } from "@/modules/missions/checking.ts";
import { missionsHarness } from "./harness.ts";

const PASSED: CheckResult = { passed: true, failed: null };

/** A mission whose checks each wait to be let go, and the signal each was handed. */
async function checking(review = false) {
  const h = await missionsHarness();
  const runs: { signal: AbortSignal; end: (result: CheckResult) => void }[] = [];
  h.setChecks((_mission, signal) => new Promise<CheckResult>((end) => runs.push({ signal, end })));
  const mission = await h.start("write the report", { checks: ["test -f out"], ...(review ? {} : { review: false as const }) });
  const now = () => h.store.get(mission.id)!;
  const done = async (summary: string) => {
    h.turn(mission, {}, () => h.missions.claim(mission.id, { kind: "done", summary, report: "r", files: [] }));
    await h.settle();
  };
  await done("first");
  return { h, mission, now, runs, done };
}

describe("judging a run that is over", () => {
  test("a check still running from before a stop does not judge the mission opened again", async () => {
    const { h, mission, now, runs, done } = await checking();
    h.missions.stop(mission.id, "Sam");
    expect(runs[0]!.signal.aborted).toBe(true);
    h.missions.continueMission(mission.id, { name: "Sam" }, { note: "Also do X." });
    await h.settle();
    await done("second");

    runs[0]!.end(PASSED);
    await h.settle();
    expect(now().status).toBe("checking");
    expect(runs[1]!.signal.aborted).toBe(false);
    runs[1]!.end(PASSED);
    await h.settle();
    expect(now()).toMatchObject({ status: "done", summary: "second" });
  });

  test("a stop ends the reviewer at work", async () => {
    const reviews: AbortSignal[] = [];
    const { h, mission, runs } = await checking(true);
    h.setReview((_mission, _earlier, signal) => (reviews.push(signal!), new Promise<Review>(() => {})));
    runs[0]!.end(PASSED);
    await h.settle();
    expect(h.missions.reviewing(mission.id)).not.toBeNull();
    h.missions.stop(mission.id, "Sam");
    expect(reviews[0]!.aborted).toBe(true);
    expect(h.missions.reviewing(mission.id)).toBeNull();
  });

  test("a result judged anew ends the run that judged it before", async () => {
    const { h, now, runs } = await checking();
    h.missions.judge(now());
    await h.settle();
    expect(runs.map((run) => run.signal.aborted)).toEqual([true, false]);
  });

  test("no further check command starts once stopped", async () => {
    const stop = new AbortController();
    const ran: unknown[] = [];
    const exec: Pick<Tool, "execute" | "gate"> = {
      gate: () => ({ action: "run", via: "ceiling" }),
      execute: async (args) => (ran.push(args.command), stop.abort(), { content: "", isError: false }),
    };
    const result = await runChecks(["test -f one", "test -f two"], exec, { signal: stop.signal } as ToolContext, "/tmp");
    expect(ran).toEqual(["test -f one"]);
    expect(result.passed).toBe(false);
  });
});
