/**
 * Special Delivery: the cat brings messages home (`games/special-delivery`), on the landing page, on a page of its own
 * and on the page of an address that leads nowhere (`site-lost.test.ts`).
 *
 * Its rules are plain modules that know no screen, so they are played here without one:
 *
 * - a run is the same on every device: steps of one size, and a road laid from a number;
 * - whatever the road brings can be got through, at any speed it can come at;
 * - a tap clears what is low, a held press goes higher, and nobody jumps off the air.
 *
 * What holds a game to its page is the stage's, the same for every one (`site-games-stage.test.ts`).
 */

import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { MAY_TAKE, ROOT, SITE, read } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);
const GAME = join(SITE, "src/games/special-delivery");

type Box = { x: number; y: number; w: number; h: number };
type Thing = { kind: string; x: number; y: number; gone?: boolean };
type Kind = { w: number; h: number; does: "stops" | "gives" | "takes"; hit?: Box; walks?: number };
interface Run {
  mode: "ready" | "riding" | "tumbled";
  time: number;
  distance: number;
  speed: number;
  cat: { y: number; vy: number };
  down: boolean;
  things: Thing[];
  course: { next: number; box: number; laid: number; last: string };
  carried: number;
  delivered: number;
  points: number;
  hit: string | null;
  happened: Array<{ what: string; x: number; y: number; count: number }>;
}
interface Rules {
  STEP: number;
  JUMP: number;
  GRAVITY: number;
  AIR: number;
  SLOWEST: number;
  FASTEST: number;
  EACH: number;
  BODY: Box;
  speedAt: (time: number) => number;
  paceOf: (speed: number) => { jump: number; pace: number };
  newRun: (seed: number) => Run;
  metres: (run: Run) => number;
  scoreOf: (run: Run) => number;
  press: (run: Run) => void;
  release: (run: Run) => void;
  step: (run: Run) => void;
  darkness: (distance: number) => number;
}
interface Course {
  KINDS: Record<string, Kind>;
  PIECES: ReadonlyArray<{ name: string; from: number; lay: (jump: number) => Thing[] }>;
}

const rules = (await import(join(GAME, "rules.mjs"))) as Rules;
const { KINDS, PIECES } = (await import(join(GAME, "level.mjs"))) as Course;
type Brush = Record<"dip" | "box" | "dot" | "shape" | "wire", (...args: never[]) => void>;
type Strip = { length: number; paint: (brush: Brush, paint: Record<string, string>, night: boolean) => void };
const road = (await import(join(GAME, "road.mjs"))) as { CAT: number; DEEP: number; LONGEST: number; FRAME: { w: number; h: number; foot: number }; POLES: Strip };
/** What stands on the page before anybody rides. */
const first = (await import(join(GAME, "poster.mjs"))) as { poster: string; waits: { at: string; over: string } };
const { newRun, press, release, step, STEP } = rules;

/** A run that is under way on an empty road, at a speed: the road is laid by the test. */
function onOpenRoad(speed = rules.SLOWEST, things: Thing[] = []): Run {
  const run = newRun(1);
  run.mode = "riding";
  run.distance = 1000;
  // Far enough into the ride for that speed: a step works it out anew.
  run.time = -60 * Math.log(1 - (speed - rules.SLOWEST) / (rules.FASTEST - rules.SLOWEST));
  run.speed = speed;
  run.things = things.map((thing) => ({ ...thing, x: thing.x + run.distance }));
  run.course.next = Number.POSITIVE_INFINITY;
  return run;
}
/** Plays on for a while. */
function play(run: Run, seconds: number, each?: (run: Run) => void): Run {
  for (let t = 0; t < seconds; t += STEP) {
    step(run);
    each?.(run);
  }
  return run;
}
/** One jump off an empty road, held for some seconds: how high it goes and how long it lasts. */
function jumped(held: number): { high: number; long: number } {
  const run = onOpenRoad();
  press(run);
  let [high, long] = [0, 0];
  for (let t = 0; t < 2; t += STEP) {
    if (t >= held) release(run);
    step(run);
    high = Math.max(high, run.cat.y);
    if (run.cat.y > 0) long = t;
  }
  return { high, long };
}

const copyOf = (run: Run): Run => ({
  ...run,
  cat: { ...run.cat },
  things: run.things.filter((thing) => thing.x < run.distance + 1100).map((thing) => ({ ...thing })),
  course: { ...run.course, next: Number.POSITIVE_INFINITY },
  happened: [],
});
/** How long a run lives if nothing is pressed, up to a limit. */
function livesIdle(run: Run, limit: number): number {
  const ahead = copyOf(run);
  for (let t = 0; t < limit; t += STEP) {
    step(ahead);
    if (ahead.mode === "tumbled") return t;
  }
  return limit;
}
/** And if it jumps now, holding for so long, and then rides on. */
function livesJumping(run: Run, hold: number, limit: number): number {
  const ahead = copyOf(run);
  press(ahead);
  for (let t = 0; t < limit; t += STEP) {
    if (t >= hold) release(ahead);
    step(ahead);
    if (ahead.mode === "tumbled") return t;
    if (t > 0.1 && ahead.cat.y === 0) return t + livesIdle(ahead, limit - t);
  }
  return limit;
}
const [HELD, TAPPED] = [0.4, 0.05];
/**
 * A player who sees a second ahead, and has nothing but the one button. `plain`: one who only ever holds it, and needs a
 * moment on the road between a landing and the next press.
 */
function ride(run: Run, seconds: number, plain = false): Run {
  let hold = 0;
  let landed = 0;
  for (let n = 0; n * STEP < seconds && run.mode === "riding"; n++) {
    step(run);
    run.happened.length = 0;
    landed = run.cat.y > 0 ? 0 : landed + STEP;
    if (hold > 0 && (hold -= STEP) <= 0) release(run);
    if (run.cat.y > 0 || n % 4 || (plain && landed < 0.15)) continue;
    const idle = livesIdle(run, 0.45);
    if (idle >= 0.45) continue;
    const [held, tapped] = [livesJumping(run, HELD, 1), plain ? 0 : livesJumping(run, TAPPED, 1)];
    const best = Math.max(held, tapped);
    if (best <= idle || (best < 0.99 && idle > 0.12)) continue;
    press(run);
    hold = held >= tapped ? HELD : TAPPED;
  }
  return run;
}

describe("a jump", () => {
  test("held, it goes as high and lasts as long as the road is measured by", () => {
    const { high, long } = jumped(1);
    expect(high).toBeCloseTo(rules.JUMP ** 2 / (2 * rules.GRAVITY), -1);
    expect(long).toBeCloseTo(rules.AIR, 1);
  });

  test("the shortest tap clears a cable, and holding goes higher", () => {
    const tapped = jumped(0.03);
    expect(tapped.high + rules.BODY.y).toBeGreaterThan(KINDS.cable!.hit!.h + 5);
    expect(jumped(1).high).toBeGreaterThan(tapped.high + 30);
  });

  test("nobody jumps off the air: a second press high up does nothing, one just before landing counts", () => {
    const run = onOpenRoad();
    const jumps = () => run.happened.filter(({ what }) => what === "jump").length;
    press(run);
    play(run, 0.2);
    press(run);
    release(run);
    play(run, 1);
    expect(jumps()).toBe(1);
    press(run);
    // Down again but for the last few units.
    play(run, 1, () => {
      if (run.cat.vy < 0 && run.cat.y < 30 && run.cat.y > 0 && jumps() === 2) press(run);
    });
    expect(jumps()).toBe(3);
  });

  test("down brings it to the road sooner", () => {
    const landing = (down: boolean) => {
      const run = onOpenRoad();
      press(run);
      play(run, 0.3);
      run.down = down;
      let t = 0;
      while (run.cat.y > 0) {
        step(run);
        t += STEP;
      }
      return t;
    };
    expect(landing(true)).toBeLessThan(landing(false) * 0.75);
  });
});

describe("a run", () => {
  test("nothing moves before the first press", () => {
    const run = play(newRun(4), 1);
    expect([run.mode, run.distance, run.time, rules.scoreOf(run)]).toEqual(["ready", 0, 0, 0]);
    press(run);
    expect(play(run, 0.5).distance).toBeGreaterThan(150);
  });

  test("it gets faster, most of it early, and never faster than its limit", () => {
    const speeds = [0, 20, 60, 120, 600].map(rules.speedAt);
    expect(speeds).toEqual([...speeds].sort((a, b) => a - b));
    expect(speeds[0]).toBe(rules.SLOWEST);
    expect(speeds[2]! - speeds[0]!).toBeGreaterThan(speeds[3]! - speeds[2]!);
    expect(rules.speedAt(1e6)).toBeLessThanOrEqual(rules.FASTEST);
  });

  test("the same number is the same road and the same score, another number another", () => {
    const told = (seed: number) => {
      const run = newRun(seed);
      press(run);
      ride(run, 25);
      return [rules.scoreOf(run), run.things.map(({ kind, x }) => `${kind}@${Math.round(x)}`).join(" ")];
    };
    expect(told(42)).toEqual(told(42));
    expect(told(42)).not.toEqual(told(43));
  });

  test("a message is worth ten in the air and ten more in the mailbox, once each", () => {
    const run = onOpenRoad(rules.SLOWEST, [{ kind: "envelope", x: 60, y: 24 }, { kind: "bubble", x: 140, y: 24 }, { kind: "mailbox", x: 300, y: 0 }]);
    play(run, 0.6);
    expect([run.carried, run.points]).toEqual([2, 2 * rules.EACH]);
    play(run, 1);
    expect([run.carried, run.delivered, run.points]).toEqual([0, 2, 4 * rules.EACH]);
    expect(run.happened.map(({ what, count }) => `${what} ${count}`)).toEqual(["message 1", "message 2", "delivery 2"]);
    // An empty bag pays nothing.
    const empty = play(onOpenRoad(rules.SLOWEST, [{ kind: "mailbox", x: 100, y: 0 }]), 1);
    expect([empty.points, empty.happened]).toEqual([0, []]);
  });

  test("what stands in the way ends it, says what it was, and the cat rolls to a stop", () => {
    for (const [name, kind] of Object.entries(KINDS)) {
      if (kind.does !== "stops") continue;
      const run = onOpenRoad(rules.SLOWEST, [{ kind: name, x: 120, y: 0 }]);
      while (run.mode === "riding" && run.time < 9) step(run);
      expect([name, run.mode, run.hit]).toEqual([name, "tumbled", name]);
      const [at, time, score] = [run.distance, run.time, rules.scoreOf(run)];
      press(run);
      play(run, 3);
      // Rolling on is not riding: the score is the one it fell with.
      expect([run.mode, run.time, rules.scoreOf(run)]).toEqual(["tumbled", time, score]);
      const rolled = run.distance;
      play(run, 1);
      expect([rolled - at > 20, run.distance - rolled < 1, run.cat.y]).toEqual([true, true, 0]);
    }
  });

  test("a near miss is a miss: what can hit is inside what is drawn", () => {
    for (const [name, { w, h, hit }] of Object.entries(KINDS)) {
      if (!hit) continue;
      const inside = hit.x >= 5 && hit.x + hit.w <= w - 5 && hit.y + hit.h <= h - 8;
      expect([name, inside]).toEqual([name, true]);
    }
    // The cat's picture is 100 tall and its scooter about 95 long.
    expect(rules.BODY.w).toBeLessThan(65);
    expect(rules.BODY.y + rules.BODY.h).toBeLessThan(85);
  });

  test("it is day when it starts, night after a while, and day again", () => {
    const seen = Array.from({ length: 200 }, (_, i) => rules.darkness(i * 140));
    expect(seen[0]).toBe(0);
    expect(Math.max(...seen)).toBe(1);
    expect(seen[100]).toBe(0);
    expect(seen.filter((dark) => dark === 0).length).toBeGreaterThan(60);
    expect(seen.every((dark, i) => i === 0 || Math.abs(dark - seen[i - 1]!) < 0.25)).toBe(true);
  });
});

describe("the road", () => {
  test("every piece can be got through with the one button, at every speed it can come at, and with no more than ordinary thumbs", () => {
    const paces = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
    for (const { name, from, lay } of PIECES) {
      for (const pace of paces.filter((at) => at >= from)) {
        const speed = Math.min(rules.FASTEST - 0.5, rules.SLOWEST + pace * (rules.FASTEST - rules.SLOWEST));
        for (const plain of [false, true]) {
          const run = onOpenRoad(speed, lay(rules.paceOf(speed).jump).map((thing) => ({ ...thing, x: thing.x + 700 })));
          ride(run, 5.5, plain);
          expect([name, pace, plain, run.hit]).toEqual([name, pace, plain, null]);
        }
      }
    }
  });

  test("whole roads can be ridden for a minute and a half", () => {
    for (const seed of [3, 1977, 90210, 4242424242]) {
      const run = newRun(seed);
      press(run);
      release(run);
      ride(run, 90);
      expect([seed, run.hit]).toEqual([seed, null]);
      expect(run.delivered).toBeGreaterThan(10);
      expect(run.course.laid).toBeGreaterThan(40);
    }
  });

  test("it is laid beyond the widest stage, and cleared behind the cat", () => {
    const run = newRun(9);
    press(run);
    ride(run, 40);
    const right = Math.max(...run.things.map((thing) => thing.x));
    expect(right).toBeGreaterThan(run.distance + road.LONGEST);
    expect(run.things[0]!.x).toBeGreaterThan(run.distance - 600);
    expect(run.things.length).toBeLessThan(40);
  });
});

describe("the game's pictures", () => {
  test("the sheet holds every kind in its cell, at twice the size the rules know it by", () => {
    // sharp is the site's own dependency, so it is asked from there.
    const asked = `
      const sharp = (await import("sharp")).default;
      const { data, info } = await sharp(${JSON.stringify(join(ROOT, "packages/shared/assets/mascot/special-delivery/things.webp"))}).raw().toBuffer({ resolveWithObject: true });
      const cells = [];
      for (let cell = 0; cell < 9; cell++) {
        let [left, right, top, bottom] = [1e9, -1, 1e9, -1];
        for (let y = 0; y < 216; y++) for (let x = 0; x < 248; x++) {
          if (data[((Math.floor(cell / 3) * 216 + y) * info.width + (cell % 3) * 248 + x) * 4 + 3] < 40) continue;
          left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
        cells.push({ w: right - left + 1, h: bottom - top + 1, foot: 216 - 1 - bottom, middle: (left + right + 1) / 2 });
      }
      console.log(JSON.stringify({ size: [info.width, info.height], cells }));`;
    const run = spawnSync(process.execPath, ["-e", asked], { cwd: SITE, encoding: "utf8" });
    expect(run.stderr).toBe("");
    const { size, cells } = JSON.parse(run.stdout) as { size: number[]; cells: Array<{ w: number; h: number; foot: number; middle: number }> };
    expect(size).toEqual([3 * 248, 3 * 216]);
    expect(Object.keys(KINDS)).toHaveLength(9);
    for (const [i, [name, kind]] of Object.entries(KINDS).entries()) {
      const cell = cells[i]!;
      const near = Math.abs(cell.w - kind.w * 2) <= 4 && Math.abs(cell.h - kind.h * 2) <= 4 && cell.foot <= 2 && Math.abs(cell.middle - 124) <= 2;
      expect([name, near, near ? null : cell]).toEqual([name, true, null]);
    }
    expect(read("src/games/special-delivery/scene.mjs")).toContain("const ACROSS = 3;\nconst CELL = { w: 248, h: 216 };");
  });

  test("the cat waits where the game will draw it, on the wheels it will ride on", () => {
    const { CAT, DEEP, FRAME } = road;
    const at = (name: string) => Number(new RegExp(`${name}: calc\\(([\\d.]+) \\* var\\(--u\\)\\)`).exec(first.waits.at)![1]);
    expect([at("left"), at("bottom"), at("width")]).toEqual([CAT - FRAME.w / 2, Math.round(DEEP - (FRAME.h - FRAME.foot)), FRAME.w]);
    // The scene draws its frame there.
    expect(read("src/games/special-delivery/scene.mjs")).toContain("-FRAME.w / 2, -FRAME.foot + Math.sin(now * 21) * 0.7, FRAME.w, FRAME.h);");
  });

  test("its first picture has a value for every colour it names, by day and by night, and is small", async () => {
    const town = (await import(join(SITE, "src/games/shared/town.mjs"))) as { DAY: object; NIGHT: object };
    const { posterStyle } = (await import(join(SITE, "src/games/shared/poster.mjs"))) as { posterStyle: string };
    const named = [...new Set([...first.poster.matchAll(/var\(--play-(\w+)\)/g)].map((name) => name[1]!))].sort();
    // All of them but those of a room: this game is played outdoors.
    const indoors = ["floor", "grain", "room", "trim", "wood"];
    expect([...named, ...indoors].sort()).toEqual(Object.keys(town.DAY).sort());
    expect(Object.keys(town.NIGHT)).toEqual(Object.keys(town.DAY));
    for (const name of named) expect(posterStyle.split(`--play-${name}:#`)).toHaveLength(3);
    expect(first.poster).not.toMatch(/NaN|undefined|Infinity/);
    // It is part of the page.
    expect(gzipSync(first.poster).length).toBeLessThan(3000);
  });

  test("its road and town are drawn as far as the widest stage shows", async () => {
    const { DAY, HILLS, TOWN, svgBrush } = (await import(join(SITE, "src/games/shared/town.mjs"))) as { DAY: Record<string, string>; svgBrush: (end: number) => { brush: Brush; lines: string[] } } & Record<"HILLS" | "TOWN", Strip>;
    const { LONGEST: longest, POLES } = road;
    // All that reaches into view is drawn, a hill whose middle is past the end too, and nothing that does not.
    const named = Object.fromEntries(Object.keys(DAY).map((name) => [name, `var(--play-${name})`]));
    let beyond = 0;
    for (const strip of [HILLS, TOWN, POLES]) {
      const { brush, lines } = svgBrush(Infinity);
      strip.paint(brush, named, false);
      const from = (line: string) => {
        const [middle, radius, left, ...corners] = [/ cx="(-?[\d.]+)"/, / rx="([\d.]+)" ry/, / x="(-?[\d.]+)"/, /d="M(-?[\d.]+)/, /L(-?[\d.]+) \S+?z/].map((part) => Number(part.exec(line)?.[1] ?? NaN));
        return Number.isNaN(middle!) ? Math.min(...[left!, ...corners].filter((x) => !Number.isNaN(x))) : middle! - radius!;
      };
      for (const line of lines) expect([line, first.poster.includes(line)]).toEqual([line, from(line) < longest]);
      beyond += lines.filter((line) => from(line) >= longest).length;
      // A strip that ends before that comes again, as often as it takes.
      const again = [...first.poster.matchAll(/<g transform="translate\((\d+)\)">/g)].map((shift) => Number(shift[1]));
      if (strip.length < longest) expect(again).toContain(strip.length);
      if (strip.length < longest) expect(strip.length * 2).toBeGreaterThanOrEqual(longest);
    }
    expect(beyond).toBeGreaterThan(20);
  });

  test("on a narrow stage the start keeps over the ears of the cat that waits there", () => {
    // How high it stands on the stage, and where its ears are in its picture: the cat is the largest thing drawn there.
    const stands = Number(/bottom: calc\((\d+) \* var\(--u\)\)/.exec(first.waits.at)![1]);
    const picture = join(ROOT, "packages/shared/assets", /import hello from '@brand\/([^']+)';/.exec(read("src/games/special-delivery/front.mjs"))![1]!);
    const asked = `
      const sharp = (await import("sharp")).default;
      const { drawnParts } = await import("./scripts/cut-out.ts");
      const { data, info: { width, height } } = await sharp(${JSON.stringify(picture)}).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      console.log(drawnParts({ rgba: data, width, height }).sort((a, b) => b.area - a.area)[0].y0 / height);`;
    const above = Number(spawnSync(process.execPath, ["-e", asked], { cwd: SITE, encoding: "utf8" }).stdout);
    expect(above).toBeGreaterThan(0.02);
    const ears = stands + road.FRAME.h * (1 - above);
    const over = Number(/^calc\((\d+) \* var\(--u\)\)$/.exec(first.waits.over)![1]);
    expect(over).toBeGreaterThanOrEqual(ears);
    expect(over).toBeLessThan(ears + 12);
  });
});

describe("the words of the game", () => {
  test("there is a line for everything that can stop the cat, in both languages", async () => {
    const words = (await import(join(GAME, "words.mjs"))) as Record<"en" | "id", { why: Record<string, string> }>;
    const stops = Object.entries(KINDS).filter(([, kind]) => kind.does === "stops").map(([name]) => name).sort();
    for (const locale of ["en", "id"] as const) expect([locale, Object.keys(words[locale].why).sort()]).toEqual([locale, stops]);
  });
});
