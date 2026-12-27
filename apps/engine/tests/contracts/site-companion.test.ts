/**
 * The landing page's companion: the cat that comes along with the reader.
 *
 * What it promises is said in its rules, which are plain modules, so it is held to them here without a browser:
 *
 * - it never stops on a link, a button or a line of text, nor under the pointer;
 * - there is one cat: out, every chapter's picture of it is empty, and home, no other is drawn;
 * - it follows, parks, goes home, falls asleep and wakes in that order, and a page nobody moves over stays as drawn;
 * - the switch is kept, and a reader who asked for less motion has no companion at all;
 * - turned off and on while it is fetched, one comes out and not two;
 * - at rest in the manual's corner it stands on no word there either.
 *
 * And its pictures are files named in a table, fractions typed beside a drawing and a media query written twice: none
 * of these fails a build when it stops agreeing with the other half.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";

const ROOT = join(import.meta.dir, "../../../..");
const SITE = join(ROOT, "apps/site");
const read = (file: string) => readFileSync(join(SITE, file), "utf8");

type Point = { x: number; y: number };
type Box = Point & { w: number; h: number };
type Mind = { doing: string; since: number; spot: Box | null };
type Body = Point & { vx: number; vy: number };
interface World {
  now: number;
  pointer: Point | null;
  moved: number;
  strayed: number;
  settled: boolean;
  place: Box | null;
  kept: boolean;
  dozes: boolean;
  cat: Box;
  seen: boolean;
  crowded: boolean;
  arrived: boolean;
  spot: () => Box | null;
}
interface Spot {
  GAP: number;
  overlaps: (a: Box, b: Box, room?: number) => boolean;
  distanceTo: (point: Point, box: Box) => number;
  middleOf: (box: Box) => Point;
  freeSpot: (asked: { pointer: Point; size: { w: number; h: number }; taken: readonly Box[]; view: Box; from: Point }) => Box | null;
  freeAlong: (asked: { at: number; width: number; taken: readonly Box[]; from: number; to: number }) => number | null;
}
interface Minds {
  LEASH: number;
  STIR: number;
  STILL: number;
  HOME_AFTER: number;
  SLEEP_AFTER: number;
  DOZE_AFTER: number;
  atHome: () => Mind;
  isOut: (mind: Mind) => boolean;
  isRiding: (mind: Mind) => boolean;
  think: (mind: Mind, world: World) => Mind;
  beside: (pointer: Point, cat: Box, view: Box) => Point;
  ride: (body: Body, to: Point, seconds: number) => Body;
  hasArrived: (body: Body, to: Point) => boolean;
}

const { GAP, distanceTo, freeAlong, freeSpot, middleOf, overlaps } = (await import(join(SITE, "src/companion/spot.mjs"))) as Spot;
const mindful = (await import(join(SITE, "src/companion/mind.mjs"))) as Minds;
const { settleCorner } = (await import(join(SITE, "src/companion/corner.mjs"))) as { settleCorner: (list: object, cat: object, control: object | null) => void };
const { ROLES, TURNS, fileOf, roleOf } = (await import(join(SITE, "src/companion/roles.mjs"))) as {
  ROLES: Record<string, { ride: string; rest: string }>;
  TURNS: string[];
  fileOf: (name: string, facing: number) => string;
  roleOf: (chapter?: string) => { ride: string; rest: string };
};

const VIEW: Box = { x: 0, y: 0, w: 1280, h: 800 };
const SIZE = { w: 144, h: 120 };

/** Numbers that look random and are the same on every run. */
function dice(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

describe("where the companion stops", () => {
  test("never on what is written or pressed, never near the pointer, always whole in the window", () => {
    const roll = dice(7);
    let found = 0;
    for (let page = 0; page < 300; page++) {
      const taken: Box[] = Array.from({ length: Math.floor(roll() * 26) }, () => ({ x: roll() * 1200, y: roll() * 760, w: 20 + roll() * 420, h: 14 + roll() * 90 }));
      const pointer = { x: roll() * 1280, y: roll() * 800 };
      const spot = freeSpot({ pointer, size: SIZE, taken, view: VIEW, from: { x: roll() * 1280, y: roll() * 800 } });
      if (!spot) continue;
      found++;
      expect({ page, on: taken.filter((box) => overlaps(spot, box)) }).toEqual({ page, on: [] });
      expect(distanceTo(pointer, spot)).toBeGreaterThanOrEqual(GAP - 0.01);
      expect(spot.x >= 0 && spot.y >= 0 && spot.x + spot.w <= 1280 && spot.y + spot.h <= 800).toBe(true);
    }
    // Nine pages in ten have room for it somewhere: a finder that gives up too soon would keep the promise by hiding.
    expect(found).toBeGreaterThan(270);
  });

  test("beside the pointer when the page is bare, and nowhere when it is full", () => {
    const pointer = { x: 640, y: 400 };
    const near = freeSpot({ pointer, size: SIZE, taken: [], view: VIEW, from: { x: 300, y: 400 } })!;
    expect(distanceTo(pointer, near)).toBeCloseTo(GAP, 0);
    // On the side it came from, so it need not ride past the hand it followed.
    expect(middleOf(near).x).toBeLessThan(pointer.x);
    expect(freeSpot({ pointer, size: SIZE, taken: [VIEW], view: VIEW, from: pointer })).toBeNull();
  });

  test("along a phone's foot: the free place nearest to it, none where the line is full", () => {
    const line = { width: 77, from: 0, to: 326 };
    expect(freeAlong({ ...line, at: 120, taken: [] })).toBe(120);
    const words = { x: 90, y: 0, w: 60, h: 20 };
    const aside = freeAlong({ ...line, at: 100, taken: [words] })!;
    expect(aside).toBeGreaterThanOrEqual(0);
    expect(aside + 77 <= words.x || aside >= words.x + words.w).toBe(true);
    // 90 to 150 is written: the near side has room for 3 px less than the cat and its margin, so it goes to the far one.
    expect(aside).toBeGreaterThan(150);
    expect(freeAlong({ ...line, at: 100, taken: [{ x: 20, y: 0, w: 280, h: 20 }] })).toBeNull();
    const roll = dice(11);
    for (let i = 0; i < 200; i++) {
      const taken: Box[] = Array.from({ length: Math.floor(roll() * 4) }, () => ({ x: roll() * 390, y: 0, w: roll() * 120, h: 20 }));
      const x = freeAlong({ ...line, at: roll() * 249, taken });
      if (x === null) continue;
      expect(taken.filter((box) => overlaps({ x, y: 0, w: 77, h: 20 }, box))).toEqual([]);
      expect(x >= -0.01 && x + 77 <= 326.01).toBe(true);
    }
  });
});

describe("what the companion does", () => {
  const HERO: Box = { x: 950, y: 90, w: 270, h: 300 };
  const HEADLINE: Box = { x: 380, y: 150, w: 520, h: 240 };

  /** The page with a cat on it, run at sixty frames a second: `hand` is where the pointer is at each moment. */
  function stroll(page: { hand: (ms: number) => Point | null; place?: Box | null; taken?: Box[]; kept?: boolean; dozes?: boolean; until: number }) {
    let mind = mindful.atHome();
    let body: Body = { ...middleOf(page.place ?? HERO), vx: 0, vy: 0 };
    let [moved, last, from] = [0, null as Point | null, null as Point | null];
    const diary: Array<{ at: number; doing: string }> = [{ at: 0, doing: mind.doing }];
    for (let now = 0; now <= page.until; now += 1000 / 60) {
      const pointer = page.hand(now);
      if (pointer && last && (pointer.x !== last.x || pointer.y !== last.y)) {
        if (!from || now - moved > 700) from = last;
        moved = now;
      }
      last = pointer;
      const cat = { x: body.x - SIZE.w / 2, y: body.y - SIZE.h / 2, ...SIZE };
      const taken = page.taken ?? [HEADLINE];
      const goal =
        mind.doing === "following" && pointer
          ? mindful.beside(pointer, cat, VIEW)
          : mind.doing === "homing" && page.place
            ? middleOf(page.place)
            : mind.doing === "gone"
              ? { x: -SIZE.w, y: body.y }
              : mind.spot
                ? middleOf(mind.spot)
                : body;
      const before = mind.doing;
      mind = mindful.think(mind, {
        now,
        pointer,
        moved,
        strayed: pointer && from ? Math.hypot(pointer.x - from.x, pointer.y - from.y) : 0,
        settled: true,
        place: page.place === undefined ? HERO : page.place,
        kept: page.kept ?? false,
        dozes: page.dozes ?? false,
        cat,
        seen: overlaps(cat, VIEW),
        crowded: false,
        arrived: mindful.hasArrived(body, goal),
        spot: () => pointer && freeSpot({ pointer, size: SIZE, taken, view: VIEW, from: middleOf(cat) }),
      });
      if (mindful.isRiding(mind)) body = mindful.ride(body, goal, 1 / 60);
      if (mind.doing !== before) diary.push({ at: now, doing: mind.doing });
      if (mind.doing === "parked") for (const box of taken) expect(overlaps(cat, box)).toBe(false);
    }
    return { mind, body, diary, did: diary.map((entry) => entry.doing), when: (doing: string) => diary.find((entry) => entry.doing === doing)?.at ?? Infinity };
  }
  /** A hand that goes from one point to another between two moments, and rests before and after. */
  const hand = (a: Point, b: Point, from: number, to: number) => (ms: number) => {
    const t = Math.min(1, Math.max(0, (ms - from) / (to - from)));
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };

  test("it is the chapter's picture until the hand goes somewhere", () => {
    expect(stroll({ hand: () => null, until: 30_000 }).did).toEqual(["home"]);
    // A hand resting on the page, and one that only trembles, are not going anywhere.
    expect(stroll({ hand: () => ({ x: 300, y: 600 }), until: 30_000 }).did).toEqual(["home"]);
    expect(stroll({ hand: (ms) => ({ x: 300 + 40 * Math.sin(ms / 90), y: 600 }), until: 6000 }).did).toEqual(["home"]);
    // Nor does it leave for a hand that comes to it: that one wants to press it.
    expect(stroll({ hand: hand({ x: 700, y: 300 }, { x: 1080, y: 240 }, 500, 900), until: 4000 }).did).toEqual(["home"]);
  });

  test("it follows, parks where nothing is written, and goes home to the chapter's picture", () => {
    const trip = stroll({ hand: hand({ x: 700, y: 300 }, { x: 200, y: 600 }, 500, 1100), until: 9000 });
    expect(trip.did).toEqual(["home", "following", "parking", "parked", "homing", "home"]);
    expect(trip.when("homing") - trip.when("parked")).toBeGreaterThanOrEqual(mindful.HOME_AFTER - 20);
    // It is quick: beside the hand within a second and a half of its stopping.
    expect(trip.when("parked")).toBeLessThan(1100 + mindful.STILL + 1500);
    // Home again it stays, though the hand is as far away as when it left.
    expect(stroll({ hand: hand({ x: 700, y: 300 }, { x: 200, y: 600 }, 500, 1100), until: 40_000 }).did).toHaveLength(6);
  });

  test("where a chapter has no picture of it, it comes to the pointer, falls asleep there, and starts when woken", () => {
    const rest = 25_000;
    const nap = stroll({ place: null, hand: hand({ x: 500, y: 600 }, { x: 1150, y: 480 }, rest, rest + 900), until: rest + 4000 });
    expect(nap.did.slice(0, 5)).toEqual(["home", "parking", "parked", "asleep", "waking"]);
    expect(nap.when("asleep") - nap.when("parked")).toBeGreaterThanOrEqual(mindful.SLEEP_AFTER - 20);
    expect(nap.when("waking")).toBeLessThan(rest + 60);
    expect(nap.did.at(-1)).toBe("parked");
    expect(nap.did).toContain("following");
  });

  test("it makes room when the pointer comes to where it stands", () => {
    const to = { x: 420, y: 600 };
    const first = stroll({ place: null, hand: () => to, until: 3000 });
    expect(first.did.at(-1)).toBe("parked");
    const stood = middleOf(first.mind.spot!);
    const moved = stroll({ place: null, hand: (ms) => (ms < 3000 ? to : hand(to, stood, 3000, 3400)(ms)), until: 6500 });
    expect(moved.did.at(-1)).toBe("parked");
    expect(distanceTo(stood, moved.mind.spot!)).toBeGreaterThanOrEqual(GAP - 0.01);
  });

  test("with no free ground it leaves the window, and comes back with the pointer", () => {
    const full = stroll({ place: null, taken: [VIEW], hand: () => ({ x: 640, y: 400 }), until: 3000 });
    expect(full.did).toEqual(["home", "gone"]);
    expect(overlaps({ x: full.body.x - 72, y: full.body.y - 60, ...SIZE }, VIEW)).toBe(false);
    const back = stroll({ place: null, taken: [VIEW], hand: hand({ x: 640, y: 400 }, { x: 900, y: 300 }, 2000, 2400), until: 2300 });
    expect(back.did).toEqual(["home", "gone", "following"]);
  });

  test("a chapter where it is at work keeps it, and the hero's lets it fall asleep", () => {
    expect(stroll({ kept: true, hand: hand({ x: 700, y: 300 }, { x: 200, y: 600 }, 500, 1100), until: 5000 }).did).toEqual(["home"]);
    const doze = stroll({ dozes: true, hand: hand({ x: 700, y: 300 }, { x: 760, y: 310 }, 24_000, 24_100), until: 26_000 });
    expect(doze.did).toEqual(["home", "dozing", "home"]);
    expect(doze.when("dozing")).toBeGreaterThanOrEqual(mindful.DOZE_AFTER - 20);
    expect(stroll({ dozes: false, hand: () => ({ x: 700, y: 300 }), until: 30_000 }).did).toEqual(["home"]);
  });

  test("there is one cat: the companion is drawn exactly when the chapters' pictures are empty", () => {
    for (const doing of ["dozing", "following", "parking", "parked", "homing", "asleep", "waking", "gone"]) expect(mindful.isOut({ doing, since: 0, spot: null })).toBe(true);
    expect(mindful.isOut(mindful.atHome())).toBe(false);
    const drive = read("src/companion/drive.mjs");
    expect(drive).toContain("root.classList.toggle('is-out', isOut(mind));");
    expect(drive).toContain("ground.empty(isOut(mind));");
    // And told to stop, it leaves the page as it was drawn.
    expect(drive.slice(drive.indexOf("    stop() {"))).toContain("ground.empty(false);");
  });

  test("it rides to a stop, no faster than its top speed, and a slow frame does not throw it across the page", () => {
    let body: Body = { x: 0, y: 0, vx: 0, vy: 0 };
    const to = { x: 1100, y: 500 };
    let fastest = 0;
    for (let i = 0; i < 240; i++) {
      body = mindful.ride(body, to, 1 / 60);
      fastest = Math.max(fastest, Math.hypot(body.vx, body.vy));
      expect(body.x).toBeLessThan(to.x + 40);
    }
    expect(mindful.hasArrived(body, to)).toBe(true);
    expect(fastest).toBeGreaterThan(700);
    expect(fastest).toBeLessThanOrEqual(1500.01);
    const slept = mindful.ride({ x: 0, y: 0, vx: 0, vy: 0 }, to, 45);
    expect(Math.hypot(slept.x, slept.y)).toBeLessThan(160);
  });
});

describe("the companion's pictures", () => {
  const ASSETS = join(ROOT, "packages/shared/assets/mascot/companion");
  const landing = read("src/components/Landing.astro");
  const tour = read("src/components/landing/Tour.astro");
  const component = read("src/components/landing/Companion.astro");

  test("every chapter of the page has its role, and every role its pictures, both ways round where it rides", () => {
    const chapters = [...`${landing}${tour}`.matchAll(/data-role="(\w+)"/g)].map((match) => match[1]!);
    expect(new Set(chapters)).toEqual(new Set(Object.keys(ROLES)));
    const names = new Set([...Object.values(ROLES).flatMap((role) => [role.ride, role.rest]), "asleep", "startled"]);
    for (const { ride } of Object.values(ROLES)) expect(TURNS).toContain(ride);
    for (const name of [...names].flatMap((each) => [fileOf(each, 1), fileOf(each, -1)])) {
      expect({ name, there: existsSync(join(ASSETS, `${name}.webp`)) }).toEqual({ name, there: true });
      expect(component).toContain(`from '@brand/mascot/companion/${name}.webp';`);
    }
    expect(roleOf(undefined)).toBe(ROLES.hero!);
    expect(roleOf("nowhere")).toBe(ROLES.hero!);
  });

  test("a large picture of the cat is a place it leaves for its scooter, or there would be two of it", () => {
    const mascots = new Set([...landing.matchAll(/^import (\w+) from '@brand\/mascot\//gm)].map((found) => found[1]));
    const pictures = [...landing.matchAll(/<img ([^>]*)src=\{(\w+)\.src\}([^>]*)>/g)].filter(([, , name]) => mascots.has(name));
    // The one in the page's bar is a sign, and the hero's stands in its place with the scooter's dust around it.
    expect(pictures.map(([, before, name, after]) => [name, before!.includes("data-place") || (/height="40"/.test(after!) ? "a sign" : "")])).toEqual([
      ["head", "a sign"], ["heroCat", ""], ["delivery", true], ["laptop", true], ["pointing", true], ["sleeping", true],
    ]);
    expect(landing).toMatch(/<div class="hero-ride" data-hero-ride data-place="dozes">(?:(?!<\/div>)[\s\S])*<img class="hero-cat"/);
    expect(tour.match(/<img [^>]*src=\{tab\.pose\.src\}/g)!.map((tag) => tag.includes('data-place="works"'))).toEqual([true]);
  });

  test("where the cat is in a chapter's picture is where `data-cat` says: it leaves and comes back without a jump", () => {
    /** Each picture's import, the element that shows it, and the part of it that is the cat. */
    const shown = [landing, read("src/components/play/Game.astro")].flatMap((page) =>
      [...page.matchAll(/<img class="([\w-]+)"[^>]*data-place data-cat="([\d. ]+)" src=\{(\w+)\.src\}/g)].map((match) => ({
        file: new RegExp(`import ${match[3]} from '@brand/([^']+)';`).exec(page)![1]!,
        says: match[2]!.split(" ").map(Number),
      })),
    );
    expect(shown.map(({ file }) => file).sort()).toEqual(["mascot/companion/hello.webp", "mascot/riding/08-delivery.webp", "mascot/standing/05-laptop.webp", "mascot/standing/06-sleeping.webp", "mascot/standing/10-pointing.webp"]);
    // The cat is the largest thing drawn: the sparks and the letters of its sleep beside it are not it.
    const measure = `
      const sharp = (await import("sharp")).default;
      const { drawnParts } = await import("./scripts/cut-out.ts");
      for (const file of ${JSON.stringify(shown.map(({ file }) => join(ROOT, "packages/shared/assets", file)))}) {
        const { data, info: { width, height } } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const cat = drawnParts({ rgba: data, width, height }).sort((a, b) => b.area - a.area)[0];
        console.log(JSON.stringify([cat.x0 / width, cat.y0 / height, (cat.x1 - cat.x0) / width, (cat.y1 - cat.y0) / height]));
      }`;
    const run = spawnSync(process.execPath, ["-e", measure], { cwd: SITE, encoding: "utf8" });
    expect(run.stderr).toBe("");
    const boxes = run.stdout.trim().split("\n").map((line) => JSON.parse(line) as number[]);
    for (const [i, { file, says }] of shown.entries()) {
      const off = says.map((part, k) => Math.abs(part - boxes[i]![k]!));
      expect({ file, off: off.filter((far) => far > 0.03) }).toEqual({ file, off: [] });
    }
  });

  test("nothing of it is fetched before the reader's first move, and it is in nobody's way", () => {
    const [markup = "", script = ""] = component.split("---").slice(2).join("---").split("<script>");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toMatch(/<img|url\(|src=/);
    expect(component).toContain("pointer-events: none;");
    // The two drivers are chunks of their own, asked for by `settle`, which waits for the first move.
    expect(script).toContain("await import('../../companion/drive.mjs')");
    expect(script).toContain("await import('../../companion/road.mjs')");
    expect(script).not.toMatch(/^\s*import .*(?:drive|road)\.mjs/m);
    expect(script).toContain("const settle = () => void send(!moved || playing || calm.matches || !catIsOn() ? null : mouse.matches ? 'mouse' : 'finger');");
    // Both are settings of the device, which may change in the middle of a visit.
    expect(script).toContain("for (const asked of [mouse, calm]) asked.addEventListener('change', settle);");
    // And a chapter's picture is empty only where the cat that left it is drawn: not on paper, nor with less motion.
    expect(component.match(/\.is-away\b/g)).toHaveLength(1);
    expect(component).toMatch(/@media screen and \(prefers-reduced-motion: no-preference\) \{\s*:global\(\.is-away\) \{/);
  });
});

describe("one companion at a time", () => {
  type Mate = { start: () => void; stop: () => void };
  type Send = (wanted: string | null) => Promise<void>;
  /** Mates that arrive when the test says so, and who of them is out. */
  async function gate() {
    const { oneAtATime } = (await import(join(SITE, "src/companion/turns.mjs"))) as { oneAtATime: (fetch: (kind: string) => Promise<Mate>) => Send };
    const out: string[] = [];
    const asked: string[] = [];
    const doors: Array<() => void> = [];
    const send = oneAtATime((kind) => {
      const name = `${kind} ${asked.push(kind)}`;
      return new Promise((come) => doors.push(() => come({ start: () => void out.push(name), stop: () => void out.splice(out.indexOf(name), 1) })));
    });
    return { send, out, asked, doors };
  }

  test("off and on again while it is fetched, one comes out, and it goes when it is told to", async () => {
    for (const order of [[0, 1], [1, 0]]) {
      const { send, out, doors } = await gate();
      const sent = [send("mouse"), send(null), send("mouse")];
      for (const i of order) doors[i]!();
      await Promise.all(sent);
      expect([order, out]).toEqual([order, ["mouse 2"]]);
      await send(null);
      expect(out).toEqual([]);
    }
  });

  test("told off before it is there, it does not come", async () => {
    const { send, out, doors } = await gate();
    const sent = [send("mouse"), send(null)];
    doors[0]!();
    await Promise.all(sent);
    expect(out).toEqual([]);
  });

  test("a finger for the mouse: the one goes in before the other is asked for, and is asked for once", async () => {
    const { send, out, asked, doors } = await gate();
    const first = send("mouse");
    doors[0]!();
    await first;
    await send("mouse");
    expect([asked, out]).toEqual([["mouse"], ["mouse 1"]]);
    const second = send("finger");
    expect(out).toEqual([]);
    doors[1]!();
    await second;
    expect([asked, out]).toEqual([["mouse", "finger"], ["finger 2"]]);
  });
});

describe("the manual's corner", () => {
  const globals = borrowedGlobals();
  afterEach(() => globals.giveBack());

  // A window of 1280 by 800, as it was measured: the cat's element, with the air above its ears, and its switch.
  const CAT: Box = { x: 1160, y: 637, w: 96, h: 159 };
  const BESIDE: Box = { x: 1116, y: 752, w: 36, h: 36 };
  const OUTERMOST: Box = { ...BESIDE, x: 1220 };
  const line = (y: number, to: number): Box => ({ x: 1005, y, w: to - 1005, h: 15 });

  /** What the page is told of its corner, asked once for each set of lines: the switch goes where the last answer puts it. */
  function corner(asks: Box[][], { scrolls = false, control = true } = {}): string[] {
    const dataset: Record<string, string> = {};
    globals.borrow({ document: { documentElement: { dataset } } });
    const measured = (box: () => Box) => ({ left: box().x, top: box().y, width: box().w, height: box().h });
    let lines: Box[] = [];
    const list = { querySelectorAll: () => lines.map((box) => ({ getClientRects: () => [measured(() => box)] })), scrollHeight: scrolls ? 900 : 800, clientHeight: 800 };
    const cat = { getBoundingClientRect: () => measured(() => CAT), querySelector: () => ({ viewBox: { baseVal: { y: -130, height: 610 } } }) };
    const its = { getBoundingClientRect: () => measured(() => (dataset.corner === "taken" ? OUTERMOST : BESIDE)) };
    return asks.map((now) => {
      lines = now;
      settleCorner(list, cat, control ? its : null);
      return dataset.corner!;
    });
  }

  test("it is the cat's where the list ends above it, or its lines beside it are short", () => {
    expect(corner([[]])).toEqual(["free"]);
    expect(corner([[line(300, 1250), line(600, 1250)]])).toEqual(["free"]);
    // The air above its ears is for the hop: a line there is not under it.
    expect(corner([[line(645, 1250)]])).toEqual(["free"]);
    expect(corner([[line(700, 1145), line(760, 1105)]])).toEqual(["free"]);
  });

  test("a line that reaches the cat, or only its switch, takes it", () => {
    expect(corner([[line(300, 1100), line(680, 1190), line(700, 1100)]])).toEqual(["taken"]);
    expect(corner([[line(780, 1190)]])).toEqual(["taken"]);
    expect(corner([[line(760, 1130)]])).toEqual(["taken"]);
    // Nor does either lean on a word that ends just short of it.
    expect(corner([[line(700, 1157)]])).toEqual(["taken"]);
    // With less motion asked for there is no switch to stand on a line.
    expect(corner([[line(760, 1130)]], { control: false })).toEqual(["free"]);
  });

  test("so does a list longer than the window, whose lines pass through as it is scrolled", () => {
    expect(corner([[line(300, 1100)]], { scrolls: true })).toEqual(["taken"]);
  });

  test("each answer is its own: the same for the same words, and the cat's again once they have left", () => {
    // By the second ask the switch has gone to the outermost corner: it is measured where it stands by the cat.
    const reached = [line(760, 1130)];
    expect(corner([reached, reached, [line(300, 1130)], reached])).toEqual(["taken", "taken", "free", "taken"]);
  });

  test("the cat goes under the edge, in no click's way, and its switch to the outermost corner", () => {
    const styles = Object.fromEntries(["DocsCat", "CatSwitch"].map((name) => [name, /<style>([\s\S]*)<\/style>/.exec(read(`src/components/${name}.astro`))![1]!]));
    expect(styles.DocsCat).toMatch(/html\[data-corner='taken'\]\) \.docs-cat \{\s*pointer-events: none;\s*\}/);
    const under = /html\[data-corner='taken'\]\) \.docs-cat :global\(svg\) \{\s*translate: (\S+) (\d+)%;\s*\}/.exec(styles.DocsCat!)!;
    expect(Number(under[2])).toBeGreaterThan(102);
    expect(styles.CatSwitch).toMatch(/html\[data-cat='off'\]\) \.cat-switch\.in-docs,\s*:global\(html\[data-corner='taken'\]\) \.cat-switch\.in-docs \{\s*right: 1\.5rem;/);
    // It comes up to be glad for exactly as long as it is, from where it went and back.
    const script = read("src/components/DocsCat.astro");
    const glad = Number(/classList\.remove\('is-glad'\), (\d+)\)/.exec(script)![1]);
    expect(Number(/\.is-glad :global\(svg\) \{ animation: dc-peek ([\d.]+)s/.exec(styles.DocsCat!)![1]) * 1000).toBe(glad);
    expect(styles.DocsCat).toContain(`0%, 100% { translate: ${under[1]} ${under[2]}%; }`);
  });

  test("the list is found: the column it is in still has the name the framework gives it", () => {
    // Renamed there, nothing would be measured and the cat would stand on the words again, without an error.
    const asked = /const list = document\.querySelector\('\.([\w-]+)'\);/.exec(read("src/components/DocsCat.astro"))![1]!;
    const framework = (file: string) => readFileSync(join(SITE, "node_modules/@astrojs/starlight/dist", file), "utf8");
    expect(framework("components/TwoColumnContent.astro")).toContain(`<div class="${asked}">`);
    expect(framework("components-internals/TableOfContents/TableOfContentsList.astro")).toMatch(/<a href=\{'#' \+ heading\.slug\}>\s*<span>/);
  });
});

describe("the switch over the cat", () => {
  const globals = borrowedGlobals();
  afterEach(() => globals.giveBack());
  /** A browser as far as the choice needs one. */
  function browser(storage: Partial<Storage>) {
    const told: boolean[] = [];
    const dataset: Record<string, string> = {};
    const document = { documentElement: { dataset }, dispatchEvent: (event: CustomEvent<{ on: boolean }>) => told.push(event.detail.on) };
    globals.borrow({ localStorage: storage, document });
    return { told, dataset };
  }
  const kept = () => {
    const map = new Map<string, string>();
    return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key), map };
  };
  type Choice = { catIsOn: () => boolean; heroIsBy: () => boolean; setCat: (on: boolean) => void };
  /** The module as a page loads it: a query makes it a fresh one. */
  const load = (page: string) => import(`${join(SITE, "src/companion/choice.mjs")}?${page}`) as Promise<Choice>;

  test("it is on until turned off, and the next page remembers", async () => {
    const storage = kept();
    const page = browser(storage);
    const first = await load("first");
    expect(first.catIsOn()).toBe(true);
    first.setCat(false);
    expect(first.catIsOn()).toBe(false);
    expect(page.dataset.cat).toBe("off");
    expect((await load("second")).catIsOn()).toBe(false);
    first.setCat(true);
    expect(page.told).toEqual([false, true]);
    // Nothing is left behind for the usual case.
    expect(storage.map.size).toBe(0);
    expect((await load("third")).catIsOn()).toBe(true);
  });

  test("a browser that keeps nothing still turns it off for the page", async () => {
    const refuse = () => {
      throw new Error("denied");
    };
    browser({ getItem: refuse, setItem: refuse, removeItem: refuse });
    const choice = await load("private");
    expect(choice.catIsOn()).toBe(true);
    choice.setCat(false);
    expect(choice.catIsOn()).toBe(false);
    choice.setCat(true);
    expect(choice.catIsOn()).toBe(true);
  });

  test("one switch, named, on the landing page and by the docs' cat, and drawn only where that cat is", () => {
    const control = read("src/components/CatSwitch.astro");
    const docs = read("src/components/DocsCat.astro");
    expect(control).toContain('<button type="button" role="switch" aria-checked="true" aria-label={t.name}');
    // With no script there is nothing to turn off: it is hidden until its script says otherwise.
    expect(control).toMatch(/ hidden>\n/);
    // It is on every page, so its words in the search would make each of them an answer to "cat".
    expect(control).toContain(" data-cat-switch data-pagefind-ignore ");
    expect(control).toContain("button.hidden = calm.matches;");
    expect(control).toContain("calm.addEventListener('change', show);");
    expect(read("src/components/Landing.astro")).toContain("<CatSwitch locale={locale} />");
    expect(docs).toContain("<CatSwitch locale={Astro.locals.starlightRoute.lang} docs />");
    const room = /const ROOM = '([^']+)';/.exec(docs)![1]!;
    expect(control).toContain(`@media ${room} {\n    .cat-switch.in-docs:not([hidden]) {`);
    // Off, the corner cat's pieces are not even fetched.
    expect(docs).toContain("if (!room.matches || !waiting || !catIsOn()) return;");
  });

  test("in a narrow window it comes when the cat does, once the hero has gone by", async () => {
    const { heroIsBy } = await load("hero");
    const at = (scrollY: number, innerHeight = 735) => {
      globals.borrow({ window: { scrollY, innerHeight } });
      return heroIsBy();
    };
    // At the first sight the hero's own button is in that corner; by the time that has gone up, half a window has.
    expect([0, 1, 367].map((y) => at(y))).toEqual([false, false, false]);
    expect([515, 735, 9000].map((y) => at(y))).toEqual([true, true, true]);
    expect(read("src/companion/road.mjs")).toContain("root.classList.toggle('is-out', heroIsBy() && ");

    const control = read("src/components/CatSwitch.astro");
    expect(control).toContain("const early = () => button.classList.toggle('is-early', !heroIsBy());");
    // Asked at once, and again whenever the page moves or the window changes.
    expect(control).toMatch(/early\(\);\s+window\.addEventListener\('scroll', early, \{ passive: true \}\);\s+window\.addEventListener\('resize', early\);/);
    // Only there: with a mouse the cat is out in the hero too, and a wide window's corner is free.
    const [wide, narrow] = control.split("@media (max-width: 47.99rem) {");
    expect(wide).not.toContain(".is-early");
    expect(narrow).toMatch(/\.cat-switch\.is-early:not\(:focus-visible\) \{\s*opacity: 0;\s*visibility: hidden;\s*\}/);
  });

  test("its words are there in both languages", async () => {
    const { catCopy } = (await import(join(SITE, "src/i18n/cat.mjs"))) as { catCopy: (locale?: string) => Record<string, string> };
    expect(Object.keys(catCopy("id"))).toEqual(Object.keys(catCopy("en")));
    for (const locale of ["en", "id"]) for (const words of Object.values(catCopy(locale))) expect(words.length).toBeGreaterThan(5);
    expect(catCopy("id").on).not.toBe(catCopy("en").on!);
  });
});
