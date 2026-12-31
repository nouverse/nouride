/**
 * A finished run of a game of the site, shown to somebody else: the picture of it, and the ways there are to hand it
 * over (`games/shared/share.mjs`, `games/shared/picture.mjs`, `components/games/share.mjs`).
 *
 * An app lays its own buttons over a picture, and what is under them nobody reads. A phone opens its own sheet in
 * answer to a press only, so the picture is a file before Share can be pressed. And nothing of this is fetched before
 * somebody asks for it.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join, posix } from "node:path";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";
import { eventually } from "../wait.ts";
import { type El, MAY_TAKE, SITE, openPage, read } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);

type Box = { x: number; y: number; w: number; h: number };
type Size = { id: string; width: number; height: number; read: { from: number; to: number }; score: { from: number; to: number }; box: Box; light: { x: number; y: number }; sticker?: Box };
type Says = { name: string; score: string; marks: string[]; dare: string };
type Copy = Record<"record" | "beat" | "again", string> & { sheet: Record<"copied" | "copy", string> & { sizes: object } };
type Given = { files: File[]; text?: string };
const load = async <T>(file: string) => (await import(join(SITE, "src", file))) as T;
const { ADDRESS, SIZES, handOver, nameOf, saysOf } = await load<{
  ADDRESS: string;
  SIZES: Size[];
  handOver: (browser: object, file: File, text: string) => Given | null;
  nameOf: (game: string, score: number, size: Size) => string;
  saysOf: (run: { name: string; score: number; record: boolean; feat: string }, words: Copy) => Says;
}>("games/shared/share.mjs");
const { drawWords } = await load<{ drawWords: (pen: object, size: Size, says: Says, dark: number) => void }>("games/shared/picture.mjs");
const { DAY, NIGHT, SKY } = await load<{ DAY: Record<string, string>; NIGHT: Record<string, string>; SKY: number }>("games/shared/town.mjs");
const { GAMES } = await load<{ GAMES: Array<{ id: string; name: Record<"en" | "id", string> }> }>("games/catalog.mjs");
const copy = await load<Record<"en" | "id", Copy>>("i18n/games.mjs");
/** One game's picture has words on it: what is asked there, and what is said around that. */
type Card = { ok: boolean; ask: string; oops: string };
type Cards = { deck: readonly Card[]; says: { did: Record<"approved" | "denied" | "late", string>; late: readonly string[] } };
const { deck: DECK, says: SAYS } = await load<Cards>("games/approve-or-deny/cards.en.mjs");
const LANGUAGES = ["en", "id"] as const;

const globals = borrowedGlobals();
afterEach(() => globals.giveBack());

/** At least as wide as the face is, as a part of its size: measured in a browser, for figures and for words. */
const wide = (text: string, letters: number) => [...text].reduce((sum, letter) => sum + (/\d/.test(letter) ? 0.58 : 0.51), 0) * letters;
type Mark = { left: number; right: number; top: number; bottom: number };
type Written = Mark & { text: string; letters: number; colour: string };

/** Writes on a pen that knows how large a word is, and says what came to stand where. */
function writtenOn(size: Size, says: Says, dark = 0) {
  const texts: Written[] = [];
  const pills: Mark[] = [];
  let letters = 0;
  let corners: Array<[number, number]> = [];
  const knows: Record<string | symbol, unknown> = {
    fillStyle: "",
    measureText: (text: string) => ({ width: wide(text, letters), actualBoundingBoxAscent: 0.7 * letters }),
    fillText: (text: string, x: number, foot: number) =>
      texts.push({ text, letters, colour: String(knows.fillStyle), left: x - wide(text, letters) / 2, right: x + wide(text, letters) / 2, top: foot - 0.73 * letters, bottom: foot + (/\D/.test(text) ? 0.23 : 0.02) * letters }),
    beginPath: () => (corners = []),
    arcTo: (x: number, y: number) => corners.push([x, y]),
    fill() {
      const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
      if (corners.length) pills.push({ left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) });
    },
  };
  const pen = new Proxy(knows, {
    get: (_, key) => knows[key] ?? (() => {}),
    set: (_, key, value) => ((knows[key] = value), key === "font" && (letters = Number(/([\d.]+)px/.exec(String(value))![1])), true),
  });
  drawWords(pen, size, says, dark);
  return { texts, pills };
}

/** How well one colour is read on another, from 1 to 21. */
function contrast(one: string, other: string) {
  const [a = 0, b = 0] = [one, other].map((colour) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  });
  return Math.max(a, b) / Math.min(a, b);
}
const mix = (from: string, to: string, part: number) => `#${[1, 3, 5].map((at) => Math.round(parseInt(from.slice(at, at + 2), 16) * (1 - part) + parseInt(to.slice(at, at + 2), 16) * part).toString(16).padStart(2, "0")).join("")}`;

describe("the picture of a finished run", () => {
  test("says the game, the score, what was special about it, and a dare", () => {
    for (const locale of LANGUAGES) {
      const words = copy[locale];
      const run = { name: "A Game", score: 0, record: false, feat: "" };
      expect(saysOf(run, words)).toEqual({ name: "A Game", score: "0", marks: [], dare: words.beat });
      expect(saysOf({ ...run, score: 5250, record: true }, words)).toEqual({ name: "A Game", score: "5250", marks: [words.record], dare: words.beat });
      expect(saysOf({ ...run, feat: "It is done!" }, words).marks).toEqual(["It is done!"]);
      expect(saysOf({ ...run, feat: "It is done!", record: true }, words).marks).toEqual([words.record, "It is done!"]);
      // Each size it comes in has a name to be picked by.
      expect([locale, Object.keys(words.sheet.sizes)]).toEqual([locale, SIZES.map(({ id }) => id)]);
    }
  });

  test("is as large as a story, a post and a square are, the story first", () => {
    expect(SIZES.map(({ id, width, height }) => [id, width, height])).toEqual([["story", 1080, 1920], ["post", 1080, 1350], ["square", 1080, 1080]]);
    // Over a story stands who posted it, and under it what one answers.
    const { read: free, sticker } = SIZES[0]!;
    expect([free.from >= 250, free.to <= 1920 - 340, sticker!.w >= 500, sticker!.h >= 120, sticker!.y + sticker!.h <= free.to]).toEqual([true, true, true, true, true]);
  });

  test("has all there is to read where no app lies over it, one under the other, and nothing larger than the score", async () => {
    for (const { id, name } of GAMES) {
      const own = await load<Record<"en" | "id", { why: Record<string, string> }>>(`games/${id}/words.mjs`);
      for (const locale of LANGUAGES) {
        for (const feat of ["", own[locale].why.won ?? ""]) {
          for (const record of [false, true]) {
            for (const score of [0, 7, 148, 5250, 999999]) {
              for (const size of SIZES) {
                const says = saysOf({ name: name[locale], score, record, feat }, copy[locale]);
                const { texts, pills } = writtenOn(size, says);
                const which = [id, locale, size.id, score, says.marks.length];
                expect([which, texts.map(({ text }) => text)]).toEqual([which, [says.name, says.score, ...says.marks, says.dare, ADDRESS]]);
                const out = [...texts, ...pills].filter(({ left, right, top, bottom }) => left < 79 || right > size.width - 79 || top < size.read.from || bottom > size.read.to);
                expect([which, out]).toEqual([which, []]);
                const { sticker } = size;
                if (sticker) expect([which, [...texts, ...pills].filter(({ bottom, top }) => bottom > sticker.y && top < sticker.y + sticker.h)]).toEqual([which, []]);
                // Name, score, marks, dare and address, each clear of the one over it.
                const [title, figures, ...rest] = texts;
                const rows = [title!, figures!, ...(says.marks.length ? [pills[0]!] : []), rest.at(-2)!, pills.at(-1)!];
                expect([which, rows.slice(1).filter(({ top }, i) => top < rows[i]!.bottom)]).toEqual([which, []]);
                // The run is seen between the score's room and the dare.
                expect([which, rows.at(-3)!.bottom <= size.score.to + 1, size.score.to <= size.box.y, size.box.y + size.box.h < rest.at(-2)!.top]).toEqual([which, true, true, true]);
                expect([which, texts.filter(({ text, letters }) => text !== says.score && letters * 2 > figures!.letters)]).toEqual([which, []]);
                // On a phone's own screen a third of that is left.
                expect([which, texts.filter(({ letters }) => letters < 33)]).toEqual([which, []]);
              }
            }
          }
        }
      }
    }
  });

  test("is read at every hour: ink by day, light by night, and either while it turns", () => {
    const says = saysOf({ name: "A Game", score: 148, record: true, feat: "" }, copy.en);
    for (const size of SIZES) {
      const ground = size.box.y + size.box.h;
      for (let hour = 0; hour <= 20; hour++) {
        const dark = hour / 20;
        const { texts } = writtenOn(size, says, dark);
        for (const { text, colour, top, bottom } of texts.filter(({ text }) => text !== ADDRESS && text !== says.marks[0])) {
          // A unit of a game's world is some three pixels here.
          const high = Math.min(1, (ground - (top + bottom) / 2) / (3 * SKY));
          const behind = bottom > ground ? mix(DAY.ground!, NIGHT.ground!, dark) : mix(mix(DAY.low!, NIGHT.low!, dark), mix(DAY.high!, NIGHT.high!, dark), high);
          const least = dark < 0.2 || dark > 0.8 ? 7 : 3;
          expect([size.id, dark, text, contrast(colour, behind) >= least]).toEqual([size.id, dark, text, true]);
        }
      }
    }
  });

  /** A canvas that remembers what was painted on it, by its colour or its name, and where: also what was painted on another one first. */
  type Seen = Mark & { name: string; round?: boolean; text?: string };
  function remembering() {
    const seen: Seen[] = [];
    let to = { x: 0, y: 0, k: 1 };
    const kept: Array<typeof to> = [];
    let path: Array<[number, number]> = [];
    let round = false;
    const put = (name: unknown, corners: Array<[number, number]>, dot = false) => {
      const [xs, ys] = [corners.map(([x]) => to.x + x * to.k), corners.map(([, y]) => to.y + y * to.k)];
      if (corners.length) seen.push({ name: String(name), left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), round: dot });
    };
    const through = (...points: Array<[number, number]>) => void path.push(...points);
    const canvas = { width: 0, height: 0, seen, getContext: () => pen };
    /** How large its letters are, and of what is written with them where each line is: `text` is what it says. */
    const letters = () => Number(/([\d.]+)px/.exec(String(knows.font))![1]);
    const knows: Record<string | symbol, unknown> = {
      canvas,
      fillStyle: "",
      measureText: (text: string) => ({ width: wide(text, letters()) }),
      fillText(text: string, x: number, foot: number) {
        const half = wide(text, letters()) / 2;
        put("words", [[x - half, foot - 0.73 * letters()], [x + half, foot + 0.23 * letters()]]);
        seen.at(-1)!.text = text;
      },
      createLinearGradient: () => ({ addColorStop() {}, toString: () => "sky" }),
      setTransform: (k: number, _b: number, _c: number, _d: number, x: number, y: number) => (to = { x, y, k }),
      save: () => kept.push({ ...to }),
      restore: () => (to = kept.pop() ?? to),
      translate: (x: number, y: number) => (to = { ...to, x: to.x + x * to.k, y: to.y + y * to.k }),
      scale: (by: number) => (to = { ...to, k: to.k * by }),
      beginPath: () => ((path = []), (round = false)),
      moveTo: (x: number, y: number) => through([x, y]),
      lineTo: (x: number, y: number) => through([x, y]),
      arcTo: (x: number, y: number) => through([x, y]),
      quadraticCurveTo: (_x: number, y: number, right: number, end: number) => through([right, end], [right, (y + end) / 2]),
      ellipse: (x: number, y: number, r: number, ry: number) => ((round = true), through([x - r, y - ry], [x + r, y + ry])),
      fill: () => put(knows.fillStyle, path, round),
      stroke: () => put(knows.strokeStyle, path),
      fillRect: (x: number, y: number, w: number, h: number) => put(knows.fillStyle, [[x, y], [x + w, y + h]]),
      drawImage(picture: { name?: string; seen?: Seen[]; width: number; height: number }, ...at: number[]) {
        const [x = 0, y = 0, w = 0, h = 0] = at.slice(-4);
        if (picture.name) put(picture.name, [[x, y], [x + w, y + h]]);
        const [across, down] = [w / picture.width, h / picture.height];
        for (const { name, left, right, top, bottom, round } of picture.seen ?? []) {
          if (right > 0 && left < picture.width && bottom > 0 && top < picture.height) put(name, [[x + left * across, y + top * down], [x + right * across, y + bottom * down]], round);
        }
      },
    };
    const pen = new Proxy(knows, { get: (_, key) => knows[key] ?? (() => {}), set: (_, key, value) => ((knows[key] = value), true) });
    return canvas;
  }

  /** What a game paints on a still picture, one over the other, and where, in its pixels; and which of it are the game's own pictures. */
  async function paints(id: string, size: Pick<Size, "width" | "height" | "box">, shown: object) {
    const sheets: Record<string, [string, number, number]> = { tumble: ["tumble", 520, 477], ride: ["ride", 1728, 240], air: ["air", 275, 340], cat: ["cat", 1470, 277], things: ["things", 1000, 600], mainframe: ["mainframe", 832, 560], asks: ["asks", 1568, 580], glad: ["glad", 1176, 290], sad: ["sad", 784, 290] };
    const pictures = Object.fromEntries(Object.entries(sheets).map(([key, [name, width, height]]) => [key, { name, width, height }]));
    globals.borrow({ document: { createElement: remembering } });
    const { drawRun } = await load<{ drawRun: (canvas: object, size: object, pictures: object, shown: object) => void }>(`games/${id}/picture.mjs`);
    const canvas = remembering();
    drawRun(canvas, size, pictures, shown);
    return { all: canvas.seen, own: canvas.seen.filter(({ name }) => name in sheets) };
  }
  /** The games that are played indoors: on their pictures there is a wall where the others have the sky, the sun and the town. */
  const ROOMS = new Set(["approve-or-deny"]);
  /** The same of one with words on it. */
  async function paintedOn(id: string, size: Size, shown: object) {
    const painted = await paints(id, size, shown);
    const names = new Set(painted.all.map(({ name }) => name));
    // The road's marks would run through the words on the ground, which is a desk where a game is played in a room.
    expect([id, size.id, [DAY, NIGHT].some((paint) => names.has(paint[ROOMS.has(id) ? "wood" : "ground"]!)), [DAY, NIGHT].some(({ mark }) => names.has(mark!))]).toEqual([id, size.id, true, false]);
    return painted;
  }
  /** Of that, the game's own pictures. */
  const seenOf = async (id: string, size: Size, shown: object) => (await paintedOn(id, size, shown)).own;
  type Run = { mode: string; over: number; speed: number; distance: number; cat: { x: number; y: number }; hit?: string | null; things?: object[]; safe: number; time: number; next: number; foes: object[]; crates: object[]; boss: { act: string; hp: number } | null };
  type Rules = { newRun: (seed?: number) => Run; step: (run: Run) => void };
  /** What is said around a run is on the picture of one game only: the others are told it, and leave it. */
  type Still = { ended: (run: object, dark: number, says: object) => object };
  /** Whole in the picture, large in it, under the score and over the dare. */
  const stands = (size: Size, { left, right, top, bottom }: Mark) => {
    const { texts } = writtenOn(size, { name: "A Game", score: "1", marks: [], dare: "Now you" });
    return [left >= 0, right <= size.width, top >= size.score.to - 12, bottom + 8 <= texts.at(-2)!.top, bottom - top > size.box.h / 3];
  };
  const WELL = [true, true, true, true, true];
  const meets = (one: Mark, other: Mark) => one.left < other.right && other.left < one.right;

  type Shift = { mode: string; deck: readonly Card[]; answer: boolean | null; mistake: { card: number; answer: boolean | null } | null };

  /** A ride to where it ended, a flight that was cut short and one that was won, and a shift that was lost and one without a mistake. */
  async function ridden() {
    const { newRun, step } = await load<Rules>("games/special-delivery/rules.mjs");
    const run = newRun(1);
    run.mode = "riding";
    while (run.mode === "riding" || run.speed > 1) step(run);
    return run;
  }
  async function flown() {
    const [{ newRun, step }, { LEVEL, STORM }] = [await load<Rules>("games/air-cat/rules.mjs"), await load<{ LEVEL: unknown[]; STORM: number }>("games/air-cat/level.mjs")];
    const lost = newRun();
    lost.mode = "flying";
    while (lost.mode === "flying" || lost.over < 0.6) step(lost);
    const won = newRun();
    Object.assign(won, { mode: "flying", time: STORM - 3, next: LEVEL.length });
    while (won.mode === "flying" || won.over < 2.3) {
      won.safe = 9;
      if (won.boss && won.boss.act !== "comes") won.boss.hp = Math.min(won.boss.hp, 1);
      step(won);
    }
    expect([lost.mode, won.mode]).toEqual(["lost", "won"]);
    return { lost, won };
  }
  async function worked() {
    const { newRun, step, press, cardOf } = await load<{ newRun: (deck: readonly Card[], seen: Set<number>, seed: number) => Shift; step: (run: Shift) => void; press: (run: Shift, ok: boolean) => void; cardOf: (run: Shift) => Card }>("games/approve-or-deny/rules.mjs");
    const [lost, clean] = [true, false].map((wrong) => {
      const run = newRun(DECK, new Set(), 1);
      while (run.mode !== "lost" && run.mode !== "won") {
        if (run.mode === "asks") press(run, cardOf(run).ok !== wrong);
        step(run);
      }
      return run;
    });
    expect([lost!.mode, clean!.mode, clean!.mistake]).toEqual(["lost", "won", null]);
    return { lost: lost!, clean: clean! };
  }

  test("shows the cat where the run left it, beside what it ran into, and nothing that would hang over its face or behind the score", async () => {
    const [run, { ended }, { KINDS }] = [await ridden(), await load<Still>("games/special-delivery/picture.mjs"), await load<{ KINDS: Record<string, { does: string }> }>("games/special-delivery/level.mjs")];
    const stops = Object.keys(KINDS).filter((kind) => KINDS[kind]!.does === "stops");
    expect(stops).toHaveLength(6);
    for (const hit of stops) {
      // It came down among messages, on another one of what it ran into, with the mailbox in sight; and pressed at once, it is still in the air.
      const things = ([["envelope", -50, 122], ["bubble", -20, 78], [hit, -90, hit === "noSignal" ? 122 : 0], [hit, -30, 0], ["mailbox", 60, 0]] as const).map(([kind, x, y]) => ({ kind, x: run.distance + x, y }));
      const shown = ended({ ...run, hit, things, cat: { ...run.cat, y: 40 } }, 0, SAYS) as { run: { things: Array<{ kind: string }> } };
      expect(shown.run.things.map(({ kind }) => kind)).toEqual([hit]);
      for (const size of SIZES) {
        const seen = await seenOf("special-delivery", size, shown);
        expect([hit, size.id, seen.map(({ name }) => name)]).toEqual([hit, size.id, ["tumble", "things"]]);
        const [cat, met] = [seen[0]!, seen[1]!];
        expect([hit, size.id, ...stands(size, cat)]).toEqual([hit, size.id, ...WELL]);
        expect([hit, size.id, met.left >= 24, met.top >= size.score.to, meets(met, cat), met.right < (cat.left + cat.right) / 2]).toEqual([hit, size.id, true, true, true, true]);
      }
    }
    expect((ended(run, 0, SAYS) as { run: { things: Array<{ kind: string }> } }).run.things.map(({ kind }) => kind)).toEqual(["cone"]);
  });

  test("shows a flight that was cut short on the ground, under its parachute, and one that was won beside the mainframe", async () => {
    const [{ lost, won }, { ended }] = [await flown(), await load<Still>("games/air-cat/picture.mjs")];
    // Whoever was beside it then is not on its picture, though it would be seen there.
    lost.foes = [{ kind: "server", at: 0, y: 330, middle: 330, speed: 1e-9, sway: 0, hold: lost.cat.x + 50, id: 1, age: 5, x: 0, hp: 9, thrown: 99, hurt: 9 }];
    lost.crates = [{ holds: "heart", x: lost.cat.x + 50, y: 330, from: 0, age: 0 }];
    const { run, ...shown } = ended(lost, 0, SAYS) as { run: Run };
    expect((await seenOf("air-cat", SIZES[0]!, { ...shown, run: { ...run, foes: lost.foes, crates: lost.crates } })).length).toBeGreaterThan(3);
    for (const size of SIZES) {
      const down = await seenOf("air-cat", size, ended(lost, 0, SAYS));
      const cat = down.find(({ name }) => name === "cat")!;
      expect(down.map(({ name }) => name)).toEqual(["things", "cat"]);
      expect([size.id, ...stands(size, { ...cat, top: down[0]!.top })]).toEqual([size.id, ...WELL]);
      expect([size.id, meets(down[0]!, cat), down[0]!.bottom < (cat.top + cat.bottom) / 2]).toEqual([size.id, true, true]);
      const done = await seenOf("air-cat", size, ended(won, 0, SAYS));
      expect(done.map(({ name }) => name)).toEqual(["mainframe", "cat"]);
      for (const one of done) expect([size.id, one.name, ...stands(size, one)]).toEqual([size.id, one.name, ...WELL]);
      expect([size.id, done[1]!.right < done[0]!.right]).toEqual([size.id, true]);
    }
  });

  test("shows a shift without a mistake with the cat alone, in a room with a bare wall", async () => {
    const [{ clean }, { ended }] = [await worked(), await load<Still>("games/approve-or-deny/picture.mjs")];
    for (const size of SIZES) {
      const { all, own } = await paintedOn("approve-or-deny", size, ended(clean, 0, SAYS));
      expect([size.id, own.map(({ name }) => name), all.filter(({ text }) => text)]).toEqual([size.id, ["glad"], []]);
      // From edge to edge and down to the desk, and nothing of what is outside.
      const wall = all.find(({ name }) => name === DAY.room)!;
      expect([size.id, wall.left <= 0, wall.top <= 0, wall.right >= size.width]).toEqual([size.id, true, true, true]);
      const outside = [DAY.light, DAY.hills, DAY.wisp, DAY.wallA, DAY.wallB, DAY.wallC, DAY.wallD];
      expect([size.id, all.filter(({ name }) => name === "sky" || outside.includes(name))]).toEqual([size.id, []]);
      expect([size.id, ...stands(size, own[0]!)]).toEqual([size.id, ...WELL]);
    }
  });

  test.each(LANGUAGES)("shows a shift with what came of its last mistake on a paper beside the cat, every word of it: each card in %s", async (locale) => {
    const [{ lost }, { ended }] = [await worked(), await load<Still>("games/approve-or-deny/picture.mjs")];
    const { deck, says } = await load<Cards>(`games/approve-or-deny/cards.${locale}.mjs`);
    // Every card, and in each size those with the most to say.
    const long = ({ ask, oops }: Card) => ask.length + oops.length;
    const most = Math.max(...deck.map(long)) - 6;
    for (const [place, card] of deck.entries()) {
      const slips = [{ card: place, answer: !card.ok }, ...(place < says.late.length ? [{ card: place, answer: null }] : [])];
      for (const mistake of slips) {
        const how = mistake.answer === null ? "late" : mistake.answer ? "approved" : "denied";
        for (const size of long(card) > most ? SIZES : SIZES.slice(0, 1)) {
          const { all, own } = await paintedOn("approve-or-deny", size, ended({ ...lost, deck, answer: mistake.answer, mistake }, 0, says));
          const [cat, paper] = [own[0]!, all.find(({ name }) => name === "#fff2ee")!];
          const words = all.filter(({ text }) => text !== undefined);
          const which = [size.id, card.ask, how];
          expect([which, words.map(({ text }) => text).join(" ")]).toEqual([which, `${says.did[how]}: ${card.ask} ${how === "late" ? says.late[place] : card.oops}`]);
          // On the paper with an edge around them, one line under the other, and no smaller than what is read on a phone.
          const k = (paper.right - paper.left) / 237;
          const out = words.filter(({ left, right, top, bottom }) => left < paper.left + 8 * k || right > paper.right - 8 * k || top < paper.top + 6 * k || bottom > paper.bottom - 6 * k);
          const over = words.slice(1).filter(({ top }, i) => top < words[i]!.bottom - 1);
          expect([which, out, over, words.filter(({ top, bottom }) => (bottom - top) / 0.96 < 33)]).toEqual([which, [], [], []]);
          // Whole in the picture, and not over the cat's face.
          expect([which, own.length, paper.left > (cat.left + cat.right) / 2 + 0.2 * (cat.right - cat.left), ...stands(size, paper)]).toEqual([which, 1, true, ...WELL]);
        }
      }
    }
  });

  /** How much of the room of a word is taken by what was painted there before it. */
  function taken(word: Mark, all: Seen[]) {
    const painted = all.filter(({ left, right, top, bottom }) => left < word.right && right > word.left && top < word.bottom && bottom > word.top);
    let sum = 0;
    for (let at = 0; at < 800; at++) {
      const [x, y] = [word.left + (((at % 40) + 0.5) / 40) * (word.right - word.left), word.top + ((Math.floor(at / 40) + 0.5) / 20) * (word.bottom - word.top)];
      if (painted.some(({ left, right, top, bottom, round }) => (round ? ((2 * x - left - right) / (right - left)) ** 2 + ((2 * y - top - bottom) / (bottom - top)) ** 2 < 1 : x > left && x < right && y > top && y < bottom))) sum++;
    }
    return sum / 800;
  }

  test("has the sky, or a bare wall, to itself where its name and its score stand: no house, no wire and no more than the end of a cloud, and the sun beside them", async () => {
    const [ride, { lost, won }, shift] = [await ridden(), await flown(), await worked()];
    const { NIGHTFALL } = await load<{ NIGHTFALL: number }>("games/special-delivery/road.mjs");
    const [any, one] = [[[], ["New best!"]], [["Done!"], ["New best!", "Done!"]]];
    // A ride has no end, and a flight and a shift have: so many figures at the most. One that was won says so under its score.
    const ends = [
      ["special-delivery", ride, NIGHTFALL, ["7", "1627", "12180"], any], ["air-cat", lost, 1, ["0", "390", "4390"], any], ["air-cat", won, 1, ["5390"], one],
      ["approve-or-deny", shift.lost, 1, ["0", "46", "377"], any], ["approve-or-deny", { ...shift.clean, mistake: shift.lost.mistake }, 1, ["238", "440"], one], ["approve-or-deny", shift.clean, 1, ["460"], one],
    ] as const;
    expect(GAMES.map(({ id }) => id).filter((id) => !ends.some(([game]) => game === id))).toEqual([]);
    for (const [id, run, night, scores, marks] of ends) {
      const { ended } = await load<Still>(`games/${id}/picture.mjs`);
      const names = Object.values(GAMES.find((game) => game.id === id)!.name);
      for (const size of SIZES) {
        const words = names.flatMap((name) => scores.flatMap((score) => marks.flatMap((marks) => writtenOn(size, { name, score, marks, dare: "Now you" }).texts.slice(0, 2))));
        for (const [hour, light] of [[0, DAY.light], [night, NIGHT.light]] as const) {
          // Stars may be anywhere: they are as small as that.
          const painted = (await paintedOn(id, size, ended(run, hour, SAYS))).all.filter(({ name, left, right }) => !["sky", DAY.room, NIGHT.room].includes(name) && right - left > 16);
          const suns = painted.filter(({ name }) => name === light);
          const at = suns.map(({ left, right, top, bottom }) => ({ x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) }));
          expect([id, run.mode, size.id, hour, at, painted.length > 20]).toEqual([id, run.mode, size.id, hour, ROOMS.has(id) ? [] : [size.light], true]);
          const behind = words.filter((word) => taken(word, painted) >= 0.01 || taken(word, suns) > 0).map(({ text, top }) => [text, Math.round(top)]);
          expect([id, run.mode, size.id, hour, behind]).toEqual([id, run.mode, size.id, hour, []]);
        }
      }
    }
  });

  /** The houses of a picture, by day: what is of a wall's colour and is seen. Nothing else of it is as thin as an antenna. */
  const WALLS = [DAY.wallA, DAY.wallB, DAY.wallC, DAY.wallD];
  const housesOn = (painted: Seen[], { width }: { width: number }) => painted.filter(({ name, left, right, round }) => WALLS.includes(name) && !round && right > 1 && left < width - 1);
  const mastsOf = (houses: Seen[]) => houses.filter(({ left, right }) => right - left < 24);
  /** The arms of an antenna whose mast an edge cut off. */
  const loose = (houses: Seen[]) => houses.filter((arm) => arm.bottom - arm.top < 24 && !mastsOf(houses).some((mast) => mast.name === arm.name && mast.left > arm.left && mast.right < arm.right)).map(({ left, right }) => [Math.round(left), Math.round(right)]);

  test("has no antenna at an edge that lost its mast: the arms would hang in the air", async () => {
    const [ride, { lost, won }, shift] = [await ridden(), await flown(), await worked()];
    let whole = 0;
    for (const [id, run] of [["special-delivery", ride], ["air-cat", lost], ["air-cat", won], ["approve-or-deny", shift.lost], ["approve-or-deny", shift.clean]] as const) {
      const { ended } = await load<Still>(`games/${id}/picture.mjs`);
      for (const size of SIZES) {
        const houses = housesOn((await paintedOn(id, size, ended(run, 0, SAYS))).all, size);
        expect([id, run.mode, size.id, loose(houses)]).toEqual([id, run.mode, size.id, []]);
        whole += mastsOf(houses).length;
      }
    }
    expect(whole).toBeGreaterThan(3);
  });

  test("a game's card on the list, and what a link to it shows, have whole houses on them: no roof as a line along the foot, and no antenna over a house that is not seen", async () => {
    // As large as they are drawn (`apps/site/scripts/draw-games.ts`).
    const sizes = ["CARD", "PREVIEW"].map((id) => ({ id, ...(new Function(`return ${new RegExp(`const ${id}: Size = (\\{.*\\});`).exec(read("scripts/draw-games.ts"))![1]!}`)() as Pick<Size, "width" | "height" | "box">) }));
    for (const { id } of GAMES) {
      const { moment } = await load<{ moment: (dark: boolean) => object }>(`games/${id}/picture.mjs`);
      for (const size of sizes) {
        const houses = housesOn((await paints(id, size, moment(false))).all, size);
        const walls = houses.filter(({ left, right, top, bottom }) => right - left > 90 && bottom - top > 110);
        expect([id, size.id, walls.length > 2, loose(houses)]).toEqual([id, size.id, !ROOMS.has(id), []]);
        // How much of each wall is seen, where anything of its house is: a roof or an antenna stands on it, in its colour.
        const seen = walls.filter((wall) => houses.some(({ name, left, right, top }) => name === wall.name && left > wall.left - 30 && right < wall.right + 30 && top < size.height)).map(({ left, top }) => [Math.round(left), Math.round(size.height - top)]);
        expect([id, size.id, seen.filter(([, tall]) => tall! < 40)]).toEqual([id, size.id, []]);
      }
    }
  });

  test.each(GAMES.map(({ id }) => id))("is as dark as it is where the run of %s ended, for what is written on it", async (id) => {
    const at = await openPage(globals, id);
    for (const theme of ["light", "dark"]) {
      at.document.querySelector("html")!.dataset.theme = theme;
      at.game.start();
      at.wait(60);
      expect([theme, at.state()]).toEqual([theme, "over"]);
      const dark = await at.played().picture(at.root.querySelector("canvas")!, SIZES[0]!);
      expect([theme, dark > 0.5]).toEqual([theme, theme === "dark"]);
    }
  });
});

describe("the ways to hand it over", () => {
  const file = new File(["a picture"], "a.jpg", { type: "image/jpeg" });

  test("the device's own sheet is offered where it takes a picture, and nowhere else", () => {
    const share = async () => {};
    const none: Record<string, object> = {
      "no sheet": {},
      "a sheet for words": { share },
      "a sheet that takes no file": { share, canShare: ({ files }: Partial<Given>) => !files },
      "a browser that says it could, with no sheet": { canShare: () => true },
    };
    for (const [how, browser] of Object.entries(none)) expect([how, handOver(browser, file, "Your turn: link")]).toEqual([how, null]);
    const asked: unknown[] = [];
    const takes = { share, canShare: (what: unknown) => (asked.push(what), true) };
    expect(handOver(takes, file, "Your turn: link")).toEqual({ files: [file] });
    expect(asked).toEqual([{ files: [file] }]);
    // Where words cost no app its place on the sheet, they go along.
    expect(handOver({ ...takes, userAgentData: { platform: "Android" } }, file, "Your turn: link")).toEqual({ files: [file], text: "Your turn: link" });
    expect(handOver({ ...takes, userAgentData: { platform: "Windows" } }, file, "Your turn: link")).toEqual({ files: [file] });
  });

  test("it is saved under a name that says what it is", () => {
    expect(SIZES.map((size) => nameOf("a-game", 5250, size))).toEqual(["a-game-5250-story.jpg", "a-game-5250-post.jpg", "a-game-5250-square.jpg"]);
  });

  test("none of it is fetched with the game: it comes when Share is pressed", () => {
    /** What comes with a module at once, from its text. */
    const withIt = (file: string, found = new Set<string>()): Set<string> => {
      if (found.has(file)) return found;
      found.add(file);
      for (const [, name] of read(file).matchAll(/^(?:import|export) [^'"]*from '(\.[^']+)';/gm)) withIt(posix.join(posix.dirname(file), name!), found);
      return found;
    };
    for (const start of ["src/components/games/stage.mjs", ...GAMES.map(({ id }) => `src/games/${id}/game.mjs`)]) {
      const fetched = [...withIt(start)];
      expect([start, fetched.length > 5]).toEqual([start, true]);
      expect([start, fetched.filter((file) => /\/(share|picture)\.mjs$/.test(file))]).toEqual([start, []]);
      // Asked for in one place, beside the types that are read from it.
      expect([start, read(start).match(/import\('\.\/(share|picture)\.mjs'\)(?!\.[A-Z])/g)?.length]).toEqual([start, 1]);
    }
    expect([...withIt("src/components/games/share.mjs")].filter((file) => /\/(share|picture)\.mjs$/.test(file)).length).toBe(3);
  });
});

describe("the sheet it is shared from", () => {
  const words = copy.en;
  const LINK = /^https:\/\/nouride\.com\/en\/play\/air-cat\/#beat=(\d+)$/;

  /** A flight that is over, and what its sheet needs of a browser: a face and a file each come when the test says so. */
  async function over(device: object = {}, change?: (game: object) => object) {
    const at = await openPage(globals, "air-cat", change);
    const faces: Array<() => void> = [];
    const files: Array<(made: Blob | null) => void> = [];
    const kept = new Set<string>();
    let many = 0;
    class Address extends URL {
      static override createObjectURL = (): `blob:${string}` => (kept.add(`blob:${++many}`), `blob:${many}`);
      static override revokeObjectURL = (address: string) => void kept.delete(address);
    }
    Object.assign(at.document, { fonts: { load: () => new Promise<void>((come) => faces.push(come)) } });
    at.canvases.toBlob = (done: (typeof files)[number]) => void files.push(done);
    const selected: Array<string | null> = [];
    globals.borrow({ URL: Address, getSelection: () => ({ selectAllChildren: (el: El) => selected.push(el.textContent) }) });
    for (const [key, value] of Object.entries(device)) Object.defineProperty(at.window.navigator as object, key, typeof value === "function" ? { configurable: true, value } : { configurable: true, ...value });
    const play = () => {
      at.game.start();
      at.wait(60);
      expect(at.state()).toBe("over");
    };
    play();
    const sheet = at.part("sheet");
    const picture = at.part("picture") as El & { src: string; alt: string };
    const save = at.part("save") as El & { download: string };
    const state = () => sheet.dataset.state;
    return {
      at, play, sheet, picture, save, state, faces, files, kept, selected,
      send: at.part("send") as El & { disabled: boolean },
      open: () => sheet.hasAttribute("open"),
      /** The next picture asked for is drawn, or is not. */
      async draws(made: Blob | null = new Blob(["a picture"])) {
        await eventually(() => faces.length > 0, 4_000, "the face asked for");
        faces.shift()!();
        await eventually(() => files.length > 0, 4_000, "the picture made a file");
        files.shift()!(made);
        await eventually(() => state() !== "drawing", 4_000, "the picture on the sheet");
      },
      pick(size: string) {
        (sheet.querySelector(`input[value="${size}"]`) as El & { checked: boolean }).checked = true;
        sheet.dispatchEvent(new at.window.Event("change", { bubbles: true }));
      },
    };
  }
  const takes = (shared: Given[], how: () => Promise<void> = async () => {}) => ({ canShare: () => true, share: (what: Given) => (shared.push(what), how()) });

  test("it is there with the press, and Share is there to press once the picture is a file", async () => {
    const shared: Given[] = [];
    const { at, open, state, send, save, picture, faces, files, draws } = await over(takes(shared));
    expect(open()).toBe(false);
    at.part("share").click();
    expect([open(), state(), at.part("link").hidden, at.part("link").textContent]).toEqual([true, "drawing", false, expect.stringMatching(LINK)]);
    expect(at.document.activeElement?.matches("[data-sheet-title]")).toBe(true);
    await eventually(() => faces.length === 1);
    // Not a stroke before the face is there: a canvas does not wait for it.
    expect([state(), send.hidden, send.disabled, save.hasAttribute("href"), picture.hidden, files.length]).toEqual(["drawing", false, true, false, true, 0]);
    send.click();
    expect(shared).toEqual([]);
    await draws();
    const score = at.part("total").textContent;
    expect([state(), send.disabled, picture.hidden, picture.src, save.hasAttribute("href"), save.download]).toEqual(["ready", false, false, "blob:1", true, `air-cat-${score}-story.jpg`]);
    expect(picture.alt).toBe(`Air Cat · ${score} · ${words.record} · ${words.beat}`);
    expect(at.part("hint").textContent).toContain(`beat ${score}.`);
    // In answer to the press itself, or a phone does nothing; and once for a press that came double.
    send.click();
    expect(shared.map(({ files: [file] }) => [file!.name, file!.type])).toEqual([[save.download, "image/jpeg"]]);
    send.dispatchEvent(new at.window.MouseEvent("click", { bubbles: true, detail: 2 }));
    expect(shared).toHaveLength(1);
  });

  test("a flight that was won says so on its picture", async () => {
    const { at, draws, picture } = await over({}, (game) => ({ ...game, ending: () => ({ why: "won", line: "won", numbers: { n: 9, h: 2 }, won: true }) }));
    at.part("share").click();
    await draws();
    expect(picture.alt).toContain(` · ${words.record} · The mainframe is back up! · `);
  });

  test("of two sizes asked for one after the other the last is shown, whichever is drawn first, and none is drawn twice", async () => {
    const { at, faces, files, state, save, kept, pick } = await over();
    const made = new Blob(["a picture"]);
    at.part("share").click();
    await eventually(() => faces.length === 1);
    pick("post");
    await eventually(() => faces.length === 2);
    faces[1]!();
    await eventually(() => files.length === 1);
    files[0]!(made);
    await eventually(() => state() === "ready");
    expect(save.download).toEndWith("-post.jpg");
    faces[0]!();
    await eventually(() => files.length === 2);
    files[1]!(made);
    await eventually(() => kept.size === 2);
    expect([state(), save.download]).toEqual(["ready", expect.stringMatching(/-post\.jpg$/)]);
    pick("story");
    await eventually(() => state() === "ready");
    expect([save.download, faces.length]).toEqual([expect.stringMatching(/-story\.jpg$/), 2]);
    pick("square");
    await eventually(() => faces.length === 3);
    expect(state()).toBe("drawing");
  });

  test("the next run has pictures of its own, and those of the last are let go", async () => {
    const { at, play, draws, picture, kept, faces } = await over();
    at.part("share").click();
    await draws();
    at.part("share").click();
    expect([[...kept], picture.hidden, faces.length]).toEqual([["blob:1"], false, 0]);
    play();
    at.part("share").click();
    await eventually(() => faces.length === 1);
    expect([[...kept], picture.hidden]).toEqual([[], true]);
    await draws();
    expect([[...kept], picture.src, picture.alt.includes(words.record)]).toEqual([["blob:2"], "blob:2", false]);
  });

  test("without a sheet of its own, or with one that refuses, a device saves the picture first", async () => {
    const plain = await over();
    plain.at.part("share").click();
    await plain.draws();
    expect([plain.send.hidden, plain.save.matches(".quiet"), plain.at.part("refused").hidden]).toEqual([true, false, true]);
    globals.giveBack();
    const shared: Given[] = [];
    let error: DOMException;
    const { at, draws, send, save } = await over(takes(shared, () => Promise.reject(error)));
    at.part("share").click();
    await draws();
    expect([send.hidden, save.matches(".quiet")]).toEqual([false, true]);
    // Closed again without sending is no fault, and neither is a press while the device's sheet is still open.
    for (const [i, name] of ["AbortError", "InvalidStateError"].entries()) {
      error = new DOMException("not now", name);
      send.click();
      await eventually(() => shared.length === i + 1);
      expect([name, send.hidden, at.part("refused").hidden]).toEqual([name, false, true]);
    }
    error = new DOMException("no", "NotAllowedError");
    send.click();
    await eventually(() => send.hidden);
    expect([save.matches(".quiet"), at.part("refused").hidden, at.document.activeElement?.matches("[data-save]")]).toEqual([false, false, true]);
  });

  test("the link is copied, or shown and selected where a page may not write there", async () => {
    const sent: string[] = [];
    let may = true;
    const { at, draws, selected } = await over({ clipboard: { value: { writeText: (text: string) => (may ? Promise.resolve(void sent.push(text)) : Promise.reject(new Error("denied"))) } } });
    let old = 0;
    let works = false;
    Object.assign(at.document, { execCommand: (name: string) => (name === "copy" && old++, works) });
    at.part("share").click();
    await draws();
    expect(at.part("link").hidden).toBe(true);
    at.part("copy-link").click();
    await eventually(() => at.part("copy-says").textContent === words.sheet.copied);
    expect([sent, at.part("told").textContent, at.part("link").hidden]).toEqual([[expect.stringMatching(LINK)], words.sheet.copied, true]);
    may = false;
    for (const el of ["copy-says", "told"]) at.part(el).textContent = "";
    at.part("copy-link").click();
    await eventually(() => old === 1);
    expect([selected, at.part("link").hidden, at.part("told").textContent]).toEqual([sent, false, ""]);
    works = true;
    at.part("copy-link").click();
    await eventually(() => at.part("told").textContent === words.sheet.copied);
  });

  test("the site's counter is told of what went out, and of nothing that did not", async () => {
    let answers: () => Promise<void> = async () => {};
    const { at, draws, save, send, faces } = await over({ canShare: () => true, share: () => answers(), clipboard: { value: { writeText: async () => {} } } });
    const told: unknown[] = [];
    Object.assign(at.window, { umami: { track: (...all: unknown[]) => void told.push(all) } });
    at.part("share").click();
    // The sheet is fetched, and its picture still to be drawn.
    await eventually(() => faces.length === 1);
    save.click();
    at.part("copy-link").click();
    await eventually(() => told.length > 0);
    // Opening the sheet is not sharing, and there is no picture to save yet.
    const went = (how: string) => ["game-share", { game: "air-cat", how, score: Number(at.part("total").textContent) }];
    expect(told.splice(0)).toEqual([went("link")]);
    await draws();
    send.click();
    await eventually(() => told.length > 0);
    save.click();
    expect(told.splice(0)).toEqual([went("sent"), went("saved")]);
    // Closed again without sending.
    let closed = false;
    answers = async () => {
      closed = true;
      throw new DOMException("closed", "AbortError");
    };
    send.click();
    await eventually(() => closed);
    at.part("copy-link").click();
    await eventually(() => told.length > 0);
    expect(told).toEqual([went("link")]);
  });

  test("where the picture does not come, the link is in plain sight, and the next press tries again", async () => {
    const { at, draws, state } = await over();
    at.part("share").click();
    await draws(null);
    expect([state(), at.part("link").hidden, at.part("link").textContent]).toEqual(["failed", false, expect.stringMatching(LINK)]);
    at.part("share").click();
    await draws();
    expect(state()).toBe("ready");
    globals.giveBack();
    // Not even the script that draws it.
    let broken = true;
    const other = await over({ share: { get: () => { if (broken) throw new TypeError("error loading dynamically imported module"); } } });
    other.at.part("link").hidden = true;
    other.at.part("share").click();
    await eventually(() => other.state() === "failed");
    expect([other.open(), other.at.part("link").hidden, other.at.part("link").textContent]).toEqual([true, false, expect.stringMatching(LINK)]);
    broken = false;
    other.at.part("share").click();
    await other.draws();
    expect(other.state()).toBe("ready");
  });

  test("the page under it is held where a finger would move it, and let be where there is a mouse: it would jump as its scrollbar goes", () => {
    const style = read("src/components/games/ShareSheet.astro").split("<style>")[1]!;
    const held = [...style.matchAll(/(@media [^{]+\{\s*)?:global\(html[^{]*\{([^}]*)\}/g)].map((found) => [found[1]?.trim(), found[2]!.trim()]);
    expect(held).toEqual([["@media (pointer: coarse) {", "overflow: hidden;"]]);
  });

  test("a press beside it closes it, and one that began on it does not", async () => {
    const { at, draws, sheet, open } = await over();
    at.part("share").click();
    await draws();
    const press = (from: El) => {
      from.dispatchEvent(new at.window.PointerEvent("pointerdown", { button: 0, bubbles: true }));
      sheet.dispatchEvent(new at.window.MouseEvent("click", { bubbles: true, detail: 1 }));
      return open();
    };
    expect([press(at.part("link")), press(sheet)]).toEqual([true, false]);
  });
});
