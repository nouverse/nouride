/**
 * The card of Approve or Deny in somebody's hand, and on its page (`games/approve-or-deny/card.mjs`,
 * `components/games/Card.astro`, `Answers.astro`, `card.mjs`).
 *
 * An answer is what the player meant, and nothing else is one: a finger the browser took for the page's has no place any
 * more and answers nothing, a button is not pressed by whoever slides off it, and the press that made a mistake does not
 * wave away what came of it. Whoever does not see the card hears it, once.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";
import { type El, MAY_TAKE, SITE, frontOf, openPage, read } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);
const globals = borrowedGlobals();
afterEach(() => globals.giveBack());
const GAME = "src/games/approve-or-deny";
const load = async <T>(file: string) => (await import(join(SITE, GAME, file))) as T;

type Mode = "comes" | "asks" | "goes" | "tells" | "lost" | "won";
type Lies = { x: number; turn: number; seen: number; leans: number; held: boolean };
interface Card {
  side: () => number;
  isHeldBy: (id: number) => boolean;
  take: (id: number, at: number, now: number) => void;
  pull: (at: number, now: number) => void;
  drop: () => number;
  letGo: () => void;
  fling: () => void;
  rest: (seconds: number) => void;
  lies: (run: { mode: Mode; since: number; long: number; answer: boolean | null }) => Lies;
}
const { createCard, FAR } = await load<{ createCard: (calm: boolean) => Card; FAR: number }>("card.mjs");
const { SERVERS } = await load<{ SERVERS: number }>("rules.mjs");
interface Ask {
  ok: boolean;
  from: string;
  ask: string;
  small: string;
  oops: string;
}
const { deck, says } = await load<{ deck: readonly Ask[]; says: { late: string[]; servers: string[] } }>("cards.en.mjs");

const ASKS = { mode: "asks", since: 1, long: 8, answer: null } as const;
/** From where to where a hand goes in some seconds, a place every sixtieth of one. */
function pulled(card: Card, by: number, seconds: number, { from = 200, now = 10, id = 1 } = {}): number {
  card.take(id, from, now);
  const steps = Math.max(1, Math.round(seconds * 60));
  for (let i = 1; i <= steps; i++) card.pull(from + (by * i) / steps, now + (seconds * i) / steps);
  return now + seconds;
}

describe("the card in a hand", () => {
  test("is answered to the side it was pulled to, once it was pulled far enough, and otherwise goes back to its place", () => {
    for (const to of [-1, 1]) {
      const card = createCard(false);
      const now = pulled(card, to * (FAR + 2), 1);
      // Held there, and not in one go.
      card.pull(200 + to * (FAR + 2), now + 1);
      expect([card.side(), card.lies(ASKS).leans, card.drop()]).toEqual([to, to, to]);
      const short = createCard(false);
      const later = pulled(short, to * (FAR - 2), 1);
      short.pull(200 + to * (FAR - 2), later + 1);
      expect([short.side(), short.drop()]).toEqual([0, 0]);
      const before = Math.abs(short.lies(ASKS).x);
      short.rest(1 / 60);
      const after = Math.abs(short.lies(ASKS).x);
      expect([before, after > 0, after < before]).toEqual([FAR - 2, true, true]);
      for (let i = 0; i < 60; i++) short.rest(1 / 60);
      expect(short.lies(ASKS)).toEqual({ x: 0, turn: 0, seen: 1, leans: 0, held: false });
    }
  });

  test("thrown it is answered sooner, and thrown back it is taken back, however far out it was", () => {
    const thrown = createCard(false);
    pulled(thrown, FAR / 2, 0.06);
    expect(thrown.drop()).toBe(1);
    // As far, and the hand had come to rest there.
    const held = createCard(false);
    const now = pulled(held, FAR / 2, 0.06);
    held.pull(200 + FAR / 2, now + 0.3);
    expect(held.drop()).toBe(0);
    const back = createCard(false);
    const out = pulled(back, FAR * 2, 0.5) + 0.5;
    for (const part of [0, 1, 2, 3]) back.pull(200 + FAR * 2 - 15 * part, out + 0.02 * part);
    expect([back.side(), back.drop()]).toEqual([1, 0]);
    // A tremble is no throw.
    const still = createCard(false);
    pulled(still, 9, 1 / 60);
    expect(still.drop()).toBe(0);
  });

  test("one hand has it at a time, out of which it can be taken without an answer, and none has the next one", () => {
    const card = createCard(false);
    const now = pulled(card, FAR * 2, 0.5);
    card.take(2, 50, now);
    expect([card.isHeldBy(1), card.isHeldBy(2)]).toEqual([true, false]);
    card.letGo();
    expect([card.isHeldBy(1), card.side(), card.lies(ASKS).held]).toEqual([false, 0, false]);
    card.rest(2);
    pulled(card, -FAR * 2, 0.5);
    card.fling();
    // The hand is still down, and the card that comes now is not in it.
    card.pull(-300, 99);
    expect([card.isHeldBy(1), card.lies(ASKS).x]).toEqual([false, 0]);
  });

  test("goes off to the side of its answer from where it was, and what came of a mistake lies there still", () => {
    for (const answer of [true, false]) {
      const card = createCard(false);
      pulled(card, answer ? 90 : -90, 0.5);
      card.fling();
      const way = [0, 0.1, 0.2, 0.3].map((since) => card.lies({ mode: "goes", since, long: 0.3, answer }));
      const out = way.map(({ x }) => (answer ? x : -x));
      expect(out[0]).toBe(90);
      expect(out.every((x, i) => i === 0 || x > out[i - 1]!)).toBe(true);
      // Seen for half of its way, and gone at the end of it.
      expect([way[0]!.seen, way[1]!.seen, way[3]!.seen, way[1]!.leans]).toEqual([1, 1, 0, answer ? 1 : -1]);
    }
    const told = createCard(false).lies({ mode: "tells", since: 1, long: 4, answer: true });
    expect([told.x, told.seen, told.leans, told.held, Math.abs(told.turn) < 3]).toEqual([0, 1, 0, false, true]);
    expect(createCard(false).lies({ mode: "won", since: 0, long: Infinity, answer: true }).seen).toBe(0);
  });

  test("comes and goes where it is for a reader who asked for less motion, and still follows their finger", () => {
    const card = createCard(true);
    pulled(card, 90, 0.5);
    expect(card.lies(ASKS).x).toBe(90);
    card.fling();
    const way = [0, 0.15, 0.3].map((since) => card.lies({ mode: "goes", since, long: 0.3, answer: true }));
    expect([way.map(({ x }) => x), way.map(({ seen }) => seen)]).toEqual([[90, 90, 90], [1, 0.5, 0]]);
    pulled(card, 30, 1);
    card.letGo();
    card.rest(1 / 60);
    expect(card.lies(ASKS).x).toBe(0);
  });
});

type Page = Awaited<ReturnType<typeof openPage>>;
const page = (change?: (game: object) => object) => openPage(globals, "approve-or-deny", change);
const text = (at: Page, name: string) => at.part(name).textContent!;
/** The card that lies there, by what it asks. */
const shown = (at: Page): Ask => deck.find(({ ask }) => ask === text(at, "what"))!;
const tells = (at: Page) => at.root.hasAttribute("data-tells");
const servers = (at: Page) => (at.played() as unknown as { ending: () => { numbers: { s: number } } }).ending().numbers.s;
const answer = (at: Page, ok: boolean) => at.root.querySelector(`[data-answer="${ok ? "approve" : "deny"}"]`)!;
/** Begins a shift and waits until its first card can be answered. */
async function begun(change?: (game: object) => object): Promise<Page> {
  const at = await page(change);
  at.game.start();
  at.wait(2);
  return at;
}
/** A finger that comes down on the card, or on something else, and goes from there. */
function finger(at: Page, on: El = at.part("paper"), id = 1) {
  let x = 200;
  const tell = (what: string, clientX = x) => void on.dispatchEvent(new at.window.PointerEvent(what, { button: 0, bubbles: true, cancelable: true, pointerId: id, pointerType: "touch", clientX, clientY: 300 }));
  tell("pointerdown");
  return {
    pull(by: number, seconds = 0.5) {
      const steps = Math.round(seconds * 60);
      for (let i = 0; i < steps; i++) {
        x += by / steps;
        tell("pointermove");
        at.wait(1 / 60);
      }
    },
    up: () => tell("pointerup"),
    /** The browser has it for the page now, and says so with no place at all. */
    taken: () => tell("pointercancel", 0),
  };
}

describe("the card on its page", () => {
  test("says who asks, for what, and the how many-th it is; the next one is another", async () => {
    const at = await begun();
    const asked: string[] = [];
    for (let nth = 1; nth <= 20; nth++) {
      const { from, small, ok } = shown(at);
      expect([nth, text(at, "who"), text(at, "small"), text(at, "nth"), tells(at)]).toEqual([nth, `${from} agent`, small, `${nth}/20`, false]);
      asked.push(text(at, "what"));
      at.key(ok ? "ArrowRight" : "ArrowLeft");
      at.wait(1);
    }
    expect([new Set(asked).size, at.state(), text(at, "result")]).toEqual([20, "over", "All 20 settled. Not a scratch on the servers."]);
  });

  test("a finger that pulls it to the right approves, to the left denies, and one that brings it back does neither", async () => {
    for (const ok of [true, false]) {
      for (const right of [true, false]) {
        const at = await begun();
        while (shown(at).ok !== ok) at.key(ok ? "ArrowLeft" : "ArrowRight"), at.wait(1);
        const before = servers(at);
        const pull = finger(at);
        pull.pull(ok === right ? 100 : -100);
        pull.up();
        expect([ok, right, before - servers(at)]).toEqual([ok, right, right ? 0 : 1]);
      }
    }
    const at = await begun();
    const asks = text(at, "what");
    const back = finger(at);
    back.pull(100);
    back.pull(-90);
    back.up();
    at.wait(0.5);
    expect([text(at, "what"), text(at, "nth"), at.score(), servers(at)]).toEqual([asks, "1/20", 0, 3]);
  });

  test("a finger the browser takes for the page is no answer, however far the card was: it goes back to its place", async () => {
    for (const far of [120, -120]) {
      const at = await begun();
      const asks = text(at, "what");
      const pull = finger(at);
      pull.pull(far);
      expect(Number(at.played().asked!().x)).toBe(far);
      pull.taken();
      at.wait(1);
      expect([far, text(at, "what"), text(at, "nth"), servers(at), Math.abs(at.played().asked!().x)]).toEqual([far, asks, "1/20", 3, 0]);
    }
  });

  test("a second finger beside the one that has it neither moves nor answers it", async () => {
    const at = await begun();
    const first = finger(at);
    first.pull(30);
    const second = finger(at, at.part("stage"), 2);
    second.pull(-150);
    second.up();
    expect([at.played().asked!().x, text(at, "nth"), servers(at)]).toEqual([30, "1/20", 3]);
  });

  test("a button answers when it is clicked, and not as a finger comes down on it; and in a pause none does", async () => {
    const at = await begun();
    const { ok } = shown(at);
    const button = answer(at, ok);
    // Down, and off it again: the browser makes no click of that.
    button.dispatchEvent(new at.window.PointerEvent("pointerdown", { button: 0, bubbles: true, cancelable: true, pointerType: "touch" }));
    button.dispatchEvent(new at.window.PointerEvent("pointerup", { button: 0, bubbles: true, pointerType: "touch" }));
    expect(at.score()).toBe(0);
    at.part("pause").click();
    button.click();
    at.part("resume").click();
    at.wait(0.5);
    expect([at.score(), text(at, "nth")]).toEqual([0, "1/20"]);
    const focused = (found: string) => at.document.activeElement?.matches(found);
    (button as El & { focus: () => void }).focus();
    expect(focused("[data-answer]")).toBe(true);
    at.press(button, "touch").up();
    at.wait(1 / 60);
    // The keys are the stage's again; and whoever came to it with a key stays on it.
    expect([at.score() > 0, servers(at), focused("[data-stage]")]).toEqual([true, 3, true]);
    at.wait(1);
    expect(text(at, "nth")).toBe("2/20");
    const next = answer(at, shown(at).ok);
    (next as El & { focus: () => void }).focus();
    next.click();
    at.wait(1);
    expect([text(at, "nth"), servers(at), focused("[data-answer]")]).toEqual(["3/20", 3, true]);
  });

  test("the keys that go on after a mistake answer nothing: a space on a card that is asked is no no", async () => {
    const at = await begun();
    const asks = text(at, "what");
    for (const code of ["Space", "Enter"]) {
      expect(at.key(code)).toBe(true);
      at.wait(0.3);
    }
    expect([text(at, "what"), text(at, "nth"), servers(at), at.score()]).toEqual([asks, "1/20", 3, 0]);
  });

  test("what came of a mistake is said on it, with how many servers are left, for as long as it takes to read, and then the next one comes by itself", async () => {
    const at = await begun();
    const { ask, ok, oops } = shown(at);
    at.key(ok ? "ArrowLeft" : "ArrowRight");
    at.wait(0.5);
    expect([tells(at), text(at, "who"), text(at, "what"), text(at, "small")]).toEqual([true, `You ${ok ? "denied" : "approved"}: ${ask}`, oops, "2 servers left."]);
    at.wait(6);
    expect([tells(at), text(at, "nth")]).toEqual([false, "2/20"]);
    // Nobody answers this one.
    const { ask: late } = shown(at);
    at.wait(9);
    expect([tells(at), text(at, "who"), says.late.includes(text(at, "what")), text(at, "small")]).toEqual([true, `Out of time: ${late}`, true, "1 server left."]);
  });

  test("a press anywhere goes on from there, or a key: but not the one that made the mistake, still down", async () => {
    const goes: Record<string, (at: Page) => void> = {
      "a tap on the stage": (at) => finger(at, at.part("stage")).up(),
      "a tap on the card": (at) => finger(at).up(),
      "a space": (at) => void at.key("Space"),
      "either arrow": (at) => void at.key("ArrowLeft"),
      "a button": (at) => answer(at, true).click(),
    };
    for (const [how, press] of Object.entries(goes)) {
      const at = await begun();
      // Pulled to the wrong side, and that finger lets go at once and taps again.
      const wrong = finger(at);
      wrong.pull(shown(at).ok ? -100 : 100);
      wrong.up();
      at.wait(0.4);
      expect([how, tells(at)]).toEqual([how, true]);
      press(at);
      at.wait(1 / 60);
      expect([how, "too soon", tells(at)]).toEqual([how, "too soon", true]);
      at.wait(0.5);
      press(at);
      at.wait(1);
      expect([how, tells(at), text(at, "nth"), servers(at)]).toEqual([how, false, "2/20", 2]);
    }
    // A finger that came down on the card, and not on this: one held from before the time ran out, and one that was meant for the card and came too late.
    const at = await begun();
    const held = finger(at);
    held.pull(20);
    at.wait(9);
    expect(tells(at)).toBe(true);
    held.up();
    at.wait(0.1);
    expect(tells(at)).toBe(true);
    at.wait(6);
    at.key(shown(at).ok ? "ArrowLeft" : "ArrowRight");
    at.wait(0.1);
    const late = finger(at);
    at.wait(1);
    expect(tells(at)).toBe(true);
    late.up();
    at.wait(0.1);
    expect(tells(at)).toBe(true);
  });

  test("held out to a side as its time runs out it was answered, and in its place it was not", async () => {
    for (const [far, burnt] of [[100, 0], [20, 1]] as const) {
      const at = await begun();
      const { ok } = shown(at);
      const pull = finger(at);
      pull.pull(ok ? far : -far);
      while (text(at, "nth") === "1/20" && !tells(at)) at.wait(1 / 60);
      expect([far, servers(at)]).toEqual([far, SERVERS - burnt]);
    }
  });

  test("shows how much of its time is left, and that it runs short", async () => {
    const at = await begun();
    const style = (at.part("paper") as El & { style: { getPropertyValue: (name: string) => string } }).style;
    const left = () => Number(style.getPropertyValue("--left"));
    const seen: Array<[number, boolean]> = [];
    while (left() > 0) {
      seen.push([left(), at.part("paper").hasAttribute("data-ends")]);
      at.wait(1 / 60);
    }
    const lefts = seen.map(([now]) => now);
    expect(lefts.every((now, i) => i === 0 || now <= lefts[i - 1]!)).toBe(true);
    const ends = seen.filter(([, ends]) => ends).map(([now]) => now);
    expect([Math.max(...ends) < 0.36, Math.min(...seen.filter(([, ends]) => !ends).map(([now]) => now)) >= 0.35, ends.length > 60]).toEqual([true, true, true]);
    // A pause stops it.
    at.wait(9);
    const now = left();
    at.part("pause").click();
    at.wait(5);
    expect(left()).toBe(now);
  });

  test("whoever does not see it hears each card once, with how the one before was answered, and what came of a mistake", async () => {
    const at = await page();
    const heard: string[] = [];
    let now = "";
    Object.defineProperty(at.part("heard"), "textContent", { configurable: true, get: () => now, set: (said: string) => void (heard.push((now = said))) });
    at.game.start();
    at.wait(2);
    const first = shown(at);
    const says = ({ from, ask, small }: Ask) => `${from} agent: ${ask}. ${small}`;
    expect(heard.filter(Boolean)).toEqual([says(first)]);
    at.key(first.ok ? "ArrowRight" : "ArrowLeft");
    at.wait(1);
    const second = shown(at);
    expect(heard.filter(Boolean).slice(1)).toEqual([`Right. ${says(second)}`]);
    at.key(second.ok ? "ArrowLeft" : "ArrowRight");
    at.wait(0.5);
    expect(heard.filter(Boolean).slice(2)).toEqual([`Wrong. You ${second.ok ? "denied" : "approved"}. ${second.oops} 2 servers left.`]);
    at.wait(7);
    // There is no "Right." before the card after a mistake; and a pause takes nothing back.
    expect(now).toBe(says(shown(at)));
    at.part("pause").click();
    at.wait(1);
    expect(now).toBe(says(shown(at)));
  });

  test("the card is all for the eye, and what is heard is outside it, said at once", () => {
    expect(read("src/components/games/Card.astro")).toContain('<div class="pile" data-pile aria-hidden="true">');
    expect(read("src/components/games/Answers.astro")).toContain('<p class="only-read" aria-live="assertive" data-heard></p>');
    // Its words are away in a pause, or that would be time to think; the time and the stamps with them.
    expect(read("src/components/games/Card.astro")).toMatch(/:global\(\.game\[data-state='paused'\]\) \.paper\[data-paper\] > \* \{\s*visibility: hidden;/);
  });

  test("the game is told where the card lies, and after a shift where the one with the score does: at its beginning, and whenever the page is laid out again", async () => {
    const told: object[] = [];
    const at = await page((game) => Object.assign(game, { behind: (card: object) => void told.push(card) }));
    const places = { "[data-pile]": { left: 16, top: 120, width: 358 }, ".outcome": { left: 5, top: 90, width: 380 } };
    for (const [found, { left, top, width }] of Object.entries(places)) {
      for (const [key, value] of Object.entries({ offsetLeft: left, offsetTop: top, offsetWidth: width })) Object.defineProperty(at.root.querySelector(found)!, key, { configurable: true, value });
    }
    at.game.start();
    at.wait(1);
    expect(told.splice(0)).toEqual([places["[data-pile]"]]);
    at.laidOut();
    at.laidOut();
    expect(told.splice(0)).toEqual([places["[data-pile]"], places["[data-pile]"]]);
    at.wait(60);
    expect([at.state(), told.splice(0)]).toEqual(["over", [places[".outcome"]]]);
    at.laidOut();
    expect(told).toEqual([places[".outcome"]]);
  });

  test("after a shift the card with the score says what came of the last mistake, and of none where there was none; and a dare says it too", async () => {
    const at = await begun();
    let last = shown(at);
    while (at.state() === "riding") {
      last = shown(at) ?? last;
      if (!tells(at)) at.key(last.ok ? "ArrowLeft" : "ArrowRight");
      at.wait(0.2);
    }
    expect([at.state(), text(at, "came")]).toEqual(["over", `You ${last.ok ? "denied" : "approved"}: ${last.ask}. ${last.oops}`]);
    expect([text(at, "said"), text(at, "result")]).toEqual([last.ok ? "One no too many." : "One yes too many.", "0 settled before the last server went."]);
    at.wait(1);
    at.part("again").click();
    at.wait(2);
    while (at.state() === "riding") {
      if (!tells(at)) at.key(shown(at).ok ? "ArrowRight" : "ArrowLeft");
      at.wait(0.2);
    }
    expect([at.state(), text(at, "came"), text(at, "said")]).toEqual(["over", "", "The office still stands!"]);
  });

  test("a finger that goes up or down beside the card moves the page as ever, also while it is played; on the card it is the game's", () => {
    const card = read("src/components/games/Card.astro");
    const ruled = [...card.matchAll(/\n {2}([^\n{}@]+) \{([^{}]*touch-action: ([^;]+);[^{}]*)\}/g)].map(([, on, , how]) => [on, how]);
    expect(ruled).toEqual([[":global(.game[data-asked][data-state='riding'])", "pan-y pinch-zoom"], [".pile", "none"]]);
    // That is said over the stage's own word for every game, by one more thing it asks for.
    expect(read("src/components/games/Stage.astro")).toMatch(/\n {2}\.game\[data-state='riding'\] \{\s*touch-action: none;/);
    expect(read("src/components/games/Answers.astro")).not.toContain("touch-action");
  });

  test("its stage has room for it, its answers and whoever asks in every window, and is no higher than there is room for under a header", async () => {
    const [card, stage, own] = ["Card", "Stage", "GamePage"].map((name) => read(`src/components/games/${name}.astro`)) as [string, string, string];
    const { TALL, WIDE } = await load<{ TALL: number; WIDE: number }>("office.mjs");
    /** The words of a rule's length, by where they stand. */
    const said = (text: string, after: RegExp, name: string) => new RegExp(`${after.source}[\\s\\S]*?--${name}: ([^;]+);`).exec(text)![1]!;
    const px = (length: string, w: number, h: number, wide = w): number => {
      const sizes: Record<string, number> = { rem: 16, vw: w / 100, svh: h / 100, cqw: wide / 100 };
      const plain = length.replace(/([\d.]+)(rem|vw|svh|cqw)/g, (_, count: string, unit: string) => String(Number(count) * sizes[unit]!));
      return new Function("clamp", `return ${plain}`)((least: number, wanted: number, most: number) => Math.max(least, Math.min(wanted, most))) as number;
    };
    const rule = /\.game\[data-asked\]\[data-game\]\) \{/;
    const [well, foot, high] = ["well", "foot", "paper-high"].map((name) => said(card, rule, name)) as [string, string, string];
    const low = /\(max-height: 25\.9rem\) and \(max-width: 33\.99rem\) \{\s*:global\(\.game\[data-asked\] > \*\) \{/;
    const onOwn = said(card, /main > \.game\[data-asked\]\) \{/, "tall");
    expect([stage.includes("--high: var(--tall, clamp(15rem, 100svh - 5.5rem, var(--well)));"), own.includes("--tall: clamp(clamp(15rem, 100svh, 16rem), 100svh - 17rem, 36rem);")]).toEqual([true, true]);
    const windows = [[1920, 1080], [1366, 660], [1280, 800], [768, 1024], [430, 932], [390, 740], [360, 640], [360, 480], [320, 568], [320, 454]] as const;
    for (const [w, h] of windows) {
      const landing = Math.max(240, Math.min(h - 88, px(well, w, h)));
      const alone = w < 768 ? px(onOwn, w, h) : px("clamp(clamp(15rem, 100svh, 16rem), 100svh - 17rem, 36rem)", w, h);
      for (const [where, tall] of [["landing", landing], ["its own page", alone]] as const) {
        const [wide, tight] = [Math.min(w, 1240), tall <= 414 && w < 544];
        // Closer together only on the lowest of them.
        expect([where, w, h, tight]).toEqual([where, w, h, where === "landing" && h < 500]);
        const [under, paper] = tight ? ["foot", "paper-high"].map((name) => px(said(card, low, name), w, h, wide)) : [foot, high].map((length) => px(length, w, h, wide));
        // Over it there is room for a face at the least.
        const over = (tall - under! - paper!) / Math.min(wide / WIDE, tall / TALL);
        const beside = tall <= 382 && w >= 544;
        expect([where, w, h, Math.round(tall), beside || over >= 58, tall <= Math.max(h, 432)]).toEqual([where, w, h, Math.round(tall), true, true]);
      }
      expect([w, h, landing <= Math.max(240, h - 88)]).toEqual([w, h, true]);
    }
  });

  test("each answer has a key of its own and a name in both languages, the no on the left", async () => {
    const { answers } = frontOf("approve-or-deny");
    expect(answers.map(({ name, key }) => [name, key])).toEqual([["deny", "ArrowLeft"], ["approve", "ArrowRight"]]);
    const words = await load<Record<"en" | "id", { answers: Record<string, string> }>>("words.mjs");
    for (const locale of ["en", "id"] as const) expect([locale, Object.keys(words[locale].answers).sort()]).toEqual([locale, ["approve", "deny"]]);
  });
});
