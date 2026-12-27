/**
 * The mount harness itself: a page whose step throws is taken down all the same. Left mounted, its queries went on
 * through the next tests' fetch, and one failed knowledge test in CI failed ten restart tests in another file after it.
 * And a cat one test drew is not handed to the next: a file that draws on a canvas of its own found an empty picture.
 * And a restart one test asked for is followed no further: it held every query of the tests after it.
 */

import { describe, expect, test } from "bun:test";
import { dom, renderPage, useMountHarness } from "./mount-harness.ts";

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
