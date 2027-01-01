/**
 * The phone's header as the rest of the page reads it (`--head` on the document): its height while it is there, and
 * absent where it is nothing. Every element inherits what the document carries, so a browser styles the whole page again
 * for a value written there: at a laptop's width, where no header is, a zero cost that on every page opened.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { useBorrowedGlobals } from "./borrowed-globals.ts";
import { eventually } from "./wait.ts";

const GLOBALS = ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Event"] as const;
const borrow = useBorrowedGlobals();
let dom: Window;
/** What was written of the header on the document, in order, and how to take that watch off. */
let written: string[] = [];
let undo: (() => void)[] = [];

beforeAll(() => {
  dom = new Window({ url: "http://localhost/dashboard/" });
  borrow(Object.fromEntries(GLOBALS.map((key) => [key, (dom as unknown as Record<string, unknown>)[key]])));
});
afterEach(() => {
  for (const one of undo.splice(0).reverse()) one();
});

/** A page of `tall` pixels in a window of 600, under a header of 56, at a phone's width or not. */
async function opened({ phone, tall = 4_000 }: { phone: boolean; tall?: number }) {
  written = [];
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { useHead } = await import("@/commons/hooks/use-head");
  const { style } = document.documentElement;
  const real = style.setProperty.bind(style);
  style.setProperty = (name: string, value: string) => {
    if (name === "--head") written.push(value);
    real(name, value);
  };
  undo.push(() => void (style.setProperty = real));
  const scroller = document.createElement("main");
  Object.defineProperties(scroller, { scrollHeight: { value: tall }, clientHeight: { value: 600 } });
  const header = document.createElement("header");
  Object.defineProperty(header, "offsetHeight", { value: 56 });
  const at = document.createElement("div");
  document.body.append(at);
  let there: boolean | undefined;
  function Page() {
    there = useHead(scroller, { current: header }, { active: phone, page: "/chat" });
    return React.createElement("p", null, there ? "there" : "up");
  }
  const root = createRoot(at);
  root.render(React.createElement(Page));
  let drawn = true;
  const close = () => {
    if (drawn) root.unmount();
    drawn = false;
  };
  undo.push(close, () => at.remove());
  await eventually(() => at.textContent !== "", 2_000, "the page");
  return {
    close,
    says: () => at.textContent,
    scrollTo: (top: number) => {
      scroller.scrollTop = top;
      scroller.dispatchEvent(new Event("scroll"));
    },
  };
}
const head = () => document.documentElement.style.getPropertyValue("--head");

describe("the phone's header as the page reads it", () => {
  test("where there is none, nothing is written on the document, which would style the whole page again", async () => {
    let told = 0;
    const count = () => void told++;
    window.addEventListener("nouride:head", count);
    undo.push(() => window.removeEventListener("nouride:head", count));
    const page = await opened({ phone: false });
    await eventually(() => told > 0, 2_000, "what the header is, said once");
    expect({ written, head: head(), says: page.says() }).toEqual({ written: [], head: "", says: "there" });
  });

  test("its height is there with it, goes as it goes up, and is back at the first scroll up", async () => {
    const page = await opened({ phone: true });
    await eventually(() => head() === "56px", 2_000, "the header's height");
    page.scrollTo(400);
    await eventually(() => page.says() === "up" && head() === "", 2_000, "the header gone up");
    page.scrollTo(390);
    await eventually(() => page.says() === "there" && head() === "56px", 2_000, "the header back");
    expect(written).toEqual(["56px", "56px"]);
  });

  test("nothing of it is left once the app is gone", async () => {
    const page = await opened({ phone: true });
    await eventually(() => head() === "56px", 2_000, "the header's height");
    page.close();
    await eventually(() => head() === "", 2_000, "the document without it");
  });
});
