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
  back?: () => void;
}
interface Call {
  from: Box;
  at: { x: number; y: number };
  home: (size: Box) => Box;
  chapter?: string;
  bar?: El;
  ended: () => void;
}
const { overlaps } = (await import(join(SITE, "spot.mjs"))) as { overlaps: (a: Box, b: Box) => boolean };
const { ROLES } = (await import(join(SITE, "roles.mjs"))) as { ROLES: Record<string, { ride: string; rest: string; throws: string }> };

/** As much of an element as is looked at or touched here. */
interface El {
  dataset: Record<string, string | undefined>;
  style: Record<string, string>;
  classList: { contains: (name: string) => boolean };
  parentElement: El | null;
  innerHTML: string;
  closest: (found: string) => El | null;
  querySelector: (found: string) => El | null;
  querySelectorAll: (found: string) => Iterable<El>;
  hidden: boolean;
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
  KeyboardEvent: Made;
  getSelection: () => object;
  PointerEvent: Made;
  [other: string]: unknown;
}

const PHONE = { width: 390, height: 740, tall: 4000, cat: { w: 77, h: 64 } };
const DESK = { width: 1280, height: 800, tall: 4000, cat: { w: 144, h: 120 } };

const globals = borrowedGlobals();
afterEach(() => globals.giveBack());

/** A page of boxes, each written on its element as `data-box`, with the cat of a phone or of a mouse on it. */
async function visit(screen: typeof PHONE, html: string, scrolled = 0, how: { kind?: "road" | "drive" | "calls"; signs?: boolean; bar?: string } = {}) {
  const kind = how.kind ?? (screen === PHONE ? "road" : "drive");
  const { road } = (await import(join(SITE, "road.mjs"))) as { road: (root: El, how: { signs: boolean; back: boolean }) => Mate };
  const { drive } = (await import(join(SITE, "drive.mjs"))) as { drive: (root: El, call: Call) => Mate };
  const { createCalls } = (await import(join(SITE, "calls.mjs"))) as { createCalls: (asked: object) => Calls };
  // The dashboard's tests have the one there is.
  const dom = (await import(createRequire(join(ROOT, "apps/dashboard/package.json")).resolve("happy-dom"))) as { Window: new () => Dom };
  const window = new dom.Window();
  const { document } = window;
  const size = { ...screen };
  const pictures = ["asleep", "startled", ...Object.values(ROLES).flatMap(({ ride, rest }) => [ride, `${ride}-left`, rest])];
  document.body.innerHTML = `<div class="page">${html}<div class="mates"><i class="mate-puff"></i><span class="mate"><span class="mate-lean"><span class="mate-hop"><span class="mate-cat"></span><span class="mate-hit"></span><span class="cat-sign">Click me!</span></span></span></span>${THROWN}</div><button data-back hidden>Back</button></div>`;
  const page = document.querySelector(".page")!;
  const root = document.querySelector(".mates")!;
  const mate = root.querySelector(".mate")!;
  const back = document.querySelector("[data-back]")!;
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
    /** An animation is over when its time is. */
    animate(this: El, _frames: object, { duration }: { duration: number }) {
      const run: { onfinish?: () => void } = {};
      later(() => run.onfinish?.(), duration);
      return run;
    },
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
  give(root.querySelector(".cat-sign")!, { offsetHeight: () => 30 });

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
    Image: class { src = ""; decode = () => ({ then: (done: () => void) => done(), catch: () => Promise.resolve() }); },
    getComputedStyle: (el: El) => ({ cursor: el.dataset.cursor ?? "auto" }),
    sessionStorage: undefined,
    localStorage: undefined,
  });
  let ended = 0;
  /** Where it was clicked, at the window's foot, and where it goes back to. */
  const home = { x: 560, y: size.height - size.cat.h, ...size.cat };
  const signs = how.signs ?? false;
  const calls = kind === "calls" ? createCalls({ root, button: back, home: () => home, atHome: async (came: boolean) => road(root, { signs, back: came }) }) : null;
  const cat =
    kind === "road" ? road(root, { signs, back: false })
    : drive(root, { from: home, at: { x: 640, y: size.height - 20 }, home: () => home, ...(how.bar ? { bar: document.querySelector(how.bar)! } : {}), ended: () => void ended++ });
  const says = (el: El, what: string) => void el.dispatchEvent(new window.Event(what, { bubbles: true }));
  return {
    cat, size, says, home, calls: calls!, back,
    ended: () => ended,
    /** What is in the air or has just landed. */
    thrown: () => [...root.querySelectorAll(".thrown")].filter((el) => el.dataset.thrown === undefined).map((el) => el.dataset.what),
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
    /** A press on something of the page, or on nothing of it. */
    click: (what = "body", x = 0, y = 0) => void document.querySelector(what)!.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y })),
    select: (some: boolean) => void (window.getSelection = () => ({ isCollapsed: !some })),
    key: (key: string) => void document.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true })),
    /** Something of the page goes to another place on it. */
    put: (what: string, { x, y, w, h }: Box) => void (document.querySelector(what)!.dataset.box = [x, y, w, h].join(" ")),
    /** Where the cat is on the page. */
    box(): Box {
      const [x = NaN, y = NaN] = /translate3d\(([-\d.]+)px, ([-\d.]+)/.exec(mate.style.transform ?? "")?.slice(1).map(Number) ?? [];
      return root.classList.contains("is-road") ? { x, y: scrolled + size.height - size.cat.h, ...size.cat } : { x, y, ...size.cat };
    },
  };
}
interface Calls {
  isOut: () => boolean;
  allow: (may: boolean) => void;
  call: (from: Box, event: object) => Promise<void>;
}
/** The drawings it throws, each a pattern that is copied. */
const THROWN = [...new Set(Object.values(ROLES).map(({ throws }) => throws)), "burst"].map((name) => `<span class="thrown" data-thrown="${name}" data-what="${name}"></span>`).join("");
/** Lets what was promised come. */
const settled = () => new Promise<void>((done) => setImmediate(done));
const boxed = ({ x, y, w, h }: Box) => `data-box="${x} ${y} ${w} ${h}"`;

describe("along the window's foot", () => {
  /** Half way down the page, where half of the way along the foot is. */
  const HALF = 1630;
  const middle = (width: number) => (width - PHONE.cat.w) / 2;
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

  test("words that are still sliding in when the page stands are seen once they are there, and it steps aside", async () => {
    const words = { x: 150, y: LINE + 200, w: 60, h: 24 };
    const at = await visit(PHONE, chapter(`<p ${boxed(words)}>late</p>`), HALF);
    at.cat.start();
    at.pass(1000);
    const first = at.box().x;
    expect(first).toBeCloseTo(middle(390), 0);
    at.put("p", { ...words, y: LINE });
    at.says(at.find("p"), "transitionend");
    at.pass(1000);
    expect(Math.abs(at.box().x - first)).toBeGreaterThan(20);
    expect(overlaps(at.box(), { ...words, y: LINE })).toBe(false);
  });

  test("it is never away: where the whole line is written it stays where the page put it", async () => {
    const at = await visit(PHONE, chapter(`<p ${boxed({ x: 0, y: LINE, w: 390, h: 24 })}>words</p>`), HALF);
    at.cat.start();
    at.pass(1000);
    expect([at.is("is-out"), at.box().x]).toEqual([true, expect.closeTo(middle(390), 0)]);
    // A picture is no reason to go anywhere far either: it stands before it.
    globals.giveBack();
    const before = await visit(DESK, `<section data-role="tour" ${boxed({ x: 0, y: 0, w: 1280, h: 4000 })}><img ${boxed({ x: 0, y: 2200, w: 1280, h: 300 })}><p ${boxed({ x: 560, y: 2380, w: 120, h: 24 })}>words</p></section>`, 1600, { kind: "road" });
    before.cat.start();
    before.pass(1000);
    expect(overlaps(before.box(), { x: 560, y: 2380, w: 120, h: 24 })).toBe(false);
    expect(Math.abs(before.box().x - 568)).toBeLessThan(2 * DESK.cat.w + 1);
  });

  test("what is to press under it keeps its tap, and the cat takes one where it hides nothing", async () => {
    const button = { x: 0, y: LINE, w: 390, h: 40 };
    const at = await visit(PHONE, chapter(`<a ${boxed(button)}>Install</a>`), HALF);
    at.cat.start();
    at.pass(1000);
    expect(at.is("is-standing")).toBe(false);
    at.scroll(HALF + 200);
    expect(at.is("is-standing")).toBe(false);
    at.pass(1000);
    expect(at.is("is-standing")).toBe(true);
    // A mouse hits what is left of a wide one, so there it is only for what the cat would hide.
    globals.giveBack();
    for (const [w, stands] of [[390, true], [80, false]] as const) {
      const mouse = await visit(PHONE, chapter(`<a ${boxed({ x: 156 + 38 - w / 2, y: LINE, w, h: 40 })}>Install</a><p ${boxed({ x: 0, y: LINE, w: 390, h: 20 })}>words</p><b ${boxed({ x: 0, y: LINE, w: 150, h: 40 })}><a ${boxed({ x: 0, y: LINE, w: 150, h: 40 })}>a</a><a ${boxed({ x: 240, y: LINE, w: 150, h: 40 })}>b</a></b>`), HALF, { signs: true });
      mouse.cat.start();
      mouse.pass(1000);
      expect([w, mouse.is("is-standing")]).toEqual([w, stands]);
      globals.giveBack();
    }
  });

  test("a chapter whose parts go on arriving does not keep it from looking, and then nobody looks any more", async () => {
    const at = await visit(PHONE, chapter(`<p ${boxed({ x: 150, y: LINE + 300, w: 60, h: 24 })}>words</p>`), HALF);
    at.cat.start();
    at.pass(1000);
    at.scroll(HALF + 300);
    for (let part = 0; part < 5; part++) {
      at.pass(60);
      at.says(at.find("p"), "transitionend");
    }
    at.pass(400);
    expect(at.is("is-riding")).toBe(false);
    expect(overlaps(at.box(), { x: 150, y: LINE + 300, w: 60, h: 24 })).toBe(false);
    const looked = at.looked();
    at.pass(5000);
    expect(at.looked()).toBe(looked);
  });

  test("what arrives elsewhere on the page does not wake it, and its own sign is not words in its way", async () => {
    const at = await visit(PHONE, chapter(`<p ${boxed({ x: 0, y: 100, w: 300, h: 24 })}>far up</p>`), HALF);
    at.find(".cat-sign").dataset.box = [100, LINE, 120, 24].join(" ");
    at.cat.start();
    at.pass(15_000);
    expect([at.is("is-asleep"), at.as(), at.box().x]).toEqual([true, "asleep", expect.closeTo(middle(390), 0)]);
    const where = at.box().x;
    // Its own coming up is a movement of the page too, and ends like any other.
    at.says(at.find(".mate-lean"), "transitionend");
    at.pass(5000);
    expect([at.is("is-asleep"), at.as(), at.box().x]).toEqual([true, "asleep", where]);
    // Words where it sleeps are another matter.
    at.put("p", { x: 150, y: LINE, w: 60, h: 24 });
    at.says(at.find("p"), "transitionend");
    at.pass(1000);
    expect([at.is("is-asleep"), at.as()]).toEqual([false, ROLES.tour!.rest]);
    expect(at.box().x).not.toBeCloseTo(where, 0);
    // And it has its whole rest before it once more.
    at.pass(10_000);
    expect(at.is("is-asleep")).toBe(false);
    at.pass(3000);
    expect(at.is("is-asleep")).toBe(true);
  });

  test("with a mouse it holds up its sign when the page stops, and lowers it when it goes on", async () => {
    const at = await visit(DESK, `<section data-role="tour" ${boxed({ x: 0, y: 0, w: 1280, h: 4000 })}></section>`, 1600, { kind: "road", signs: true });
    at.cat.start();
    at.pass(300);
    expect(at.is("is-signing")).toBe(false);
    at.pass(600);
    expect(at.is("is-signing")).toBe(true);
    at.scroll(1700);
    expect(at.is("is-signing")).toBe(false);
    // Not at every stop, and not without a mouse.
    at.pass(2000);
    expect(at.is("is-signing")).toBe(false);
    globals.giveBack();
    const phone = await visit(PHONE, chapter(), HALF);
    phone.cat.start();
    phone.pass(30_000);
    expect(phone.is("is-signing")).toBe(false);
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
    expect(["is-road", "is-out", "is-riding", "is-standing", "is-signing", "is-asleep"].filter(at.is)).toEqual([]);
    for (const again of [() => at.scroll(HALF + 300), () => at.resize({ width: 780 }), () => at.says(at.find("section"), "transitionend")]) again();
    expect(at.waits()).toBe(0);
    expect(at.is("is-riding")).toBe(false);
  });
});

describe("out with the pointer", () => {
  const HAND = { x: 640, y: 400 };
  const FAR = { x: 0, y: 3000, w: 200, h: 24 };
  const chapter = (inside = "") => `<section data-role="tour" ${boxed({ x: 0, y: 0, w: 1280, h: 4000 })}>${inside}</section>`;
  /** A little more than the cat, where the cat is. */
  const over = ({ x, y, w, h }: Box): Box => ({ x: x - 5, y: y + 30, w: w + 10, h: h - 60 });

  const middle = ({ x, y, w, h }: Box): [number, number] => [x + w / 2, y + h / 2];

  /** The cat parked beside a pointer that rests. */
  async function parked(inside = `<p ${boxed(FAR)}>words</p>`, how: Parameters<typeof visit>[3] = {}) {
    const at = await visit(DESK, chapter(inside), 0, how);
    at.cat.start();
    at.hand(HAND.x, HAND.y);
    at.pass(3000);
    expect([at.is("is-out"), at.is("is-standing")]).toEqual([true, true]);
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

  test("where all the ground has a picture on it, it stands before the picture and still not on words", async () => {
    const words = { x: 500, y: 300, w: 280, h: 60 };
    const at = await parked(`<img ${boxed({ x: 0, y: 0, w: 1280, h: 4000 })}><p ${boxed(words)}>words</p>`);
    expect(overlaps(at.box(), words)).toBe(false);
    const there = at.box();
    // The picture is under the cat alone now, with bare ground all around it: still no reason to go there.
    at.put("img", over(there));
    at.says(at.find("p"), "transitionend");
    for (let i = 0; i < 20; i++) {
      at.pass(50);
      expect([at.is("is-standing"), at.box()]).toEqual([true, there]);
    }
  });

  test("it keeps under a bar that stands fast at the window's top", async () => {
    const bar = `<header ${boxed({ x: 0, y: 0, w: 1280, h: 64 })}></header><p ${boxed({ x: 0, y: 190, w: 1280, h: 600 })}>words</p>`;
    const at = await visit(DESK, chapter(bar), 0, { bar: "header" });
    at.cat.start();
    at.hand(640, 260);
    at.pass(3000);
    expect(at.box().y).toBeGreaterThanOrEqual(64);
  });

  test("not a frame of it is missing when it sets off from where it was clicked", async () => {
    const at = await visit(DESK, chapter());
    at.cat.start();
    const { x, y } = at.box();
    expect([x, y]).toEqual([expect.closeTo(at.home.x, 0), expect.closeTo(at.home.y, 0)]);
  });

  test("a click on bare ground throws the chapter's thing there, which lands and is gone", async () => {
    const at = await parked();
    at.click("section", 900, 300);
    expect(at.thrown()).toEqual([ROLES.tour!.throws]);
    at.pass(850);
    expect(at.thrown().sort()).toEqual(["burst", ROLES.tour!.throws].sort());
    at.pass(3000);
    expect(at.thrown()).toEqual([]);
    expect(at.is("is-out")).toBe(true);
    globals.giveBack();
    const approvals = await visit(DESK, `<section data-role="approvals" ${boxed({ x: 0, y: 0, w: 1280, h: 4000 })}></section>`);
    approvals.cat.start();
    approvals.pass(3000);
    approvals.click("section", 900, 300);
    expect(approvals.thrown()).toEqual(["stamp"]);
  });

  test("what can be pressed, a selection and the cat itself get nothing thrown at them", async () => {
    const at = await parked(`<a href="#x"><b class="in-link">link</b></a><button class="b">b</button><div class="pointed" data-cursor="pointer">x</div><pre tabindex="0"><i class="code">x</i></pre><p>words</p>`.replace(/<(a|button|div|pre|p)(?=[ >])/g, `<$1 ${boxed(FAR)}`));
    for (const what of [".in-link", ".b", ".pointed", ".code", ".mate-hit"]) {
      at.click(what, 900, 300);
      at.pass(400);
      expect([what, at.thrown()]).toEqual([what, []]);
    }
    at.select(true);
    at.click("p", 900, 300);
    expect(at.thrown()).toEqual([]);
    at.select(false);
    at.click("p", 900, 300);
    expect(at.thrown()).toHaveLength(1);
  });

  test("many clicks at once startle it, a few do not", async () => {
    const at = await parked();
    for (let i = 0; i < 3; i++) at.click(".mate-hit", ...middle(at.box()));
    at.pass(100);
    expect(at.as()).toBe(ROLES.tour!.rest);
    for (let i = 0; i < 3; i++) at.click(".mate-hit", ...middle(at.box()));
    at.pass(100);
    expect(at.as()).toBe("startled");
    at.pass(1500);
    expect([at.as(), at.is("is-standing")]).toEqual([ROLES.tour!.rest, true]);
  });

  test("asleep, a click only wakes it", async () => {
    const at = await parked();
    at.pass(20_000);
    expect(at.as()).toBe("asleep");
    at.click("section", 900, 300);
    at.pass(50);
    expect([at.as(), at.thrown()]).toEqual(["startled", []]);
  });

  test("sent back it rides to where it was clicked and says so once, whatever is clicked on the way", async () => {
    const at = await parked();
    at.cat.back!();
    expect(at.ended()).toBe(0);
    at.pass(100);
    at.click("section", 900, 300);
    expect(at.thrown()).toEqual([]);
    at.pass(4000);
    expect(at.ended()).toBe(1);
    expect([at.box().x, at.box().y]).toEqual([expect.closeTo(at.home.x, -1), expect.closeTo(at.home.y, -1)]);
  });

  test("stopped in the middle of a throw, it leaves nothing on the page and nothing running", async () => {
    const at = await parked();
    at.click("section", 900, 300);
    at.cat.stop();
    expect(at.thrown()).toEqual([]);
    expect(["is-out", "is-standing", "is-asleep"].filter(at.is)).toEqual([]);
    at.pass(2000);
    expect([at.thrown(), at.waits()]).toEqual([[], 0]);
    at.hand(900, 200);
    at.click("section", 900, 300);
    at.pass(1000);
    expect([at.is("is-out"), at.thrown()]).toEqual([false, []]);
  });
});

describe("from its home and back", () => {
  const CLICK = { clientX: 640, clientY: 780 };
  /** On its road, clicked, and out with the pointer. */
  async function out() {
    const at = await visit(DESK, `<section data-role="tour" ${boxed({ x: 0, y: 0, w: 1280, h: 4000 })}></section>`, 1600, { kind: "calls" });
    at.calls.allow(true);
    await settled();
    at.pass(1000);
    expect([at.is("is-road"), at.back.hidden]).toEqual([true, true]);
    await at.calls.call(at.home, CLICK);
    await settled();
    at.pass(1500);
    expect([at.is("is-road"), at.is("is-out"), at.back.hidden]).toEqual([false, true, false]);
    return at;
  }
  /** Back on its road, the button gone. */
  async function isHome(at: Awaited<ReturnType<typeof out>>) {
    expect(at.back.hidden).toBe(true);
    at.pass(3000);
    await settled();
    expect([at.calls.isOut(), at.is("is-road")]).toEqual([false, true]);
  }

  test("a click anywhere, a long rest and a scroll leave it out: the button sends it back", async () => {
    const at = await out();
    at.click("section", 900, 300);
    at.pass(30_000);
    at.scroll(2400);
    at.pass(3000);
    await settled();
    expect([at.calls.isOut(), at.back.hidden]).toEqual([true, false]);
    at.click("[data-back]");
    await isHome(at);
    // And it can be clicked again.
    await at.calls.call(at.home, CLICK);
    await settled();
    expect([at.calls.isOut(), at.back.hidden]).toEqual([true, false]);
  });

  test("Escape does it too, once what is open over the page is closed", async () => {
    const at = await out();
    at.find("section").innerHTML = "<dialog open></dialog>";
    at.key("Escape");
    expect(at.back.hidden).toBe(false);
    at.find("section").innerHTML = "";
    at.key("a");
    expect(at.back.hidden).toBe(false);
    at.key("Escape");
    await isHome(at);
  });

  test("away for the game, it is at home when that is over", async () => {
    const at = await out();
    at.calls.allow(false);
    await settled();
    expect([at.calls.isOut(), at.back.hidden, at.is("is-out"), at.is("is-road")]).toEqual([false, true, false, false]);
    at.calls.allow(true);
    await settled();
    expect([at.calls.isOut(), at.is("is-road")]).toEqual([false, true]);
  });
});
