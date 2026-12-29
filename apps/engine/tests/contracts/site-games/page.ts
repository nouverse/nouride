/**
 * A page of the site with a game on it, for the tests of the games and of their stage: a DOM of its own, a clock that
 * stands until it is wound, and the fingers and keys of whoever plays.
 *
 * What is on the stage is as much of its markup as the script looks for (`PARTS`). `site-games-stage.test.ts` holds that
 * list to the components. The engine's tests know no DOM names, so what they touch of an element is `El`.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Borrowed } from "../../../../dashboard/tests/borrowed-globals.ts";

export const ROOT = join(import.meta.dir, "../../../../..");
export const SITE = join(ROOT, "apps/site");
export const read = (file: string): string => readFileSync(join(SITE, file), "utf8");

/**
 * How long a test of the games may take, in milliseconds. Several play whole runs, or paint every card there is: a
 * second or two on a machine with room, and over twenty on one that gives them a tenth of its time, as a command run in
 * the background gets beside others. A plain `bun test` allows five, and called them failed there.
 */
export const MAY_TAKE = 60_000;

/** The parts of the stage by their `data-` names, those that stand in the sheet a run is shared from, those there are where a game asks on a card, and which of them all are something else than words. */
const ON_STAGE = "stage said total result against record share best-score top live again resume pause sound".split(" ");
const ON_SHEET = "sheet-title picture send save copy-link copy-says refused link hint told".split(" ");
const ON_CARD = "who nth what small".split(" ");
export const PARTS = [...ON_STAGE, "sheet", ...ON_SHEET, "pile", "paper", ...ON_CARD, "heard", "came"];
const TAGS: Record<string, string> = { again: "button", resume: "button", pause: "button", sound: "button", share: "button", send: "button", "copy-link": "button", save: "a", picture: "img" };
const markup = (names: string[]) => names.map((name) => (name === "stage" ? '<div data-stage tabindex="-1"><canvas></canvas></div>' : `<${TAGS[name] ?? "p"} data-${name}${name === "sheet-title" ? ' tabindex="-1"' : ""}></${TAGS[name] ?? "p"}>`)).join("");

/** As much of an element as is looked at or touched here. */
export interface El {
  dataset: Record<string, string | undefined>;
  textContent: string | null;
  innerHTML: string;
  hidden: boolean;
  click: () => void;
  dispatchEvent: (event: object) => boolean;
  addEventListener: (what: string, hear: (event: { detail: { on: boolean } }) => void) => void;
  insertAdjacentHTML: (where: string, markup: string) => void;
  querySelector: (found: string) => El | null;
  matches: (found: string) => boolean;
  hasAttribute: (name: string) => boolean;
}
type Made = new (what: string, how?: object) => { defaultPrevented: boolean };
interface Dom {
  document: El & { body: El; activeElement: El | null; hasFocus: () => boolean; createElement: (name: string) => El };
  dispatchEvent: El["dispatchEvent"];
  Event: Made;
  KeyboardEvent: Made;
  PointerEvent: Made;
  MouseEvent: Made;
  FocusEvent: Made;
  [other: string]: unknown;
}

interface Entry {
  id: string;
  best: string;
  name: { en: string };
}
interface Words {
  lines: object;
  why: object;
  dare: string;
}
interface Front {
  counts: Array<{ name: string }>;
  acts: Array<{ name: string; count: string; key: string }>;
  lasts: Array<{ name: string }>;
  answers: Array<{ name: string; key: string }>;
  steers: boolean;
}
/** What a game's front says it counts, what there is for a thumb, what does not last, the two answers where it asks, and whether a mouse steers it. Read from its text: what a build makes of the pictures it names is not there. */
export const frontOf = (id: string): Front => {
  const text = read(`src/games/${id}/front.mjs`);
  const list = (name: string) => new Function(`return ${new RegExp(`\\n {2}${name}: (\\[.*\\]),`).exec(text)![1]!}`)() as never;
  return { counts: list("counts"), acts: list("acts"), lasts: text.includes("\n  lasts: ") ? list("lasts") : [], answers: text.includes("\n  answers: ") ? list("answers") : [], steers: /\n {2}steers: true,/.test(text) };
};

/** What the page tells the script, as `Stage.astro` puts it on the element. */
async function told(id: string) {
  const { gameById } = (await import(join(SITE, "src/games/catalog.mjs"))) as { gameById: (id: string) => Entry };
  const { en } = (await import(join(SITE, "src/i18n/games.mjs"))) as { en: Record<string, string> };
  const { en: own } = (await import(join(SITE, `src/games/${id}/words.mjs`))) as { en: Words };
  const game = gameById(id);
  // The build gives a game's pictures an address each, which is all the script is told of them.
  const pictures = /\n {2}pictures: \{([^}]*)\}/.exec(read(`src/games/${id}/front.mjs`))![1]!.match(/\w+/g)!;
  return { best: game.best, files: Object.fromEntries(pictures.map((name) => [name, `/${name}.webp`])), words: { ...en, name: game.name.en, lines: own.lines, why: own.why, dareText: own.dare } };
}

/** A game as the stage is handed one, as much of it as is asked for here; and what the stage gave it. */
interface Played {
  picture: (canvas: El, size: object) => Promise<number>;
  asked?: () => { x: number };
}
interface Given {
  pictures: Record<string, { kept?: string }>;
}

/** The page as far as a game needs one. What it borrows of `globalThis` the test gives back. `change`: another answer of the game's, where a test wants one that takes long to come by. `hash`: what the address ends in. */
export async function openPage(globals: Borrowed, id: string, change = (game: object) => game, hash = "") {
  // The dashboard's tests have the one there is.
  const found = createRequire(join(ROOT, "apps/dashboard/package.json")).resolve("happy-dom");
  const dom = (await import(found)) as { Window: new (options: object) => Dom };
  const window = new dom.Window({ url: `https://nouride.com/en/play/${id}/${hash}` });
  const { document } = window;
  const { best, files, words } = await told(id);
  const { counts, acts, lasts, answers, steers } = frontOf(id);
  const part = (name: string) => root.querySelector(`[data-${name}]`)!;
  const { SIZES } = (await import(join(SITE, "src/games/shared/share.mjs"))) as { SIZES: Array<{ id: string }> };
  const sizes = SIZES.map((size, i) => `<input type="radio" name="size" value="${size.id}"${i ? "" : " checked"}>`).join("");
  document.body.innerHTML = `<a href="#x">elsewhere</a><div data-game="${id}" data-state="idle" data-page="/en/play/${id}/" data-best="${best}" data-locale="en"${steers ? " data-steers" : ""}${answers.length ? " data-asked" : ""}>${markup(ON_STAGE)}<dialog data-sheet data-state="drawing">${sizes}${markup(ON_SHEET)}</dialog>${[{ name: "score" }, ...counts].map(({ name }) => `<b data-count="${name}"></b>`).join("")}${acts.map(({ name, count }) => `<button data-act="${name}"><b data-count="${count}"></b></button>`).join("")}${lasts.length ? `<p data-lasting hidden>${lasts.map(({ name }) => `<span data-lasts="${name}" hidden></span>`).join("")}</p>` : ""}</div>`;
  const root = document.querySelector("[data-game]")!;
  if (answers.length) {
    part("stage").innerHTML += `<div data-pile><div data-paper>${markup(ON_CARD)}</div></div>`;
    root.querySelector("[data-act], [data-count]")!.insertAdjacentHTML("beforebegin", `${answers.map(({ name }) => `<button data-answer="${name}"></button>`).join("")}${markup(["heard"])}<div class="outcome">${markup(["came"])}</div>`);
  }
  Object.assign(root.dataset, { words: JSON.stringify(words), files: JSON.stringify(files) });
  const knows: Record<string | symbol, unknown> = { createLinearGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 100, actualBoundingBoxAscent: 70 }) };
  const pen: object = new Proxy(knows, { get: (_, key) => knows[key] ?? (() => {}), set: () => true });
  /** What each canvas of this page does, those that are made later too. Said to each of them: their class is every page's in the process. */
  const canvases: Record<string, unknown> = { getContext: () => pen };
  const create = document.createElement.bind(document);
  Object.assign(document, { createElement: (name: string) => (name === "canvas" ? Object.assign(create(name), canvases) : create(name)) });
  Object.assign(document.querySelector("canvas")!, canvases);

  let now = 0;
  let frames: Array<[number, (now: number) => void]> = [];
  let made = 0;
  const dice = { next: 0 };
  const watched: Array<(entries: Array<{ intersectionRatio: number }>) => void> = [];
  const heard: boolean[] = [];
  document.addEventListener("nouride:play", ({ detail }) => heard.push(detail.on));
  const here = { is: true };
  document.hasFocus = () => here.is;
  const laid: Array<() => void> = [];
  const brought: Array<{ block: string; behavior: string }> = [];
  /** Where the stage is, in a window 768 high; whether something of the page lies over its top, and what the page leaves free for that. */
  const stands = (top: number, height: number, { width = 390, under = false, header = "auto" } = {}) => {
    const stage = part("stage");
    for (const [key, value] of Object.entries({ clientWidth: width, clientHeight: height })) Object.defineProperty(stage, key, { configurable: true, value });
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
    createImageBitmap: async ({ src, width, height }: { src: string; width: number; height: number }) => ({ kept: src, width, height }),
    IntersectionObserver: class { constructor(tell: (typeof watched)[number]) { watched.push(tell); } observe() {} },
    ResizeObserver: class { constructor(tell: () => void) { laid.push(tell); } observe() {} },
    requestAnimationFrame: (draw: (now: number) => void) => (frames.push([++made, draw]), made),
    cancelAnimationFrame: (own: number) => void (frames = frames.filter(([one]) => one !== own)),
  });
  const { openStage } = (await import(join(SITE, "src/components/games/stage.mjs"))) as { openStage: (root: El, createGame: unknown) => Promise<{ start: () => void }> };
  const { createGame } = (await import(join(SITE, `src/games/${id}/game.mjs`))) as { createGame: (given: object) => object | Promise<object> };
  let played = {} as Played;
  let given = {} as Given;
  const game = await openStage(root, async (all: Given) => (played = change(await createGame((given = all))) as Played));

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
    window, document, root, game, heard, part, dice, here, press, stands, brought, canvases,
    played: () => played,
    given: () => given,
    /** The page was laid out again: a phone turned, or a window made wider. */
    laidOut: () => laid.forEach((tell) => tell()),
    state: () => root.dataset.state,
    count: (name: string) => Number(root.querySelector(`[data-count="${name}"]`)!.textContent),
    score: () => Number(root.querySelector('[data-count="score"]')!.textContent),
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
