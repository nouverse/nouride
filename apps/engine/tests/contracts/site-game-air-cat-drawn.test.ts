/** Where Air Cat's cat is on the canvas (`games/air-cat/scene.mjs`), with every turn of the pen counted in. */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";
import { GAME, inOpenSky, rules, type Run, type Spot, STEP } from "./site-games/air-cat.ts";

const globals = borrowedGlobals();
afterEach(() => globals.giveBack());

/** How the pen stands: turned by so much, about a nought that is there. */
type Stand = Spot & { turn: number };

/** The cat as the scene draws it, frame by frame: which pose, and where the middle between its wheels is. */
async function drawn() {
  let pen: Stand = { x: 0, y: 0, turn: 0 };
  const kept: Stand[] = [];
  const cat = { name: "cat" };
  const last = { pose: 0, x: 0, y: 0 };
  const on = (x: number, y: number) => ({ x: pen.x + x * Math.cos(pen.turn) - y * Math.sin(pen.turn), y: pen.y + x * Math.sin(pen.turn) + y * Math.cos(pen.turn) });
  const knows: Record<string, unknown> = {
    createLinearGradient: () => ({ addColorStop() {} }),
    setTransform: () => (pen = { x: 0, y: 0, turn: 0 }),
    save: () => kept.push({ ...pen }),
    restore: () => (pen = kept.pop() ?? pen),
    translate: (x: number, y: number) => (pen = { ...pen, ...on(x, y) }),
    rotate: (by: number) => (pen.turn += by),
    drawImage: (picture: unknown, from: number) => picture === cat && Object.assign(last, { pose: from }, on(0, rules.WHEELS)),
  };
  const penOf = (known: Record<string, unknown>): object => new Proxy(known, { get: (own, key: string) => own[key] ?? (() => {}), set: () => true });
  // What is drawn ahead has a pen of its own.
  const ahead = penOf({ createLinearGradient: knows.createLinearGradient });
  globals.borrow({ document: { createElement: () => ({ getContext: () => ahead }) } });
  const { createScene } = (await import(join(GAME, "scene.mjs"))) as {
    createScene: (on: object, pictures: object, calm: boolean) => { draw: (run: Run, ahead: number, seconds: number, now: number, dark: number) => void };
  };
  const view = { left: 0, top: 0, w: 600, h: 450, k: 1, scale: 1 };
  const scene = createScene({ pen: penOf(knows), view }, { cat, things: {}, mainframe: {} }, true);
  return (run: Run) => {
    scene.draw(run, 0, STEP, run.time, 0);
    return { ...last };
  };
}

test("the cat does not jump when its pose changes: on its way up or down, and when it stops, it stands on the same wheels", async () => {
  const draw = await drawn();
  const run = inOpenSky();
  let was = draw(run);
  const changes: Array<[number, number]> = [];
  for (const fast of [320, 0, -320, 0, 320, -320, 0]) {
    run.cat.vy = fast;
    for (let t = 0; t < 1; t += STEP) {
      const now = draw(run);
      const far = Math.hypot(now.x - was.x, now.y - was.y);
      if (now.pose !== was.pose) changes.push([was.pose, now.pose]);
      // It leans on through a change as before it: a frame's worth, and no more.
      expect([fast, was.pose, now.pose, far < 1.5]).toEqual([fast, was.pose, now.pose, true]);
      was = now;
    }
  }
  expect(new Set(changes.flat()).size).toBe(3);
  expect(changes.length).toBeGreaterThanOrEqual(8);
});
