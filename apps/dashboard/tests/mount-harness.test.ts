/**
 * The mount harness itself: a page whose step throws is taken down all the same. Left mounted, its queries went on
 * through the next tests' fetch, and one failed knowledge test in CI failed ten restart tests in another file after it.
 * And a cat one test drew is not handed to the next: a file that draws on a canvas of its own found an empty picture.
 * And a running turn a test answers itself is read as the daemon's is: its steps once, not again on every poll.
 * And a restart one test asked for is followed no further: it held every query of the tests after it.
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";

useMountHarness();

test("a page whose step throws is unmounted and taken off the page all the same", async () => {
  const before = dom.document.body.children.length;
  await expect(
    renderPage("/memories", async (host) => {
      expect(host.isConnected).toBe(true);
      throw new Error("a step failed");
    }),
  ).rejects.toThrow("a step failed");
  expect(dom.document.body.children.length).toBe(before);
});

test("a running turn, the shared one or a test's own, gives the steps after the cursor alone when it is asked again", async () => {
  const live = WIRE["/sessions/ses_1/live"] as { turn: { id: string; steps: { seq: number }[] } };
  const own = { ...live, turn: { ...live.turn, steps: [{ seq: 10 }, { seq: 20 }] } };
  const read = async (query: string) => ((await (await fetch(`http://localhost/api/control/sessions/ses_1/live${query}`)).json()) as typeof live).turn.steps.map((step) => step.seq);
  for (const [turn, given] of [[live.turn, {}], [own.turn, { "/sessions/ses_1/live": { status: 200, body: own } }]] as const) {
    answer(given);
    const all = turn.steps.map((step) => step.seq);
    expect(all.length).toBeGreaterThan(1);
    expect(await read("")).toEqual(all);
    expect(await read(`?turn=${turn.id}&after=${all[0]}`)).toEqual(all.slice(1));
    expect(await read(`?turn=${turn.id}&after=${all.at(-1)}`)).toEqual([]);
    // Another turn's cursor says nothing of this one.
    expect(await read(`?turn=another&after=${all.at(-1)}`)).toEqual(all);
  }
});

describe("a restart followed in a test is over with it, and the queries it held run again", () => {
  for (const nth of ["one test", "another"]) {
    test(nth, async () => {
      const { onlineManager } = await import("@tanstack/react-query");
      const { following, restartDaemon } = await import("@/commons/lib/restart");
      expect([following(), onlineManager.isOnline()]).toEqual([false, true]);
      await restartDaemon();
      expect([following(), onlineManager.isOnline()]).toEqual([true, false]);
    });
  }
});

describe("a cat is drawn once in a test, and anew in the one after it", () => {
  const drawn: HTMLCanvasElement[] = [];
  // Two of the same, so that whichever runs first is held to nothing of the other's.
  for (const nth of ["one test", "another"]) {
    test(nth, async () => {
      const { faceSprite } = await import("@/commons/cat/sprite");
      const { lookOf } = await import("@/commons/cat/look");
      const face = faceSprite(lookOf("nix"), 40);
      expect(faceSprite(lookOf("nix"), 40) === face).toBe(true);
      expect(drawn.includes(face)).toBe(false);
      drawn.push(face);
    });
  }
});
