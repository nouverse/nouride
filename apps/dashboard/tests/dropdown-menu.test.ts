/**
 * `DropdownMenu` and the keyboard: the menu goes as an item is pressed, and the item with it, which had the focus. It
 * was then nowhere, so Tab began at the top of the page, and a dialog the item opened had nothing to give it back to.
 * Drawn alone, with a menu that is nobody's.
 */

import { expect, test } from "bun:test";
import { dom, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const at = () => dom.document.activeElement as unknown as HTMLElement | null;
const menu = () => dom.document.querySelector('[role="menu"]') as unknown as HTMLElement | null;

/** The menu open, its first item in focus; `pressed` holds who had the focus as each item did its thing. */
async function opened() {
  const { createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { DropdownMenu } = await import("@/commons/components/ui/DropdownMenu");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const elsewhere = document.createElement("input");
  document.body.appendChild(elsewhere);
  const root = createRoot(host);
  const pressed: (HTMLElement | null)[] = [];
  root.render(
    createElement(DropdownMenu, {
      trigger: "More",
      triggerClassName: "",
      width: 200,
      menuClassName: "",
      children: (close: () => void) =>
        createElement("button", { type: "button", onClick: () => (close(), pressed.push(at())) }, "Pin"),
    }),
  );
  await eventually(() => host.querySelector("button") !== null, 2_000, "the button");
  const button = host.querySelector("button") as HTMLButtonElement;
  button.click();
  await eventually(() => menu()?.querySelector("button") != null, 2_000, "the menu");
  const item = menu()!.querySelector("button")!;
  item.focus();
  expect(at()).toBe(item);
  return {
    button,
    item,
    elsewhere,
    pressed,
    closed: () => eventually(() => menu() === null, 2_000, "the menu to go"),
    done: () => {
      root.unmount();
      host.remove();
      elsewhere.remove();
    },
  };
}

test("an item pressed: the focus is on the menu's button before the item does its thing, and the page stays where it is", async () => {
  const seen = await opened();
  /** Whether the browser may bring the button into view: one half under an edge would move the page as an item is picked. */
  const moves: boolean[] = [];
  const focus = seen.button.focus.bind(seen.button);
  seen.button.focus = (options) => (moves.push(options?.preventScroll !== true), focus(options));
  try {
    seen.item.click();
    await seen.closed();
    expect(seen.pressed).toEqual([seen.button]);
    expect(at()).toBe(seen.button);
    expect(moves).toEqual([false]);
  } finally {
    seen.done();
  }
});

test("Escape gives it back too", async () => {
  const seen = await opened();
  try {
    dom.document.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as never);
    await seen.closed();
    expect(at()).toBe(seen.button);
  } finally {
    seen.done();
  }
});

test("where the focus has moved on by itself, the menu takes it from nobody", async () => {
  const seen = await opened();
  try {
    seen.elsewhere.focus();
    dom.document.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as never);
    await seen.closed();
    expect(at()).toBe(seen.elsewhere);
  } finally {
    seen.done();
  }
});
