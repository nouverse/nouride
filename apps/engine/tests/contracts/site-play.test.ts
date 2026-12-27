/**
 * The site's game: the cat brings messages home, on the landing page, on a page of its own and on the page of an
 * address that leads nowhere (`site-lost.test.ts`).
 *
 * Its rules are plain modules that know no screen, so they are played here without one:
 *
 * - a run is the same on every device: steps of one size, and a road laid from a number;
 * - whatever the road brings can be got through, at any speed it can come at;
 * - a tap clears what is low, a held press goes higher, and nobody jumps off the air.
 *
 * And what holds it to its page: the keys are its own only while it is ridden, it stops when nobody looks, it is fetched
 * when somebody plays and not before, and what stands there until then is its own first picture.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import ts from "typescript";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";

const ROOT = join(import.meta.dir, "../../../..");
const SITE = join(ROOT, "apps/site");
const read = (file: string) => readFileSync(join(SITE, file), "utf8");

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

const rules = (await import(join(SITE, "src/play/rules.mjs"))) as Rules;
const { KINDS, PIECES } = (await import(join(SITE, "src/play/course.mjs"))) as Course;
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
    const widest = Number(/const LONGEST = (\d+);/.exec(read("src/play/poster.mjs"))![1]);
    expect(right).toBeGreaterThan(run.distance + widest);
    expect(run.things[0]!.x).toBeGreaterThan(run.distance - 600);
    expect(run.things.length).toBeLessThan(40);
  });
});

describe("the game's pictures", () => {
  test("the sheet holds every kind in its cell, at twice the size the rules know it by", () => {
    // sharp is the site's own dependency, so it is asked from there.
    const asked = `
      const sharp = (await import("sharp")).default;
      const { data, info } = await sharp(${JSON.stringify(join(ROOT, "packages/shared/assets/mascot/play/things.webp"))}).raw().toBuffer({ resolveWithObject: true });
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
    expect(read("src/play/scene.mjs")).toContain("const ACROSS = 3;\nconst CELL = { w: 248, h: 216 };");
  });

  test("what stands there before anybody plays is the game's own first picture, in its place", async () => {
    const game = read("src/components/play/Game.astro");
    const town = (await import(join(SITE, "src/play/town.mjs"))) as { WIDE: number; TALL: number; DEEP: number; DAY: object; NIGHT: object };
    const { poster, posterStyle } = (await import(join(SITE, "src/play/poster.mjs"))) as { poster: string; posterStyle: string };
    const scene = read("src/play/scene.mjs");
    const [cat, frame] = [Number(/const CAT = (\d+);/.exec(scene)![1]), /const FRAME = \{ w: ([\d.]+), h: ([\d.]+), foot: ([\d.]+) \};/.exec(scene)!.slice(1).map(Number)];
    // One unit is as large in the stylesheet as on the canvas, and the cat waits where the canvas will draw it.
    expect(game).toContain(`--u: min(100cqw / ${town.WIDE}, 100cqh / ${town.TALL});`);
    expect(game).toContain(`left: calc(${cat - frame[0]! / 2} * var(--u));`);
    expect(game).toContain(`bottom: calc(${Math.round(town.DEEP - (frame[1]! - frame[2]!))} * var(--u));\n    width: calc(${frame[0]} * var(--u));`);
    // Its colours are names, and each has a value by day and by night.
    const named = [...new Set([...poster.matchAll(/var\(--play-(\w+)\)/g)].map((name) => name[1]!))].sort();
    expect(named).toEqual(Object.keys(town.DAY).sort());
    expect(Object.keys(town.NIGHT)).toEqual(Object.keys(town.DAY));
    for (const name of named) expect(posterStyle.split(`--play-${name}:#`)).toHaveLength(3);
    expect(poster).not.toMatch(/NaN|undefined|Infinity/);
    // It is part of the page, so it is kept small.
    expect(gzipSync(poster).length).toBeLessThan(3000);
  });

  test("its road and town are drawn as far as the widest stage shows", async () => {
    type Brush = Record<"dip" | "box" | "dot" | "shape" | "wire", (...args: never[]) => void>;
    type Strip = { length: number; paint: (brush: Brush, paint: Record<string, string>, night: boolean) => void };
    const { TALL, DAY, svgBrush, ...town } = (await import(join(SITE, "src/play/town.mjs"))) as { TALL: number; DAY: Record<string, string>; svgBrush: (end: number) => { brush: Brush; lines: string[] } } & Record<"HILLS" | "TOWN" | "POLES", Strip>;
    const { poster } = (await import(join(SITE, "src/play/poster.mjs"))) as { poster: string };
    const longest = Number(/const LONGEST = (\d+);/.exec(read("src/play/poster.mjs"))![1]);
    // Whatever height a page or a window gives it, a stage is no wider than so many of the road's units.
    const game = read("src/components/play/Game.astro");
    expect(game).toContain(`max-width: min(77.5rem, var(--high) * ${longest} / ${TALL});\n    height: var(--high);`);
    // All that reaches into view is drawn, a hill whose middle is past the end too, and nothing that does not.
    const named = Object.fromEntries(Object.keys(DAY).map((name) => [name, `var(--play-${name})`]));
    let beyond = 0;
    for (const strip of [town.HILLS, town.TOWN, town.POLES]) {
      const { brush, lines } = svgBrush(Infinity);
      strip.paint(brush, named, false);
      const from = (line: string) => {
        const [middle, radius, left, ...corners] = [/ cx="(-?[\d.]+)"/, / rx="([\d.]+)" ry/, / x="(-?[\d.]+)"/, /d="M(-?[\d.]+)/, /L(-?[\d.]+) \S+?z/].map((part) => Number(part.exec(line)?.[1] ?? NaN));
        return Number.isNaN(middle!) ? Math.min(...[left!, ...corners].filter((x) => !Number.isNaN(x))) : middle! - radius!;
      };
      for (const line of lines) expect([line, poster.includes(line)]).toEqual([line, from(line) < longest]);
      beyond += lines.filter((line) => from(line) >= longest).length;
      // A strip that ends before that comes again, as often as it takes.
      const again = [...poster.matchAll(/<g transform="translate\((\d+)\)">/g)].map((shift) => Number(shift[1]));
      if (strip.length < longest) expect(again).toContain(strip.length);
      if (strip.length < longest) expect(strip.length * 2).toBeGreaterThanOrEqual(longest);
    }
    expect(beyond).toBeGreaterThan(20);
  });

  test("its stage has room in every window, on each page, and is never too low for its card", () => {
    const [game, own] = [read("src/components/play/Game.astro"), read("src/components/play/PlayPage.astro")];
    /** What a stylesheet's length is in a window, in pixels. */
    const px = (length: string, w: number, h: number): number => {
      const inside = /^clamp\((.*)\)$/.exec(length)?.[1];
      if (!inside) return length.split(/ (?=- )/).reduce((sum, term) => {
        const [, less, number, unit] = /^(- )?([\d.]+)(rem|vw|svh)$/.exec(term)!;
        return sum + (less ? -1 : 1) * Number(number) * (unit === "rem" ? 16 : unit === "vw" ? w / 100 : h / 100);
      }, 0);
      const [least = 0, wanted = 0, most = 0] = inside.split(/, (?![^(]*\))/).map((part) => px(part, w, h));
      return Math.max(least, Math.min(wanted, most));
    };
    const [, wide, narrow] = /--well: ([^;]+);[\s\S]*--well: ([^;]+);/.exec(game)!;
    const high = /--high: var\(--tall, ([^;]+)\);/.exec(game)![1]!;
    const tall = [...own.matchAll(/--tall: ([^;]+);/g)].map((found) => found[1]!);
    expect(tall).toHaveLength(3);
    const windows = [[1920, 1080, 512], [1280, 800, 512], [1280, 600, 512], [1366, 560, 472], [844, 330, 242], [667, 300, 240], [390, 735, 360], [360, 560, 360], [320, 454, 360]] as const;
    for (const [w, h, stands] of windows) {
      const small = w < 768;
      expect([w, h, px(high.replace("var(--well)", small ? narrow! : wide!), w, h)]).toEqual([w, h, stands]);
      const alone = px(tall[!small ? 0 : h > w ? 2 : 1]!, w, h);
      expect([w, h, alone >= 240, alone <= h]).toEqual([w, h, true, true]);
    }
  });

  test("what has no room over the stage is scrolled to, and none of it is out of reach", () => {
    const sheet = /\n {2}\.sheet \{\n {4}position: absolute;([^}]*)\}/.exec(read("src/components/play/Game.astro"))![1]!;
    expect(sheet).toContain("    overflow: auto;\n    align-content: safe center;\n");
  });

  test("its buttons have a line where the system sets the colours and their fill is gone", () => {
    expect(read("src/components/play/Game.astro")).toMatch(/@media \(forced-colors: active\) \{\s*\.go \{\s*border: 1px solid ButtonBorder;/);
  });

  test("on a narrow stage the start keeps over the ears of the cat that waits there", () => {
    const game = read("src/components/play/Game.astro");
    const frame = /const FRAME = \{ w: ([\d.]+), h: ([\d.]+), foot: ([\d.]+) \};/.exec(read("src/play/scene.mjs"))!.slice(1).map(Number);
    // How high it stands on the stage, and where its ears are in its picture: the cat is the largest thing drawn there.
    const stands = Number(/\.waits \{[^}]*bottom: calc\((\d+) \* var\(--u\)\);/.exec(game)![1]);
    const picture = join(ROOT, "packages/shared/assets", /import hello from '@brand\/([^']+)';/.exec(game)![1]!);
    const asked = `
      const sharp = (await import("sharp")).default;
      const { drawnParts } = await import("./scripts/cut-out.ts");
      const { data, info: { width, height } } = await sharp(${JSON.stringify(picture)}).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      console.log(drawnParts({ rgba: data, width, height }).sort((a, b) => b.area - a.area)[0].y0 / height);`;
    const above = Number(spawnSync(process.execPath, ["-e", asked], { cwd: SITE, encoding: "utf8" }).stdout);
    expect(above).toBeGreaterThan(0.02);
    const sheet = Number(/@container \(max-width: 40rem\) and \(max-aspect-ratio: 2 \/ 1\) \{\s*\.at-start \{\s*bottom: calc\((\d+) \* var\(--u\)\);/.exec(game)![1]);
    const ears = stands + frame[1]! * (1 - above);
    expect(sheet).toBeGreaterThanOrEqual(ears);
    expect(sheet).toBeLessThan(ears + 12);
    expect(game).toContain("  .stage,\n  .sheet {\n");
  });
});

describe("the words around it", () => {
  type Copy = Record<string, unknown> & { hit: Record<string, string>; page: Record<string, string> };
  const shape = (copy: object): string[] => Object.entries(copy).flatMap(([key, value]) => (typeof value === "string" ? [key] : shape(value as object).map((inner) => `${key}.${inner}`)));
  const texts = (copy: object): string[] => Object.values(copy).flatMap((value) => (typeof value === "string" ? [value] : texts(value as object)));

  test("both languages say the same things, with a line for everything that can stop the cat", async () => {
    const { en, id } = (await import(join(SITE, "src/i18n/play.mjs"))) as { en: Copy; id: Copy };
    expect(shape(id)).toEqual(shape(en));
    const stops = Object.entries(KINDS).filter(([, kind]) => kind.does === "stops").map(([name]) => name);
    for (const copy of [en, id]) {
      expect(Object.keys(copy.hit).sort()).toEqual([...stops].sort());
      for (const text of texts(copy)) expect(text.length).toBeGreaterThan(3);
    }
    // The numbers the game puts in are in both.
    const holes = (copy: object) => texts(copy).map((text) => (text.match(/\{\w\}/g) ?? []).sort().join(""));
    expect(holes(id)).toEqual(holes(en));
  });
});

describe("the score", () => {
  const globals = borrowedGlobals();
  afterEach(() => globals.giveBack());
  type Score = { bestScore: () => number; keepScore: (score: number) => boolean; daredBy: (hash: string) => number | null; dareLink: (page: string, score: number) => string };
  const load = () => import(join(SITE, "src/play/score.mjs")) as Promise<Score>;

  test("the best is kept in the browser, and only a better one replaces it", async () => {
    const kept = new Map<string, string>();
    globals.borrow({ localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } });
    const { bestScore, keepScore } = await load();
    expect(bestScore()).toBe(0);
    expect([keepScore(120), bestScore()]).toEqual([true, 120]);
    expect([keepScore(119), keepScore(120), bestScore()]).toEqual([false, false, 120]);
    // Whatever somebody writes there by hand is no score.
    for (const odd of ["-5", "lots", "1e99", "12.5", ""]) {
      for (const key of kept.keys()) kept.set(key, odd);
      expect([odd, bestScore()]).toEqual([odd, 0]);
    }
  });

  test("a browser that keeps nothing still plays", async () => {
    const refuse = () => {
      throw new Error("denied");
    };
    globals.borrow({ localStorage: { getItem: refuse, setItem: refuse } });
    const { bestScore, keepScore } = await load();
    expect([bestScore(), keepScore(10)]).toEqual([0, true]);
  });

  test("a link carries the score to beat, and nothing else is taken for one", async () => {
    const { daredBy, dareLink } = await load();
    const link = dareLink("https://nouride.com/en/play/", 1234.7);
    expect(link).toBe("https://nouride.com/en/play/#beat=1234");
    expect(daredBy(new URL(link).hash)).toBe(1234);
    for (const hash of ["", "#beat=", "#beat=0", "#beat=-3", "#beat=12345678", "#beat=<b>9</b>", "#play", "#x#beat=9"]) expect([hash, daredBy(hash)]).toEqual([hash, null]);
  });
});

describe("the sound", () => {
  const globals = borrowedGlobals();
  afterEach(() => globals.giveBack());

  test("it is off until turned on, and off it makes none", async () => {
    let tones = 0;
    const node = { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (to: unknown) => to };
    class Speaker {
      state = "running";
      currentTime = 0;
      destination = {};
      createGain = () => node;
      createOscillator = () => (tones++, { type: "", frequency: node.gain, connect: () => node, start() {}, stop() {} });
      resume = async () => {};
      suspend = async () => {};
    }
    const kept = new Map<string, string>();
    const localStorage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
    globals.borrow({ AudioContext: Speaker, localStorage });
    const { createSound } = (await import(join(SITE, "src/play/sound.mjs"))) as {
      createSound: () => { isOn: () => boolean; wake: () => void; set: (on: boolean) => void; hear: (happened: object[]) => void; hum: (pace: number, dark: number) => void };
    };
    const jump = [{ what: "jump", count: 0 }];
    const sound = createSound();
    sound.wake();
    sound.hear(jump);
    sound.hum(0, 0);
    expect([sound.isOn(), tones]).toEqual([false, 0]);
    sound.set(true);
    sound.hear(jump);
    expect([sound.isOn(), tones]).toEqual([true, 1]);
    sound.hum(0, 0);
    expect(tones).toBeGreaterThan(1);
    expect(createSound().isOn()).toBe(true);
    sound.set(false);
    const heard = tones;
    sound.hear(jump);
    sound.hum(0, 0);
    expect([tones, createSound().isOn()]).toEqual([heard, false]);
  });
});

describe("the game on its page", () => {
  const globals = borrowedGlobals();
  afterEach(() => globals.giveBack());

  const PARTS = "stage score carried said total result against record link dare best top live again resume pause sound".split(" ");
  /** As much of an element as is looked at or touched here. */
  interface El {
    dataset: Record<string, string | undefined>;
    textContent: string | null;
    innerHTML: string;
    hidden: boolean;
    click: () => void;
    dispatchEvent: (event: object) => boolean;
    addEventListener: (what: string, hear: (event: { detail: { on: boolean } }) => void) => void;
    querySelector: (found: string) => El | null;
    matches: (found: string) => boolean;
  }
  type Made = new (what: string, how?: object) => { defaultPrevented: boolean };
  interface Dom {
    document: El & { body: El; activeElement: El | null; hasFocus: () => boolean };
    HTMLCanvasElement: { prototype: { getContext: unknown } };
    dispatchEvent: El["dispatchEvent"];
    Event: Made;
    KeyboardEvent: Made;
    PointerEvent: Made;
    MouseEvent: Made;
    FocusEvent: Made;
    [other: string]: unknown;
  }
  /** The page as far as the game needs one, and a clock that stands until it is wound. */
  async function page() {
    // The dashboard's tests have the one there is.
    const found = createRequire(join(ROOT, "apps/dashboard/package.json")).resolve("happy-dom");
    const dom = (await import(found)) as { Window: new (options: object) => Dom };
    const window = new dom.Window({ url: "https://nouride.com/en/play/" });
    const { document } = window;
    const { en } = (await import(join(SITE, "src/i18n/play.mjs"))) as { en: object };
    const buttons = ["again", "resume", "pause", "sound", "dare"];
    document.body.innerHTML = `<a href="#x">elsewhere</a><div data-game data-state="idle" data-page="/en/play/" data-files="{}">${PARTS.map((part) =>
      part === "stage" ? '<div data-stage tabindex="-1"><canvas></canvas></div>' : buttons.includes(part) ? `<button data-${part}></button>` : `<p data-${part}></p>`,
    ).join("")}</div>`;
    const root = document.querySelector("[data-game]")!;
    root.dataset.words = JSON.stringify(en);
    const pen: object = new Proxy({}, { get: (_, key) => (key === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
    globals.stub(window.HTMLCanvasElement.prototype, { getContext: () => pen });
    let now = 0;
    let frames: Array<[number, (now: number) => void]> = [];
    let made = 0;
    const dice = { next: 0 };
    const watched: Array<(entries: Array<{ intersectionRatio: number }>) => void> = [];
    const told: boolean[] = [];
    document.addEventListener("nouride:play", ({ detail }) => told.push(detail.on));
    const here = { is: true };
    document.hasFocus = () => here.is;
    const laid: Array<() => void> = [];
    const brought: Array<{ block: string; behavior: string }> = [];
    /** Where the stage is, in a window 768 high; whether something of the page lies over its top, and what the page leaves free for that. */
    const stands = (top: number, height: number, { width = 390, under = false, header = "auto" } = {}) => {
      const stage = root.querySelector("[data-stage]")!;
      Object.defineProperty(stage, "clientWidth", { configurable: true, value: width });
      Object.assign(stage, { getBoundingClientRect: () => ({ top, bottom: top + height, left: 0, width, height }), scrollIntoView: (how: (typeof brought)[number]) => void brought.push(how) });
      Object.assign(document, { elementFromPoint: () => (under ? document.querySelector("a") : stage) });
      globals.borrow({ getComputedStyle: () => ({ scrollPaddingTop: header }) });
    };
    stands(100, 360);
    globals.borrow({
      window, document, location: window.location, localStorage: window.localStorage, navigator: window.navigator,
      Node: window.Node, Element: window.Element, HTMLButtonElement: window.HTMLButtonElement, CustomEvent: window.CustomEvent,
      matchMedia: () => ({ matches: false }),
      performance: { now: () => now },
      Math: Object.assign(Object.create(Math) as Math, { random: () => dice.next }),
      Image: class { src = ""; width = 520; height = 340; decode = async () => {}; },
      IntersectionObserver: class { constructor(tell: (typeof watched)[number]) { watched.push(tell); } observe() {} },
      ResizeObserver: class { constructor(tell: () => void) { laid.push(tell); } observe() {} },
      requestAnimationFrame: (draw: (now: number) => void) => (frames.push([++made, draw]), made),
      cancelAnimationFrame: (id: number) => void (frames = frames.filter(([own]) => own !== id)),
    });
    const { openGame } = (await import(join(SITE, "src/play/game.mjs"))) as { openGame: (root: El) => Promise<{ start: () => void }> };
    const game = await openGame(root);
    const part = (name: string) => root.querySelector(`[data-${name}]`)!;
    /** A finger or a button of the mouse: down, up, and the click that comes of it unless the page was moved with it. */
    const press = (on: El, how = "mouse") => {
      on.dispatchEvent(new window.PointerEvent("pointerdown", { button: 0, bubbles: true, cancelable: true, pointerType: how }));
      return {
        up(over = on) {
          on.dispatchEvent(new window.PointerEvent("pointerup", { button: 0, bubbles: true, pointerType: how }));
          over.dispatchEvent(new window.MouseEvent("click", { button: 0, bubbles: true, cancelable: true, detail: 1 }));
        },
        swiped: () => void on.dispatchEvent(new window.PointerEvent("pointercancel", { button: 0, bubbles: true, pointerType: how })),
      };
    };
    return {
      window, document, root, game, told, part, dice, here, press, stands, brought,
      /** The page was laid out again: a phone turned, or a window made wider. */
      laidOut: () => laid.forEach((tell) => tell()),
      state: () => root.dataset.state,
      score: () => Number(part("score").textContent),
      /** Lets some seconds go by, sixty frames in each. */
      wait(seconds: number) {
        for (let i = 0; i < seconds * 60; i++) {
          now += 1000 / 60;
          const due = frames;
          frames = [];
          for (const [, draw] of due) draw(now);
        }
      },
      /** What the browser says of how much of the stage is in the window: more than one where it had no time to say each. */
      seen: (...ratios: number[]) => watched.forEach((tell) => tell(ratios.map((intersectionRatio) => ({ intersectionRatio })))),
      /** Presses a key on whatever has the focus, and says whether the page was kept from having it. */
      key(code: string, on = part("stage"), { up = false, repeat = false } = {}) {
        const event = new window.KeyboardEvent(up ? "keyup" : "keydown", { code, repeat, bubbles: true, cancelable: true });
        on.dispatchEvent(event);
        return event.defaultPrevented;
      },
      tap: () => press(part("stage")).up(),
    };
  }

  test("the keys are the game's only while it is ridden", async () => {
    const at = await page();
    expect([at.key("Space"), at.key("ArrowUp"), at.key("ArrowDown")]).toEqual([false, false, false]);
    at.game.start();
    expect(at.state()).toBe("riding");
    expect([at.key("Space"), at.key("ArrowUp"), at.key("ArrowDown")]).toEqual([true, true, true]);
    // The rest of the keyboard stays the page's, and so does a space on one of the game's own buttons.
    expect([at.key("KeyR"), at.key("Tab"), at.key("Space", at.part("sound"))]).toEqual([false, false, false]);
    expect([at.key("Escape"), at.state()]).toEqual([true, "paused"]);
    expect([at.key("Space"), at.key("ArrowDown")]).toEqual([false, false]);
    at.part("resume").click();
    at.wait(20);
    expect([at.state(), at.key("Space"), at.key("ArrowUp")]).toEqual(["over", false, false]);
  });

  test("it stops when nobody looks, and goes on when somebody says so", async () => {
    const at = await page();
    const leaves: Record<string, () => void> = {
      "a hidden tab": () => {
        Object.defineProperty(at.document, "hidden", { configurable: true, value: true });
        at.document.dispatchEvent(new at.window.Event("visibilitychange"));
        Object.defineProperty(at.document, "hidden", { configurable: true, value: false });
      },
      "another window": () => void at.window.dispatchEvent(new at.window.Event("blur")),
      "the focus on something else": () => void at.part("stage").dispatchEvent(new at.window.FocusEvent("focusout", { bubbles: true, relatedTarget: at.document.querySelector("a") })),
      "scrolled away": () => (at.seen(0.2), at.seen(1)),
      "the button": () => at.part("pause").click(),
    };
    at.game.start();
    for (const [how, leave] of Object.entries(leaves)) {
      at.wait(0.2);
      leave();
      const stood = at.score();
      at.wait(3);
      expect([how, at.state(), at.score()]).toEqual([how, "paused", stood]);
      at.part("resume").click();
      expect([how, at.state()]).toEqual([how, "riding"]);
    }
    // Its own buttons are no leaving, and nor is a glance of the page over its edge.
    at.part("stage").dispatchEvent(new at.window.FocusEvent("focusout", { bubbles: true, relatedTarget: at.part("sound") }));
    at.seen(0.8);
    expect(at.state()).toBe("riding");
  });

  test("a press meant for the last jump does not start the next run; one after it does", async () => {
    const at = await page();
    let best = 0;
    at.game.start();
    // Eight roads, each with its first cone somewhere else.
    for (let road = 0; road < 8; road++) {
      // Nobody jumps: the cone ends it, and from then on the score stands.
      for (let still = 0, last = 0; still < 8; last = at.score()) {
        at.wait(1 / 60);
        still = at.score() === last ? still + 1 : 0;
      }
      const score = at.score();
      expect([road, score > 10, at.state()]).toEqual([road, true, "riding"]);
      // Pressed over and over, as a player does who saw it coming too late.
      for (let i = 0; i < 20; i++) {
        at.tap();
        at.wait(1 / 60);
        expect([road, at.state(), at.score()]).toEqual([road, "riding", score]);
      }
      at.wait(0.4);
      expect([road, at.state(), at.part("total").textContent]).toEqual([road, "over", String(score)]);
      expect(at.part("said").textContent!.length).toBeGreaterThan(5);
      expect([road, at.part("record").hidden]).toEqual([road, score <= best]);
      best = Math.max(best, score);
      expect(at.part("live").textContent).toContain(at.part("total").textContent!);
      at.dice.next = (road + 1) / 8;
      at.tap();
      expect([at.state(), at.score()]).toEqual(["riding", 0]);
    }
  });

  test("the card is there to be read: only a press that began on it is one", async () => {
    const at = await page();
    at.game.start();
    const over = () => {
      at.wait(30);
      expect(at.state()).toBe("over");
    };
    const sent: string[] = [];
    Object.defineProperty(at.window.navigator as object, "clipboard", { configurable: true, value: { writeText: async (text: string) => void sent.push(text) } });
    // A finger that still jumps when the card comes up under it, let go on the game or on the card's own buttons.
    for (const under of ["stage", "again", "dare"]) {
      const jump = at.press(at.part("stage"), "touch");
      over();
      jump.up(at.part(under));
      expect([under, at.state(), sent]).toEqual([under, "over", []]);
      at.part("again").click();
      expect([under, at.state()]).toEqual([under, "riding"]);
    }
    over();
    // One on its way down the page starts on it too.
    at.press(at.part("stage"), "touch").swiped();
    at.press(at.document.querySelector("a")!, "touch").up();
    expect(at.state()).toBe("over");
    at.press(at.part("dare"), "touch").up();
    expect(sent).toHaveLength(1);
    at.press(at.part("again"), "touch").up();
    expect(at.state()).toBe("riding");
  });

  test("a key held for the last jump is not the card's button pressed; one pressed there is", async () => {
    const at = await page();
    for (const code of ["Space", "ArrowUp"]) {
      at.game.start();
      expect(at.key(code)).toBe(true);
      at.wait(30);
      const again = at.part("again");
      expect([code, at.state(), at.document.activeElement?.matches("[data-again]")]).toEqual([code, "over", true]);
      // Still down it repeats, there now, and comes up: a browser makes a click of either.
      expect([at.key(code, again, { repeat: true }), at.key(code, again, { up: true })]).toEqual([true, true]);
      expect([at.key(code, again), at.key(code, again, { repeat: true }), at.key(code, again, { up: true })]).toEqual([false, false, false]);
      // Let go where nobody saw it, it is not held for ever.
      at.game.start();
      at.key(code);
      at.wait(30);
      expect([at.key(code, again), at.key(code, again, { up: true })]).toEqual([false, false]);
    }
  });

  test("it does not ride for somebody who left while it was fetched, nor pull back one who leaves", async () => {
    const at = await page();
    const focused = () => ["again", "resume", "stage"].find((name) => at.document.activeElement?.matches(`[data-${name}]`));
    at.here.is = false;
    at.game.start();
    at.wait(3);
    expect([at.state(), at.score(), focused()]).toEqual(["paused", 0, "resume"]);
    at.here.is = true;
    at.part("resume").click();
    expect([at.state(), focused()]).toEqual(["riding", "stage"]);
    // Tabbed out of it, or clicked elsewhere, the focus is where the reader took it.
    at.part("stage").dispatchEvent(new at.window.FocusEvent("focusout", { bubbles: true, relatedTarget: at.document.querySelector("a") }));
    expect([at.state(), focused()]).toEqual(["paused", "stage"]);
    at.part("resume").click();
    at.press(at.document.querySelector("a")!, "touch").up();
    expect(at.state()).toBe("riding");
    at.press(at.document.querySelector("a")!).up();
    expect([at.state(), focused()]).toEqual(["paused", "stage"]);
    // Cut by the window's edge it is brought in, and from under the page's header; scrolled out of sight while it was fetched, nobody is taken back to it.
    for (const [top, times, under] of [[-60, 1], [500, 2], [-900, 2], [2000, 2], [100, 2], [30, 3, true]] as const) {
      at.stands(top, 400, { under });
      at.game.start();
      expect([top, at.brought.length]).toEqual([top, times]);
    }
    // Whoever only looks at another window finds the way on under the focus.
    at.window.dispatchEvent(new at.window.Event("blur"));
    expect([at.state(), focused()]).toEqual(["paused", "resume"]);
  });

  test("pressed where little of it is in the window, it is brought in and rides on; not for somebody who went elsewhere", async () => {
    const at = await page();
    at.stands(640, 360);
    at.seen(1);
    at.game.start();
    // The first the browser says is from when the page had only begun to move.
    at.seen(0.36);
    expect([at.state(), at.told.at(-1), at.brought.length]).toEqual(["riding", true, 1]);
    at.wait(0.3);
    at.seen(0.41, 1);
    at.wait(1);
    expect(at.state()).toBe("riding");
    at.seen(0.36);
    expect(at.state()).toBe("paused");
    // The way on brings it in as Play does. The page went elsewhere, and it is not brought twice.
    at.part("resume").click();
    at.wait(0.5);
    expect([at.state(), at.brought.length]).toEqual(["riding", 2]);
    at.wait(0.6);
    expect([at.state(), at.told.at(-1), at.brought.length]).toEqual(["paused", false, 2]);
    // Stopped by hand on the way there, it is out of the window as soon as it is.
    at.part("resume").click();
    at.key("Escape");
    at.seen(0);
    expect([at.state(), at.told.at(-1)]).toEqual(["paused", false]);
  });

  test("it is brought to the middle, and with its foot in the window where a header leaves too little room", async () => {
    const at = await page();
    for (const [height, header, block] of [[400, "88px", "center"], [680, "88px", "center"], [700, "88px", "end"], [700, "auto", "center"]] as const) {
      at.stands(-60, height, { header });
      at.game.start();
      expect([height, header, at.brought.at(-1)]).toEqual([height, header, { block, behavior: "smooth" }]);
    }
  });

  test("a phone turned in the middle of a ride finds it whole in the window, resting", async () => {
    const at = await page();
    at.game.start();
    // The first word on its size is no change, and nor is a window that is lower by the browser's own bar.
    at.laidOut();
    at.stands(60, 300);
    at.laidOut();
    at.wait(0.5);
    expect([at.state(), at.brought.length]).toEqual(["riding", 0]);
    at.stands(-294, 242, { width: 844 });
    at.laidOut();
    expect([at.state(), at.brought]).toEqual(["paused", [{ block: "center", behavior: "instant" }]]);
    // It rests: once scrolled away from, the page's own cat may come out.
    at.seen(0);
    expect(at.told.at(-1)).toBe(false);
    at.seen(1);
    at.stands(88, 242, { width: 844 });
    at.part("resume").click();
    expect([at.state(), at.brought.length]).toEqual(["riding", 1]);
    // Turned back with the card of a tumble on it, that is still there to press; a game out of sight stays where it is.
    at.wait(20);
    at.stands(700, 360);
    at.laidOut();
    expect([at.state(), at.brought.length]).toEqual(["over", 2]);
    at.seen(0);
    at.stands(-900, 242, { width: 844 });
    at.laidOut();
    expect(at.brought).toHaveLength(2);
  });

  test("of all the browser says at once, the last is how it stands", async () => {
    const at = await page();
    at.game.start();
    at.seen(0.1, 1);
    expect(at.state()).toBe("riding");
    at.seen(1, 0.1);
    expect(at.state()).toBe("paused");
  });

  test("the page's own cat is told when this one is out, and when it is alone again", async () => {
    const at = await page();
    at.seen(1);
    expect(at.told.at(-1)).toBe(false);
    at.game.start();
    expect(at.told.at(-1)).toBe(true);
    at.seen(0);
    expect(at.told.at(-1)).toBe(false);
    at.seen(1);
    expect(at.told.at(-1)).toBe(true);
    expect(read("src/components/landing/Companion.astro")).toContain("'nouride:play'");
  });

  test("a link to the game has its own preview, by the picture's own hash", async () => {
    const config = (await import(join(SITE, "astro.config.mjs"))).default as { vite: { define: Record<string, string> } };
    const hash = createHash("sha256").update(readFileSync(join(SITE, "public/og-play.png"))).digest("hex").slice(0, 12);
    expect(JSON.parse(config.vite.define["import.meta.env.OG_PLAY_IMAGE"]!)).toBe(`https://nouride.com/og-play.png?v=${hash}`);
    expect(read("src/components/play/PlayPage.astro")).toContain("preview={import.meta.env.OG_PLAY_IMAGE}");
  });

  /** What the component itself runs, until somebody plays. */
  const script = /<script>([\s\S]*?)<\/script>/.exec(read("src/components/play/Game.astro"))![1]!;

  test("where it does not come, Play is Play still, and what to do is said under it and read out", async () => {
    const both = (await import(join(SITE, "src/i18n/play.mjs"))) as Record<"en" | "id", Record<"play" | "loading" | "failed", string>>;
    for (const [words, reload] of [[both.en, "reload the page"], [both.id, "muat ulang"]] as const) {
      const { root } = await page();
      root.dataset.words = JSON.stringify(words);
      root.innerHTML = '<p data-dared></p><p data-top><b data-best></b></p><button data-play><span data-play-says></span></button><p class="how"></p><p class="how"></p><p data-live></p>';
      const asked: Array<(come: boolean) => Promise<void>> = [];
      let rides = 0;
      const bring = () =>
        new Promise((ok, no) => {
          asked.push(async (come) => {
            if (come) ok({ openGame: async () => ({ start: () => rides++ }) });
            else no(new TypeError("error loading dynamically imported module"));
            for (let i = 0; i < 9; i++) await null;
          });
        });
      const plain = ts.transpile(script.replace(/^\s*import .*$/m, "").replace("import('../../play/game.mjs')", "bring()"), { target: ts.ScriptTarget.ESNext });
      new Function("bestScore", "daredBy", "bring", plain)(() => 0, () => null, bring);
      const says = () => [root.dataset.state, ...["[data-play-says]", ".how", ".how + .how", "[data-live]"].map((found) => root.querySelector(found)!.textContent)];
      const play = () => root.querySelector("[data-play]")!.click();
      play();
      play();
      expect([asked.length, ...says()]).toEqual([1, "loading", words.loading, "", "", ""]);
      await asked[0]!(false);
      expect(says()).toEqual(["idle", words.play, words.failed, words.failed, words.failed]);
      expect(words.failed).toContain(reload);
      play();
      await asked[1]!(true);
      expect([asked.length, rides]).toEqual([2, 1]);
    }
  });

  test("it is fetched when somebody presses Play, and not before", () => {
    const game = read("src/components/play/Game.astro");
    expect([...script.matchAll(/^\s*import .* from '([^']+)'/gm)].map((line) => line[1])).toEqual(["../../play/score.mjs"]);
    // The one way in is inside the button's own listener.
    const press = script.slice(script.indexOf("part('play').addEventListener('click'"));
    expect(press).toContain("await import('../../play/game.mjs')");
    expect(script.split("play/game.mjs")).toHaveLength(2);
    // Its pictures are addresses in an attribute; the one on the page is the cat that waits, fetched when it is near.
    expect([...game.matchAll(/<img [^>]*>/g)].map((image) => [/src=\{(\w+)\.src\}/.exec(image[0])![1], image[0].includes('loading="lazy"')])).toEqual([["hello", true]]);
    for (const file of ["src/components/Landing.astro", "src/components/Lost.astro", "src/components/play/PlayPage.astro"]) expect(read(file)).not.toMatch(/play\/(?:game|scene|rules|sound|course)\.mjs/);
  });
});
