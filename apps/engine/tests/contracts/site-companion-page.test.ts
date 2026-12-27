/**
 * The companion on its page: what `site-companion.test.ts` holds its rules to, held here where they meet a page that
 * changes under it.
 *
 * A cat that found a good place is not done with it. The window is made narrower and the words run anew, a chapter's
 * parts are still sliding in when the page already stands, a press opens a list where it sits. The page here is a few
 * boxes, and its clock is wound by hand.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";

const ROOT = join(import.meta.dir, "../../../..");
const SITE = join(ROOT, "apps/site/src/companion");

type Box = { x: number; y: number; w: number; h: number };
interface Mate {
  start: () => void;
  stop: () => void;
}
const { overlaps } = (await import(join(SITE, "spot.mjs"))) as { overlaps: (a: Box, b: Box) => boolean };
const { ROLES } = (await import(join(SITE, "roles.mjs"))) as { ROLES: Record<string, { ride: string; rest: string }> };

/** As much of an element as is looked at or touched here. */
interface El {
  dataset: Record<string, string | undefined>;
  style: Record<string, string>;
  classList: { contains: (name: string) => boolean };
  parentElement: El | null;
  innerHTML: string;
  closest: (found: string) => El | null;
  querySelector: (found: string) => El | null;
  dispatchEvent: (event: object) => boolean;
}
type Made = new (what: string, how?: object) => object;
interface Dom {
  document: El & { body: El; documentElement: El; createRange: () => object; createTreeWalker: (...asked: unknown[]) => object };
  Element: { prototype: object };
  dispatchEvent: El["dispatchEvent"];
  setTimeout: (run: () => void, ms: number) => number;
  Event: Made;
  MouseEvent: Made;
  PointerEvent: Made;
  [other: string]: unknown;
}

const PHONE = { width: 390, height: 740, tall: 4000, cat: { w: 77, h: 64 } };
const DESK = { width: 1280, height: 800, tall: 4000, cat: { w: 144, h: 120 } };

const globals = borrowedGlobals();
afterEach(() => globals.giveBack());

/** A page of boxes, each written on its element as `data-box`, with the cat of a phone or of a mouse on it. */
async function visit(screen: typeof PHONE, html: string, scrolled = 0) {
  const kind = screen === PHONE ? "road" : "drive";
  const driver = ((await import(join(SITE, `${kind}.mjs`))) as Record<string, (root: El) => Mate>)[kind]!;
  // The dashboard's tests have the one there is.
  const dom = (await import(createRequire(join(ROOT, "apps/dashboard/package.json")).resolve("happy-dom"))) as { Window: new () => Dom };
  const window = new dom.Window();
  const { document } = window;
  const size = { ...screen };
  const pictures = ["asleep", "asleep-large", "startled", ...Object.values(ROLES).flatMap(({ ride, rest }) => [ride, `${ride}-left`, rest])];
  document.body.innerHTML = `<div class="page">${html}<div class="mates"><i class="mate-puff"></i><span class="mate"><span class="mate-lean"><span class="mate-hop"><span class="mate-cat"></span></span></span></span></div></div>`;
  const page = document.querySelector(".page")!;
  const root = document.querySelector(".mates")!;
  const mate = root.querySelector(".mate")!;
  root.dataset.files = JSON.stringify(Object.fromEntries(pictures.map((name) => [name, name])));

  const measured = (el: El | null) => {
    const [x = 0, y = 0, w = 0, h = 0] = el === page ? [0, 0, size.width, size.tall] : (el?.dataset.box ?? "").split(" ").map(Number);
    return { left: x, right: x + w, width: w, top: y - scrolled, bottom: y - scrolled + h, height: h };
  };
  const give = (to: object, what: Record<string, () => unknown>) => Object.defineProperties(to, Object.fromEntries(Object.entries(what).map(([name, get]) => [name, { get, configurable: true }])));
  Object.assign(window.Element.prototype, {
    getBoundingClientRect(this: El) {
      return measured(this);
    },
    animate() {},
  });
  document.createRange = () => {
    let of: El | null = null;
    return { selectNodeContents: (text: El) => void (of = text.parentElement!.closest("[data-box]")), getClientRects: () => (of ? [measured(of)] : []) };
  };
  let looked = 0;
  const walk = document.createTreeWalker.bind(document);
  document.createTreeWalker = (...asked) => (looked++, walk(...asked));
  give(window, { scrollY: () => scrolled, innerHeight: () => size.height });
  give(document.documentElement, { clientWidth: () => size.width, scrollHeight: () => size.tall });
  give(mate, { offsetWidth: () => size.cat.w, offsetHeight: () => size.cat.h });

  let now = 0;
  let made = 0;
  const due = new Map<number, { at: number; run: (now: number) => void }>();
  const later = (run: (now: number) => void, ms = 0) => (due.set(++made, { at: now + ms, run }), made);
  const never = (id: number) => void due.delete(id);
  window.setTimeout = later;
  globals.borrow({
    window, document, Element: window.Element, NodeFilter: window.NodeFilter,
    performance: { now: () => now },
    requestAnimationFrame: (draw: (now: number) => void) => later(draw, 1000 / 60),
    cancelAnimationFrame: never,
    clearTimeout: never,
    // Every picture is there as soon as it is asked for.
    Image: class { src = ""; decode = () => ({ then: (done: () => void) => done() }); },
  });
  const cat = driver(root);
  const says = (el: El, what: string) => void el.dispatchEvent(new window.Event(what, { bubbles: true }));
  return {
    cat, size, says,
    find: (what: string) => document.querySelector(what)!,
    is: (name: string) => root.classList.contains(name),
    /** The picture it is shown in. */
    as: () => /url\("?([\w-]+)"?\)/.exec(root.querySelector(".mate-cat")!.style.backgroundImage ?? "")?.[1],
    /** Lets some time go by. */
    pass(ms: number) {
      const end = now + ms;
      for (;;) {
        const [next] = [...due].filter(([, { at }]) => at <= end).sort(([, a], [, b]) => a.at - b.at);
        if (!next) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].run(now);
      }
      now = end;
    },
    waits: () => due.size,
    /** How often all of the page was looked through. */
    looked: () => looked,
    scroll(y: number) {
      scrolled = y;
      window.dispatchEvent(new window.Event("scroll"));
    },
    resize(to: Partial<typeof PHONE>) {
      Object.assign(size, to);
      window.dispatchEvent(new window.Event("resize"));
    },
    hand: (x: number, y: number) => void window.dispatchEvent(new window.PointerEvent("pointermove", { pointerType: "mouse", clientX: x, clientY: y })),
    click: () => void document.body.dispatchEvent(new window.MouseEvent("click", { bubbles: true })),
    /** Something of the page goes to another place on it. */
    put: (what: string, { x, y, w, h }: Box) => void (document.querySelector(what)!.dataset.box = [x, y, w, h].join(" ")),
    /** Where the cat is on the page. */
    box(): Box {
      const [x = NaN, y = NaN] = /translate3d\(([-\d.]+)px, ([-\d.]+)/.exec(mate.style.transform ?? "")?.slice(1).map(Number) ?? [];
      return kind === "road" ? { x, y: scrolled + size.height - size.cat.h, ...size.cat } : { x, y, ...size.cat };
    },
  };
}
const boxed = ({ x, y, w, h }: Box) => `data-box="${x} ${y} ${w} ${h}"`;

describe("along a phone's foot", () => {
  /** Half way down the page, where half of the way along the foot is. */
  const HALF = 1630;
  const middle = (width: number) => (width - PHONE.cat.w - 64) / 2;
  const chapter = (inside = "") => `<section data-role="tour" ${boxed({ x: 0, y: 0, w: 390, h: 4000 })}>${inside}</section>`;
  /** The line the cat rides on: words above it are in nobody's way. */
  const LINE = HALF + PHONE.height - 40;

  test("it comes up where the page is, and does not race there from the window's edge", async () => {
    const at = await visit(PHONE, chapter(), HALF);
    at.cat.start();
    at.pass(20);
    expect(at.box().x).toBeCloseTo(middle(390), 0);
    expect(at.is("is-out")).toBe(true);
  });

  test("words that are still sliding in when the page stands are seen once they are there", async () => {
    const words = { x: 100, y: LINE + 200, w: 120, h: 24 };
    const at = await visit(PHONE, chapter(`<p ${boxed(words)}>late</p>`), HALF);
    at.cat.start();
    at.pass(1000);
    const first = at.box().x;
    expect(first).toBeCloseTo(middle(390), 0);
    // Here they are, across its place: it steps aside.
    at.put("p", { ...words, y: LINE });
    at.says(at.find("p"), "transitionend");
    at.pass(1000);
    expect(at.is("is-down")).toBe(false);
    expect(Math.abs(at.box().x - first)).toBeGreaterThan(50);
    expect(overlaps(at.box(), { ...words, y: LINE })).toBe(false);
    // And across the whole line: it ducks.
    at.put("p", { x: 0, y: LINE, w: 390, h: 24 });
    at.says(at.find("p"), "transitionend");
    at.pass(1000);
    expect(at.is("is-down")).toBe(true);
    // Gone again, it comes up.
    at.put("p", { ...words, y: LINE + 300 });
    at.says(at.find("p"), "transitionend");
    at.pass(1000);
    expect(at.is("is-down")).toBe(false);
  });

  test("a chapter whose parts go on arriving does not keep it standing on words", async () => {
    const at = await visit(PHONE, chapter(`<p ${boxed({ x: 0, y: LINE + 300, w: 390, h: 24 })}>words</p>`), HALF);
    at.cat.start();
    at.pass(1000);
    expect(at.is("is-down")).toBe(false);
    // Scrolled on to a line that is full, with one part after the other ending its way in.
    at.scroll(HALF + 300);
    const arrives = () => {
      at.pass(60);
      at.says(at.find("p"), "transitionend");
    };
    for (let part = 0; part < 5; part++) arrives();
    expect([at.is("is-riding"), at.is("is-down")]).toEqual([false, true]);
    // The line is free once the last is there: that is seen too, and then nobody looks any more.
    at.put("p", { x: 0, y: LINE + 900, w: 390, h: 24 });
    arrives();
    at.pass(150);
    expect(at.is("is-down")).toBe(false);
    const looked = at.looked();
    at.pass(5000);
    expect(at.looked()).toBe(looked);
  });

  test("what arrives elsewhere on the page does not wake it", async () => {
    const at = await visit(PHONE, chapter(`<p ${boxed({ x: 0, y: 100, w: 300, h: 24 })}>far up</p>`), HALF);
    at.cat.start();
    at.pass(15_000);
    expect([at.is("is-asleep"), at.as()]).toEqual([true, "asleep"]);
    const where = at.box().x;
    // Its own ducking and coming up are movements of the page too, and end like any other.
    at.says(at.find(".mate-lean"), "transitionend");
    at.pass(5000);
    expect([at.is("is-asleep"), at.as(), at.box().x]).toEqual([true, "asleep", where]);
    // Words where it sleeps are another matter.
    at.put("p", { x: 90, y: LINE, w: 120, h: 24 });
    at.says(at.find("p"), "transitionend");
    at.pass(1000);
    expect([at.is("is-asleep"), at.as()]).toEqual([false, ROLES.tour!.rest]);
    expect(Math.abs(at.box().x - where)).toBeGreaterThan(50);
    // Moved again shortly before its next sleep, it has its whole rest before it once more.
    at.pass(10_000);
    at.put("p", { x: at.box().x, y: LINE, w: 40, h: 24 });
    at.says(at.find("p"), "transitionend");
    at.pass(5000);
    expect(at.is("is-asleep")).toBe(false);
    at.pass(9000);
    expect(at.is("is-asleep")).toBe(true);
  });

  test("a phone that is turned has another line, and it goes to its place on it", async () => {
    const at = await visit(PHONE, chapter(), HALF);
    at.cat.start();
    at.pass(1000);
    // As far down as before, in a window twice as wide.
    at.resize({ width: 780 });
    at.pass(1500);
    expect(at.box().x).toBeCloseTo(middle(780), 0);
  });

  test("told to stop, it is gone and hears nothing more", async () => {
    const at = await visit(PHONE, chapter(), HALF);
    at.cat.start();
    at.pass(1000);
    at.cat.stop();
    expect(["is-road", "is-out", "is-riding", "is-down", "is-asleep"].filter(at.is)).toEqual([]);
    for (const again of [() => at.scroll(HALF + 300), () => at.resize({ width: 780 }), () => at.says(at.find("section"), "transitionend")]) again();
    expect(at.waits()).toBe(0);
    expect(at.is("is-riding")).toBe(false);
  });
});

describe("with a mouse", () => {
  const HAND = { x: 640, y: 400 };
  const FAR = { x: 0, y: 3000, w: 200, h: 24 };
  const chapter = (inside = "") => `<section data-role="tour" ${boxed({ x: 0, y: 0, w: 1280, h: 4000 })}>${inside}</section>`;
  /** A little more than the cat, where the cat is. */
  const over = ({ x, y, w, h }: Box): Box => ({ x: x - 5, y: y + 30, w: w + 10, h: h - 60 });

  /** The cat parked beside a pointer that rests. */
  async function parked(inside = `<p ${boxed(FAR)}>words</p>`) {
    const at = await visit(DESK, chapter(inside));
    at.cat.start();
    at.hand(HAND.x, HAND.y);
    at.pass(3000);
    expect(at.is("is-out")).toBe(true);
    expect(at.as()).toBe(ROLES.tour!.rest);
    return at;
  }

  test("words that run anew in a narrower window, slide in late or open under a press are not stood on", async () => {
    const came: Array<[string, (at: Awaited<ReturnType<typeof parked>>) => void]> = [
      ["a narrower window", (at) => at.resize({})],
      ["parts that slide in", (at) => at.says(at.find("p"), "transitionend")],
      ["a press", (at) => at.click()],
    ];
    for (const [how, comes] of came) {
      const at = await parked();
      const words = over(at.box());
      at.put("p", words);
      // Nothing said so yet, and a parked cat does not measure the page for ever.
      at.pass(1000);
      expect([how, overlaps(at.box(), words)]).toEqual([how, true]);
      comes(at);
      at.pass(3000);
      expect([how, overlaps(at.box(), words), at.is("is-out")]).toEqual([how, false, true]);
      const looked = at.looked();
      at.pass(3000);
      expect([how, at.looked()]).toEqual([how, looked]);
      globals.giveBack();
    }
  });

  test("what changed while it was on its way is looked at when it gets there", async () => {
    const there = (await parked()).box();
    globals.giveBack();
    const at = await visit(DESK, chapter(`<p ${boxed(FAR)}>words</p>`));
    at.cat.start();
    at.hand(HAND.x, HAND.y);
    at.pass(500);
    expect(at.as()).toBe("ride");
    // Where it is going there are words now.
    at.put("p", over(there));
    at.says(at.find("p"), "transitionend");
    at.pass(4000);
    expect(at.as()).toBe(ROLES.tour!.rest);
    expect(overlaps(at.box(), over(there))).toBe(false);
  });

  test("all that is written is in its way, whatever it is written in", async () => {
    const there = (await parked()).box();
    // A command in its box, a label, a word in no element of its own: none is a heading, a paragraph or a list.
    for (const [as, html] of Object.entries({
      command: `<div><code ${boxed(over(there))}>curl | sh</code><button ${boxed({ x: 1200, y: 700, w: 40, h: 40 })}>Copy</button></div>`,
      label: `<span ${boxed(over(there))}>Start here</span>`,
      bare: `<div ${boxed(over(there))}>words</div>`,
    })) {
      globals.giveBack();
      const at = await parked(html);
      expect([as, overlaps(at.box(), over(there))]).toEqual([as, false]);
    }
    // An empty box is ground like any other, and so is the air a large letter is measured with above and under its button.
    for (const html of [`<div ${boxed(over(there))}> </div>`, `<a ${boxed({ x: 0, y: 3000, w: 300, h: 90 })}><span ${boxed(over(there))}>Install</span></a>`]) {
      globals.giveBack();
      expect((await parked(html)).box()).toEqual(there);
    }
  });

  test("sent away in the middle of a visit, it leaves every chapter its picture and nothing running", async () => {
    const at = await visit(DESK, chapter(`<div data-place data-cat="0 0 1 1" ${boxed({ x: 900, y: 100, w: 300, h: 300 })}></div>`));
    at.cat.start();
    at.hand(600, 700);
    at.pass(50);
    for (let x = 580; x >= 200; x -= 20) {
      at.hand(x, 700);
      at.pass(16);
    }
    expect([at.is("is-out"), at.find("[data-place]").classList.contains("is-away")]).toEqual([true, true]);
    at.cat.stop();
    expect([at.is("is-out"), at.find("[data-place]").classList.contains("is-away")]).toEqual([false, false]);
    at.pass(100);
    expect(at.waits()).toBe(0);
    at.hand(900, 200);
    at.pass(1000);
    expect(at.is("is-out")).toBe(false);
  });
});
