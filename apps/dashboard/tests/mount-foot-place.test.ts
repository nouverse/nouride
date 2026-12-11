/**
 * The grip that moves a floating chat sideways along the window's foot (`foot-place.ts`, `MoveGrip`): one piece for
 * both floating chats, the dashboard's own card and the chat over an artifact's page full screen, with one place kept
 * by this browser. Each case is a way it would let the person down: a panel dragged off the window or up the page, a
 * place forgotten on reload or kept apart for each chat, a grip a keyboard cannot use, a launcher moved with its card,
 * a grip on a phone, where the panel is the window's width.
 *
 * happy-dom lays nothing out: each panel's box is given here, as a browser would measure it at 1440 wide.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { heldPlace } from "@/commons/components/floating-chat/foot-place";
import { answer, dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { AT_REST, boxIn, card, floatButton, pressKey } from "./floating-chat-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const ok = (body: unknown) => ({ status: 200, body });
const PLACE_KEY = "nouride-floating-chat-place";
const FULL = "/artifacts/nouva/artifacts/pempek/index.html?from=ses_1";
const PAGE = { ...AT_REST, "/artifacts/about": ok({ ok: true, title: "Pempek Cek Ayu", sha256: "aaa" }), "/artifacts/check": ok({ ok: true, textElements: 4, findings: [], note: "0", plain: "" }) };
const WIDE = 1440;

const pageChat = () => dom.document.querySelector("[data-page-chat]") as unknown as HTMLElement | null;
const gripIn = (panel: HTMLElement | null) => (panel?.querySelector("[data-move-grip]") ?? null) as HTMLButtonElement | null;
const kept = () => dom.localStorage.getItem(PLACE_KEY);
const placeOf = (panel: HTMLElement) => panel.getAttribute("data-foot-place");
/** The box a browser would measure for a panel `width` wide whose left edge is at `left`. */
function measured(panel: HTMLElement, left: number, width: number): void {
  panel.getBoundingClientRect = () => ({ left, width, right: left + width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
}
function pointer(target: HTMLElement, kind: string, clientX: number): void {
  target.dispatchEvent(new dom.PointerEvent(kind, { bubbles: true, cancelable: true, clientX, pointerId: 3, button: 0, isPrimary: true }) as never);
}
/** A drag on the grip from `from` to `to`, as a person makes it: pressed, moved, let go. Returns what was kept mid-way. */
async function drag(grip: HTMLElement, from: number, to: number): Promise<string | null> {
  pointer(grip, "pointerdown", from);
  pointer(grip, "pointermove", (from + to) / 2);
  pointer(grip, "pointermove", to);
  const midway = kept();
  pointer(grip, "pointerup", to);
  return midway;
}
const round = (place: string | null) => (place === null ? null : Number(Number(place).toFixed(4)));

describe("the page's chat", () => {
  test("its grip drags it along the foot and never past a margin from either edge; the place is kept once it is let go", async () => {
    dom.happyDOM.setViewport({ width: WIDE, height: 900 });
    answer(PAGE);
    const seen = { middle: "", midway: "unset" as string | null, left: 0 as number | null, drawn: "", right: 0 as number | null };
    await renderPage(FULL, async () => {
      await eventually(() => gripIn(pageChat()) !== null && boxIn(pageChat()) !== null, 3_000, "the chat floating, with its grip");
      seen.middle = placeOf(pageChat()!)!;
      // 576 wide, its middle in the window's.
      measured(pageChat()!, 432, 576);
      seen.midway = await drag(gripIn(pageChat())!, 700, -2_000);
      await eventually(() => kept() !== null, 2_000, "kept");
      seen.left = round(kept());
      seen.drawn = placeOf(pageChat()!)!;
      measured(pageChat()!, 16, 576);
      await drag(gripIn(pageChat())!, 300, 5_000);
      await eventually(() => round(kept()) !== seen.left, 2_000, "kept again");
      seen.right = round(kept());
    });
    expect(seen.middle).toBe("middle");
    // Nothing written while it moves: once, when it is let go.
    expect(seen.midway).toBeNull();
    expect(seen.left).toBe(round(String(heldPlace(0, 576, WIDE))));
    expect(seen.left).toBe(round(String((16 + 288) / WIDE)));
    expect(seen.right).toBe(round(String((WIDE - 16 - 288) / WIDE)));
    // Drawn where it is kept. Its left edge is CSS happy-dom does not take (`clamp`): measured in a browser.
    expect(Number(seen.drawn)).toBe(seen.left!);
  });

  test("the arrow keys move it from the focused grip, a twentieth of the window at a time", async () => {
    dom.happyDOM.setViewport({ width: WIDE, height: 900 });
    dom.localStorage.setItem(PLACE_KEY, JSON.stringify(0.5));
    answer(PAGE);
    const seen: (number | null)[] = [];
    await renderPage(FULL, async () => {
      await eventually(() => gripIn(pageChat()) !== null, 3_000, "the grip");
      measured(pageChat()!, 432, 576);
      gripIn(pageChat())!.focus();
      pressKey("ArrowLeft");
      await eventually(() => placeOf(pageChat()!) === "0.45", 2_000, "moved left");
      seen.push(round(kept()));
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      await eventually(() => placeOf(pageChat()!) === "0.55", 2_000, "moved right");
      seen.push(round(kept()));
    });
    expect(seen).toEqual([0.45, 0.55]);
  });

  test("minimized, the field stands where the panel stood and has the grip too; on a phone neither has one", async () => {
    dom.happyDOM.setViewport({ width: WIDE, height: 900 });
    dom.localStorage.setItem(PLACE_KEY, JSON.stringify(0.3));
    dom.localStorage.setItem("nouride-page-chat", JSON.stringify("minimized"));
    answer(PAGE);
    const seen: string[] = [];
    await renderPage(FULL, async () => {
      await eventually(() => pageChat()?.querySelector("[data-page-chat-field]") != null, 3_000, "the field");
      seen.push(`${placeOf(pageChat()!)} ${gripIn(pageChat()) !== null}`);
    });
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    for (const state of ["minimized", "floating"]) {
      dom.localStorage.setItem("nouride-page-chat", JSON.stringify(state));
      await renderPage(FULL, async () => {
        await eventually(() => pageChat()?.getAttribute("data-page-chat") === state && (state === "minimized" || boxIn(pageChat()) !== null), 3_000, state);
        seen.push(`${state} ${placeOf(pageChat()!)} ${gripIn(pageChat()) !== null} ${pageChat()!.className.includes("inset-x-0")}`);
      });
    }
    expect(seen).toEqual(["0.3 true", "minimized null false true", "floating null false true"]);
  });
});

describe("a drag that strays over the page", () => {
  // The walk, in Chromium: a pointer that went up over the artifact's frame went to the frame's document, the drag
  // stopped there, and the let-go never came back: the panel stood mid-way, held, and nothing was kept.
  const cover = () => dom.document.querySelector("[data-move-cover]") as unknown as HTMLElement | null;

  test("while the grip is held a cover lies over the window, and a move and a let-go on it are the drag's", async () => {
    dom.happyDOM.setViewport({ width: WIDE, height: 900 });
    answer(PAGE);
    const seen = { before: true, held: false, drawn: "", after: true, kept: null as number | null };
    await renderPage(FULL, async () => {
      await eventually(() => gripIn(pageChat()) !== null && boxIn(pageChat()) !== null, 3_000, "the grip");
      measured(pageChat()!, 432, 576);
      seen.before = cover() !== null;
      pointer(gripIn(pageChat())!, "pointerdown", 700);
      await eventually(() => cover() !== null, 2_000, "the cover");
      seen.held = true;
      pointer(cover()!, "pointermove", 400);
      await eventually(() => placeOf(pageChat()!) !== "middle", 2_000, "moved by a move on the cover");
      seen.drawn = placeOf(pageChat()!)!;
      pointer(cover()!, "pointerup", 400);
      await eventually(() => cover() === null, 2_000, "the cover gone");
      seen.after = false;
      seen.kept = round(kept());
    });
    expect(seen.before).toBe(false);
    expect(seen.held).toBe(true);
    expect(round(seen.drawn)).toBe(round(String((720 - 300) / WIDE)));
    expect(seen.after).toBe(false);
    expect(seen.kept).toBe(round(String((720 - 300) / WIDE)));
  });

  test("a capture lost all the same ends the drag where it stood, and keeps it there", async () => {
    dom.happyDOM.setViewport({ width: WIDE, height: 900 });
    answer(PAGE);
    const seen = { kept: null as number | null, grip: "" };
    await renderPage(FULL, async () => {
      await eventually(() => gripIn(pageChat()) !== null && boxIn(pageChat()) !== null, 3_000, "the grip");
      measured(pageChat()!, 432, 576);
      pointer(gripIn(pageChat())!, "pointerdown", 700);
      pointer(gripIn(pageChat())!, "pointermove", 900);
      pointer(gripIn(pageChat())!, "lostpointercapture", 900);
      await eventually(() => kept() !== null, 2_000, "kept");
      seen.kept = round(kept());
      seen.grip = gripIn(pageChat())!.getAttribute("data-move-grip") ?? "";
    });
    expect(seen.kept).toBe(round(String((720 + 200) / WIDE)));
    expect(seen.grip).toBe("");
  });
});

describe("the dashboard's own floating chat", () => {
  test("its card has the same grip, moves along the foot and is kept; its button stays in the corner", async () => {
    dom.happyDOM.setViewport({ width: WIDE, height: 900 });
    answer(AT_REST);
    const seen = { corner: "", place: null as number | null, right: "", button: "", again: "" };
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      const buttonPlace = floatButton(host)!.className;
      floatButton(host)!.click();
      await eventually(() => gripIn(card()) !== null, 3_000, "the card with its grip");
      seen.corner = placeOf(card()!)!;
      // 400 wide, 16 in from the right.
      measured(card()!, WIDE - 16 - 400, 400);
      await drag(gripIn(card())!, 1_100, 500);
      await eventually(() => kept() !== null, 2_000, "kept");
      seen.place = round(kept());
      seen.right = card()!.style.right;
      seen.button = floatButton(host)!.className === buttonPlace ? "where it was" : "moved";
    });
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      floatButton(host)!.click();
      await eventually(() => card() !== null, 3_000, "the card");
      seen.again = placeOf(card()!)!;
    });
    expect(seen.corner).toBe("corner");
    expect(seen.place).toBe(round(String((WIDE - 16 - 200 - 600) / WIDE)));
    // The corner's `right-4` gives way to the place.
    expect(seen.right).toBe("auto");
    expect(seen.button).toBe("where it was");
    expect(seen.again).toBe(String(Number(kept())));
  });

  test("one place for both: where the card was put is where the page's chat stands", async () => {
    dom.happyDOM.setViewport({ width: WIDE, height: 900 });
    answer(PAGE);
    let page = "";
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      floatButton(host)!.click();
      await eventually(() => gripIn(card()) !== null, 3_000, "the grip");
      measured(card()!, WIDE - 16 - 400, 400);
      await drag(gripIn(card())!, 1_200, 200);
      await eventually(() => kept() !== null, 2_000, "kept");
    });
    await renderPage(FULL, async () => {
      await eventually(() => pageChat() !== null, 3_000, "the page's chat");
      page = placeOf(pageChat()!)!;
    });
    expect(page).toBe(String(Number(kept())));
  });

  test("on a phone the chat is a sheet: no grip", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(AT_REST);
    let grips = -1;
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      floatButton(host)!.click();
      const sheet = () => dom.document.querySelector('[data-sheet][data-open][aria-label^="Chat with "]') as unknown as HTMLElement | null;
      await eventually(() => boxIn(sheet()) !== null, 3_000, "the sheet");
      grips = sheet()!.querySelectorAll("[data-move-grip]").length;
    });
    expect(grips).toBe(0);
  });
});

test("a place is held a margin in from each edge, and a panel wider than the room left stands in the middle", () => {
  expect(heldPlace(-1, 400, WIDE)).toBeCloseTo((16 + 200) / WIDE);
  expect(heldPlace(2, 400, WIDE)).toBeCloseTo((WIDE - 16 - 200) / WIDE);
  expect(heldPlace(0.3, 400, WIDE)).toBe(0.3);
  expect(heldPlace(0.1, 2_000, WIDE)).toBe(0.5);
});
