/**
 * The cat that comes along with the reader: on its road at the landing page's foot, in the manual's corner, and after
 * the pointer once it was clicked.
 *
 * What it promises is said in its rules, which are plain modules, so it is held to them here without a browser:
 *
 * - out with the pointer it never stops on a link, a button or a line of text, nor under the hand;
 * - it follows, parks, falls asleep and wakes in that order, and holds still for a hand that comes to click it;
 * - what it throws goes to bare ground only, and what can be pressed keeps its click;
 * - it says that it can be clicked a few times in a visit, and once to a reader who knows;
 * - a reader who asked for less motion has no companion at all, and one is out at a time;
 * - at rest in the manual's corner it stands on no word there either.
 *
 * And its pictures are files named in a table and a media query is written twice: none of these fails a build when it
 * stops agreeing with the other half. Where it meets a page that changes under it is `site-companion-page.test.ts`'s.
 */

import { afterEach, describe, expect, test } from "bun:test";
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
  pointer: Point;
  moved: number;
  settled: boolean;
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
  STILL: number;
  SLEEP_AFTER: number;
  WAKE_FOR: number;
  called: (now: number) => Mind;
  sentBack: (now: number) => Mind;
  startled: (mind: Mind, now: number) => Mind;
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
  ROLES: Record<string, { ride: string; rest: string; throws: string }>;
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

describe("what the companion does, out with the pointer", () => {
  const HEADLINE: Box = { x: 380, y: 150, w: 520, h: 240 };
  const FOOT: Body = { x: 640, y: 750, vx: 0, vy: 0 };

  /** The page with a cat clicked at its foot, run at sixty frames a second: `hand` is where the pointer is at each moment. */
  function stroll(page: { hand: (ms: number) => Point; taken?: Box[] | ((ms: number) => Box[]); until: number }) {
    let mind = mindful.called(0);
    let body = FOOT;
    let [moved, last] = [0, page.hand(0)];
    const diary: Array<{ at: number; doing: string }> = [{ at: 0, doing: mind.doing }];
    for (let now = 0; now <= page.until; now += 1000 / 60) {
      const pointer = page.hand(now);
      if (pointer.x !== last.x || pointer.y !== last.y) moved = now;
      last = pointer;
      const cat = { x: body.x - SIZE.w / 2, y: body.y - SIZE.h / 2, ...SIZE };
      const taken = typeof page.taken === "function" ? page.taken(now) : (page.taken ?? [HEADLINE]);
      const goal = mind.doing === "following" ? mindful.beside(pointer, cat, VIEW) : mind.doing === "gone" ? { x: -SIZE.w, y: body.y } : mind.spot ? middleOf(mind.spot) : body;
      const before = mind.doing;
      mind = mindful.think(mind, {
        now, pointer, moved, cat,
        settled: true,
        seen: overlaps(cat, VIEW),
        crowded: !mindful.isRiding(mind) && taken.some((box) => overlaps(cat, box)),
        arrived: mindful.hasArrived(body, goal),
        spot: () => freeSpot({ pointer, size: SIZE, taken, view: VIEW, from: middleOf(cat) }),
      });
      if (mindful.isRiding(mind)) body = mindful.ride(body, goal, 1 / 60);
      if (mind.doing !== before) diary.push({ at: now, doing: mind.doing });
    }
    return { mind, body, diary, did: diary.map((entry) => entry.doing), when: (doing: string) => diary.find((entry) => entry.doing === doing)?.at ?? Infinity };
  }
  /** A hand that goes from one point to another between two moments, and rests before and after. */
  const hand = (a: Point, b: Point, from: number, to: number) => (ms: number) => {
    const t = Math.min(1, Math.max(0, (ms - from) / (to - from)));
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };

  test("clicked it follows, parks where nothing is written, and stays: resting never sends it home", () => {
    const trip = stroll({ hand: hand({ x: 640, y: 740 }, { x: 200, y: 600 }, 100, 900), until: 12_000 });
    expect(trip.did).toEqual(["following", "parking", "parked"]);
    // It is quick: beside the hand within a second and a half of its stopping.
    expect(trip.when("parked")).toBeLessThan(900 + mindful.STILL + 1500);
    expect(overlaps(trip.mind.spot!, HEADLINE)).toBe(false);
    // Off again after a hand that goes somewhere else.
    const on = stroll({ hand: (ms) => (ms < 4000 ? { x: 200, y: 600 } : hand({ x: 200, y: 600 }, { x: 1100, y: 500 }, 4000, 4700)(ms)), until: 9000 });
    expect(on.did).toEqual(["following", "parking", "parked", "following", "parking", "parked"]);
  });

  test("it holds still for a hand that comes to click it", () => {
    const to = { x: 420, y: 600 };
    const first = stroll({ hand: () => to, until: 3000 });
    expect(first.did.at(-1)).toBe("parked");
    const stood = middleOf(first.mind.spot!);
    const reached = stroll({ hand: (ms) => (ms < 3000 ? to : hand(to, stood, 3000, 3300)(ms)), until: 8000 });
    expect(reached.mind).toEqual(first.mind);
  });

  test("left alone it falls asleep where it stands, and starts when woken", () => {
    const rest = 25_000;
    const nap = stroll({ hand: hand({ x: 500, y: 600 }, { x: 1150, y: 480 }, rest, rest + 900), until: rest + 4000 });
    expect(nap.did.slice(0, 5)).toEqual(["following", "parking", "parked", "asleep", "waking"]);
    expect(nap.when("asleep") - nap.when("parked")).toBeGreaterThanOrEqual(mindful.SLEEP_AFTER - 20);
    expect(nap.when("waking")).toBeLessThan(rest + 60);
    expect(nap.did.at(-1)).toBe("parked");
  });

  test("words that come to where it stands make it move, and it stands still again", () => {
    const at = { x: 420, y: 600 };
    const { spot } = stroll({ hand: () => at, until: 3000 }).mind;
    const moved = stroll({ hand: () => at, taken: (ms) => (ms < 3000 ? [HEADLINE] : [HEADLINE, spot!]), until: 9000 });
    expect(moved.did).toEqual(["following", "parking", "parked", "parking", "parked"]);
    expect(overlaps(moved.mind.spot!, spot!)).toBe(false);
  });

  test("with no free ground it leaves the window, and comes back with the pointer", () => {
    const full = stroll({ taken: [VIEW], hand: () => ({ x: 640, y: 400 }), until: 3000 });
    expect(full.did).toEqual(["following", "gone"]);
    expect(overlaps({ x: full.body.x - 72, y: full.body.y - 60, ...SIZE }, VIEW)).toBe(false);
    const back = stroll({ taken: [VIEW], hand: hand({ x: 640, y: 400 }, { x: 900, y: 300 }, 2000, 2400), until: 2300 });
    expect(back.did).toEqual(["following", "gone", "following"]);
  });

  test("only standing can it be startled, and sent back it hears of nothing else", () => {
    const parked: Mind = { doing: "parked", since: 0, spot: { x: 0, y: 0, ...SIZE } };
    expect(mindful.startled(parked, 50)).toEqual({ ...parked, doing: "waking", since: 50 });
    for (const riding of [mindful.called(0), mindful.sentBack(0)]) expect(mindful.startled(riding, 50)).toBe(riding);
    const back = mindful.sentBack(10);
    const world = { now: 900, pointer: { x: 9, y: 9 }, moved: 890, settled: true, cat: { x: 700, y: 600, ...SIZE }, seen: true, crowded: true, arrived: true, spot: () => null };
    expect(mindful.think(back, world)).toBe(back);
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
  const component = read("src/components/Mate.astro");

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

  test("what it throws is drawn, one drawing for each name", () => {
    const drawn = [...component.matchAll(/data-thrown="(\w+)">/g)].map((match) => match[1]!);
    expect(new Set(drawn).size).toBe(drawn.length);
    expect([...new Set(Object.values(ROLES).map(({ throws }) => throws)), "burst"].sort()).toEqual([...drawn].sort());
  });

  test("nothing of it is fetched before the reader's first move, and it is in nobody's way", () => {
    const markup = component.split("---").slice(2).join("---").split("<style>")[0]!;
    expect(markup).toContain('<div class="mates" aria-hidden="true"');
    expect(markup).not.toMatch(/<img|url\(|src=|<button|tabindex/);
    // It takes a click on itself alone, and only while it stands.
    expect(component).toContain("pointer-events: none;");
    expect(component.match(/pointer-events: auto;/g)).toHaveLength(1);
    expect(component).toMatch(/\.mates\.is-standing \.mate-hit \{\s*pointer-events: auto;/);
    // What moves it are chunks of their own, asked for by `allow`, which waits for the first move.
    const script = read("src/components/landing/Companion.astro").split("<script>")[1]!;
    expect(script).toContain("(await import('../../companion/road.mjs')).road(root, { signs: mouse.matches, back })");
    expect(read("src/companion/calls.mjs")).toContain("(await import('./drive.mjs')).drive(root, call)");
    for (const text of [script, read("src/companion/calls.mjs")]) expect(text).not.toMatch(/^\s*import .*(?:drive|road)\.mjs/m);
    expect(script).toContain("const settle = () => calls.allow(moved && !playing && !calm.matches);");
    // A setting of the device, which may change in the middle of a visit.
    expect(script).toContain("calm.addEventListener('change', settle);");
    expect(component).toMatch(/@media print, \(prefers-reduced-motion: reduce\) \{\s*\.mates \{\s*display: none;/);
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

  // A window of 1280 by 800: the cat's element, with the air above its ears, and the button that sends it back there.
  const CAT: Box = { x: 1160, y: 637, w: 96, h: 159 };
  const BUTTON: Box = { x: 1101, y: 748, w: 155, h: 40 };
  /** Where the corner is taken only the head is left of it. */
  const HEAD: Box = { ...BUTTON, x: 1216, w: 40 };
  const line = (y: number, to: number): Box => ({ x: 1005, y, w: to - 1005, h: 15 });

  /** What the page is told of its corner, asked once for each set of lines: the button is as wide as the last answer leaves it. */
  function corner(asks: Box[][], { scrolls = false, control = true } = {}): string[] {
    const dataset: Record<string, string> = {};
    globals.borrow({ document: { documentElement: { dataset } } });
    const measured = (box: () => Box) => ({ left: box().x, top: box().y, width: box().w, height: box().h });
    let lines: Box[] = [];
    const list = { querySelectorAll: () => lines.map((box) => ({ getClientRects: () => [measured(() => box)] })), scrollHeight: scrolls ? 900 : 800, clientHeight: 800 };
    const cat = { getBoundingClientRect: () => measured(() => CAT), querySelector: () => ({ viewBox: { baseVal: { y: -130, height: 610 } } }) };
    const its = { getBoundingClientRect: () => measured(() => (dataset.corner === "taken" ? HEAD : BUTTON)) };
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
    expect(corner([[line(700, 1145), line(730, 1090)]])).toEqual(["free"]);
  });

  test("a line that reaches the cat, or only its button, takes it", () => {
    expect(corner([[line(300, 1100), line(680, 1190), line(700, 1100)]])).toEqual(["taken"]);
    expect(corner([[line(780, 1190)]])).toEqual(["taken"]);
    expect(corner([[line(760, 1130)]])).toEqual(["taken"]);
    // Nor does either lean on a word that ends just short of it.
    expect(corner([[line(700, 1157)]])).toEqual(["taken"]);
    // With less motion asked for there is no button to stand on a line.
    expect(corner([[line(760, 1130)]], { control: false })).toEqual(["free"]);
  });

  test("so does a list longer than the window, whose lines pass through as it is scrolled", () => {
    expect(corner([[line(300, 1100)]], { scrolls: true })).toEqual(["taken"]);
  });

  test("each answer is its own: the same for the same words, and the cat's again once they have left", () => {
    // By the second ask the button is only a head: it is measured as wide as it is over a free corner.
    const reached = [line(760, 1130)];
    expect(corner([reached, reached, [line(300, 1130)], reached])).toEqual(["taken", "taken", "free", "taken"]);
  });

  test("the cat goes under the edge, in no click's way, and its head looks out in the outermost corner", () => {
    const [css, back] = ["DocsCat", "CatBack"].map((name) => /<style>([\s\S]*)<\/style>/.exec(read(`src/components/${name}.astro`))![1]!) as [string, string];
    expect(css).toMatch(/html\[data-corner='taken'\]\) \.docs-cat \{\s*pointer-events: none;\s*\}/);
    const under = /html\[data-corner='taken'\]\) \.docs-cat :global\(svg\) \{\s*translate: (\S+) (\d+)%;\s*\}/.exec(css)!;
    expect(Number(under[2])).toBeGreaterThan(102);
    expect(css).toMatch(/html\[data-corner='taken'\]\) \.docs-peek \{\s*display: block;/);
    // Its button there is the head alone, and still has its words for a screen reader.
    expect(back).toMatch(/html\[data-corner='taken'\]\) \.in-docs \.cat-back-says \{\s*position: absolute;\s*width: 1px;/);
    // It comes up to be glad for exactly as long as it is, from where it went and back.
    const script = read("src/components/DocsCat.astro");
    const glad = Number(/classList\.remove\('is-glad'\), (\d+)\)/.exec(script)![1]);
    expect(Number(/\.is-glad :global\(svg\) \{ animation: dc-peek ([\d.]+)s/.exec(css)![1]) * 1000).toBe(glad);
    expect(css).toContain(`0%, 100% { translate: ${under[1]} ${under[2]}%; }`);
  });

  test("out with the pointer it is not in the corner too, nor is its sign", () => {
    const css = read("src/components/DocsCat.astro");
    expect(css).toMatch(/html\[data-cat='out'\]\) \.docs-cat,\s*:global\(html\[data-cat='out'\]\) \.docs-cat :global\(\.cat-sign\),\s*:global\(html\[data-cat='out'\]\) \.docs-peek \{\s*visibility: hidden;/);
  });

  test("the list is found: the column it is in still has the name the framework gives it", () => {
    // Renamed there, nothing would be measured and the cat would stand on the words again, without an error.
    const asked = /const list = document\.querySelector\('\.([\w-]+)'\);/.exec(read("src/components/DocsCat.astro"))![1]!;
    const framework = (file: string) => readFileSync(join(SITE, "node_modules/@astrojs/starlight/dist", file), "utf8");
    expect(framework("components/TwoColumnContent.astro")).toContain(`<div class="${asked}">`);
    expect(framework("components-internals/TableOfContents/TableOfContentsList.astro")).toMatch(/<a href=\{'#' \+ heading\.slug\}>\s*<span>/);
  });
});

describe("the sign that it can be clicked, and the way back", () => {
  const globals = borrowedGlobals();
  afterEach(() => globals.giveBack());
  const store = () => {
    const map = new Map<string, string>();
    return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
  };
  type Signs = { maySign: (now: number) => boolean; signed: (now: number) => void; wasClicked: () => void };
  let pages = 0;
  /** The module as a page loads it: a query makes it a fresh one. */
  const load = () => import(`${join(SITE, "src/companion/signs.mjs")}?page=${++pages}`) as Promise<Signs>;
  /** How often it holds its sign up on a page where the reader stops once a second for five minutes. */
  const times = (signs: Signs) => {
    let up = 0;
    for (let now = 0; now < 300_000; now += 1000) {
      if (!signs.maySign(now)) continue;
      signs.signed(now);
      up++;
    }
    return up;
  };

  test("a few times in a visit, never twice in a row, and the next page counts on", async () => {
    globals.borrow({ sessionStorage: store(), localStorage: store() });
    const first = await load();
    expect(first.maySign(0)).toBe(true);
    first.signed(0);
    expect(first.maySign(5000)).toBe(false);
    expect(first.maySign(20_000)).toBe(true);
    expect(times(await load())).toBe(2);
    expect(times(await load())).toBe(0);
  });

  test("once in a visit to a reader who clicked it before", async () => {
    const known = store();
    globals.borrow({ sessionStorage: store(), localStorage: known });
    (await load()).wasClicked();
    globals.borrow({ sessionStorage: store(), localStorage: known });
    expect(times(await load())).toBe(1);
  });

  test("a browser that keeps nothing counts for the page", async () => {
    const refuse = () => {
      throw new Error("denied");
    };
    globals.borrow({ sessionStorage: { getItem: refuse, setItem: refuse }, localStorage: { getItem: refuse, setItem: refuse } });
    expect(times(await load())).toBe(3);
    const signs = await load();
    signs.signed(0);
    signs.wasClicked();
    expect(signs.maySign(60_000)).toBe(false);
  });

  test("the way back is a button with its words, there only while the cat is out, and none without it", () => {
    const back = read("src/components/CatBack.astro");
    expect(back).toMatch(/<button type="button" [^>]*data-cat-back data-pagefind-ignore hidden>/);
    expect(back).toMatch(/\.cat-back\[hidden\] \{\s*visibility: hidden;/);
    expect(back).toMatch(/@media print, \(prefers-reduced-motion: reduce\) \{\s*\.cat-back \{\s*display: none;/);
    // It is on every page, so the words round the cat would make each of them an answer in the search.
    expect(read("src/components/CatSign.astro")).toContain('<span class="cat-sign" data-pagefind-ignore>');
    const docs = read("src/components/DocsCat.astro");
    expect(docs).toContain("<CatBack locale={locale} docs />");
    expect(read("src/components/landing/Companion.astro")).toContain("<CatBack locale={locale} />");
    const room = /const ROOM = '([^']+)';/.exec(docs)![1]!;
    expect(back).toContain(`@media ${room} {\n    .cat-back.in-docs {`);
  });

  test("its words are there in both languages", async () => {
    const { catCopy } = (await import(join(SITE, "src/i18n/cat.mjs"))) as { catCopy: (locale?: string) => Record<string, string> };
    expect(Object.keys(catCopy("id"))).toEqual(Object.keys(catCopy("en")));
    for (const locale of ["en", "id"]) for (const words of Object.values(catCopy(locale))) expect(words.length).toBeGreaterThan(5);
    for (const key of Object.keys(catCopy("en"))) expect(catCopy("id")[key]).not.toBe(catCopy("en")[key]);
  });
});
