/**
 * An artifact's two modes and the asks collected in Edit (`ArtifactView`, `use-editing.ts`, `chat-draft.ts`): the bar's
 * order, an Ask from the page's script adding a numbered row in the box of the conversation the page came from and a
 * pin on the page, a row taken out renumbering the rest, the rows kept with the conversation and gone from another's,
 * one Send as one message with the list and then no rows and no pins, and Preview and Edit as two loads of the frame:
 * Edit opening on the page Preview is on, as it shows it, and saving to that page. The page's own script is
 * `artifact-script.test.ts`'s: here the frame's messages are the test's.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { onClass } from "./borrowed-globals.ts";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, viewsAsked } from "./mount-harness.ts";
import { boxIn, sendIn } from "./floating-chat-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
beforeEach(() => dom.localStorage.clear());

const ok = (body: unknown) => ({ status: 200, body });
const FULL = "/artifacts/nouva/artifacts/pempek/index.html?from=ses_1";
const ABOUT = { ok: true, title: "Pempek Cek Ayu", sha256: "aaa", kind: "html", bytes: 100, pages: [{ path: "artifacts/pempek/index.html", kind: "html" }] };
const CHECKED = { ok: true, textElements: 4, findings: [], note: "0", plain: "" };
const AT_REST = { "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) };
const EDIT_SRC = "/api/control/preview/artifact/edit?agent=nova&n=1";
const ANSWERS = { "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }), "/artifacts/edit-view": ok({ src: EDIT_SRC }), "/artifacts/edit": ok({ ok: true, saved: ["t1"], sha256: "saved", logged: true, note: "1 saved", plain: "Saved 1." }) };

type Win = { postMessage: (message: unknown) => void };
const frame = () => dom.document.querySelector("[data-artifact-frame]") as unknown as HTMLIFrameElement | null;
const panel = () => dom.document.querySelector("[data-page-chat]") as unknown as HTMLElement | null;
const press = (selector: string) => (dom.document.querySelector(selector) as unknown as HTMLElement).click();
/** A button of the page's bar: on a phone Sources, Share and Reload are lines of its More, opened first. */
async function pressBar(selector: string) {
  if (!dom.document.querySelector(selector)) {
    press('[data-artifact-bar] button[aria-label="More"]');
    await eventually(() => dom.document.querySelector(selector) !== null, 2_000, `${selector} in More`);
  }
  press(selector);
}
const rows = () => [...dom.document.querySelectorAll("[data-ask-row]")] as unknown as HTMLElement[];
const edited = (posts: { path: string; body: unknown }[]) => posts.filter((post) => post.path === "/artifacts/edit-view").map((post) => post.body as { path: string; channel: string; shown?: string });

/** The frame's window says `data` (to the dashboard's window, as the frame's script does), as many times as it takes to be heard. */
function tell(from: unknown, data: unknown) {
  const Message = (dom.window as unknown as { MessageEvent: typeof MessageEvent }).MessageEvent;
  dom.window.dispatchEvent(new Message("message", { data, source: from as never }) as never);
}
const toldUntil = (from: () => unknown, data: unknown, done: () => boolean, what: string) => eventually(() => (tell(from(), data), done()), 3_000, what);

/** What the dashboard posts into the frame, by the window it posts to. */
function listen(win: Win): unknown[] {
  const posted: unknown[] = [];
  win.postMessage = (message: unknown) => void posted.push(message);
  return posted;
}

/** The chat floating over the page, its box drawn. */
/** The chat floating, its box drawn: on a phone a page opens with it minimized, and it is opened from its field first. */
async function chatDrawn() {
  if (dom.window.innerWidth < 768) {
    await eventually(() => dom.document.querySelector("[data-page-chat-open]") !== null, 3_000, "the chat's field");
    press("[data-page-chat-open]");
  }
  await eventually(() => panel()?.getAttribute("data-page-chat") === "floating" && boxIn(panel()) !== null, 3_000, "the chat floating, its box drawn");
}

/** Edit opened and its script heard: the Edit frame's window, what is posted into it, and this load's channel. */
async function openEdit(record: { posts: { path: string; body: unknown }[] }, count = 1) {
  await eventually(() => dom.document.querySelector('[data-mode="edit"]:not([disabled])') !== null, 3_000, "Edit");
  press('[data-mode="edit"]');
  await eventually(() => edited(record.posts).length === count && frame()?.getAttribute("data-artifact-frame") === "edit", 4_000, "the frame for editing");
  const channel = edited(record.posts).at(-1)!.channel;
  const win = () => frame()!.contentWindow as unknown as Win;
  const posted = listen(win());
  await toldUntil(win, { kind: "ready", count: 2, nrArtifact: channel }, () => dom.document.querySelector("[data-edit-ready]")?.getAttribute("data-edit-ready") === "2", "ready");
  return { channel, win, posted };
}

const ask = (channel: string, ref: string, id: string | null, tag: string, words: string) => ({ kind: "ask", nrArtifact: channel, ref, id, tag, words, label: "", within: "", withinId: null as string | null });
async function asked(page: Awaited<ReturnType<typeof openEdit>>, ...list: ReturnType<typeof ask>[]) {
  for (const [index, one] of list.entries()) await toldUntil(page.win, one, () => rows().length > index, `row ${index + 1}`);
}
const pinsPosted = (posted: unknown[]) => (posted as { kind: string; refs: string[] }[]).filter((message) => message.kind === "pins").at(-1)?.refs;

test("the bar reads Preview, Edit, Desktop, Phone, Sources, Share on a desktop, and on a phone the modes and More with Sources, Share and Reload", async () => {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { FullBar } = await import("@/commons/components/artifacts/ArtifactBar");
  const seen: Record<string, string[]> = {};
  for (const [name, width] of [["desktop", 1440], ["phone", 390]] as const) {
    dom.happyDOM.setViewport({ width, height: 900 });
    const host = dom.document.createElement("div");
    dom.document.body.appendChild(host);
    const root = createRoot(host as unknown as HTMLElement);
    const actions = { width: { phone: false, setPhone: () => {} }, mode: { editing: false, onSelect: () => {} }, sources: { count: 3, open: false, onPress: () => {} }, share: { live: 2, open: false, onPress: () => {} }, reload: { onPress: () => {} } };
    root.render(React.createElement(FullBar, { at: { agentId: "nouva", path: "artifacts/pempek/index.html" }, title: "Pempek", line: "Nouva", actions }));
    await eventually(() => host.querySelector("[data-modes]") !== null, 2_000, "the bar");
    seen[name] = [...host.querySelectorAll("[data-artifact-bar] button")].map((button) => button.textContent?.trim() ?? "");
    const more = host.querySelector('button[aria-label="More"]') as unknown as HTMLElement | null;
    if (more) {
      more.click();
      await eventually(() => dom.document.querySelector('ul[role="menu"]') !== null, 2_000, "More");
      seen.more = [...dom.document.querySelectorAll('ul[role="menu"] [role="menuitem"]')].map((line) => line.textContent?.trim() ?? "");
    }
    root.unmount();
    host.remove();
  }
  dom.happyDOM.setViewport({ width: 1440, height: 900 });
  expect(seen.desktop).toEqual(["Back", "Preview", "Edit", "Desktop", "Phone", "Sources · 3", "Shared · 2", ""]);
  // On a phone one row: the way back an arrow, the modes, and More holding the rest with their words.
  expect(seen.phone).toEqual(["", "Preview", "Edit", ""]);
  expect(seen.more).toEqual(["Sources · 3", "Shared · 2", "Reload"]);
});

test("Sources is drawn only where the page names its sources, Share on every page, and Preview is the mode it opens in", async () => {
  answer(AT_REST);
  const seen = { bar: [] as string[], pressed: "" };
  const record = recordPosts(ANSWERS);
  try {
    await renderPage(FULL, async () => {
      await eventually(() => dom.document.querySelector("[data-modes]") !== null, 3_000, "the bar");
      seen.bar = [...dom.document.querySelectorAll("[data-artifact-bar] button")].map((button) => button.textContent?.trim() ?? "");
      seen.pressed = ["preview", "edit"].map((mode) => dom.document.querySelector(`[data-mode="${mode}"]`)!.getAttribute("aria-pressed")).join(" ");
    });
  } finally {
    record.restore();
  }
  expect(seen.bar.filter((label) => label.startsWith("Sources"))).toEqual([]);
  // No live link yet: the plain word, with no count.
  expect(seen.bar.filter((label) => label.startsWith("Share"))).toEqual(["Share"]);
  expect(seen.pressed).toBe("true false");
});

describe("Ask collects", () => {
  test("a press on the dashboard outside the frame tells the page to let go of what it holds, the pointer over it to leave what followed; in Preview nothing is told", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const seen = { edit: [] as unknown[], leave: [] as unknown[], preview: [] as unknown[] };
    const letGo = (posted: unknown[], kind = "let-go") => (posted as { kind: string; nrArtifact: string }[]).filter((message) => message.kind === kind);
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        const Pointer = (dom.window as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent;
        dom.document.querySelector("[data-page-chat]")!.dispatchEvent(new Pointer("pointerdown", { bubbles: true }) as never);
        await eventually(() => letGo(page.posted).length === 1, 2_000, "told to let go");
        seen.edit = letGo(page.posted);
        dom.document.querySelector("[data-page-chat]")!.dispatchEvent(new Pointer("pointerover", { bubbles: true }) as never);
        seen.leave = letGo(page.posted, "leave");
        press('[data-mode="preview"]');
        await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 3_000, "Preview");
        const previewPosted = listen(frame()!.contentWindow as unknown as Win);
        dom.document.querySelector("[data-page-chat]")!.dispatchEvent(new Pointer("pointerdown", { bubbles: true }) as never);
        dom.document.querySelector("[data-page-chat]")!.dispatchEvent(new Pointer("pointerover", { bubbles: true }) as never);
        seen.preview = [...letGo(previewPosted), ...letGo(previewPosted, "leave")];
        seen.edit.push(...letGo(page.posted).slice(1));
      });
    } finally {
      record.restore();
    }
    expect(seen.edit).toHaveLength(1);
    expect((seen.edit[0] as { nrArtifact: string }).nrArtifact).toHaveLength(24);
    expect(seen.leave).toHaveLength(1);
    expect(seen.preview).toEqual([]);
  });

  test("an ask adds a numbered row and sends the pins; a row taken out renumbers the rest and its pin goes", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const seen = { numbers: [] as string[], pins: [] as (string[] | undefined)[], after: [] as string[], afterPins: undefined as string[] | undefined, kinds: [] as string[] };
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        await asked(page, ask(page.channel, "r0", "t1", "h1", "Kopi Senja"), ask(page.channel, "r1", null, "div", "Matcha Latte"), ask(page.channel, "r2", "b1", "button", "Bayar"));
        seen.numbers = rows().map((row) => row.textContent ?? "");
        await eventually(() => pinsPosted(page.posted)?.length === 3, 2_000, "three pins");
        seen.pins.push(pinsPosted(page.posted));
        seen.kinds = rows().map((row) => row.querySelector("span.truncate")?.textContent ?? "");
        (rows()[1]!.querySelector("[data-ask-remove]") as unknown as HTMLElement).click();
        await eventually(() => rows().length === 2, 2_000, "the row taken out");
        seen.after = rows().map((row) => row.getAttribute("data-ask-row")!);
        await eventually(() => pinsPosted(page.posted)?.length === 2, 2_000, "the pin taken out");
        seen.afterPins = pinsPosted(page.posted);
        seen.kinds.push(...rows().map((row) => row.querySelector("span.truncate")?.textContent ?? ""));
      });
    } finally {
      record.restore();
    }
    expect(seen.numbers).toHaveLength(3);
    expect(seen.pins).toEqual([["r0", "r1", "r2"]]);
    expect(seen.kinds.slice(0, 3)).toEqual(["h1 · Kopi Senja", "div · Matcha Latte", "button · Bayar"]);
    expect(seen.after).toEqual(["1", "2"]);
    expect(seen.afterPins).toEqual(["r0", "r2"]);
    expect(seen.kinds.slice(3)).toEqual(["h1 · Kopi Senja", "button · Bayar"]);
  });

  test("an ask from another source, another channel or without one is not a row", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    let count = -1;
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        tell({}, ask(page.channel, "r0", null, "div", "x"));
        tell(page.win(), ask("z".repeat(24), "r1", null, "div", "x"));
        tell(page.win(), { ...ask(page.channel, "r2", null, "div", "x"), nrArtifact: undefined });
        tell(page.win(), ask(page.channel, "bad", null, "div", "x"));
        await asked(page, ask(page.channel, "r3", null, "p", "the one heard"));
        count = rows().length;
      });
    } finally {
      record.restore();
    }
    expect(count).toBe(1);
  });

  test("opened with no conversation, the page is told to draw no Ask and the line says where one is; from a chat it is not told", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const seen = { alone: [] as unknown[], line: "", chatted: [] as unknown[] };
    try {
      await renderPage("/artifacts/nouva/artifacts/pempek/index.html", async () => {
        const page = await openEdit(record);
        await eventually(() => page.posted.some((message) => (message as { kind?: string }).kind === "no-ask"), 2_000, "no Ask told");
        seen.alone = page.posted.filter((message) => (message as { kind?: string }).kind === "no-ask");
        seen.line = dom.document.querySelector("[data-edit-ready]")?.textContent ?? "";
      });
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record, 2);
        await asked(page, ask(page.channel, "r0", "t1", "h1", "Kopi Senja"));
        seen.chatted = page.posted.filter((message) => (message as { kind?: string }).kind === "no-ask");
      });
    } finally {
      record.restore();
    }
    expect(seen.alone).toEqual([{ nrArtifact: expect.any(String), kind: "no-ask" }]);
    expect(seen.line).toBe("Pick an element: Edit words changes its text yourself. Only words change that way: never a picture, a link or the layout. To ask Nouva about an element, open this page from its chat.");
    expect(seen.chatted).toEqual([]);
  });

  test("the rows are the conversation's draft: kept across a remount, not shown in another conversation", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const seen = { kept: "", again: [] as string[], other: -1 };
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        await asked(page, ask(page.channel, "r0", "t1", "h1", "Kopi Senja"));
        type(dom.document.querySelector("[data-ask-note]") as unknown as HTMLInputElement, "Add a small logo");
        await eventually(() => dom.localStorage.getItem("nouride-page-asks:ses_1")?.includes("Add a small logo") === true, 2_000, "the note kept");
        seen.kept = Object.keys(dom.localStorage).filter((key) => key.startsWith("nouride-page-asks")).join(",");
      });
      await renderPage(FULL, async () => {
        await chatDrawn();
        await eventually(() => rows().length === 1, 3_000, "the row back after a reload");
        seen.again = [rows()[0]!.textContent ?? "", (rows()[0]!.querySelector("[data-ask-note]") as unknown as HTMLInputElement).value];
      });
      answer({ ...AT_REST, "/sessions/ses_2/live": ok({ turn: null, jobs: [] }) });
      await renderPage("/artifacts/nouva/artifacts/pempek/index.html?from=ses_2", async () => {
        await chatDrawn();
        seen.other = rows().length;
      });
    } finally {
      record.restore();
    }
    expect(seen.kept).toBe("nouride-page-asks:ses_1");
    expect(seen.again[0]).toContain("Kopi Senja");
    expect(seen.again[1]).toBe("Add a small logo");
    expect(seen.other).toBe(0);
  });

  test("a row kept from an earlier load of the page has no pin on this one, and keeps its number", async () => {
    answer(AT_REST);
    const old = { ref: "r0", channel: "o".repeat(24), page: "artifacts/pempek/index.html", id: null, tag: "div", words: "from before", label: "", within: "", withinId: null, note: "" };
    dom.localStorage.setItem("nouride-page-asks:ses_1", JSON.stringify([old]));
    const record = recordPosts(ANSWERS);
    let refs: string[] | undefined;
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        await toldUntil(page.win, ask(page.channel, "r0", "t1", "h1", "Kopi Senja"), () => rows().length === 2, "the new row");
        // The same handle on another load is another element: it is not pinned as this one.
        await eventually(() => pinsPosted(page.posted)?.length === 2, 2_000, "both rows' places");
        refs = pinsPosted(page.posted);
      });
    } finally {
      record.restore();
    }
    expect(refs).toEqual(["", "r0"]);
  });

  test("Tab goes note to note and from the last note to the message box: a row's way out is pressed, never stopped on", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    /** What Tab stops on, in the order a browser takes them: the document's, without what is taken out of it. */
    const stops = (root: Element) => ([...root.querySelectorAll("button, input, textarea")] as unknown as HTMLElement[]).filter((one) => one.tabIndex >= 0 && !(one as HTMLButtonElement).disabled);
    const named = (one: Element) => one.getAttribute("aria-label") ?? one.textContent?.trim() ?? "";
    const tab = (on: HTMLElement, shiftKey = false) => {
      const key = new (dom.window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
      on.dispatchEvent(key as never);
      return key.defaultPrevented;
    };
    const seen = { stops: [] as string[], outs: [] as string[], first: true, back: true, last: false, at: "", left: -1 };
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        await asked(page, ask(page.channel, "r0", "t1", "h1", "Kopi Senja"), ask(page.channel, "r1", null, "div", "Matcha Latte"), ask(page.channel, "r2", "b1", "button", "Bayar"));
        const list = dom.document.querySelector("[data-ask-rows]") as unknown as HTMLElement;
        seen.stops = stops(list).map(named);
        seen.outs = ([...list.querySelectorAll("[data-ask-remove]")] as unknown as HTMLElement[]).map((one) => `${named(one)} ${one.tabIndex}`);
        const notes = [...list.querySelectorAll("[data-ask-note]")] as unknown as HTMLInputElement[];
        notes[2]!.focus();
        // Between notes, and back from the last one, the browser's own order stands; past the last one, the box.
        seen.first = tab(notes[0]!);
        seen.back = tab(notes[2]!, true);
        seen.last = tab(notes[2]!);
        seen.at = (dom.document.activeElement as unknown as HTMLElement | null)?.hasAttribute("data-composer") ? "the message box" : named(dom.document.activeElement as unknown as Element);
        // Out of the Tab order, and pressed as before.
        (rows()[1]!.querySelector("[data-ask-remove]") as unknown as HTMLElement).click();
        await eventually(() => rows().length === 2, 2_000, "the row taken out");
        seen.left = rows().length;
      });
    } finally {
      record.restore();
    }
    expect(seen.stops).toEqual(["Remove all", "Note for element 1", "Note for element 2", "Note for element 3"]);
    expect(seen.outs).toEqual(["Remove element 1 -1", "Remove element 2 -1", "Remove element 3 -1"]);
    expect(seen).toMatchObject({ first: false, back: false, last: true, at: "the message box", left: 2 });
  });

  test("one Send is one message with the list, once; then no rows and no pins", async () => {
    answer(AT_REST);
    const record = recordPosts({ ...ANSWERS, "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text: "x" }) });
    const seen = { offBefore: false, onAfterAsk: false, named: "", pins: undefined as string[] | undefined, rows: -1, box: "?" };
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        seen.offBefore = sendIn(panel())!.disabled;
        const page = await openEdit(record);
        await asked(page, ask(page.channel, "r0", "t1", "h1", "Kopi Senja"), { ...ask(page.channel, "r1", null, "rect", ""), label: "March: Rp 2.4 jt", within: "Monthly sales chart", withinId: "c1" }, ask(page.channel, "r2", "b1", "button", "Bayar"));
        // A row names its element by the page's label, and says what it is in.
        seen.named = rows()[1]!.querySelectorAll("span")[1]!.textContent ?? "";
        seen.onAfterAsk = !sendIn(panel())!.disabled;
        const notes = [...dom.document.querySelectorAll("[data-ask-note]")] as unknown as HTMLInputElement[];
        type(notes[0]!, "Add a small logo");
        type(notes[1]!, "Label it Baru");
        type(boxIn(panel())!, "Keep the brown");
        await eventually(() => notes[1]!.value === "Label it Baru" && boxIn(panel())!.value === "Keep the brown", 2_000, "typed");
        sendIn(panel())!.click();
        await eventually(() => record.posts.some((post) => post.path === "/chat/send"), 2_000, "sent");
        await eventually(() => rows().length === 0 && pinsPosted(page.posted)?.length === 0, 2_000, "no rows, no pins");
        seen.pins = pinsPosted(page.posted);
        seen.rows = rows().length;
        seen.box = boxIn(panel())!.value;
      });
    } finally {
      record.restore();
    }
    const sent = record.posts.filter((post) => post.path === "/chat/send");
    expect(sent).toHaveLength(1);
    expect((sent[0]!.body as { text: string }).text).toBe(
      ["Keep the brown", 'On the page artifacts/pempek/index.html:\n1. h1 "Kopi Senja" (data-mid t1): Add a small logo\n2. March: Rp 2.4 jt (rect) in "Monthly sales chart" (data-mid c1): Label it Baru\n3. button "Bayar" (data-mid b1)'].join("\n\n"),
    );
    expect(seen).toEqual({ offBefore: true, onAfterAsk: true, named: "March: Rp 2.4 jt · in Monthly sales chart", pins: [], rows: 0, box: "" });
  });

  test("Send is on for rows alone, with no text in the box, and the rows are scrolled inside their own height", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const seen = { disabled: true, classes: "" };
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        await asked(page, ask(page.channel, "r0", null, "p", "words"));
        seen.disabled = sendIn(panel())!.disabled;
        seen.classes = dom.document.querySelector("[data-ask-rows]")!.className;
      });
    } finally {
      record.restore();
    }
    expect(seen.disabled).toBe(false);
    expect(seen.classes).toContain("overflow-y-auto");
    // Half a phone's window is the chat's beside a page: its head and the box take ten rem of that, the rows the rest.
    expect(seen.classes).toContain("max-h-[min(38dvh,calc(50dvh-10rem))]");
  });

  test("on a phone the chat floats at two fifths of the window, and at half once elements are picked, for their rows", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const height = () => panel()!.className.split(/\s+/).find((word) => word.startsWith("h-[")) ?? "";
    const seen = { before: "", picked: "" };
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        seen.before = height();
        const page = await openEdit(record);
        await asked(page, ask(page.channel, "r0", null, "p", "words"));
        await eventually(() => height() !== seen.before, 2_000, "the panel grown");
        seen.picked = height();
      });
    } finally {
      record.restore();
      dom.happyDOM.setViewport({ width: 1024, height: 768 });
    }
    expect(seen).toEqual({ before: "h-[min(28rem,40dvh)]", picked: "h-[min(28rem,50dvh)]" });
  });
});

describe("the chat tells the page's frame how much of its foot it covers", () => {
  // happy-dom lays nothing out: the chat is as tall as given here, floating 300 and as its field 76, and the frame
  // ends where the window does, 844 down, or higher by what is under it: a panel, or the room left for the field.
  const covered = (posted: unknown[]) => (posted as { kind: string; bottom: number }[]).filter((message) => message.kind === "covered").map((message) => message.bottom);
  async function walked(width: number, frameEnds = 844, level = 100) {
    dom.happyDOM.setViewport({ width, height: 844 });
    // The level the page was last zoomed to, as this browser keeps it.
    if (level !== 100) dom.localStorage.setItem("nouride-artifact-zoom", JSON.stringify({ "nouva/artifacts/pempek/index.html": level }));
    const { HTMLElement: Element, HTMLIFrameElement: Frame } = dom.window as unknown as { HTMLElement: { prototype: HTMLElement }; HTMLIFrameElement: { prototype: HTMLElement } };
    const real = Element.prototype.getBoundingClientRect;
    const chat = onClass(Element.prototype, {
      get offsetHeight() {
        return this.getAttribute("data-page-chat") === "floating" ? 300 : this.getAttribute("data-page-chat") === "minimized" ? 76 : 0;
      },
      // From a tablet's width the chat is a card 16px over the window's end, from column 352 to 928.
      getBoundingClientRect() {
        const tall = this.getAttribute("data-page-chat") === "floating" ? 300 : this.getAttribute("data-page-chat") === "minimized" ? 56 : 0;
        if (!tall) return real.call(this);
        const top = 844 - 16 - tall;
        return { left: 352, right: 928, width: 576, top, bottom: top + tall, height: tall, x: 352, y: top, toJSON: () => ({}) } as DOMRect;
      },
    });
    const framed = onClass(Frame.prototype, {
      getBoundingClientRect() {
        const bottom = frameEnds - Number.parseFloat(this.closest<HTMLElement>("[data-frame-room]")?.style.paddingBottom || "0");
        return { left: 0, right: width, width, top: 120, bottom, height: bottom - 120, x: 0, y: 120, toJSON: () => ({}) } as DOMRect;
      },
    });
    answer(AT_REST);
    const seen = { floating: [] as number[], minimized: [] as number[], closed: [] as number[], channels: true, room: [] as string[], side: "", told: [] as unknown[] };
    const roomOf = () => frame()?.closest<HTMLElement>("[data-frame-room]");
    const room = () => `${roomOf()?.getAttribute("data-frame-room")} ${roomOf()?.style.paddingBottom || "none"}`;
    const record = recordPosts(ANSWERS);
    try {
      await renderPage(FULL, async () => {
        await chatDrawn();
        const page = await openEdit(record);
        await eventually(() => covered(page.posted).length > 0, 2_000, "the frame told");
        seen.floating = covered(page.posted);
        seen.room.push(room());
        press("[data-page-chat-minimize]");
        // On a phone the field's height comes a moment after the field: the room left for it is the sign it has.
        await eventually(() => dom.document.querySelector('[data-page-chat="minimized"]') !== null && covered(page.posted).length > seen.floating.length && (width >= 768 || room().startsWith("76")), 2_000, "told again, minimized");
        seen.minimized = covered(page.posted).slice(seen.floating.length);
        seen.room.push(room());
        // A panel under the page takes the foot from the frame: the room is the panel's to leave.
        await pressBar("[data-share]");
        await eventually(() => dom.document.querySelector("[data-artifact-side]") !== null, 2_000, "the panel");
        seen.side = room();
        await pressBar("[data-share]");
        await eventually(() => dom.document.querySelector("[data-artifact-side]") === null, 2_000, "the panel gone");
        seen.room.push(room());
        const told = covered(page.posted).length;
        press("[data-page-chat-close]");
        // A measure of the panel's going may land after the count: the wait is for the chat's going itself.
        await eventually(() => dom.document.querySelector("[data-page-chat]") === null && covered(page.posted).slice(told).at(-1) === 0, 2_000, "told the chat is gone");
        seen.closed = covered(page.posted).slice(told);
        seen.room.push(room());
        seen.channels = (page.posted as { kind: string; nrArtifact: string }[]).filter((message) => message.kind === "covered").every((message) => message.nrArtifact === page.channel);
        seen.told = (page.posted as { kind: string; nrArtifact: string }[]).filter((message) => message.kind === "covered").map(({ kind: _kind, nrArtifact: _channel, ...rest }) => rest);
      });
    } finally {
      record.restore();
      chat();
      framed();
      dom.happyDOM.setViewport({ width: 1024, height: 768 });
    }
    return seen;
  }

  test("floating it covers the frame's last 300px, closed none: each told to the frame's script on its channel", async () => {
    const seen = await walked(390);
    expect(seen.floating.at(-1)).toBe(300);
    expect(seen.closed.at(-1)).toBe(0);
    // A phone's chat is the whole foot: told as a height alone, no columns.
    expect(seen.told).toContainEqual({ bottom: 300 });
    expect(seen.channels).toBe(true);
  });

  test("as its field the chat covers nothing: the frame ends above it, by the field's height, so the page's end is scrolled into view", async () => {
    const seen = await walked(390);
    // Floating, the page stays under the panel; minimized, 76px are left for the field, and kept while Share's sheet
    // lies over the page, so nothing under the shade moves; closed, the frame has the window's foot again.
    expect(seen.room).toEqual(["0 none", "76 76px", "76 76px", "0 none"]);
    expect(seen.side).toBe("76 76px");
    expect(seen.minimized.at(-1)).toBe(0);
  });

  test("a frame that ends above the chat, with a panel under the page, is covered by less or by nothing", async () => {
    // The frame ends 644 down: a chat 300 tall begins at 544 and covers 100 of it, its field at 768 none.
    const seen = await walked(390, 644);
    expect(seen.floating.at(-1)).toBe(100);
    expect(seen.minimized.at(-1)).toBe(0);
  });

  test("from a tablet's width the chat is a card over part of the foot: the frame is told its columns too, and keeps its height", async () => {
    const seen = await walked(1280);
    // Floating, the card begins 316px over the window's end; as its field, 72px; closed, it covers nothing.
    expect(seen.told).toContainEqual({ bottom: 316, left: 352, right: 928 });
    expect(seen.told).toContainEqual({ bottom: 72, left: 352, right: 928 });
    expect(seen.told.at(-1)).toEqual({ bottom: 0 });
    expect([...new Set([...seen.room, seen.side])]).toEqual(["0 none"]);
  });

  test("drawn at a zoom level the frame is told in its own pixels: at 50% the window's 300 are its 600", async () => {
    // The script lays its bar by the frame's own height, which at 50% is twice what the window shows of it.
    const seen = await walked(390, 844, 50);
    expect(seen.floating.at(-1)).toBe(600);
    expect(seen.closed.at(-1)).toBe(0);
  });

  test("at 50% a card's columns are twice as far in the frame", async () => {
    const seen = await walked(1280, 844, 50);
    expect(seen.told).toContainEqual({ bottom: 632, left: 704, right: 1856 });
  });

  test("at 200% the window's 300 are the frame's 150", async () => {
    const seen = await walked(390, 844, 200);
    expect(seen.floating.at(-1)).toBe(150);
  });
});

test("Edit's frame is told the scale it is drawn at, once its script runs and again when the zoom changes", async () => {
  // What the script draws over the page keeps its size on the screen by it: untold, the bar shrank with the page.
  dom.happyDOM.setViewport({ width: 1440, height: 900 });
  dom.localStorage.setItem("nouride-artifact-zoom", JSON.stringify({ "nouva/artifacts/pempek/index.html": 50 }));
  answer(AT_REST);
  const record = recordPosts(ANSWERS);
  const scales = (posted: unknown[]) => (posted as { kind: string; scale: number; nrArtifact: string }[]).filter((message) => message.kind === "drawn");
  const seen = { first: [] as number[], next: [] as number[], channels: true };
  try {
    await renderPage(FULL, async () => {
      const page = await openEdit(record);
      await eventually(() => scales(page.posted).length > 0, 2_000, "the frame told its scale");
      seen.first = scales(page.posted).map((message) => message.scale);
      press("[data-zoom-in]");
      await eventually(() => scales(page.posted).length > seen.first.length, 2_000, "told again");
      seen.next = scales(page.posted).slice(seen.first.length).map((message) => message.scale);
      seen.channels = scales(page.posted).every((message) => message.nrArtifact === page.channel);
    });
  } finally {
    record.restore();
  }
  expect(seen.first).toEqual([0.5]);
  expect(seen.next).toEqual([0.67]);
  expect(seen.channels).toBe(true);
});

describe("Share on a phone is the phone's one sheet, beside the page from a laptop's width", () => {
  const shareOpened = async (width: number) => {
    dom.happyDOM.setViewport({ width, height: 844 });
    answer(AT_REST);
    const seen = { before: "", after: "", sheet: false, beside: false };
    await renderPage(FULL, async (host) => {
      await chatDrawn();
      seen.before = panel()!.getAttribute("data-page-chat")!;
      await pressBar("[data-share]");
      await eventually(() => dom.document.querySelector("[data-artifact-side]") !== null, 3_000, "the panel");
      const side = dom.document.querySelector("[data-artifact-side]")!;
      seen.sheet = side.closest("[data-sheet]") !== null;
      seen.beside = side.parentElement === host.querySelector("[data-side-row]");
      seen.after = dom.document.querySelector("[data-page-chat]")?.getAttribute("data-page-chat") ?? "gone";
    });
    dom.happyDOM.setViewport({ width: 1024, height: 768 });
    return seen;
  };

  test("on a phone Share rises as the sheet, over the page and its chat, which stays as it was", async () => {
    expect(await shareOpened(390)).toEqual({ before: "floating", after: "floating", sheet: true, beside: false });
  });

  test("from a laptop's width the panel is beside the page, and the chat stays as it was", async () => {
    expect(await shareOpened(1280)).toEqual({ before: "floating", after: "floating", sheet: false, beside: true });
  });
});

describe("Preview and Edit are two loads of the frame", () => {
  /**
   * Preview's frame says it is on the folder's second page; Edit is pressed and opens that page, and a word of it is
   * changed, ready to save. Gives Preview's first address and what the dashboard posted into Preview's frame.
   */
  async function changedOnSecond(host: HTMLElement, record: ReturnType<typeof recordPosts>): Promise<{ preview: string; posted: unknown[] }> {
    await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 3_000, "Preview");
    const preview = frame()!.getAttribute("src")!;
    const channel = viewsAsked(record.posts)[0]!.channel;
    const win = frame()!.contentWindow as unknown as Win;
    const posted = listen(win);
    // The frame's script says it is on the folder's second page; asked, it says that page's markup.
    tell(win, { kind: "shown", page: "second.html", nrArtifact: channel });
    const answering = setInterval(() => {
      if ((posted as { kind: string }[]).some((message) => message.kind === "snapshot?")) tell(win, { kind: "snapshot", page: "second.html", html: "<p data-mid=\"t1\">Second screen</p>", scroll: [0, 12], nrArtifact: channel });
    }, 20);
    try {
      await eventually(() => host.querySelector('[data-mode="edit"]:not([disabled])') !== null, 3_000, "Edit");
      press('[data-mode="edit"]');
      await eventually(() => frame()?.getAttribute("data-artifact-frame") === "edit", 4_000, "Edit's frame");
    } finally {
      clearInterval(answering);
    }
    const page = { channel: edited(record.posts)[0]!.channel, win: () => frame()!.contentWindow as unknown as Win };
    await toldUntil(page.win, { kind: "ready", count: 1, nrArtifact: page.channel }, () => host.querySelector("[data-edit-ready]")?.getAttribute("data-edit-ready") === "1", "ready");
    await toldUntil(page.win, { kind: "edit", id: "t1", before: ["Second screen"], after: ["Second, edited"], computed: null, nrArtifact: page.channel }, () => host.querySelector("[data-save]") !== null, "a change");
    return { preview, posted };
  }

  test("Edit asks Preview what it shows, and opens the page Preview is on as it shows it; saving goes to that page", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const seen = { preview: "", asked: [] as unknown[], opened: undefined as unknown, ids: [] as unknown[], back: "" };
    try {
      await renderPage("/artifacts/nouva/artifacts/pempek/index.html", async (host) => {
        const { preview, posted } = await changedOnSecond(host, record);
        seen.preview = preview;
        seen.asked = posted;
        seen.opened = edited(record.posts)[0];
        seen.ids = record.posts.filter((post) => post.path === "/artifacts/ids").map((post) => post.body);
        (host.querySelector("[data-save]") as HTMLElement).click();
        await eventually(() => record.posts.some((post) => post.path === "/artifacts/edit"), 2_000, "the save");
        // Saved: back in Preview, on the page Edit was on.
        await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 2_000, "Preview again");
        seen.back = frame()!.getAttribute("src")!;
      });
    } finally {
      record.restore();
    }
    const views = viewsAsked(record.posts);
    expect((seen.asked as { kind: string; nrArtifact: string }[]).filter((message) => message.kind === "snapshot?")[0]).toEqual({ kind: "snapshot?", nrArtifact: views[0]!.channel });
    expect(seen.opened).toMatchObject({ path: "artifacts/pempek/second.html", shown: '<p data-mid="t1">Second screen</p>' });
    expect(seen.opened).toMatchObject({ channel: expect.stringMatching(/^[a-z0-9]{24}$/) });
    expect((seen.opened as { channel: string }).channel).not.toBe(views[0]!.channel);
    expect(seen.ids).toContainEqual({ agent: "nouva", path: "artifacts/pempek/second.html" });
    expect(record.posts.find((post) => post.path === "/artifacts/edit")).toMatchObject({ body: { agent: "nouva", path: "artifacts/pempek/second.html", edits: [{ id: "t1" }] } });
    // Back in Preview: an address asked for the page Edit was on, with Preview's own channel, and the frame on it.
    expect(views).toEqual([{ agent: "nouva", path: "artifacts/pempek/index.html", channel: expect.stringMatching(/^[a-z0-9]{24}$/) }, { agent: "nouva", path: "artifacts/pempek/second.html", channel: views[0]!.channel }]);
    expect(seen.preview).toMatch(/^\/artifact\/[0-9a-f]{64}\/index\.html$/);
    expect(seen.back).toMatch(/^\/artifact\/[0-9a-f]{64}\/second\.html$/);
    expect(seen.back).not.toBe(seen.preview);
  });

  test("back from Edit on another page, Preview waits for that page's address: the page it was loaded from is not loaded again meanwhile", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    const seen = { meanwhile: "" as string | null, waits: false };
    try {
      await renderPage("/artifacts/nouva/artifacts/pempek/index.html", async (host) => {
        await changedOnSecond(host, record);
        // The address of the page Edit was on is asked for, and does not come yet.
        answer({ ...AT_REST, "/artifacts/view": { status: 200, body: null, hold: true } });
        (host.querySelector("[data-save]") as HTMLElement).click();
        await eventually(() => viewsAsked(record.posts).length === 2 && frame()?.getAttribute("data-artifact-frame") !== "edit", 3_000, "Edit left, the page's address asked for");
        seen.meanwhile = frame()?.getAttribute("src") ?? null;
        seen.waits = host.querySelector("[data-frame-room] .loading") !== null;
      });
    } finally {
      record.restore();
    }
    expect(viewsAsked(record.posts).map((view) => view.path)).toEqual(["artifacts/pempek/index.html", "artifacts/pempek/second.html"]);
    expect(seen).toEqual({ meanwhile: null, waits: true });
  });

  test("with no answer from Preview in time, Edit opens the page without `shown`, on the page last told", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    let opened: unknown;
    let waited = 0;
    try {
      await renderPage("/artifacts/nouva/artifacts/pempek/index.html", async (host) => {
        await eventually(() => host.querySelector('[data-mode="edit"]:not([disabled])') !== null, 3_000, "Edit");
        const started = Date.now();
        press('[data-mode="edit"]');
        await eventually(() => edited(record.posts).length === 1, 4_000, "the page opened for editing");
        waited = Date.now() - started;
        opened = edited(record.posts)[0];
      });
    } finally {
      record.restore();
    }
    expect(opened).toEqual({ agent: "nouva", path: "artifacts/pempek/index.html", channel: expect.stringMatching(/^[a-z0-9]{24}$/) });
    expect(waited).toBeGreaterThanOrEqual(600);
  });

  test("a snapshot from another window, with another channel, or not asked for does not open Edit on its page", async () => {
    answer(AT_REST);
    const record = recordPosts(ANSWERS);
    let opened: unknown;
    try {
      await renderPage("/artifacts/nouva/artifacts/pempek/index.html", async (host) => {
        await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 3_000, "Preview");
        const channel = viewsAsked(record.posts)[0]!.channel;
        const win = frame()!.contentWindow as unknown as Win;
        await eventually(() => host.querySelector('[data-mode="edit"]:not([disabled])') !== null, 3_000, "Edit");
        press('[data-mode="edit"]');
        // Told all the while Edit waits: the page listens only after the ids are given.
        const foreign = setInterval(() => {
          tell({}, { kind: "snapshot", page: "evil.html", html: "x", nrArtifact: channel });
          tell(win, { kind: "snapshot", page: "evil.html", html: "x", nrArtifact: "z".repeat(24) });
          tell(win, { kind: "snapshot", page: "../evil.html", html: "x", nrArtifact: channel });
        }, 10);
        try {
          await eventually(() => edited(record.posts).length === 1, 4_000, "the page opened for editing");
        } finally {
          clearInterval(foreign);
        }
        opened = edited(record.posts)[0];
      });
    } finally {
      record.restore();
    }
    expect(opened).toMatchObject({ path: "artifacts/pempek/index.html" });
    expect((opened as { shown?: string }).shown).toBeUndefined();
  });
});
