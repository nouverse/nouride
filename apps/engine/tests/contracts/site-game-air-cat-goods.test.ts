/**
 * What Air Cat's cat has for a while only (`games/air-cat/goods.mjs`): how long it lasts, and what is sent up to one that
 * has run out of it in front of the mainframe. The rest of the game is flown in `site-game-air-cat.test.ts`.
 */

import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { aimAt, BOUNDS, FIELD, type Goods, HEARTS, inOpenSky, LASTS, play, rules, type Run, START, step, STORM, SUPPLY, told, type Weapon } from "./site-games/air-cat.ts";
import { MAY_TAKE } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);

describe("what does not last", () => {
  /** In an empty sky, with a crate that is caught at once. */
  const catches = (run: Run, holds: Goods) => {
    run.crates.push({ holds, x: 0, y: 0, from: START.y - 100, age: 6.5 });
    while (run.crates.length) step(run);
    return run;
  };
  const LETTER = "letter" as const;

  test("what a crate brings to throw runs out, and then it is parcels again without end", () => {
    for (const weapon of ["letter", "pigeon", "stamp"] as const) {
      const run = catches(inOpenSky(), weapon);
      run.load = 0;
      play(run, LASTS.long - 0.1);
      expect([weapon, run.weapon, told(run, "spent")]).toEqual([weapon, weapon, []]);
      play(run, 0.2);
      expect([weapon, run.weapon, told(run, "spent").map(({ of }) => of)]).toEqual([weapon, "parcel", [weapon]]);
      run.happened.length = 0;
      play(run, 30);
      expect([weapon, run.weapon, told(run, "spent"), told(run, "throw").every(({ of }) => of === "parcel")]).toEqual([weapon, "parcel", [], true]);
    }
  });

  test("the same once more is a whole load and no more than that; something else is there at once, and lasts as long", () => {
    for (const [holds, spent] of [[LETTER, 0], ["stamp", 0], ["heart", 1], ["bomb", 1]] as const) {
      const run = play(catches(inOpenSky(), LETTER), LASTS.long - 2);
      catches(run, holds);
      if (!spent) expect([holds, run.weapon, run.left]).toEqual([holds, holds, LASTS.long]);
      play(run, 3);
      expect([holds, told(run, "spent").length]).toEqual([holds, spent]);
      play(run, LASTS.long - 2.9);
      expect([holds, run.weapon]).toEqual([holds, "parcel"]);
    }
  });

  /** A cat with only parcels in front of a mainframe that has all of its strength left, and does nothing. */
  function facing(y: number, seconds: number, each?: (run: Run) => void, edge = 0) {
    const run = inOpenSky(undefined, { x: 100, y });
    rules.reachBack(run, edge);
    run.time = STORM - 1;
    const came: Array<{ at: number; holds: Goods; from: number; weapon: Weapon }> = [];
    const known = new Set<Run["crates"][number]>();
    play(run, seconds, () => {
      Object.assign(run, { hearts: HEARTS, safe: 9 });
      if (run.boss) Object.assign(run.boss, { act: "comes", since: 0 });
      // As it crosses the edge of the field.
      for (const crate of run.crates) if (crate.age >= 0 && !known.has(crate) && known.add(crate)) came.push({ at: run.time, holds: crate.holds, from: crate.from, weapon: run.weapon });
      each?.(run);
    });
    return { run, came };
  }

  test("in front of the mainframe one with only parcels left is sent something better, and once more when that went by", () => {
    // Too low to catch one.
    const { run, came } = facing(BOUNDS.bottom, 90);
    expect(came.length).toBeGreaterThan(4);
    expect(came.map(({ holds }) => holds)).toEqual(came.map((_, i) => SUPPLY.holds[i % SUPPLY.holds.length]!));
    expect(came.map(({ from }) => from)).toEqual(came.map((_, i) => SUPPLY.heights[i % SUPPLY.heights.length]!));
    // The next one sets off when the last is past the cat, and not before.
    const cross = FIELD.w / 78;
    for (const [i, { at }] of came.entries()) if (i) expect(Math.abs(at - came[i - 1]!.at - cross - SUPPLY.after)).toBeLessThan(1);
    expect([run.weapon, run.points]).toEqual(["parcel", 0]);
    // Where the cat can go farther back it can still get it there, and the next one waits for that.
    const wide = facing(BOUNDS.bottom, 60, undefined, -200).came;
    expect(Math.abs(wide[1]!.at - wide[0]!.at - (FIELD.w + 200) / 78 - SUPPLY.after)).toBeLessThan(1);
    // Nothing comes by chance.
    expect(facing(BOUNDS.bottom, 90).came).toEqual(came);
    // Each of them can be caught, and is better there than a parcel: pigeons are not.
    expect(SUPPLY.holds).toEqual(["letter", "stamp"]);
    for (const from of SUPPLY.heights) expect([from, from + 20 * 3.5 + 14 > BOUNDS.top, from + 20 * 7 - 14 < BOUNDS.bottom]).toEqual([from, true, true]);
  });

  test("nothing is sent while there is something better to throw, or on the way; and it comes so long after that ran out", () => {
    const spent: number[] = [];
    const { run, came } = facing(200, 110, (now) => {
      for (const { what } of now.happened.splice(0)) if (what === "spent") spent.push(now.time);
      // It goes and gets each of them.
      const [crate] = now.crates;
      if (crate) aimAt(now, 100, crate.y);
    });
    expect(came.length).toBeGreaterThan(3);
    expect(came.every(({ weapon }) => weapon === "parcel")).toBe(true);
    expect(spent.length).toBeGreaterThanOrEqual(came.length - 1);
    for (const [i, { at }] of came.entries()) if (i) expect(Math.abs(at - spent[i - 1]! - SUPPLY.after)).toBeLessThan(0.1);
    // Whoever takes longer has no more of it than who is quick.
    expect(run.points).toBe(0);
  });

  test("a heart or a bomb on its way keeps nothing back, and before the mainframe nothing is sent at all", () => {
    const first = (holds?: Goods) => facing(BOUNDS.bottom, 14, (now) => {
      if (holds && !now.crates.some((crate) => crate.holds === holds)) now.crates.push({ holds, x: 0, y: 0, from: -500, age: 0 });
    }).came.find((crate) => crate.holds === SUPPLY.holds[0] && crate.from === SUPPLY.heights[0])?.at;
    expect(first()).toBeGreaterThan(STORM);
    expect([first("heart"), first("bomb")]).toEqual([first(), first()]);
    const early = inOpenSky(undefined, { x: 100, y: 200 });
    expect(play(early, 60).crates).toEqual([]);
  });
});
