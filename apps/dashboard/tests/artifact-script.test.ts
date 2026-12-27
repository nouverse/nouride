/**
 * The engine's script in a page served for editing (`artifact-script.ts`, its pick in `artifact-script-pick.ts`), run
 * in a DOM as the frame runs it: nothing marked until an element is picked, then one outline and one bar with Ask and
 * Edit words, following the pointer until a click holds them on one element; Ask's message; Edit words only where the file's words are the element's; pins numbered by the list the
 * dashboard sends, and only for a message from its parent with this load's channel; and a page's own click, link and
 * form that do nothing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { editScript, previewScript } from "../../engine/src/modules/web/control/artifact-script.ts";
import { borrowedGlobals } from "./borrowed-globals.ts";

/** What a page here says of its own layout and layers is said on the DOM's classes, which every later page shares. */
const lent = borrowedGlobals();
afterEach(() => lent.giveBack());

const CHANNEL = "abc123".repeat(4);
const PAGE = [
  '<main data-mid="m1"><h1 data-mid="t1">Kopi  Senja</h1>',
  '<p data-mid="p1" data-nr-masked>secret words</p>',
  '<p data-mid="p2" data-nr-scripted>from a script</p>',
  '<div id="plain">no id here   with   spaces</div>',
  '<img id="pic" alt="A cup of coffee" src="x.png">',
  '<p id="long">' + "word ".repeat(40) + "</p>",
  '<a id="link" href="https://example.com/">go</a>',
  '<form id="form"><button id="send" type="submit">Send</button></form></main>',
].join("");

interface Loaded {
  win: Window;
  told: Record<string, unknown>[];
  parent: object;
  el: (selector: string) => HTMLElement;
  over: (selector: string) => void;
  say: (data: unknown, from?: object) => void;
  ui: (what: "outline" | "bar" | "pin") => HTMLElement[];
  /** The script's one element in the page's tree, how its root was attached, and how often it was shown as a popover. */
  layer: () => { host: HTMLElement | null; mode: string | undefined; shown: number };
}

/**
 * What the script draws is in a closed shadow root, which nothing outside it can ask for. The root is kept as it is
 * attached (the script takes `attachShadow` from the prototype as it starts), and happy-dom, which has no top layer,
 * is given a `showPopover` that counts.
 */
function layerOf(win: Window) {
  const kept: { root: ShadowRoot | null; mode: string | undefined; shown: number } = { root: null, mode: undefined, shown: 0 };
  const attach = win.Element.prototype.attachShadow;
  lent.stub(win.Element.prototype, {
    attachShadow(init: { mode: string }) {
      kept.mode = init.mode;
      return (kept.root = attach.call(this as never, init as never) as unknown as ShadowRoot);
    },
  });
  lent.stub(win.HTMLElement.prototype, {
    showPopover() {
      if (this.hasAttribute("data-nr-layer")) kept.shown++;
    },
  });
  return kept;
}

function load(coarse = false, html = PAGE, root: Record<string, string> = {}, before?: (win: Window) => void): Loaded {
  const win = new Window();
  before?.(win);
  const told: Record<string, unknown>[] = [];
  const parent = { postMessage: (message: Record<string, unknown>) => told.push(message) };
  Object.defineProperty(win, "parent", { value: parent });
  if (coarse) (win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: true });
  // A browser has `body` and `head` on `Document.prototype`, where the script takes them from; happy-dom keeps them on the instance.
  for (const name of ["body", "head"]) Object.defineProperty(win.Document.prototype, name, { get(this: Document) { return this.querySelector(name); } });
  win.document.body.innerHTML = html;
  for (const [name, value] of Object.entries(root)) win.document.documentElement.setAttribute(name, value);
  // happy-dom draws nothing, so it scrolls nothing into view: the call is counted, with the element it was made on.
  (win as unknown as { into: unknown[] }).into = [];
  lent.stub(win.Element.prototype, {
    scrollIntoView() {
      (win as unknown as { into: unknown[] }).into.push(this);
    },
  });
  const layer = layerOf(win);
  win.eval(editScript(CHANNEL));
  const el = (selector: string) => win.document.querySelector(selector) as unknown as HTMLElement;
  return {
    win,
    told,
    parent,
    el,
    over: (selector) => void el(selector).dispatchEvent(new win.Event("pointerover", { bubbles: true }) as never),
    say: (data, from = parent) => void win.dispatchEvent(new win.MessageEvent("message", { data, source: from as never }) as never),
    ui: (what) => [...(layer.root?.querySelectorAll(`[data-nr-${what}]`) ?? [])] as unknown as HTMLElement[],
    layer: () => ({ host: win.document.querySelector("[data-nr-layer]") as unknown as HTMLElement | null, mode: layer.mode, shown: layer.shown }),
  };
}

const buttons = (bar: HTMLElement) => [...bar.querySelectorAll("button")].map((button) => button.textContent);
const press = (page: Loaded, label: string) => ([...page.ui("bar")[0]!.querySelectorAll("button")].find((button) => button.textContent === label) as unknown as HTMLElement).click();

describe("what the script draws is out of the page's reach", () => {
  const SVG = '<svg><text id="axis" data-mid="s1">March</text></svg>';

  test("the outline, the bar, the pins and the field over an SVG's words are in a closed shadow root, on one element shown as a popover: none of them is in the page's tree", () => {
    const page = load(false, PAGE + SVG);
    expect(page.layer()).toEqual({ host: null, mode: undefined, shown: 0 });
    page.over("h1");
    press(page, "Ask");
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [page.told.find((message) => message.kind === "ask")!.ref] });
    page.over("#axis");
    press(page, "Edit words");
    page.over("#plain");
    // Each of them is drawn, and in the root.
    expect([page.ui("outline").length, page.ui("bar").length, page.ui("pin").length]).toEqual([1, 1, 1]);
    const { host, mode, shown } = page.layer();
    const root = page.ui("bar")[0]!.getRootNode() as ShadowRoot;
    expect(root.querySelectorAll("input")).toHaveLength(1);
    expect(root.host).toBe(host as never);
    // Closed: the page's tree gives no way in, and holds one element of the script's, with nothing in it.
    expect(mode).toBe("closed");
    expect(host!.shadowRoot).toBeNull();
    expect(page.win.document.querySelectorAll("[data-nr-layer]")).toHaveLength(1);
    expect(host!.childNodes).toHaveLength(0);
    expect(page.win.document.querySelectorAll("[data-nr-outline],[data-nr-bar],[data-nr-pin],input")).toHaveLength(0);
    expect([...page.win.document.querySelectorAll("button")].map((button) => button.id)).toEqual(["send"]);
    // Shown once as a popover that only the script puts away, so it is drawn in the top layer, over any `z-index`.
    expect(host!.getAttribute("popover")).toBe("manual");
    expect(shown).toBe(1);
    // It carries the script's mark: an event from inside the root reaches the document as the layer's.
    expect(host!.hasAttribute("data-nr-ui")).toBe(true);
  });

  test("the one element in the page's tree takes every property from its own style, each marked important, and has no backdrop", () => {
    const page = load();
    page.over("h1");
    const declared = page.layer().host!.getAttribute("style")!.split(";").filter(Boolean);
    // Everything a rule of the page could have set is put back first, then what the layer is.
    expect(declared[0]).toBe("all:initial!important");
    for (const one of declared) expect(one).toEndWith("!important");
    expect(declared).toContain("pointer-events:none!important");
    expect(declared).toContain("position:fixed!important");
    const rules = [...page.win.document.querySelectorAll("style")].map((one) => one.textContent).join("");
    expect(rules).toContain("[data-nr-layer]::backdrop{display:none!important}");
    // The bar and a field take the pointer the layer lets through.
    expect(page.ui("bar")[0]!.getAttribute("style")).toContain("pointer-events:auto");
  });
});

describe("picking an element", () => {
  test("nothing is outlined until the pointer is over an element, then one outline and one bar, however many are picked", () => {
    const page = load();
    expect(page.ui("outline")).toHaveLength(0);
    expect(page.ui("bar")).toHaveLength(0);
    page.over("#plain");
    page.over("h1");
    page.over("#plain");
    expect(page.ui("outline")).toHaveLength(1);
    expect(page.ui("bar")).toHaveLength(1);
    expect(page.ui("bar")[0]!.textContent).toContain("div");
  });

  test("the page's body and html are not picked, and the script's own bar is never picked itself", () => {
    const page = load();
    page.win.document.body.dispatchEvent(new page.win.Event("pointerover", { bubbles: true }) as never);
    page.win.document.documentElement.dispatchEvent(new page.win.Event("pointerover", { bubbles: true }) as never);
    expect(page.ui("bar")).toHaveLength(0);
    page.over("#plain");
    const bar = page.ui("bar")[0]!;
    bar.dispatchEvent(new page.win.Event("pointerover", { bubbles: true }) as never);
    bar.querySelector("button")!.dispatchEvent(new page.win.Event("pointerover", { bubbles: true }) as never);
    expect(page.ui("bar")[0]).toBe(bar);
    expect(page.ui("outline")).toHaveLength(1);
  });

  test("the bar names an element by its label and says what it is in; Ask sends those, and the id of what holds a part a script drew", () => {
    const CHART = [
      '<section><h2>Sales</h2><p id="note">A line</p>',
      '<div data-mid="c1" data-label="Monthly sales chart"><svg><rect id="bar3" data-label="March: Rp 2.4 jt"></rect><rect id="bare"></rect></svg></div></section>',
    ].join("");
    const page = load(false, CHART);
    page.over("#bar3");
    const named = [...page.ui("bar")[0]!.firstElementChild!.children].slice(0, 2).map((one) => one.textContent);
    press(page, "Ask");
    page.over("#bare");
    press(page, "Ask");
    page.over("#note");
    press(page, "Ask");
    const asks = page.told.filter((message) => message.kind === "ask");
    expect(named).toEqual(["March: Rp 2.4 jt", "in Monthly sales chart"]);
    expect(asks[0]).toMatchObject({ id: null, tag: "rect", label: "March: Rp 2.4 jt", within: "Monthly sales chart", withinId: "c1" });
    expect(asks[1]).toMatchObject({ id: null, tag: "rect", label: "", within: "Monthly sales chart", withinId: "c1" });
    // No label around it: the heading before it says where it is.
    expect(asks[2]).toMatchObject({ tag: "p", label: "", within: "Sales", withinId: null });
  });

  test("Ask tells the dashboard the element: a handle, its id or null, its tag and its first words", () => {
    const page = load();
    page.over("h1");
    press(page, "Ask");
    page.over("#plain");
    press(page, "Ask");
    page.over("#pic");
    press(page, "Ask");
    page.over("#long");
    press(page, "Ask");
    const asks = page.told.filter((message) => message.kind === "ask");
    expect(asks.map((ask) => ask.nrArtifact)).toEqual([CHANNEL, CHANNEL, CHANNEL, CHANNEL]);
    expect(asks[0]).toMatchObject({ kind: "ask", id: "t1", tag: "h1", words: "Kopi Senja" });
    expect(asks[1]).toMatchObject({ id: null, tag: "div", words: "no id here with spaces" });
    expect(asks[2]).toMatchObject({ tag: "img", words: "A cup of coffee" });
    expect((asks[3]!.words as string).length).toBe(80);
    expect(new Set(asks.map((ask) => ask.ref)).size).toBe(4);
    // The same element again is the same handle.
    page.over("h1");
    press(page, "Ask");
    expect(page.told.filter((message) => message.kind === "ask").at(-1)!.ref).toBe(asks[0]!.ref);
  });

  test("Edit words is offered where the file's words are the element's, and elsewhere the bar says why", () => {
    const page = load();
    page.over("h1");
    expect(buttons(page.ui("bar")[0]!)).toEqual(["Ask", "Edit words"]);
    for (const [selector, said] of [
      ["#plain", "ask for a change"],
      ["p[data-nr-masked]", "kept secret"],
      ["p[data-nr-scripted]", "A script writes its words"],
    ] as const) {
      page.over(selector);
      expect(buttons(page.ui("bar")[0]!), selector).toEqual(["Ask"]);
      expect(page.ui("bar")[0]!.textContent, selector).toContain(said);
    }
  });

  test("Edit words makes the picked element editable and tells each change, as the edit has always been told", () => {
    const page = load();
    expect(page.el("h1").getAttribute("contenteditable")).toBeNull();
    page.over("h1");
    press(page, "Edit words");
    expect(page.el("h1").getAttribute("contenteditable")).toBe("plaintext-only");
    expect(page.el("#plain").getAttribute("contenteditable")).toBeNull();
    page.el("h1").textContent = "Kopi Baru";
    page.el("h1").dispatchEvent(new page.win.Event("input", { bubbles: true }) as never);
    expect(page.told.find((message) => message.kind === "edit")).toMatchObject({ id: "t1", before: ["Kopi  Senja"], after: ["Kopi Baru"], nrArtifact: CHANNEL });
    // The two elements Edit words is not offered for count in neither list: ready says one editable element and one more.
    expect(page.told.find((message) => message.kind === "ready")).toMatchObject({ count: 2 });
  });

  test("a button of the bar is at least 44px high on a touch screen", () => {
    const page = load(true);
    page.el("h1").click();
    const bar = page.ui("bar")[0]!;
    expect(buttons(bar)).toEqual(["Ask", "Edit words", "×"]);
    for (const button of bar.querySelectorAll("button")) expect(button.getAttribute("style")).toContain("min-height:44px");
    expect(bar.querySelector("[data-nr-close]")!.getAttribute("style")).toContain("min-width:44px");
    const mouse = load();
    mouse.over("h1");
    expect(mouse.ui("bar")[0]!.querySelector("button")!.getAttribute("style")).toContain("min-height:28px");
  });

  test("a tap picks, and a pointer over does not pick on a touch screen", () => {
    const page = load(true);
    page.over("h1");
    expect(page.ui("bar")).toHaveLength(0);
    page.el("#plain").click();
    expect(page.ui("bar")).toHaveLength(1);
  });
});

describe("a click holds the outline and the bar on one element", () => {
  const close = (page: Loaded) => page.ui("bar")[0]?.querySelector("[data-nr-close]") as unknown as HTMLElement | null;
  const key = (page: Loaded, name: string, on = "body") => {
    const event = new page.win.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    page.el(on).dispatchEvent(event as never);
  };
  const held = (page: Loaded) => page.ui("outline")[0]?.getAttribute("data-nr-outline") === "held";
  const tag = (page: Loaded) => page.ui("bar")[0]?.firstElementChild?.firstElementChild?.textContent ?? null;

  test("under the pointer the bar has no close button and the outline is the thin one", () => {
    const page = load();
    page.over("h1");
    expect(close(page)).toBeNull();
    expect(held(page)).toBe(false);
    expect(page.ui("outline")[0]!.getAttribute("style")).not.toContain("border-width:3px");
  });

  test("a click on the element shown holds it: a thicker outline, a close button last in the bar's row, and the pointer moves nothing", () => {
    const page = load();
    page.over("h1");
    page.el("h1").click();
    expect(held(page)).toBe(true);
    expect(page.ui("outline")[0]!.getAttribute("style")).toContain("border-width:3px");
    expect(buttons(page.ui("bar")[0]!)).toEqual(["Ask", "Edit words", "×"]);
    expect(close(page)!.getAttribute("aria-label")).toBe("Close");
    expect(close(page)!.getAttribute("title")).toBe("Close");
    expect(close(page)!.hasAttribute("data-nr-ui")).toBe(true);
    // The way to the bar crosses other elements: none of them is picked.
    page.over("#plain");
    page.over("#pic");
    expect(tag(page)).toBe("h1");
    expect(page.ui("outline")).toHaveLength(1);
    expect(page.ui("bar")).toHaveLength(1);
  });

  test("where the bar says why words cannot be edited, the close button stands before that line, in the buttons' row", () => {
    const page = load();
    page.el("#plain").click();
    const row = [...page.ui("bar")[0]!.firstElementChild!.children].map((one) => one.textContent);
    expect(row).toEqual(["div", "in Kopi Senja", "Ask", "×", "Not words of the file: ask for a change instead."]);
  });

  test("a click on another element moves the hold to it", () => {
    const page = load();
    page.el("h1").click();
    page.el("#plain").click();
    expect(tag(page)).toBe("div");
    expect(held(page)).toBe(true);
    expect(close(page)).not.toBeNull();
    expect(page.ui("bar")).toHaveLength(1);
  });

  test("the close button, Escape and a click on the page's empty space each let go: nothing is drawn, and the pointer is followed again", () => {
    for (const letGo of [(page: Loaded) => close(page)!.click(), (page: Loaded) => key(page, "Escape"), (page: Loaded) => page.win.document.body.click(), (page: Loaded) => page.win.document.documentElement.click()]) {
      const page = load();
      page.el("h1").click();
      expect(held(page)).toBe(true);
      letGo(page);
      expect(page.ui("outline")).toHaveLength(0);
      expect(page.ui("bar")).toHaveLength(0);
      page.over("#plain");
      expect(tag(page)).toBe("div");
      expect(held(page)).toBe(false);
      expect(close(page)).toBeNull();
      // And the element let go of can be shown again.
      page.over("h1");
      expect(tag(page)).toBe("h1");
    }
  });

  test("the dashboard's word lets go of a held element, and the pointer come over the dashboard takes the one that only followed it", () => {
    const page = load();
    page.el("h1").click();
    expect(held(page)).toBe(true);
    // Another window's word or another channel's moves nothing.
    page.say({ nrArtifact: CHANNEL, kind: "let-go" }, {});
    page.say({ nrArtifact: "z".repeat(24), kind: "let-go" });
    expect(held(page)).toBe(true);
    // A press on the dashboard, outside the frame: let go, and the pointer is followed again.
    page.say({ nrArtifact: CHANNEL, kind: "let-go" });
    expect([page.ui("outline").length, page.ui("bar").length]).toEqual([0, 0]);
    page.over("#plain");
    expect(tag(page)).toBe("div");
    // The pointer over the dashboard, out of the frame: what followed it goes.
    page.say({ nrArtifact: CHANNEL, kind: "leave" });
    expect([page.ui("outline").length, page.ui("bar").length]).toEqual([0, 0]);
    // A held one stays where the pointer only went out: only a press lets go of it.
    page.el("h1").click();
    page.say({ nrArtifact: CHANNEL, kind: "leave" });
    expect(held(page)).toBe(true);
  });

  test("a button that lets go leaves nothing picked where the pointer rests: it is followed again once it moves", () => {
    const page = load();
    const pointer = (selector: string, x: number, y: number) => void page.el(selector).dispatchEvent(new page.win.MouseEvent("pointerover", { bubbles: true, clientX: x, clientY: y }) as never);
    const pressAt = (button: HTMLElement, x: number, y: number) => void button.dispatchEvent(new page.win.MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y }) as never);
    const drawn = () => [page.ui("outline").length, page.ui("bar").length];
    page.el("h1").click();
    pressAt(close(page)!, 120, 40);
    // The browser says the pointer is over what the button covered, at the place of the press.
    pointer("#plain", 120, 40);
    expect(drawn()).toEqual([0, 0]);
    pointer("#plain", 121, 40);
    expect(tag(page)).toBe("div");
    // Ask on a held element lets go the same way.
    page.el("h1").click();
    pressAt([...page.ui("bar")[0]!.querySelectorAll("button")].find((button) => button.textContent === "Ask") as unknown as HTMLElement, 60, 30);
    // A press's place is whole pixels, a pointer's has parts of one: the same place still.
    pointer("#plain", 60.078125, 30.5);
    expect(drawn()).toEqual([0, 0]);
    pointer("h1", 60, 31);
    expect(tag(page)).toBe("h1");
    // Once moved, the place of the press is no longer kept: the pointer back on it is followed.
    pointer("#plain", 60, 30);
    expect(tag(page)).toBe("div");
    // Escape and a click on the page's empty space are no press on a button: the pointer is followed at once.
    page.el("h1").click();
    key(page, "Escape");
    pointer("#plain", 60, 30);
    expect(tag(page)).toBe("div");
  });

  test("Escape with nothing held lets go of nothing: what the pointer shows stays", () => {
    const page = load();
    page.over("h1");
    key(page, "Escape");
    expect(page.ui("bar")).toHaveLength(1);
  });

  test("Ask on a held element tells it and lets go; under the pointer, the bar stays for the next ask", () => {
    const page = load();
    page.el("h1").click();
    press(page, "Ask");
    expect(page.told.filter((message) => message.kind === "ask")).toHaveLength(1);
    expect(page.ui("bar")).toHaveLength(0);
    expect(page.ui("outline")).toHaveLength(0);
    page.over("#plain");
    press(page, "Ask");
    expect(page.told.filter((message) => message.kind === "ask")).toHaveLength(2);
    expect(page.ui("bar")).toHaveLength(1);
  });

  test("on a touch screen a tap holds, and the close button puts the bar away", () => {
    const page = load(true);
    page.el("h1").click();
    expect(held(page)).toBe(true);
    page.el("#plain").click();
    expect(tag(page)).toBe("div");
    close(page)!.click();
    expect(page.ui("bar")).toHaveLength(0);
    expect(page.ui("outline")).toHaveLength(0);
  });
});

describe("pins", () => {
  const asked = (page: Loaded) => {
    for (const selector of ["h1", "#plain", "#pic"]) {
      page.over(selector);
      press(page, "Ask");
    }
    return page.told.filter((message) => message.kind === "ask").map((message) => message.ref as string);
  };
  const numbers = (page: Loaded) => page.ui("pin").map((pin) => pin.textContent);

  test("a numbered pin on each element listed, by the list's order, and the ones not listed removed", () => {
    const page = load();
    const [h1, plain, pic] = asked(page);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [h1, plain, pic] });
    expect(numbers(page)).toEqual(["1", "2", "3"]);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [h1, pic] });
    expect(numbers(page)).toEqual(["1", "2"]);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [pic, h1] });
    expect(numbers(page)).toEqual(["1", "2"]);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [] });
    expect(numbers(page)).toEqual([]);
  });

  test("a pin of an element scrolled out of the frame is not drawn at the frame's edge, and is again once it is back", () => {
    // The script takes the browser's functions when it starts: where an element is, is given before.
    const at: Record<string, [number, number]> = {};
    const page = load(false, PAGE, {}, (win) => {
      lent.stub(win.Element.prototype, {
        getBoundingClientRect() {
          const [top, bottom] = at[this.id || this.localName] ?? [10, 40];
          return { left: 0, right: 100, width: 100, top, bottom, height: bottom - top, x: 0, y: top, toJSON: () => ({}) };
        },
      });
    });
    const [h1, plain, pic] = asked(page);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [h1, plain, pic] });
    const hidden = () => page.ui("pin").map((pin) => (pin.getAttribute("style") ?? "").includes("display:none"));
    // The heading scrolled up past the frame's top, the picture down past its foot, the line still in view.
    at.h1 = [-80, -40];
    at.pic = [page.win.innerHeight + 20, page.win.innerHeight + 60];
    page.win.dispatchEvent(new page.win.Event("scroll") as never);
    expect(hidden()).toEqual([true, false, true]);
    at.h1 = [-20, 30];
    delete at.pic;
    page.win.dispatchEvent(new page.win.Event("scroll") as never);
    expect(hidden()).toEqual([false, false, false]);
  });

  test("a handle the script did not give is no pin", () => {
    const page = load();
    const [h1] = asked(page);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: ["r99", "<b>", h1] });
    expect(numbers(page)).toEqual(["3"]);
  });

  test("a message from another source, or with another channel, is ignored", () => {
    const page = load();
    const [h1] = asked(page);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [h1] }, {});
    page.say({ nrArtifact: "z".repeat(24), kind: "pins", refs: [h1] });
    page.say({ kind: "pins", refs: [h1] });
    expect(numbers(page)).toEqual([]);
    page.say({ nrArtifact: CHANNEL, kind: "pins", refs: [h1] });
    expect(numbers(page)).toEqual(["1"]);
  });
});

describe("the page's own controls", () => {
  test("a click on a link, a form's submit and Enter on a control do nothing; the bar's button is the script's and works", () => {
    const page = load();
    const win = page.win;
    const click = new win.MouseEvent("click", { bubbles: true, cancelable: true });
    page.el("#link").dispatchEvent(click as never);
    expect(click.defaultPrevented).toBe(true);
    const submit = new win.Event("submit", { bubbles: true, cancelable: true });
    page.el("#form").dispatchEvent(submit as never);
    expect(submit.defaultPrevented).toBe(true);
    const key = new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    page.el("#send").dispatchEvent(key as never);
    expect(key.defaultPrevented).toBe(true);
    // A press on a page's button picks it and reaches nothing of the page.
    expect(page.ui("bar")).toHaveLength(1);
    const ask = page.ui("bar")[0]!.querySelector("button")!;
    const own = new win.MouseEvent("click", { bubbles: true, cancelable: true });
    ask.dispatchEvent(own as never);
    expect(own.defaultPrevented).toBe(false);
    expect(page.told.some((message) => message.kind === "ask" && message.tag === "a")).toBe(true);
  });
});

describe("a mark of the script's own on the page's element", () => {
  test("is taken off before anything is drawn: the element is the page's, stopped and picked like any other", () => {
    const page = load(false, `${PAGE}<a id="fake" data-nr-ui href="https://example.com/out"><b id="inner">mine</b></a>`);
    expect(page.el("#fake").hasAttribute("data-nr-ui")).toBe(false);
    const click = new page.win.MouseEvent("click", { bubbles: true, cancelable: true });
    page.el("#inner").dispatchEvent(click as never);
    expect(click.defaultPrevented).toBe(true);
    expect(page.ui("bar")).toHaveLength(1);
    expect(page.ui("bar")[0]!.textContent).toContain("b");
  });
});

describe("the bar keeps out from under the dashboard's chat", () => {
  // happy-dom lays nothing out: an element stands where its `data-at` says (top, height), the bar is 200 by 50, in a
  // frame 600 high. The script takes the box function from the prototype as it starts, so it is given before that.
  const AT = (id: string, top: number, height = 30) => `<p id="${id}" data-mid="${id}" data-at="${top},${height}">${id}</p>`;
  const FRAME = `<main>${AT("mid", 300)}${AT("edge", 440)}${AT("foot", 500)}${AT("under", 540)}${AT("gone", 700)}</main>`;
  function laid() {
    const win = new Window();
    const parent = { postMessage: () => {} };
    Object.defineProperty(win, "parent", { value: parent });
    for (const name of ["body", "head"]) Object.defineProperty(win.Document.prototype, name, { get(this: Document) { return this.querySelector(name); } });
    win.happyDOM.setViewport({ width: 390, height: 600 });
    const boxed = function (this: Element) {
      const [top, height] = (this.getAttribute("data-at") ?? (this.hasAttribute("data-nr-bar") ? "0,50" : "0,0")).split(",").map(Number) as [number, number];
      return { left: 20, right: 220, width: 200, top, bottom: top + height, height, x: 20, y: top, toJSON: () => ({}) };
    };
    lent.stub(win.Element.prototype, { getBoundingClientRect: boxed });
    win.document.body.innerHTML = FRAME;
    const layer = layerOf(win);
    win.eval(editScript(CHANNEL));
    const say = (data: unknown, from: object = parent) => void win.dispatchEvent(new win.MessageEvent("message", { data, source: from as never }) as never);
    const top = () => Number(/;top:(-?[\d.]+)px$/.exec(layer.root?.querySelector("[data-nr-bar]")?.getAttribute("style") ?? "")?.[1] ?? NaN);
    const hold = (id: string) => (win.document.querySelector(`#${id}`)!.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }) as never), top());
    return { say, top, hold, covered: (bottom: unknown, from?: object) => say({ nrArtifact: CHANNEL, kind: "covered", bottom }, from) };
  }

  test("with nothing over the frame the bar is under its element, or over it where the frame ends", () => {
    const page = laid();
    expect(page.hold("mid")).toBe(330);
    expect(page.hold("foot")).toBe(530);
    // 570 + 50 passes the frame's 600: over the element.
    expect(page.hold("under")).toBe(490);
  });

  test("told how much of its foot is covered, the bar is laid in what is left, also the one already drawn", () => {
    const page = laid();
    expect(page.hold("foot")).toBe(530);
    // The chat takes the last 100: what is left ends at 500, and the bar drawn under the element moves at once.
    page.covered(100);
    expect(page.top()).toBe(446);
    expect(page.hold("mid")).toBe(330);
    // 470 + 50 passes 500: over the element, as at the frame's own end.
    expect(page.hold("edge")).toBe(390);
    // An element under the chat itself: its bar right above the chat, not over the element where the chat is.
    expect(page.hold("under")).toBe(446);
    // One scrolled out of the frame is not followed: its bar goes with it.
    expect(page.hold("gone")).toBe(650);
    // The chat put away: the frame's own height again.
    expect(page.hold("foot")).toBe(446);
    page.covered(0);
    expect(page.top()).toBe(530);
  });

  test("a card over part of the foot moves only a bar that would stand under it: one beside the card keeps the frame's height", () => {
    const page = laid();
    expect(page.hold("foot")).toBe(530);
    // The bar spans the frame's columns 20 to 220. A card from 240 to 390 is beside it: nothing moves.
    page.say({ nrArtifact: CHANNEL, kind: "covered", bottom: 100, left: 240, right: 390 });
    expect(page.top()).toBe(530);
    // A card from 200 on reaches the bar's last columns: the bar is laid above it, as under a phone's chat.
    page.say({ nrArtifact: CHANNEL, kind: "covered", bottom: 100, left: 200, right: 390 });
    expect(page.top()).toBe(446);
    // Columns that are no number are the whole width, as a phone's chat is.
    page.say({ nrArtifact: CHANNEL, kind: "covered", bottom: 0 });
    page.say({ nrArtifact: CHANNEL, kind: "covered", bottom: 100, left: "240", right: Number.NaN });
    expect(page.top()).toBe(446);
  });

  test("only the dashboard's own word moves it: another window's, another channel's or one that is no height does not", () => {
    const page = laid();
    expect(page.hold("foot")).toBe(530);
    page.covered(100, {});
    page.say({ nrArtifact: "z".repeat(24), kind: "covered", bottom: 100 });
    page.say({ kind: "covered", bottom: 100 });
    for (const bad of ["100", -1, Number.NaN, null, 1e9, { valueOf: () => 100 }]) page.covered(bad);
    expect(page.top()).toBe(530);
    // Told before anything is picked: nothing to move, and the next bar is laid by it.
    const early = laid();
    early.covered(100);
    expect(early.hold("foot")).toBe(446);
  });
});

describe("what Sources asks to see", () => {
  const FIGURES = `${PAGE}<p id="a" data-source="total">97</p><p id="b" data-source="total">97 again</p><p id="c" data-source="count">3</p>`;
  const lit = (page: Loaded) => [...page.win.document.querySelectorAll("[data-nr-lit]")].map((one) => one.id);
  const into = (page: Loaded) => (page.win as unknown as { into: { id: string }[] }).into.map((one) => one.id);

  test("every element of a calculation is outlined and the first brought into view; another replaces it, and none clears it", () => {
    const page = load(false, FIGURES);
    page.say({ nrArtifact: CHANNEL, kind: "outline", source: "total" });
    expect(lit(page)).toEqual(["a", "b"]);
    expect(into(page)).toEqual(["a"]);
    page.say({ nrArtifact: CHANNEL, kind: "outline", source: "count" });
    expect(lit(page)).toEqual(["c"]);
    page.say({ nrArtifact: CHANNEL, kind: "outline", source: "nothing-of-that-name" });
    expect(lit(page)).toEqual([]);
    page.say({ nrArtifact: CHANNEL, kind: "outline", source: "total" });
    page.say({ nrArtifact: CHANNEL, kind: "outline", source: null });
    expect(lit(page)).toEqual([]);
    expect(into(page)).toEqual(["a", "c", "a"]);
  });

  test("the ring hugs the figure, in Edit and in Preview: 2px past its own box and a wash over it, so a label beside it is not drawn over", () => {
    // The rule as the page gets it: how far the ring reaches past the figure's box, and whether the figure is washed.
    const ring = (win: Window) => {
      const rule = /\[data-nr-lit\]\{([^}]*)\}/.exec([...win.document.querySelectorAll("style")].map((one) => one.textContent).join(""))?.[1] ?? "";
      const width = /(?:^|;)outline:(\d+)px solid #f97316!important/.exec(rule)?.[1];
      const offset = /;outline-offset:(-?\d+)(?:px)?!important/.exec(rule)?.[1];
      return { reach: Number(width ?? NaN) + Number(offset ?? NaN), wash: /;box-shadow:inset 0 0 0 \d+px rgba\(249,115,22,\.\d+\)!important$/.test(rule) };
    };
    const edit = load(false, FIGURES);
    edit.say({ nrArtifact: CHANNEL, kind: "outline", source: "total" });
    expect(lit(edit)).toEqual(["a", "b"]);
    expect(ring(edit.win)).toEqual({ reach: 2, wash: true });

    const win = new Window();
    const parent = { postMessage: () => {} };
    Object.defineProperty(win, "parent", { value: parent });
    for (const name of ["head", "documentElement"]) Object.defineProperty(win.Document.prototype, name, { get(this: Document) { return this.querySelector(name === "head" ? "head" : "html"); } });
    // As for `body` and `head`: a browser has a message's sender and data on the prototype, happy-dom on the message.
    const itsOwn = (message: object, name: string) => Object.getOwnPropertyDescriptor(message, name)?.value as unknown;
    lent.stub(win.MessageEvent.prototype, { get source() { return itsOwn(this, "source"); }, get data() { return itsOwn(this, "data"); } });
    lent.stub(win.Element.prototype, { scrollIntoView: () => {} });
    win.document.body.innerHTML = FIGURES;
    win.eval(previewScript(CHANNEL, "index.html", 1_000_000));
    // Nothing of the script's is in the page until Sources asks: a page that is only read is left as it was written.
    expect(win.document.querySelectorAll("style")).toHaveLength(0);
    win.dispatchEvent(new win.MessageEvent("message", { data: { nrArtifact: CHANNEL, kind: "outline", source: "total" }, source: parent as never }) as never);
    expect([...win.document.querySelectorAll("[data-nr-lit]")].map((one) => one.id)).toEqual(["a", "b"]);
    expect(ring(win)).toEqual({ reach: 2, wash: true });
  });

  test("asked by another window, or with another channel, nothing is outlined", () => {
    const page = load(false, FIGURES);
    page.say({ nrArtifact: CHANNEL, kind: "outline", source: "total" }, {});
    page.say({ nrArtifact: "z".repeat(24), kind: "outline", source: "total" });
    page.say({ kind: "outline", source: "total" });
    expect(lit(page)).toEqual([]);
  });
});

describe("a page made from what Preview drew", () => {
  test("is scrolled to where it was left, by two plain numbers and nothing else", () => {
    const at = (value: string) => {
      const page = load(false, PAGE, { "data-nr-scroll": value });
      return [page.win.scrollX, page.win.scrollY];
    };
    expect(at("12,240")).toEqual([12, 240]);
    for (const bad of ["", "240", "1,2,3", "-1,5", "1e3,5", "a,b", "12345678,1"]) expect(at(bad), bad).toEqual([0, 0]);
  });

  test("a canvas's picture is taken from its mark, which is removed; a mark that is not a PNG in the attribute loads nothing", () => {
    const loaded: string[] = [];
    const page = (mark: string) => {
      const win = new Window();
      Object.defineProperty(win, "parent", { value: { postMessage: () => {} } });
      for (const name of ["body", "head"]) Object.defineProperty(win.Document.prototype, name, { get(this: Document) { return this.querySelector(name); } });
      lent.stub(win.Element.prototype, { scrollIntoView: () => {} });
      (win as unknown as { Image: unknown }).Image = class {
        set src(value: string) {
          loaded.push(value);
        }
      };
      win.document.body.innerHTML = `<canvas id="c" width="4" height="4" data-nr-drawn="${mark}"></canvas>`;
      win.eval(editScript(CHANNEL));
      return win.document.querySelector("#c")!;
    };
    const png = "data:image/png;base64,iVBORw0KGgo=";
    expect(page(png).hasAttribute("data-nr-drawn")).toBe(false);
    expect(loaded).toEqual([png]);
    for (const bad of ["https://example.com/x.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html,x", "javascript:alert(1)", " data:image/png;base64,AAAA"]) expect(page(bad).hasAttribute("data-nr-drawn"), bad).toBe(false);
    expect(loaded).toEqual([png]);
  });
});
