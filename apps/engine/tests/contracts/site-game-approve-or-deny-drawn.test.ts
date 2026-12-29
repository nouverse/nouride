/**
 * What is seen and heard of Approve or Deny around its card (`games/approve-or-deny/scene.mjs`, `poster.mjs`,
 * `sounds.mjs`): the cat that asks and what it does with the answer, the servers a mistake burns, and the night.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";
import { drawnIn } from "./site-games/cut.ts";
import { MAY_TAKE, SITE } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);
const globals = borrowedGlobals();
afterEach(() => globals.giveBack());
const load = async <T>(file: string) => (await import(join(SITE, "src/games", file))) as T;

type Mode = "comes" | "asks" | "goes" | "tells" | "lost" | "won";
interface Run {
  mode: Mode;
  since: number;
  long: number;
  answer: boolean | null;
  servers: number;
  points: number;
  at: number;
  line: number[];
  deck: ReadonlyArray<{ ok: boolean; pose: string }>;
}
interface Scene {
  fit: () => void;
  behind: (card: { left: number; top: number; width: number }) => void;
  show: (happened: string[], run: Run) => void;
  draw: (run: Run, seconds: number, now: number, dark: number, gloom: number) => void;
}
type View = { left: number; top: number; w: number; h: number; k: number; scale: number };
type Place = { x: number; y: number };
const { deck } = await load<{ deck: Run["deck"] }>("approve-or-deny/cards.en.mjs");
const { newRun, SERVERS } = await load<{ newRun: (deck: Run["deck"], seen: Set<number>, seed: number) => Run; SERVERS: number }>("approve-or-deny/rules.mjs");
const { ACROSS, CAT, CELL, POSES, standsBy } = await load<{
  ACROSS: number;
  CAT: { w: number; h: number; chin: Place; waits: number };
  CELL: { w: number; h: number };
  POSES: Record<"asks" | "glad" | "sad", readonly string[]>;
  standsBy: (card: { left: number; top: number; width: number }, view: View) => Place;
}>("approve-or-deny/cat.mjs");
const { DEEP, LONGEST, TALL, WIDE } = await load<Record<"DEEP" | "LONGEST" | "TALL" | "WIDE", number>>("approve-or-deny/office.mjs");

/** How a stage of so many pixels shows the office, as the game fits it. */
function viewOf(w: number, h: number): View {
  const scale = Math.min(w / WIDE, h / TALL);
  const view = { left: 0, top: 0, w: w / scale, h: h / scale, k: scale, scale };
  return { ...view, left: -view.w / 2, top: DEEP - view.h };
}

/** The scene on a canvas that says what was drawn on it last: which pose and where, the flames, what was written, and how dark a sheet was laid over the office before the cat, and how many it was drawn from. */
async function shownOn(view: View, calm = false) {
  const last = { pose: "", x: 0, y: 0, flames: 0, texts: [] as string[], gloom: 0, order: [] as string[], sheets: 0 };
  let alpha = 1;
  const knows: Record<string, unknown> = {
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage(picture: { strip?: "asks" | "glad" | "sad" }, ...at: number[]) {
      if (!picture.strip) return void last.sheets++;
      const [x = 0, y = 0, , , left = 0, top = 0] = at;
      Object.assign(last, { pose: POSES[picture.strip][(y / CELL.h) * ACROSS + x / CELL.w], x: left, y: top });
      last.order.push("cat");
    },
    fillText: (text: string) => void last.texts.push(text),
  };
  const pen = new Proxy(knows, {
    get: (own, key: string) => own[key] ?? (() => {}),
    set(own, key: string, value) {
      if (key === "globalAlpha") alpha = value as number;
      if (key === "fillStyle" && value === "#ffd98a") last.flames++;
      // The one colour that is not the town's: a sheet of night over the office.
      if (key === "fillStyle" && value === "#0b0913") last.order.push("gloom"), (last.gloom = alpha);
      own[key] = value;
      return true;
    },
  });
  const ahead = new Proxy({} as Record<string, unknown>, { get: (own, key: string) => own[key] ?? (key === "createLinearGradient" ? knows[key] : () => {}), set: () => true });
  globals.borrow({ document: { createElement: () => ({ getContext: () => ahead }) } });
  const { createScene } = await load<{ createScene: (on: object, pictures: object, calm: boolean) => Scene }>("approve-or-deny/scene.mjs");
  const scene = createScene({ pen, view }, { asks: { strip: "asks" }, glad: { strip: "glad" }, sad: { strip: "sad" } }, calm);
  scene.fit();
  return {
    ...scene,
    draw(run: Run, seconds = 1 / 60, now = 0, dark = 0, gloom = 0) {
      Object.assign(last, { pose: "", flames: 0, texts: [], gloom: 0, order: [], sheets: 0 });
      scene.draw(run, seconds, now, dark, gloom);
      return { ...last };
    },
  };
}

const shift = () => newRun(deck, new Set(), 1);
/** A shift that is at a certain point, its card the one there is. */
const at = (mode: Mode, answer: boolean | null = null, more: Partial<Run> = {}): Run => ({ ...shift(), mode, answer, since: 0.1, long: 1, ...more });
const okOf = (run: Run) => deck[run.line[run.at]!]!.ok;
const PHONE = viewOf(390, 432);

describe("the cat that asks", () => {
  test("asks as its card has it, does what it was told, and looks at what came of a mistake", async () => {
    const scene = await shownOn(PHONE, true);
    const pose = (run: Run) => scene.draw(run).pose;
    for (const mode of ["comes", "asks"] as const) {
      for (const card of [0, 4, 9]) {
        const run = at(mode, null, { at: card });
        expect([mode, card, pose(run)]).toEqual([mode, card, deck[run.line[card]!]!.pose]);
      }
    }
    // One of each to be found in a shift, whichever is first in it.
    const run = shift();
    const [yes, no] = [true, false].map((ok) => run.line.findIndex((place) => deck[place]!.ok === ok));
    expect([pose(at("goes", true, { at: yes! })), pose(at("goes", false, { at: no! }))]).toEqual(["thumbs", "shield"]);
    for (const mode of ["goes", "tells", "lost"] as const) {
      expect([mode, pose(at(mode, false, { at: yes! })), pose(at(mode, true, { at: no! })), pose(at(mode, null))]).toEqual([mode, "error", "error", "late"]);
    }
    expect(pose(at("won", okOf(run)))).toBe("trophy");
  });

  test("looks over the card wherever that lies, or stands beside one with no room over it, and is always on the stage", () => {
    // Stages and cards as browsers lay them out: a phone, two small ones, one held sideways, and a laptop.
    const stages = [[390, 432, 16, 124, 358], [360, 392, 16, 140, 328], [320, 366, 16, 114, 288], [740, 272, 186, 12, 368], [1219, 512, 396, 192, 426]] as const;
    for (const [w, h, left, top, width] of stages) {
      const view = viewOf(w, h);
      const { x, y } = standsBy({ left, top, width }, view);
      const chin = { x: (x - view.left) * view.scale, y: (y - view.top) * view.scale };
      const [ears, cheek] = [84 * view.scale, 74 * view.scale];
      expect([w, h, chin.y - ears >= -0.01, chin.x - cheek >= -0.01, chin.x + cheek <= w]).toEqual([w, h, true, true, true]);
      const over = chin.y <= top && Math.abs(chin.x - (left + width / 2)) < 0.01;
      const beside = chin.x + cheek <= left + 1;
      expect([w, h, over || beside]).toEqual([w, h, true]);
      expect([w, h, over]).toEqual([w, h, h > 300]);
    }
  });

  test("goes there by itself, and is there at once for a reader who asked for less motion, for whom it does not hop either", async () => {
    for (const calm of [false, true]) {
      const scene = await shownOn(PHONE, calm);
      const run = at("asks");
      const before = scene.draw(run);
      scene.behind({ left: 16, top: 124, width: 358 });
      const first = scene.draw(run);
      let there = first;
      for (let i = 0; i < 90; i++) there = scene.draw(run);
      expect([calm, before.y - first.y > 0, Math.abs(first.y - there.y) < 0.01]).toEqual([calm, true, calm]);
      scene.show(["approved"], { ...run, points: 20 });
      const heights = Array.from({ length: 12 }, (_, i) => scene.draw(at("goes", true), 1 / 60, i / 60).y);
      expect([calm, Math.max(...heights) - Math.min(...heights) > 3]).toEqual([calm, !calm]);
    }
  });

  test("has beside it what an answer was worth, for a moment", async () => {
    const scene = await shownOn(PHONE);
    scene.show(["comes"], at("comes"));
    scene.show(["approved"], at("goes", true, { points: 17 }));
    expect(scene.draw(at("goes", true)).texts).toEqual(["+17"]);
    scene.show(["denied"], at("goes", false, { points: 37 }));
    expect(scene.draw(at("goes", false)).texts).toEqual(["+17", "+20"]);
    expect(scene.draw(at("asks"), 1).texts).toEqual([]);
    scene.show(["wrong"], at("goes", true, { points: 37 }));
    expect(scene.draw(at("goes", true)).texts).toEqual([]);
  });

  test("has every pose in its strip, down to under the edge it looks over", () => {
    // In the office's units, how far the lowest of a pose is seen: as low as the edge, and the hop over that.
    const lowest = ((CAT.chin.y + CAT.waits + 7.5) / CAT.h) * CELL.h;
    for (const [strip, names] of Object.entries(POSES)) {
      const { size, cells } = drawnIn(`approve-or-deny/${strip}.webp`, CELL.w, CELL.h);
      const rows = Math.ceil(names.length / ACROSS);
      expect([strip, size]).toEqual([strip, [Math.min(names.length, ACROSS) * CELL.w, rows * CELL.h]]);
      for (const [i, name] of names.entries()) {
        const { left, right, top, bottom } = cells[i]!;
        expect([name, right - left > 180, left >= 0, right < CELL.w, top >= 0, bottom + 1 >= lowest]).toEqual([name, true, true, true, true, true]);
      }
    }
  });
});

describe("the servers", () => {
  test("burn one for each mistake, and the flames of the last come up with it", async () => {
    const scene = await shownOn(PHONE);
    for (let lost = 0; lost <= SERVERS; lost++) {
      const run = at(lost === SERVERS ? "lost" : "tells", false, { servers: SERVERS - lost });
      if (lost) scene.show([lost % 2 ? "wrong" : "late"], run);
      // Not there yet in the moment of the mistake, and all of it soon after.
      expect([lost, scene.draw(run, 0).flames]).toEqual([lost, Math.max(0, lost - 1)]);
      expect([lost, scene.draw(run, 0.5).flames]).toEqual([lost, lost]);
    }
  });
});

describe("the room", () => {
  type Box = { x: number; y: number; w: number; h: number };
  const holds = ({ x, y, w, h }: Box, at: Place) => at.x >= x && at.x <= x + w && at.y >= y && at.y <= y + h;

  test("is a wall with windows in it, and not a town with a cat before it: on no stage is a third of what is behind the desk outside", async () => {
    const [{ poster }, { WINDOWS, SILL, HEAD }] = [await load<{ poster: string }>("approve-or-deny/poster.mjs"), await load<{ WINDOWS: ReadonlyArray<[number, number]>; SILL: number; HEAD: number }>("approve-or-deny/office.mjs")];
    const walls: Box[] = [...poster.matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" fill="var\(--play-(?:room|floor)\)"/g)].map(([, x, y, w, h]) => ({ x: Number(x), y: Number(y), w: Number(w), h: Number(h) }));
    const inWindow = ({ x, y }: Place) => WINDOWS.some(([from, to]) => x > from && x < to) && y > -HEAD && y < -SILL;
    for (const [w, h] of [[390, 432], [740, 272], [768, 512], [1240, 512]] as const) {
      const view = viewOf(w, h);
      const spots = Array.from({ length: 60 * 30 }, (_, i) => ({ x: view.left + ((i % 60) + 0.5) * (view.w / 60), y: view.top + (Math.floor(i / 60) + 0.5) * (-view.top / 30) }));
      const open = spots.filter((at) => !walls.some((wall) => holds(wall, at)));
      expect([w, h, open.filter((at) => !inWindow(at))]).toEqual([w, h, []]);
      expect([w, h, open.length / spots.length < 1 / 3, open.length > 0]).toEqual([w, h, true, w > 600]);
    }
  });

  test("has the town drawn behind it only on a stage that shows a window", async () => {
    // The wall and the desk by day, and the hills and the houses where they are seen.
    expect([(await shownOn(PHONE)).draw(at("asks")).sheets, (await shownOn(viewOf(1240, 512))).draw(at("asks")).sheets]).toEqual([2, 4]);
  });
});

describe("the night", () => {
  test("on a page that is dark from the start lies over the office, and not over whoever asks in it", async () => {
    const scene = await shownOn(PHONE);
    expect(scene.draw(at("asks"), 0, 0, 1, 0).order).toEqual(["cat"]);
    const dark = scene.draw(at("asks"), 0, 0, 1, 0.45);
    expect([dark.gloom, dark.order]).toEqual([0.45, ["gloom", "cat"]]);
  });
});

describe("its first picture", () => {
  test("has a value for every colour it names, by day and by night, and is small", async () => {
    const [{ poster, before }, { DAY }] = [await load<{ poster: string; before: string }>("approve-or-deny/poster.mjs"), await load<{ DAY: object }>("shared/town.mjs")];
    const all = poster + before;
    const named = [...new Set([...all.matchAll(/var\(--play-(\w+)\)/g)].map((name) => name[1]!))];
    expect(named.length).toBeGreaterThan(12);
    expect(named.filter((name) => !(name in DAY))).toEqual([]);
    expect(all).not.toMatch(/NaN|undefined|Infinity/);
    // It is part of the page.
    expect(gzipSync(all).length).toBeLessThan(3000);
  });

  test("shows as much of the office as the widest stage does, and the cat where the game will draw it, behind the desk", async () => {
    const { waits, before } = await load<{ waits: { at: string; over: string; under: boolean }; before: string }>("approve-or-deny/poster.mjs");
    const scene = await shownOn(PHONE, true);
    const { x, y } = scene.draw(at("comes"));
    const units = (name: string) => Number(new RegExp(`${name}: calc\\((?:50cqw - )?([\\d.]+) \\* var\\(--u\\)\\)`).exec(waits.at)![1]);
    // From the middle of the stage, and from its foot, which is so deep under the edge of the desk.
    expect([-units("left"), units("width")]).toEqual([x, CAT.w]);
    expect(units("bottom")).toBeCloseTo(DEEP - (y + CAT.h), 5);
    expect(Number(/calc\((\d+) /.exec(waits.over)![1])).toBeGreaterThanOrEqual(DEEP + CAT.waits + CAT.chin.y);
    expect([waits.under, before.includes(`x="${-LONGEST / 2}" y="0" width="${LONGEST}"`)]).toEqual([true, true]);
    // The cat that waits is the one that asks first in the strip.
    expect(drawnIn("approve-or-deny/waiting.webp", CELL.w, CELL.h).size).toEqual([CELL.w, CELL.h]);
  });
});

describe("what is heard", () => {
  type Note = { from: number; to?: number; after?: number; loud: number; wave?: string };
  async function heard() {
    const notes: Note[] = [];
    let beat = 0;
    const speaker = { play: (note: Note) => void notes.push(note), beats: (_: number, each: (beat: number, after: number) => void) => each(beat++, 0) };
    const { createSounds } = await load<{ createSounds: (speaker: object) => { hear: (happened: string[]) => void; hum: (dark: number, hurries: boolean) => void } }>("approve-or-deny/sounds.mjs");
    const sounds = createSounds(speaker);
    return { ...sounds, of: (...happened: string[]) => (sounds.hear(happened), notes.splice(0)), beats: (count: number, dark: number, hurries: boolean) => (Array.from({ length: count }, () => sounds.hum(dark, hurries)), notes.splice(0)) };
  }

  test("a yes goes up and a no comes down, a mistake is lower than either, and every fifth right one in a row has more to it", async () => {
    const { of } = await heard();
    const tune = (notes: Note[]) => notes.filter(({ wave }) => !wave).map(({ from }) => from);
    const [yes, no] = [tune(of("approved")), tune(of("denied"))];
    expect([yes.length, yes[1]! > yes[0]!, no[1]! < no[0]!]).toEqual([2, true, true]);
    const wrong = of("wrong");
    expect(Math.max(...wrong.map(({ from }) => from))).toBeLessThan(Math.min(...yes, ...no));
    const rows = Array.from({ length: 10 }, () => of("approved").length);
    expect(rows).toEqual([3, 3, 3, 3, 6, 3, 3, 3, 3, 6]);
    expect([of("late").length, of("approved").length]).toEqual([2, 3]);
    expect([tune(of("lost")), tune(of("won"))].map((notes) => notes.at(-1)! > notes[0]!)).toEqual([false, true]);
  });

  test("a clock ticks over the tune only while the time runs short", async () => {
    const { beats } = await heard();
    const ticks = (notes: Note[]) => notes.filter(({ wave }) => wave === "square").length;
    expect([ticks(beats(16, 0, false)), ticks(beats(16, 1, true))]).toEqual([0, 16]);
  });
});
