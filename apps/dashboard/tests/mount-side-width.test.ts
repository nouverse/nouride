/**
 * The line between a chat and the page beside it (`SideDivider`, `side-width.ts`): dragged, it sets how wide the chat
 * stands, on Chats beside a page and over a page full screen with its chat docked, one width for both, kept by this
 * browser. Each case is a way it would let the person down: a chat dragged too narrow for its name, its event lines and
 * its header's ⋯ (under 25rem), a page squeezed under a small phone's width, a width kept by an older build under the
 * chat's floor, a width forgotten on reload or kept apart for each place, a line a keyboard cannot move, a chat docked
 * on the right that narrows as it is dragged toward the page, a line where no page stands beside a chat.
 *
 * happy-dom lays nothing out: the row's and the chat's boxes are given here, as a browser would measure them.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { pressKey } from "./floating-chat-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const ok = (body: unknown) => ({ status: 200, body });
const WIDTH_KEY = "nouride-chat-beside-width";
const BESIDE = "/chat/ses_1?artifact=nouva/artifacts/pempek/index.html";
const FULL = "/artifacts/nouva/artifacts/pempek/index.html?from=ses_1";
const AT_REST = { "/artifacts/about": ok({ ok: true, title: "Pempek Cek Ayu", sha256: "aaa" }), "/artifacts/check": ok({ ok: true, textElements: 4, findings: [], note: "0", plain: "" }), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) };

const line = () => dom.document.querySelector("[data-side-divider]") as unknown as HTMLElement | null;
const chat = () => dom.document.querySelector("[data-side-chat]") as unknown as HTMLElement | null;
const rowOf = (element: HTMLElement) => element.closest("[data-side-row]") as unknown as HTMLElement;
const kept = () => JSON.parse(dom.localStorage.getItem(WIDTH_KEY) ?? "null") as number | null;
const keep = (key: string, value: unknown) => dom.localStorage.setItem(key, JSON.stringify(value));

/** The box a browser would measure for an element `width` wide. */
function measured(element: HTMLElement, width: number): void {
  element.getBoundingClientRect = () => ({ left: 0, width, right: width, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
}
function pointer(target: HTMLElement, kind: string, clientX: number): void {
  target.dispatchEvent(new dom.PointerEvent(kind, { bubbles: true, cancelable: true, clientX, pointerId: 5, button: 0, isPrimary: true }) as never);
}
/** A drag on the line from `from` to `to`, as a person makes it. Returns the chat's width and what was kept, mid-way. */
function drag(from: number, to: number): { drawn: string; kept: number | null } {
  pointer(line()!, "pointerdown", from);
  pointer(line()!, "pointermove", to);
  const midway = { drawn: chat()!.style.width, kept: kept() };
  pointer(line()!, "pointerup", to);
  return midway;
}
/** The chat `width` wide in a row `across` wide, as the next drag measures them. */
function standing(width: number, across: number): void {
  measured(chat()!, width);
  measured(rowOf(line()!), across);
}

describe("beside a page on Chats", () => {
  test("dragged, the chat is as wide as the pointer says, never under 25rem nor leaving the page less than a phone's width; kept once let go", async () => {
    answer(AT_REST);
    const seen = { own: "", floors: "", line: "", midway: { drawn: "", kept: 0 as number | null }, wider: 0 as number | null, widest: 0 as number | null, narrowest: 0 as number | null };
    await renderPage(BESIDE, async () => {
      await eventually(() => line() !== null && chat() !== null, 3_000, "the line beside the chat");
      seen.own = chat()!.style.width;
      seen.floors = `${chat()!.style.minWidth} ${chat()!.style.maxWidth}`;
      // A line a pointer finds: 12px, laid over the two by its margins, not one of no width.
      seen.line = line()!.className.split(" ").filter((one) => ["w-3", "-mx-1.5"].includes(one)).join(" ");
      standing(448, 1300);
      seen.midway = drag(500, 700);
      await eventually(() => kept() !== null, 2_000, "kept");
      seen.wider = kept();
      standing(648, 1300);
      drag(700, 5_000);
      await eventually(() => kept() !== 648, 2_000, "kept again");
      seen.widest = kept();
      standing(820, 1300);
      drag(600, -5_000);
      await eventually(() => kept() !== 820, 2_000, "kept a third time");
      seen.narrowest = kept();
    });
    expect(seen.own).toBe("28rem");
    // Held by the browser too, so a window made narrower after the drag keeps both floors.
    expect(seen.floors).toBe("400px calc(100% - 320px)");
    expect(seen.line).toBe("-mx-1.5 w-3");
    // Drawn as it moves, and nothing written to the browser until it is let go.
    expect(seen.midway).toEqual({ drawn: "648px", kept: null });
    expect([seen.wider, seen.widest, seen.narrowest]).toEqual([648, 1300 - 320, 400]);
  });

  test("a width kept under the chat's floor, by a build whose floor was lower, is drawn at the floor and moved from there", async () => {
    answer(AT_REST);
    keep(WIDTH_KEY, 340);
    const seen: (string | number | null)[] = [];
    await renderPage(BESIDE, async () => {
      await eventually(() => line() !== null && chat() !== null, 3_000, "the line beside the chat");
      seen.push(chat()!.style.width);
      standing(400, 1100);
      line()!.focus();
      pressKey("ArrowRight");
      await eventually(() => kept() !== 340, 2_000, "a step right");
      seen.push(kept());
    });
    expect(seen).toEqual(["400px", 416]);
  });

  test("the arrow keys move it from the focused line, and a double press gives the chat its own width again", async () => {
    answer(AT_REST);
    const seen: (number | string | null)[] = [];
    await renderPage(BESIDE, async () => {
      await eventually(() => line() !== null && chat() !== null, 3_000, "the line beside the chat");
      standing(448, 1100);
      line()!.focus();
      pressKey("ArrowRight");
      await eventually(() => kept() !== null, 2_000, "a step right");
      seen.push(kept());
      pressKey("ArrowLeft");
      pressKey("ArrowLeft");
      await eventually(() => kept() === 432, 2_000, "two steps left");
      seen.push(kept(), chat()!.style.width);
      line()!.dispatchEvent(new dom.MouseEvent("dblclick", { bubbles: true, cancelable: true }) as never);
      await eventually(() => kept() === null, 2_000, "its own width again");
      seen.push(kept(), chat()!.style.width);
    });
    expect(seen).toEqual([464, 432, "432px", null, "28rem"]);
  });

  test("no line where no page stands beside the chat", async () => {
    answer(AT_REST);
    let found = true;
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => dom.document.querySelector('[role="region"][aria-label="Conversation"] textarea') !== null, 3_000, "the conversation");
      found = line() !== null || chat() !== null;
    });
    expect(found).toBe(false);
  });
});

describe("docked beside a page full screen", () => {
  test("one width with Chats: what was set there is the docked chat's, after a reload too", async () => {
    dom.happyDOM.setViewport({ width: 1440, height: 900 });
    answer(AT_REST);
    keep(WIDTH_KEY, 600);
    keep("nouride-floating-chat-place", 0.8);
    keep("nouride-page-chat", "expanded");
    const seen = { chats: "", docked: "", order: "" };
    await renderPage(BESIDE, async () => {
      await eventually(() => chat() !== null, 3_000, "the chat beside the page");
      seen.chats = chat()!.style.width;
    });
    await renderPage(FULL, async () => {
      await eventually(() => line() !== null && chat()?.getAttribute("data-page-chat") === "expanded-right", 3_000, "docked on the right, with its line");
      seen.docked = chat()!.style.width;
      // The line stands between the page and the chat: the chat comes right after it.
      seen.order = line()!.nextElementSibling === (chat() as unknown as Element) ? "line, chat" : "elsewhere";
    });
    expect(seen).toEqual({ chats: "600px", docked: "600px", order: "line, chat" });
  });

  test("docked on the right it widens as it is dragged left, toward the page; on the left, dragged right", async () => {
    dom.happyDOM.setViewport({ width: 1440, height: 900 });
    answer(AT_REST);
    keep("nouride-page-chat", "expanded");
    const seen: string[] = [];
    for (const place of [0.8, 0.2]) {
      dom.localStorage.removeItem(WIDTH_KEY);
      keep("nouride-floating-chat-place", place);
      await renderPage(FULL, async () => {
        await eventually(() => line() !== null && chat()?.getAttribute("data-page-chat")?.startsWith("expanded-") === true, 3_000, "docked, with its line");
        standing(400, 1440);
        drag(1_000, place > 0.5 ? 900 : 1_100);
        await eventually(() => kept() !== null, 2_000, "kept");
        seen.push(`${chat()!.getAttribute("data-page-chat")} ${kept()} ${line()!.className.split(" ").includes("-order-1") ? "line before the page" : "line after the page"}`);
      });
    }
    expect(seen).toEqual(["expanded-right 500 line after the page", "expanded-left 500 line before the page"]);
  });

  test("floating, and on a phone, there is no line: nothing stands beside the page", async () => {
    answer(AT_REST);
    const seen: boolean[] = [];
    for (const [state, width] of [["floating", 1440], ["expanded", 390]] as const) {
      dom.happyDOM.setViewport({ width, height: 900 });
      keep("nouride-page-chat", state);
      await renderPage(FULL, async () => {
        await eventually(() => dom.document.querySelector("[data-page-chat] textarea") !== null, 3_000, state);
        seen.push(line() !== null);
      });
    }
    expect(seen).toEqual([false, false]);
  });
});
