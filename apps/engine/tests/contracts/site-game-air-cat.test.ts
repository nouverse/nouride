/**
 * Air Cat: the cat takes off (`games/air-cat`), past what breaks an agent's day and up to an old mainframe.
 *
 * Its rules are plain modules that know no screen, so they are flown here without one:
 *
 * - a run is the same each time and on every device: steps of one size, and nobody comes by chance;
 * - what can hurt is seen before it does, and there is a way past all of it;
 * - somebody who looks at nothing loses, and somebody who looks a little ahead gets to the mainframe.
 *
 * What holds a game to its page is the stage's, the same for every one (`site-games-stage.test.ts`).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";
import { aimAt, BODY, bomb, type Boss, BOSS, BOUNDS, dart, type Dart, FIELD, FOES, GAME, type Goods, GROUND, HEARTS, inOpenSky, LANES, LASH, lashes, LEVEL, newRun, placeField, play, put, ROWS, rules, type Run, type Spot, START, step, STEP, STEPS, STORM, told, warning, WARNS, type Weapon, WEAPONS } from "./site-games/air-cat.ts";
import { ROOT, SITE, read } from "./site-games/page.ts";

const globals = borrowedGlobals();
afterEach(() => globals.giveBack());

describe("the flight", () => {
  test("nothing moves before it begins", () => {
    const run = play(newRun(), 2);
    aimAt(run, 300, 100);
    expect([run.mode, run.time, run.distance, run.points, run.cat.x, run.aim]).toEqual(["ready", 0, 0, 0, START.x, START]);
  });

  test("it is where it is wanted almost at once, and never outside of the field", () => {
    const run = inOpenSky();
    aimAt(run, 300, 100);
    play(run, 0.35);
    expect(Math.hypot(run.cat.x - 300, run.cat.y - 100)).toBeLessThan(2);
    for (const [x, y] of [[-900, -900], [9000, 9000]] as const) {
      rules.steer(run, x, y);
      play(run, 1);
      expect([run.cat.x, run.cat.y].map(Math.round)).toEqual(x < 0 ? [BOUNDS.left, BOUNDS.top] : [BOUNDS.right, BOUNDS.bottom]);
    }
  });

  test("a held key moves it evenly, no faster aslant, and it stops when that is let go", () => {
    const flown = (...keys: Array<keyof Run["held"]>) => {
      const run = inOpenSky();
      for (const key of keys) run.held[key] = true;
      play(run, 0.4);
      const far = Math.hypot(run.aim.x - START.x, run.aim.y - START.y);
      for (const key of keys) run.held[key] = false;
      play(run, 0.5);
      const [x, y] = [run.cat.x, run.cat.y];
      play(run, 0.5);
      return { far, still: Math.hypot(run.cat.x - x, run.cat.y - y) < 0.5, x: Math.sign(Math.round(x - START.x)), y: Math.sign(Math.round(y - START.y)) };
    };
    const [right, up, both] = [flown("right"), flown("up"), flown("right", "down")];
    expect([right.x, right.y, up.x, up.y, both.x, both.y]).toEqual([1, 0, 0, -1, 1, 1]);
    expect(Math.abs(both.far - right.far)).toBeLessThan(3);
    expect([right.still, up.still, both.still, flown("left", "right").far]).toEqual([true, true, true, 0]);
  });

  test("the same hand makes the same run", () => {
    const flight = () => {
      const run = newRun();
      run.mode = "flying";
      play(run, 45, () => aimAt(run, 150 + 60 * Math.sin(run.time), 200 + 120 * Math.sin(run.time * 1.7)));
      // All of it, where every parcel is too.
      return JSON.stringify({ ...run, happened: [] });
    };
    expect(flight()).toEqual(flight());
  });

  test("it is day when it sets off and night when the mainframe is there", () => {
    const seen = Array.from({ length: 60 }, (_, i) => rules.darkness({ time: (i * STORM) / 50 }));
    expect([seen[0], seen[25], seen[50], seen.at(-1)]).toEqual([0, 0, 1, 1]);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });
});

describe("what it throws", () => {
  /** What a weapon does to somebody in a second, thrown at it from the front. */
  const eachSecond = (weapon: Weapon) => {
    const run = inOpenSky(weapon, { x: 100, y: 200 });
    run.time = STORM;
    play(run, 4, () => (run.boss ??= null) && (run.boss.hp = BOSS.hp));
    const long = 5.1;
    play(run, long, () => {
      Object.assign(run.boss!, { act: "comes", since: 0 });
      Object.assign(run, { hearts: HEARTS });
    });
    return (BOSS.hp - run.boss!.hp) / long;
  };

  test("it throws by itself all the time, straight ahead, as often as that weapon does", () => {
    for (const [weapon, { every, turns, fast }] of Object.entries(WEAPONS) as Array<[Weapon, (typeof WEAPONS)[Weapon]]>) {
      const run = inOpenSky(weapon);
      play(run, 3.01);
      expect([weapon, Math.abs(told(run, "throw").length - 3 / every) <= 1]).toEqual([weapon, true]);
      const first = inOpenSky(weapon);
      step(first);
      const ways = first.shots.map(({ vx, vy }) => Math.atan2(vy, vx));
      expect([weapon, first.shots.every(({ vx, vy }) => vx > 0 && Math.abs(Math.hypot(vx, vy) - fast) < 1)]).toEqual([weapon, true]);
      // Letters go three ways at once. Pigeons leave one by one.
      expect([weapon, ways.length]).toEqual([weapon, weapon === "letter" ? 3 : 1]);
      if (weapon === "parcel" || weapon === "stamp") expect([weapon, ways, turns]).toEqual([weapon, [0], [0]]);
      if (weapon === "letter") expect([Math.min(...ways) < -0.1, Math.max(...ways) > 0.1, ways.some((way) => way === 0)]).toEqual([true, true, true]);
    }
    expect(WEAPONS.parcel.fast).toBe(Math.max(...Object.values(WEAPONS).map(({ fast }) => fast)));
    expect(WEAPONS.stamp.fast).toBe(Math.min(...Object.values(WEAPONS).map(({ fast }) => fast)));
  });

  test("a parcel finds nobody who is not in front, a letter some, and a pigeon anybody", () => {
    const finds = (weapon: Weapon, y: number) => {
      const run = inOpenSky(weapon, { x: 100, y: 200 });
      put(run, "bug", 420, y);
      play(run, 3);
      return run.fixed;
    };
    expect([finds("parcel", 200), finds("letter", 200), finds("pigeon", 200), finds("stamp", 200)]).toEqual([1, 1, 1, 1]);
    expect([finds("parcel", 262), finds("letter", 262), finds("pigeon", 262), finds("stamp", 262)]).toEqual([0, 1, 1, 0]);
    expect([finds("letter", 345), finds("pigeon", 345), finds("pigeon", 50)]).toEqual([0, 1, 1]);
  });

  test("a stamp goes on through whoever it puts right, and stops at who is stronger; nothing else goes on", () => {
    /** Of three in a row, how many one throw puts right, and how many it hits. */
    const first = (weapon: Weapon, hp: number) => {
      const run = inOpenSky(weapon, { x: 100, y: 200 });
      const three = [300, 380, 460].map((x) => put(run, "popup", x, 200, hp));
      step(run);
      run.load = Infinity;
      play(run, 2);
      return [run.fixed, three.filter((foe) => foe.hp < hp).length];
    };
    const { hurts } = WEAPONS.stamp;
    expect([first("stamp", hurts), first("stamp", hurts + 1), first("parcel", 1)]).toEqual([[3, 3], [0, 1], [1, 1]]);
  });

  test("a bug is put right by one of any of them, the stamp is the one for the mainframe, and pigeons are weak", () => {
    for (const [weapon, { hurts }] of Object.entries(WEAPONS)) expect([weapon, hurts >= FOES.bug!.hp]).toEqual([weapon, true]);
    const [parcel, letter, pigeon, stamp] = (["parcel", "letter", "pigeon", "stamp"] as const).map(eachSecond);
    expect(stamp!).toBeGreaterThan(letter! * 1.1);
    expect(letter!).toBeGreaterThan(parcel! * 1.1);
    expect(pigeon!).toBeLessThan(parcel! * 0.7);
  });

  test("a crate is caught by being there, and what is in it is on board: hearts can be collected, and nobody has more of them or of bombs than there is room for", () => {
    const caught = (holds: Goods, change: Partial<Run> = {}) => {
      const run = Object.assign(inOpenSky(), change);
      run.crates.push({ holds, x: 0, y: 0, from: START.y - 100, age: 6.5 });
      play(run, 3);
      expect([holds, run.crates.length, told(run, "crate").map(({ of }) => of), run.points]).toEqual([holds, 0, [holds], rules.WORTH.crate]);
      return run;
    };
    for (const holds of ["letter", "pigeon", "stamp"] as const) expect(caught(holds).weapon).toBe(holds);
    const { first, most } = rules.HEARTS;
    expect([newRun().hearts, first < most]).toEqual([first, true]);
    expect([1, first, most - 1, most].map((hearts) => caught("heart", { hearts }).hearts)).toEqual([2, first + 1, most, most]);
    expect([caught("bomb", { bombs: 0 }).bombs, caught("bomb", { bombs: rules.BOMBS.most }).bombs]).toEqual([1, rules.BOMBS.most]);
    // Not from far away.
    const far = inOpenSky();
    aimAt(far, START.x, BOUNDS.bottom);
    far.crates.push({ holds: "stamp", x: 0, y: 0, from: 0, age: 5 });
    expect([play(far, 4).weapon, far.points]).toEqual(["parcel", 0]);
  });
});

describe("a hit", () => {
  test("it takes a heart, and then nothing hits for a while; the third ends the run and says what it was", () => {
    const run = inOpenSky();
    const hits: number[] = [];
    // A server it never gets away from.
    put(run, "server", run.cat.x, run.cat.y, 1e6);
    play(run, 7, () => {
      if (run.happened.some(({ what }) => what === "hit")) hits.push(run.time);
      run.happened.length = 0;
    });
    expect([hits.length, run.mode, run.hearts, run.hit]).toEqual([HEARTS, "lost", 0, "server"]);
    for (const [i, time] of hits.entries()) if (i) expect(Math.abs(time - hits[i - 1]! - rules.SAFE)).toBeLessThan(0.1);
    const { time, points } = run;
    play(run, 2);
    aimAt(run, 400, 50);
    bomb(run);
    expect([run.time, run.points, run.bombs, run.aim.x === 400]).toEqual([time, points, rules.BOMBS.first, false]);
  });

  test("everybody and everything out there can hit, by its own name; so can the cable and the mainframe", () => {
    const by = (there: (run: Run) => void) => {
      const run = inOpenSky();
      run.hearts = 1;
      there(run);
      play(run, 6);
      return run.hit;
    };
    for (const kind of Object.keys(FOES)) expect(by((run) => void put(run, kind, run.cat.x, run.cat.y))).toBe(kind);
    for (const kind of ["spark", "plug"]) expect(by((run) => void run.darts.push(dart(kind, run.cat.x, run.cat.y, 0, 0)))).toBe(kind);
    expect(by((run) => void (run.time = STORM))).toBe("lash");
    const near = by((run) => {
      run.time = STORM;
      for (let t = 0; t < 3.8; t += STEP) step(run);
      Object.assign(run.cat, { x: BOSS.x - BOSS.w / 2 + 5, y: run.boss!.y });
      Object.assign(run.aim, run.cat);
    });
    expect(near).toBe("boss");
  });

  test("whoever runs into somebody hurts them too", () => {
    const run = inOpenSky();
    put(run, "bug", run.cat.x, run.cat.y);
    const server = put(run, "server", run.cat.x, run.cat.y);
    step(run);
    step(run);
    expect([run.hearts, run.fixed, server.hp]).toEqual([HEARTS - 1, 1, FOES.server!.hp]);
    play(run, rules.SAFE);
    expect(server.hp).toBeLessThan(FOES.server!.hp);
  });
});

describe("a bomb", () => {
  test("it clears what is near, hurts who is strong, and leaves what is far", () => {
    const run = inOpenSky();
    const [x, y] = [run.cat.x, run.cat.y];
    const [bug, server, far] = [put(run, "bug", x + 120, y - 60), put(run, "server", x + 150, y + 40), put(run, "bug", x + rules.BLAST.r + 60, y)];
    run.darts.push(dart("spark", x + 90, y + 90, 0, 0), dart("spark", x + rules.BLAST.r + 40, y, 0, 0));
    bomb(run);
    step(run);
    expect([bug.hp, server.hp, far.hp, run.darts.length, run.fixed]).toEqual([0, FOES.server!.hp - rules.BLAST.hurts, 1, 1, 1]);
    expect([run.bombs, run.safe > rules.BLAST.long]).toEqual([rules.BOMBS.first - 1, true]);
  });

  test("they are few: one at a time, and none when none is left", () => {
    const run = inOpenSky();
    for (let i = 0; i < 5; i++) bomb(run);
    expect(run.bombs).toBe(rules.BOMBS.first - 1);
    for (let i = 0; i < 5; i++) {
      play(run, 1);
      bomb(run);
    }
    expect([run.bombs, told(run, "bomb").length]).toEqual([0, rules.BOMBS.first]);
  });

  test("whom the cat has run into this very moment it does not count once more", () => {
    const run = inOpenSky();
    put(run, "bug", run.cat.x, run.cat.y);
    step(run);
    bomb(run);
    step(run);
    expect([run.bombs, run.fixed, run.points]).toEqual([rules.BOMBS.first - 1, 1, FOES.bug!.points]);
  });

  test("it reaches the mainframe from near, and not from the far side", () => {
    const left = (x: number) => {
      const run = inOpenSky();
      run.time = STORM;
      play(run, 3.6);
      Object.assign(run.cat, { x, y: 200 });
      bomb(run);
      return BOSS.hp - run.boss!.hp;
    };
    expect([left(300), left(BOUNDS.left)]).toEqual([rules.BLAST.hurts, 0]);
  });
});

describe("the level", () => {
  const foes = LEVEL.filter(({ kind }) => kind !== "crate");

  test("it comes in steps, and each of the first brings one thing that was not there before", () => {
    const known = new Set<string>();
    const brings = STEPS.map(({ comes }) => [...new Set(comes.map(({ kind }) => kind))].filter((kind) => kind !== "crate" && !known.has(kind) && known.add(kind)));
    expect(brings.filter((kinds) => kinds.length)).toEqual([["bug"], ["drone"], ["popup"], ["server"]]);
    expect(brings.slice(0, 4).every((kinds) => kinds.length === 1)).toBe(true);
    for (const [i, { name, from, comes }] of STEPS.entries()) {
      const until = STEPS[i + 1]?.from ?? STORM;
      expect([name, comes.every(({ at }) => at >= from && at < until)]).toEqual([name, true]);
    }
    // The first minute has all of the weapons in it, and the stamp comes again before the mainframe. A heart comes half way, and once more there.
    expect(new Set(LEVEL.filter(({ kind, at }) => kind === "crate" && at < 70).map(({ holds }) => holds))).toEqual(new Set(["letter", "pigeon", "bomb", "stamp", "heart"]));
    expect(LEVEL.filter(({ holds }) => holds === "heart").map(({ at }) => Math.round((at / STORM) * 4))).toEqual([2, 4]);
    expect(LEVEL.filter(({ holds, at }) => holds === "stamp" && at > STORM - 15)).toHaveLength(1);
  });

  test("whoever comes is seen first: it crosses the edge of the field, inside its height, and before the mainframe", () => {
    for (const foe of foes) {
      const [x] = FOES[foe.kind]!.way({ ...foe, middle: foe.y }, 0);
      expect([foe.kind, foe.at, x >= FIELD.w, foe.y > 40 && foe.y < FIELD.h - 40, foe.at < STORM - 8]).toEqual([foe.kind, foe.at, true, true, true]);
    }
  });

  test("whoever throws something shows it first, for as long as it says", () => {
    for (const kind of ["drone", "server"]) {
      const run = inOpenSky();
      const { way, throws } = FOES[kind]!;
      const foe = { ...put(run, kind, 480, 60), age: 0, thrown: 0 };
      run.foes = [foe];
      aimAt(run, BOUNDS.left, BOUNDS.bottom);
      let shown = 0;
      const shownFor: number[] = [];
      play(run, throws!.first + throws!.every * throws!.many, () => {
        if (told(run, "dart").length > shownFor.length) {
          shownFor.push(shown);
          shown = 0;
        }
        shown = warning(run.foes[0] ?? foe) > 0 ? shown + STEP : 0;
        run.hearts = HEARTS;
      });
      expect([kind, shownFor.length]).toEqual([kind, throws!.many]);
      for (const long of shownFor) expect(Math.abs(long - WARNS)).toBeLessThan(3 * STEP);
      // It is there before the first of it, and away in the end.
      expect(way(foe, throws!.first)[0]).toBeLessThan(FIELD.w);
      expect(play(run, 12).foes).toEqual([]);
    }
  });

  test("a wall of windows leaves one row open, and the cat fits through it as wide as it is", () => {
    const walls = Map.groupBy(foes.filter(({ kind }) => kind === "popup"), ({ at }) => at);
    expect(walls.size).toBeGreaterThan(5);
    for (const [at, windows] of walls) {
      const open = ROWS.filter((row) => !windows.some(({ y }) => y === row));
      expect([at, open.length]).toEqual([at, 1]);
      for (const off of [-14, 0, 14]) {
        const run = inOpenSky();
        run.next = LEVEL.indexOf(windows[0]!);
        run.time = at - 3;
        aimAt(run, 130, open[0]! + off);
        play(run, 9, () => (run.foes = run.foes.filter(({ kind }) => kind === "popup")));
        expect([at, off, run.hearts]).toEqual([at, off, HEARTS]);
      }
    }
  });

  test("a whole line put right is worth more, once", () => {
    const line = LEVEL.filter((one) => one.line === LEVEL.find(({ kind }) => kind === "bug")!.line);
    expect(line.length).toBeGreaterThan(3);
    const run = inOpenSky();
    run.next = 0;
    // Every one but the last, which gets away.
    const strike = (all: boolean) =>
      play(run, line.at(-1)!.at + 7 - run.time, () => {
        for (const foe of run.foes) if (foe.line === line[0]!.line && foe.x < 500 && (all || foe.id < line.length - 1)) run.shots.push({ kind: "parcel", x: foe.x, y: foe.y, vx: 1, vy: 0, age: 0, met: [] });
        run.hearts = HEARTS;
      });
    strike(false);
    expect([run.fixed, told(run, "line")]).toEqual([line.length - 1, []]);
    Object.assign(run, { ...inOpenSky(), next: 0 });
    strike(true);
    expect([run.fixed, told(run, "line").map(({ count }) => count), run.points]).toEqual([line.length, [rules.WORTH.line], line.length * FOES.bug!.points + rules.WORTH.line]);
  });
});

describe("around the field", () => {
  /** What a stage of the page shows, by its size there: wide, narrow, and high as well where a phone is held upright or the letters are large. */
  const seenOn = [[280, 320], [280, 480], [320, 480], [320, 720], [360, 464], [390, 480], [412, 480], [844, 300], [1218, 528]].map(([width = 0, height = 0]) => {
    const scale = Math.min(width / FIELD.w, height / (FIELD.h + 50));
    const view = { left: 0, top: 0, w: width / scale, h: height / scale, scale };
    placeField(view);
    return view;
  });
  /** On none of them any more, as large as the largest is drawn. To the right only the cat's throws go, and they are thin air by then. */
  const gone = ({ x, y }: Spot) => x > FIELD.w + 55 || seenOn.every((view) => x < view.left - 52 || y < view.top - 52 || y > view.top + view.h + 52);
  /** Flies on with a cat that nothing hits, and says where each of those who are gone by then was last. */
  function lastSeen(run: Run, seconds: number): Array<Spot & { kind?: string }> {
    const last = new Map<Spot, Spot & { kind?: string }>();
    const all = () => [...run.foes, ...run.darts, ...run.shots, ...run.crates];
    play(run, seconds, () => {
      run.safe = 9;
      for (const one of all()) last.set(one, { kind: "kind" in one ? one.kind : "crate", x: one.x, y: one.y });
    });
    for (const one of all()) last.delete(one);
    return [...last.values()];
  }

  test("whoever leaves is seen off to the end: nobody and nothing is taken away while a stage still shows it", () => {
    // Everybody in the level, and all that is thrown at a cat in either corner.
    for (const y of [BOUNDS.top, BOUNDS.bottom]) {
      const run = inOpenSky(undefined, { x: BOUNDS.left, y });
      run.next = 0;
      const last = lastSeen(run, STORM + 18);
      expect([...new Set(last.map(({ kind }) => kind))].sort()).toEqual(["bug", "crate", "drone", "plug", "popup", "server", "spark"]);
      expect([y, last.filter((one) => !gone(one)).slice(0, 5)]).toEqual([y, []]);
      // And what the cat throws, with nobody there to meet it.
      for (const weapon of ["parcel", "letter", "pigeon", "stamp"] as const) {
        const alone = inOpenSky(weapon, { x: BOUNDS.left, y });
        play(alone, 1);
        alone.load = Infinity;
        const thrown = lastSeen(alone, 5);
        expect([weapon, y, thrown.length > 1, alone.shots, thrown.filter((one) => !gone(one))]).toEqual([weapon, y, true, [], []]);
      }
    }
  });

  /** As far back as the cat can go on the widest stage and on the smallest. */
  const EDGES = [-(1180 - FIELD.w) / 2, 0];
  /** A run whose stage begins there, with a cat that went back as far as it can. */
  const farBack = (edge: number, y = START.y) => {
    const run = inOpenSky();
    rules.reachBack(run, edge);
    aimAt(run, -9000, y);
    return play(run, 1);
  };

  test("the cat goes back to the edge of the stage there is, as near to it as on the smallest, and no farther", () => {
    expect(EDGES.map((edge) => Math.round(farBack(edge).cat.x - edge))).toEqual([BOUNDS.left, BOUNDS.left]);
    // A stage that got narrower has it on it, and one that shows no more than the field takes nothing of that.
    const run = farBack(EDGES[0]!);
    rules.reachBack(run, -20);
    play(run, 1);
    expect([Math.round(run.cat.x), Math.round(farBack(60).cat.x)]).toEqual([BOUNDS.left - 20, BOUNDS.left]);
    // Before a run nothing is moved.
    const ready = newRun();
    rules.reachBack(ready, EDGES[0]!);
    expect(ready.aim).toEqual(START);
  });

  test("there it is in the game as anywhere: whoever comes by is hit and hits, a cable reaches it, and a crate is caught", () => {
    const { cat } = farBack(EDGES[0]!);
    const over = (there: (run: Run) => void, seconds = 1) => {
      const run = farBack(EDGES[0]!);
      there(run);
      return play(run, seconds);
    };
    const thrown = (weapon: Weapon) => over((run) => {
      put(run, "bug", cat.x + 150, cat.y);
      Object.assign(run, { weapon, left: 9, load: 0 });
    });
    for (const weapon of ["parcel", "letter", "pigeon", "stamp"] as const) {
      // From where it is, and not by running into it.
      const { fixed, hearts } = thrown(weapon);
      expect([weapon, fixed, hearts]).toEqual([weapon, 1, HEARTS]);
    }
    expect(over((run) => void put(run, "bug", cat.x, cat.y)).hearts).toBe(HEARTS - 1);
    const lashed = over((run) => Object.assign(run, { time: STORM, hearts: 1 }), 12);
    expect([lashed.mode, lashed.hit]).toEqual(["lost", "lash"]);
    for (const from of [60, 100, 30]) {
      const run = over((now) => void now.crates.push({ holds: "stamp", x: 0, y: 0, from, age: (FIELD.w + 50 - cat.x) / 78 - 1 }), 0);
      play(run, 2, () => run.crates[0] && aimAt(run, -9000, run.crates[0].y));
      expect([from, run.weapon]).toEqual([from, "stamp"]);
    }
  });

  test("what the cat throws thins out from the edge of the field on, and is not to be seen any more where it ends", async () => {
    const { createScene } = (await import(join(GAME, "scene.mjs"))) as { createScene: (on: object, pictures: object, calm: boolean) => { fit: () => void; draw: (run: Run, ahead: number, seconds: number, now: number, dark: number) => void } };
    const things = {};
    const drawn: number[] = [];
    let seen = 1;
    const knows: Record<string, unknown> = { createLinearGradient: () => ({ addColorStop() {} }), drawImage: (picture: unknown) => picture === things && drawn.push(Math.round(seen * 100) / 100) };
    const pen: object = new Proxy(knows, { get: (own, key: string) => own[key] ?? (() => {}), set: (_, key, value: number) => (key === "globalAlpha" && (seen = value), true) });
    globals.borrow({ document: { createElement: () => ({ getContext: () => pen }) } });
    const scene = createScene({ pen, view: { left: -219, top: -51, w: 1038, h: 450, k: 1, scale: 1 } }, { things, cat: {}, mainframe: {} }, true);
    scene.fit();
    const run = inOpenSky();
    run.shots = [300, FIELD.w, FIELD.w + 30, FIELD.w + 60].map((x) => ({ kind: "parcel", x, y: 200, vx: 640, vy: 0, age: 0, met: [] }));
    scene.draw(run, 0, 0, 0, 0);
    expect([drawn, seen]).toEqual([[1, 1, 0.5, 0], 1]);
    step(run);
    expect(run.shots.map(({ x }) => x < FIELD.w + 60)).toEqual([true, true, true]);
  });

  test("they are only seen there: on the field one is hit and found, and nobody is who has left it", () => {
    for (const [y, counts] of [[30, true], [-30, false], [FIELD.h - 30, true], [FIELD.h + 30, false]] as const) {
      const run = inOpenSky();
      const foe = put(run, "drone", 300, y);
      const stay = () => Object.assign(foe, { x: 300, y });
      stay();
      run.shots = [{ kind: "parcel", x: 290, y, vx: 1, vy: 0, age: 0, met: [] }, { kind: "pigeon", x: 200, y: 200, vx: 400, vy: 0, age: 0, met: [] }];
      play(run, 0.1, stay);
      expect([y, foe.hp < FOES.drone!.hp, run.shots.find(({ kind }) => kind === "pigeon")!.vy !== 0]).toEqual([y, counts, counts]);
    }
  });
});

describe("the old mainframe", () => {
  /** Where it is there and awake, with a cat that throws nothing and is out of its way. */
  function awake(change: Partial<Boss> = {}): Run {
    const run = inOpenSky();
    run.time = STORM;
    play(run, 3.9);
    Object.assign(run.boss!, change);
    return run;
  }
  const HALF = BOSS.hp / 2;

  test("the town stands still when it is there", () => {
    const run = newRun();
    Object.assign(run, { mode: "flying", next: LEVEL.length, load: Infinity, time: STORM - 5 });
    step(run);
    expect([run.boss, Math.round(run.speed)]).toEqual([null, rules.SPEED]);
    play(run, 9);
    expect([run.speed, Math.round(run.boss!.x)]).toEqual([0, BOSS.x]);
    expect(told(run, "storm")).toHaveLength(1);
  });

  test("it takes its turns in the same order each time, and is quicker about them from half of its strength on", () => {
    const turns = (hp: number) => {
      const run = awake({ hp });
      const acts: string[] = [];
      let last = "";
      const began = run.time;
      play(run, 30, () => {
        run.hearts = HEARTS;
        if (run.boss!.act !== last && acts.length < 6) acts.push((last = run.boss!.act));
        else if (run.boss!.since < STEP && acts.length < 6) acts.push(last);
      });
      return { acts, long: run.time - began };
    };
    expect(turns(BOSS.hp).acts).toEqual(turns(BOSS.hp).acts);
    expect(turns(BOSS.hp).acts.slice(0, 5)).toEqual(["lash", "fan", "lash", "swarm", "fan"]);
    /** How long one turn takes. */
    const lash = (hp: number) => {
      const run = awake({ hp, act: "lash", since: 0 });
      let long = 0;
      while (run.boss!.act === "lash" && long < 9) {
        step(run);
        long += STEP;
      }
      return long;
    };
    expect(lash(HALF)).toBeLessThan(lash(HALF + 1) * 0.85);
  });

  /** Where it has just marked its lanes, for a cat at that height. */
  function marks(hp: number, y: number): Run {
    const run = awake({ hp, act: "swarm", since: 9, turn: 0, lanes: [] });
    Object.assign(run.cat, { x: 100, y });
    aimAt(run, 100, y);
    while (run.mode === "flying" && !run.boss!.lanes.length) step(run);
    return Object.assign(run, { hearts: HEARTS, safe: 0, foes: [], darts: [] });
  }

  test("a cable is shown in its lane before it comes, and there is time to get away from it: one lane at first, two later", () => {
    for (const [hp, lanes] of [[BOSS.hp, 1], [HALF, 2]] as const) {
      for (const y of [BOUNDS.top, 130, 180, 260, BOUNDS.bottom]) {
        const run = marks(hp, y);
        expect([hp, y, run.boss!.lanes.length]).toEqual([hp, y, lanes]);
        expect(Math.min(...run.boss!.lanes.map((lane) => Math.abs(lane - run.cat.y)))).toBeLessThan(45);
        let before = 0;
        while (run.mode === "flying" && !lashes(run.boss!)) {
          before = run.hearts;
          step(run);
        }
        // Not before it is there, and then at once.
        expect([hp, y, before, run.hearts, run.happened.at(-1)?.of]).toEqual([hp, y, HEARTS, HEARTS - 1, "lash"]);
        // Whoever sees it a moment later and holds a key, the slowest way there is, is out of its way in time: from the edge of the field too.
        const left = (["up", "down"] as const).map((key) => {
          const away = marks(hp, y);
          play(away, 0.35);
          away.held[key] = true;
          while (away.mode === "flying" && away.boss!.act === "lash") step(away);
          return away.hearts;
        });
        expect([hp, y, Math.max(...left)]).toEqual([hp, y, HEARTS]);
      }
    }
  });

  test("there is no height to hold still at: a cable reaches between two lanes too, and nobody sees it through from one place", () => {
    const heights = Array.from({ length: BOUNDS.bottom - BOUNDS.top + 1 }, (_, i) => BOUNDS.top + i);
    expect(heights.filter((y) => Math.min(...LANES.map((lane) => Math.abs(lane - y))) >= LASH.wide + BODY)).toEqual([]);
    // Right under it, where no bug comes by.
    for (const weapon of ["parcel", "letter", "pigeon", "stamp"] as const) {
      const run = inOpenSky(weapon, { x: BOUNDS.right, y: (LANES[2]! + LANES[3]!) / 2 });
      run.time = STORM;
      while (run.mode === "flying" && run.time < STORM + 120) {
        // A spark finds it there too: this is about the cable.
        run.darts = [];
        step(run);
      }
      expect([weapon, run.mode, run.hit]).toEqual([weapon, "lost", "lash"]);
    }
  });

  /** Every fan of one turn, for a cat that is held there: where on that line it would be hit, from top to bottom, and how far the nearest spark of each fan was from it. */
  function fans(hp: number, edge: number, y: number, swing: number) {
    const run = awake({ act: "fan", since: 0, turn: 0, hp });
    const { boss } = run;
    rules.reachBack(run, edge);
    const x = edge + 90;
    const places = Array.from({ length: 80 }, (_, i) => BOUNDS.top + (i * (BOUNDS.bottom - BOUNDS.top)) / 79);
    const hit: boolean[][] = [];
    const nearest: number[] = [];
    const fanOf = new Map<Dart, number>();
    const threw: number[] = [];
    play(run, 6, () => {
      Object.assign(run, { hearts: HEARTS, safe: 9 });
      Object.assign(run.cat, { x, y });
      Object.assign(run.aim, { x, y });
      if (told(run, "dart").length > threw.length) {
        threw.push(run.time);
        hit.push(places.map(() => false));
        nearest.push(Infinity);
      }
      for (const one of run.darts) if (!fanOf.has(one)) fanOf.set(one, threw.length - 1);
      // One turn of it, and no other after that.
      if (boss!.act !== "fan") Object.assign(boss!, { act: "comes", since: 0 });
      boss!.age = 3.4 + (Math.asin(swing / 44) / 1.05 || 0);
      for (const one of run.darts) {
        const fan = fanOf.get(one)!;
        nearest[fan] = Math.min(nearest[fan]!, Math.hypot(one.x - x, one.y - y));
        for (const [i, place] of places.entries()) hit[fan]![i] ||= Math.hypot(one.x - x, one.y - place) < BODY + one.r;
      }
    });
    return { many: told(run, "dart").map(({ count }) => count), threw, hit, nearest };
  }
  /** On the smallest stage and on the widest, at the back. */
  const BACK = [0, -(1180 - FIELD.w) / 2];

  test("each fan of sparks has gaps that the cat fits in, wherever it is, and time to get from one to the next; from half of its strength on there are three", () => {
    for (const [hp, many] of [[BOSS.hp, [6, 5]], [HALF, [6, 5, 6]]] as const) {
      for (const edge of BACK) {
        for (const y of [BOUNDS.top, 200, BOUNDS.bottom]) {
          for (const swing of [-44, 0, 44]) {
            const seen = fans(hp, edge, y, swing);
            const where = [hp, edge, y, swing];
            expect([where, seen.many]).toEqual([where, [...many]]);
            for (const [i, at] of seen.threw.entries()) if (i) expect([where, at - seen.threw[i - 1]! > 0.6]).toEqual([where, true]);
            // A third of the height is free at least.
            for (const hits of seen.hit) {
              expect([where, hits.filter((one) => !one).length > 26]).toEqual([where, true]);
              // Nobody has far to go to one: some sixty units, a fifth of a second for a held key.
              for (let i = 0; i + 16 < hits.length; i++) expect([where, i, hits.slice(i, i + 16).includes(false)]).toEqual([where, i, true]);
            }
          }
        }
      }
    }
  });

  test("no place at the back is one to hold still at: every other fan goes right through the cat, wherever it is, and the others pass near", () => {
    for (const edge of BACK) {
      for (const y of [70, 130, 210, 300]) {
        const { nearest } = fans(HALF, edge, y, 0);
        expect([edge, y, nearest[1]! < BODY + 9]).toEqual([edge, y, true]);
        for (const fan of [0, 2]) expect([edge, y, fan, nearest[fan]! < 60]).toEqual([edge, y, fan, true]);
      }
    }
  });

  test("the bugs it lets out are worth nothing: it could do that for ever", () => {
    const run = awake({ act: "swarm", since: 0 });
    aimAt(run, BOUNDS.left, BOUNDS.top);
    play(run, 1.9);
    const swarm = run.foes.filter(({ kind }) => kind === "bug");
    expect(swarm.length).toBeGreaterThan(4);
    const { points } = run;
    for (const foe of swarm) run.shots.push({ kind: "stamp", x: foe.x, y: foe.y, vx: 1, vy: 0, age: 0, met: [] });
    step(run);
    step(run);
    expect([run.fixed >= swarm.length, run.points]).toEqual([true, points]);
  });

  test("with the cat out of it nothing new begins: a marked lane is unmarked, and a cable that is out goes in", () => {
    const half = (LASH.from + LASH.to) / 2;
    for (const [act, since] of [["lash", 0.4], ["lash", half], ["fan", 0.3], ["swarm", 0.3], ["swarm", 3.1]] as const) {
      const run = awake({ act, since, lanes: act === "lash" ? [LANES[1]!] : [] });
      Object.assign(run, { hearts: 1, safe: 0, foes: [], darts: [dart("spark", run.cat.x, run.cat.y, 0, 0)] });
      step(run);
      expect([act, since, run.mode]).toEqual([act, since, "lost"]);
      run.happened = [];
      step(run);
      expect([act, since, run.boss!.lanes.length]).toEqual([act, since, since === half ? 1 : 0]);
      play(run, 8);
      expect([act, since, told(run, "dart"), told(run, "lash"), run.foes, lashes(run.boss!), run.boss!.act]).toEqual([act, since, [], [], [], false, act]);
    }
  });

  test("put right it is calm, nothing is left that could hit, and what is left on board counts", () => {
    const run = awake({ hp: 1 });
    Object.assign(run, { points: 500, hearts: 2, bombs: 1 });
    run.darts.push(dart("spark", 60, 60, 0, 0));
    put(run, "bug", 200, 60);
    const { boss } = run;
    const swift = Math.round(75 - boss!.age);
    run.shots.push({ kind: "stamp", x: boss!.x, y: boss!.y, vx: 1, vy: 0, age: 0, met: [] });
    step(run);
    const { WORTH } = rules;
    expect([run.mode, boss!.calm, run.darts, run.foes]).toEqual(["won", true, [], []]);
    expect(run.points).toBe(500 + WORTH.boss + 2 * WORTH.heart + WORTH.bomb + swift * WORTH.second);
    const { points } = run;
    play(run, 6);
    expect([run.mode, run.points, run.hearts, run.hit, run.darts]).toEqual(["won", points, 2, null, []]);
  });

  test("whoever is still there is put right along with it, once, whatever else reaches them in that moment", () => {
    const run = awake({ hp: 1 });
    Object.assign(run, { fixed: 0, foes: [] });
    const bug = put(run, "bug", 200, 60);
    run.shots = [run.boss!, bug].map(({ x, y }) => ({ kind: "stamp", x, y, vx: 1, vy: 0, age: 0, met: [] }));
    step(run);
    expect([run.mode, run.fixed, told(run, "fixed").map(({ count }) => count)]).toEqual(["won", 1, [0]]);
    expect(told(run, "won").map(({ count }) => count)).toEqual([run.points]);
  });

  test("with the last heart gone nothing counts any more: nobody whom something still under way puts right, and no mainframe", () => {
    const run = awake({ hp: 1 });
    Object.assign(run, { hearts: 1, safe: 0, foes: [], darts: [dart("spark", run.cat.x, run.cat.y, 0, 0)] });
    step(run);
    expect([run.mode, run.fixed, run.points]).toEqual(["lost", 0, 0]);
    const late = put(run, "bug", 300, 60);
    for (const { x, y } of [late, run.boss!]) run.shots.push({ kind: "stamp", x, y, vx: 1, vy: 0, age: 0, met: [] });
    play(run, 1);
    // The bug is seen to be put right, and that is all.
    expect([run.foes.includes(late), told(run, "fixed").map(({ count }) => count)]).toEqual([false, [0]]);
    expect([run.mode, run.fixed, run.points, run.boss!.hp]).toEqual(["lost", 0, 0, 1]);
  });
});

/** Looks at where everything will be in a moment, and goes where it is safest and somebody is in front of it. It decides every so many seconds, and its hand is so fast. */
function looksAhead(every: number, fast: number) {
  let wait = 0;
  let want: Spot = START;
  const soon = Array.from({ length: 10 }, (_, i) => i * 0.1);
  const bad = (run: Run, x: number, y: number) => {
    const { cat, boss } = run;
    const far = Math.hypot(x - cat.x, y - cat.y);
    let sum = 0;
    for (const t of soon) {
      const share = far ? Math.min(1, (t * fast) / far) : 1;
      const [atX, atY] = [cat.x + (x - cat.x) * share, cat.y + (y - cat.y) * share];
      const near = (gap: number) => (gap < BODY + 3 ? 60 : gap < BODY + 14 ? 12 : 0) * (1.4 - t);
      for (const foe of run.foes) {
        const { way, w, h } = FOES[foe.kind]!;
        const [foeX, foeY] = way(foe, foe.age + t);
        sum += near(Math.hypot(Math.max(0, Math.abs(atX - foeX) - w / 2), Math.max(0, Math.abs(atY - foeY) - h / 2)));
      }
      for (const { x: fromX, y: fromY, vx, vy, pull, r } of run.darts) sum += near(Math.hypot(atX - fromX - vx * t, atY - fromY - vy * t - (pull * t * t) / 2) - r);
      if (!boss) continue;
      if (boss.act === "lash" && boss.since + t > LASH.from - 0.1 && boss.since + t < LASH.to + 0.1 && boss.lanes.some((lane) => Math.abs(atY - lane) < LASH.wide + BODY + 5)) sum += 60;
      if (atX > boss.x - BOSS.w / 2 - 40) sum += 60;
    }
    const front = boss ?? run.foes.filter((foe) => foe.x < 620 && foe.x > x).sort((a, b) => a.x - b.x)[0];
    if (front) sum += Math.min(8, Math.abs(y - front.y) * 0.05);
    for (const crate of run.crates) if (crate.x < 600 && crate.x > 40) sum += Math.min(14, Math.hypot(x - crate.x, y - crate.y) * 0.05);
    return sum + Math.abs(x - 140) * 0.02 + far * 0.004;
  };
  return (run: Run) => {
    if ((wait -= STEP) <= 0) {
      wait = every;
      let least = Infinity;
      for (let across = -80; across <= 80; across += 40) {
        for (let along = -128; along <= 128; along += 32) {
          const [x, y] = [Math.max(BOUNDS.left, Math.min(BOUNDS.right - 90, run.cat.x + across)), Math.max(BOUNDS.top, Math.min(BOUNDS.bottom, run.cat.y + along))];
          const sum = bad(run, x, y);
          if (sum < least) [least, want] = [sum, { x, y }];
        }
      }
    }
    const far = Math.hypot(want.x - run.aim.x, want.y - run.aim.y);
    const go = Math.min(1, (fast * STEP) / (far || 1));
    aimAt(run, run.aim.x + (want.x - run.aim.x) * go, run.aim.y + (want.y - run.aim.y) * go);
  };
}
/** A run to its end. */
function flown(player: (run: Run) => void): Run {
  const run = newRun();
  run.mode = "flying";
  while (run.mode === "flying" && run.time < 240) {
    player(run);
    step(run);
    run.happened.length = 0;
  }
  return run;
}

describe("who gets how far", () => {
  test("one who holds still loses soon, and one who flies about and looks at nothing never gets to the mainframe", () => {
    const still = flown(() => {});
    expect([still.mode, still.time > 12, still.time < 45]).toEqual(["lost", true, true]);
    for (let how = 0; how < 1; how += 0.125) {
      const run = flown((now) => aimAt(now, 130 + 40 * Math.sin(now.time * 0.7 + how * 3), 200 + 130 * Math.sin(now.time * (0.9 + 0.3 * how) + how * 6)));
      expect([how, run.mode, run.time > 12, run.time < STORM]).toEqual([how, "lost", true, true]);
    }
  });

  test("one who looks a little ahead gets there and puts it right, in about two minutes, without a bomb", () => {
    for (const [every, fast] of [[0.25, 260], [0.17, 400]] as const) {
      const run = flown(looksAhead(every, fast));
      expect([every, run.mode, run.bombs >= rules.BOMBS.first]).toEqual([every, "won", true]);
      expect([every, run.time > 115, run.time < 150]).toEqual([every, true, true]);
      expect(run.points).toBeGreaterThan(3000);
    }
  });
});

describe("in the hand", () => {
  /** The game on a canvas so large, and where the cat is drawn on it. */
  async function onCanvas(width: number, height: number) {
    const at = { x: 0, y: 0, left: 0, top: 0 };
    const pictures = Object.fromEntries(["cat", "things", "mainframe"].map((name) => [name, { name }]));
    /** Where the pen's nought is, as it was moved there, and what it goes back to. */
    let to = { x: 0, y: 0 };
    /** And where the stage's corner is by then. */
    let corner = { left: 0, top: 0 };
    const kept: Spot[] = [];
    const knows: Record<string, unknown> = {
      createLinearGradient: () => ({ addColorStop() {} }),
      setTransform: (k: number, _across: number, _along: number, _k: number, x: number, y: number) => ([to, corner] = [{ x: 0, y: 0 }, { left: -x / k, top: -y / k }]),
      save: () => kept.push(to),
      restore: () => (to = kept.pop() ?? to),
      translate: (x: number, y: number) => (to = { x: to.x + x, y: to.y + y }),
      drawImage: (picture: unknown) => picture === pictures.cat && Object.assign(at, to, corner),
    };
    const pen: object = new Proxy(knows, { get: (own, key: string) => own[key] ?? (() => {}), set: () => true });
    const canvas = { clientWidth: width, clientHeight: height, getContext: () => pen };
    globals.borrow({ window: { devicePixelRatio: 1 }, document: { createElement: () => ({ getContext: () => pen }) } });
    const { createGame } = (await import(join(GAME, "game.mjs"))) as {
      createGame: (given: object) => { begin: (dark: boolean) => void; fit: () => void; step: () => void; draw: (now: number) => void; act: (name: string, on: boolean) => void; letGo: () => void; state: () => string; tally: () => Record<string, number>; point: (what: string, spot: object) => void };
    };
    const game = createGame({ canvas, pictures, calm: false, speaker: { play() {}, beats() {} } });
    game.begin(false);
    game.fit();
    const scale = Math.min(width / 600, height / 450);
    return {
      game,
      scale,
      /** Where the cat is by now, half a second later. */
      cat() {
        for (let t = 0; t < 0.5; t += STEP) game.step();
        game.draw(0);
        return { x: Math.round(at.x), y: Math.round(at.y) };
      },
      /** Where it is on the stage when all is over and nothing moves any more, in units from its corner. */
      ends() {
        while (game.state() !== "still") game.step();
        game.draw(0);
        return { x: at.x - at.left, y: at.y - at.top, wheels: at.y + rules.WHEELS };
      },
    };
  }
  const finger = (id: number, x: number, y: number) => ({ id, x, y, mouse: false });

  test("a finger pulls the cat along from wherever it is put down, by as much as it moves", async () => {
    const { game, scale, cat } = await onCanvas(390, 480);
    const from = cat();
    game.point("down", finger(1, 300, 420));
    expect(cat()).toEqual(from);
    game.point("move", finger(1, 365, 407));
    expect(cat()).toEqual({ x: Math.round(from.x + 65 / scale), y: Math.round(from.y - 13 / scale) });
    // Lifted and put down somewhere else, it goes on from where the cat is.
    game.point("up", finger(1, 365, 407));
    game.point("down", finger(2, 20, 20));
    expect(cat().x).toBe(Math.round(from.x + 65 / scale));
    game.point("move", finger(2, 20, 46));
    expect(cat().y).toBe(Math.round(from.y + 13 / scale));
  });

  test("the cat stays where it is when the finger is lifted, and when the browser takes it away with no place", async () => {
    const { game, scale, cat } = await onCanvas(390, 480);
    const from = cat();
    for (const [id, up] of [[1, finger(1, 260, 300)], [2, finger(2, 0, -170)]] as const) {
      game.point("down", finger(id, 200, 300));
      game.point("move", finger(id, 260, 300));
      const there = cat();
      expect(there.x).toBeGreaterThan(from.x);
      game.point("up", up);
      expect([id, cat()]).toEqual([id, there]);
      // It is gone: what comes of it later pulls nothing.
      game.point("move", finger(id, 100, 100));
      expect([id, cat()]).toEqual([id, there]);
    }
    expect(cat().x).toBe(Math.round(from.x + 120 / scale));
  });

  test("the other thumb drops a bomb meanwhile, and a second finger steers nothing while the first is there", async () => {
    const { game, cat } = await onCanvas(390, 480);
    game.point("down", finger(1, 200, 200));
    game.point("move", finger(1, 240, 200));
    const there = cat();
    game.point("down", finger(2, 40, 440));
    game.act("bomb", true);
    game.point("move", finger(2, 90, 400));
    game.act("bomb", false);
    game.point("up", finger(2, 90, 400));
    expect([cat(), game.tally().bombs]).toEqual([there, rules.BOMBS.first - 1]);
    game.point("move", finger(1, 200, 200));
    expect(cat().x).toBeLessThan(there.x);
    // Let go by the game, as in a pause, it holds nothing any more.
    game.letGo();
    const rests = cat();
    for (const at of [300, 340]) game.point("move", finger(1, at, at));
    expect(cat()).toEqual(rests);
  });

  test("a second finger takes over when the first is lifted, from where it is by then", async () => {
    const { game, scale, cat } = await onCanvas(390, 480);
    const from = cat();
    game.point("down", finger(1, 200, 200));
    game.point("down", finger(2, 100, 300));
    game.point("move", finger(2, 160, 380));
    game.point("up", finger(1, 200, 200));
    expect(cat()).toEqual(from);
    game.point("move", finger(2, 186, 354));
    expect(cat()).toEqual({ x: Math.round(from.x + 26 / scale), y: Math.round(from.y - 26 / scale) });
    // The first one back is the second now.
    game.point("down", finger(1, 10, 10));
    game.point("move", finger(1, 90, 90));
    expect(cat().x).toBe(Math.round(from.x + 26 / scale));
  });

  test("nobody looks for a key that throws: wherever it is said how to fly, the cat throws by itself", async () => {
    const words = (await import(join(GAME, "words.mjs"))) as Record<"en" | "id", { how: { mouse: string; finger: string }; stage: string }>;
    for (const [{ how, stage }, itself] of [[words.en, "the cat throws by itself"], [words.id, "lemparnya otomatis"]] as const) {
      for (const said of [how.mouse, how.finger, stage]) expect(said.toLowerCase()).toContain(itself);
      // The mouse is held during a run: how to have it back is said before.
      expect(how.mouse).toContain("Esc");
    }
  });

  test("whoever is out of it comes down to the ground whole and in sight, on a stage of any shape", async () => {
    /** As far as it is drawn, about its middle, with its parachute. */
    const drawn = { side: 52, up: 95, down: 36 };
    for (const [width, height] of [[1240, 512], [994, 379], [671, 256], [732, 576], [390, 480], [280, 320]] as const) {
      for (const [across, along] of [[0.5, 0.16], [0.5, 0.86], [0.1, 0.5]] as const) {
        const { game, scale, ends } = await onCanvas(width, height);
        game.point("move", { id: 1, x: width * across, y: height * along, mouse: true });
        const { x, y, wheels } = ends();
        // With a little of the street under its wheels.
        expect([width, along, Math.abs(wheels - GROUND) < 1, x >= drawn.side, x + drawn.side <= width / scale, y >= drawn.up, y + drawn.down + 12 <= height / scale]).toEqual([width, along, true, true, true, true, true]);
      }
    }
  });

  test("on a wide stage it can be led all the way back, and its bomb's button is in the other corner", async () => {
    for (const [width, height] of [[1240, 512], [671, 256], [600, 450]] as const) {
      const { game, cat, ends } = await onCanvas(width, height);
      game.point("move", { id: 1, x: 1, y: height / 2, mouse: true });
      const { x } = cat();
      expect([width, Math.abs(x - (300 - width / Math.min(width / 600, height / 450) / 2) - BOUNDS.left) <= 1]).toEqual([width, true]);
      expect([width, ends().x >= 52]).toEqual([width, true]);
    }
    expect(read("src/components/games/Acts.astro")).toMatch(/@container \(min-aspect-ratio: 4\/3\) \{\s*\.deeds \{\s*inset: auto 0\.75rem 0\.75rem auto;/);
  });

  test("a mouse is where the cat goes, on a stage of any shape, and only while it is over it", async () => {
    for (const [width, height] of [[1240, 512], [390, 480], [844, 242], [600, 450]] as const) {
      const { game, scale, cat } = await onCanvas(width, height);
      const spots = [[0.4, 0.5], [0.35, 0.65]].map(([across, along]) => {
        const at = { id: 1, x: width * across!, y: height * along!, mouse: true };
        game.point("move", at);
        return { cat: cat(), at };
      });
      const [a, b] = spots;
      expect([width, Math.abs((b!.cat.x - a!.cat.x) * scale - (b!.at.x - a!.at.x)) < 2, Math.abs((b!.cat.y - a!.cat.y) * scale - (b!.at.y - a!.at.y)) < 2]).toEqual([width, true, true]);
      game.point("move", { id: 1, x: -40, y: height / 2, mouse: true });
      expect([width, cat()]).toEqual([width, b!.cat]);
    }
  });
});

describe("the game's pictures", () => {
  /** What is drawn in each cell of a sheet, by its own size, asked of the site's sharp. */
  function drawnIn(file: string, w: number, h: number) {
    const asked = `
      const sharp = (await import("sharp")).default;
      const { data, info } = await sharp(${JSON.stringify(join(ROOT, "packages/shared/assets/mascot/air-cat", file))}).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const [w, h, cells] = [${w}, ${h}, []];
      for (let row = 0; row * h < info.height; row++) for (let col = 0; col * w < info.width; col++) {
        let [left, right, top, bottom] = [1e9, -1, 1e9, -1];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (data[((row * h + y) * info.width + col * w + x) * 4 + 3] < 60) continue;
          left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
        cells.push({ left, right, top, bottom });
      }
      console.log(JSON.stringify({ size: [info.width, info.height], cells }));`;
    const run = spawnSync(process.execPath, ["-e", asked], { cwd: SITE, encoding: "utf8" });
    expect(run.stderr).toBe("");
    return JSON.parse(run.stdout) as { size: number[]; cells: Array<Record<"left" | "right" | "top" | "bottom", number>> };
  }
  const scene = read("src/games/air-cat/scene.mjs");
  /** A table of the scene's, as it says it. */
  const saidIn = <T>(name: string): T => new Function(`return ${new RegExp(`const ${name} = (\\{[\\s\\S]*?\\});`).exec(scene)![1]!}`)() as T;

  test("the sheet holds every piece in its own cell, and what can hit is smaller than it is drawn", () => {
    expect(scene).toContain("const ACROSS = 5;\nconst CELL = 200;");
    const pieces = saidIn<Record<string, { at: number; wide: number }>>("PIECES");
    const { size, cells } = drawnIn("things.webp", 200, 200);
    expect(size).toEqual([5 * 200, 3 * 200]);
    expect(Object.values(pieces).map(({ at }) => at).sort((a, b) => a - b)).toEqual(cells.map((_, i) => i));
    for (const [name, { at, wide }] of Object.entries(pieces)) {
      const { left, right, top, bottom } = cells[at]!;
      expect([name, left > 0, top > 0, right < 199, bottom < 199]).toEqual([name, true, true, true, true]);
      const drawn = { w: ((right - left) * wide) / 200, h: ((bottom - top) * wide) / 200 };
      const nature = FOES[name];
      if (nature) expect([name, nature.w < drawn.w - 4, nature.h < drawn.h - 4]).toEqual([name, true, true]);
      if (name === "spark" || name === "plug") expect([name, dart(name, 0, 0, 0, 0).r * 2 < Math.max(drawn.w, drawn.h) - 6]).toEqual([name, true]);
    }
  });

  test("the cat's poses and the mainframe's are as large as the scene takes them, and the cat is drawn whole on the smallest stage", () => {
    const pose = saidIn<{ w: number; h: number; units: number; wheels: Spot }>("POSE");
    const poses = saidIn<Record<string, { at: number }>>("POSES");
    const cat = drawnIn("cat.webp", pose.w, pose.h);
    expect(cat.size).toEqual([Object.keys(poses).length * pose.w, pose.h]);
    expect(Object.values(poses).map(({ at }) => at)).toEqual(cat.cells.map((_, i) => i));
    const down = rules.WHEELS;
    for (const [name, { at }] of Object.entries(poses)) {
      const { left, right, top, bottom } = cat.cells[at]!;
      const [up, under, back, front] = [(pose.wheels.y - top) * pose.units - down, down + (bottom - pose.wheels.y) * pose.units, (pose.wheels.x - left) * pose.units, (right - pose.wheels.x) * pose.units];
      // What counts of it is well inside.
      for (const side of [up, under, back, front]) expect([name, side > BODY + 4]).toEqual([name, true]);
      // Where it can go, all of it is on the field.
      expect([name, BOUNDS.left - back > -8, BOUNDS.top - up > -8, BOUNDS.bottom + under < FIELD.h + 8]).toEqual([name, true, true, true]);
    }
    const frame = saidIn<{ w: number; h: number; units: number }>("FRAME");
    const { size, cells } = drawnIn("mainframe.webp", frame.w, frame.h);
    expect(size).toEqual([2 * frame.w, frame.h]);
    for (const { left, right, top, bottom } of cells) expect([(right - left) * frame.units > BOSS.w + 10, (bottom - top) * frame.units > BOSS.h + 10]).toEqual([true, true]);
  });

  test("the cat waits where the game will draw it, and what is said before a run is over its ears", async () => {
    const { waits } = (await import(join(GAME, "poster.mjs"))) as { waits: { at: string; over: string; under: boolean } };
    const sky = (await import(join(GAME, "sky.mjs"))) as { WIDE: number; TOP: string };
    const { cells } = drawnIn("waiting.webp", 219, 238);
    const [across, down, wide] = [/left: calc\(50cqw \+ (-?[\d.]+) \* var\(--u\)\)/, /top: calc\((?:.+?) \+ ([\d.]+) \* var\(--u\)\)/, /width: calc\(([\d.]+) \* var\(--u\)\)/].map((part) => Number(part.exec(waits.at)?.[1]));
    const pose = saidIn<{ w: number; units: number; wheels: Spot }>("POSE");
    // Its picture is the level pose without the room around it, and as large.
    expect(Math.abs(wide! - 219 * pose.units)).toBeLessThan(0.2);
    const level = drawnIn("cat.webp", pose.w, 277).cells[0]!;
    const waiting = cells[0]!;
    const left = START.x - sky.WIDE / 2 - (pose.wheels.x - level.left) * pose.units;
    const top = START.y + 36 - (pose.wheels.y - level.top) * pose.units;
    expect(Math.abs(across! + waiting.left * pose.units - left)).toBeLessThan(0.8);
    expect(Math.abs(down! + waiting.top * pose.units - top)).toBeLessThan(0.8);
    expect(waits.at).toContain(sky.TOP);
    const ears = Number(/ - (\d+) \* var\(--u\)\)$/.exec(waits.over)![1]);
    expect([waits.under, ears <= top, ears > top - 16]).toEqual([true, true, true]);
  });

  test("the field lies on the stage where the page says it does, on a stage of any shape", async () => {
    const { TOP, WIDE, TALL, placeField } = (await import(join(GAME, "sky.mjs"))) as { TOP: string; WIDE: number; TALL: number; placeField: (view: object) => void };
    for (const [w, h] of [[1240, 512], [1280, 600], [390, 480], [360, 331], [844, 242], [320, 700]] as const) {
      const scale = Math.min(w / WIDE, h / TALL);
      const view = { left: 0, top: 0, w: w / scale, h: h / scale, k: scale, scale };
      placeField(view);
      expect([w, Math.abs(view.left + view.w / 2 - FIELD.w / 2) < 0.01]).toEqual([w, true]);
      // All of the field is on it, under what is said in the corners where there is room.
      expect([w, h, view.top <= 0, view.top + view.h >= FIELD.h - 0.01]).toEqual([w, h, true, true]);
      const px = new Function("max", "min", `return ${TOP.replaceAll("100cqh", String(h)).replaceAll("var(--u)", String(scale)).replaceAll("px", "")}`)(Math.max, Math.min) as number;
      expect([w, h, Math.abs(px + view.top * scale) < 0.01]).toEqual([w, h, true]);
    }
  });

  test("its first picture has a value for every colour it names, by day and by night, and is small", async () => {
    const town = (await import(join(SITE, "src/games/shared/town.mjs"))) as { DAY: object };
    const { poster } = (await import(join(GAME, "poster.mjs"))) as { poster: string };
    const named = [...new Set([...poster.matchAll(/var\(--play-(\w+)\)/g)].map((name) => name[1]!))];
    expect(named.length).toBeGreaterThan(12);
    expect(named.filter((name) => !(name in town.DAY))).toEqual([]);
    expect(poster).not.toMatch(/NaN|undefined|Infinity/);
    // It is part of the page.
    expect(gzipSync(poster).length).toBeLessThan(3000);
  });
});

describe("the words of the game", () => {
  test("there is a line for everything that can hit the cat and one for a run that was won, in both languages", async () => {
    const words = (await import(join(GAME, "words.mjs"))) as Record<"en" | "id", { why: Record<string, string>; lines: Record<string, string> }>;
    const hits = [...Object.keys(FOES), "spark", "plug", "lash", "boss", "won"].sort();
    for (const locale of ["en", "id"] as const) {
      expect([locale, Object.keys(words[locale].why).sort()]).toEqual([locale, hits]);
      expect([locale, Object.keys(words[locale].lines).sort()]).toEqual([locale, ["just", "there", "way", "won"]]);
    }
  });
});
