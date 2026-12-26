/**
 * A finger held on a message (`use-hold.ts`), by itself: how long it takes, what lets go of it, and what it leaves to
 * the browser. What a hold brings up is in `mount-message-row.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { dom, useMountHarness } from "./mount-harness.ts";

useMountHarness();
beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

/** A message with a link in its words and its files under them, and inside it a message of its own. */
async function drawn() {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { useHold } = await import("@/commons/hooks/use-hold");
  const holds: string[] = [];
  const clicks: string[] = [];
  const h = React.createElement;
  const Held = ({ name, children }: { name: string; children?: React.ReactNode }) => h("div", { ...useHold(() => void holds.push(name)), id: name }, children);
  const pressed = (name: string) => ({ id: name, onClick: () => void clicks.push(name) });
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const root = createRoot(host as never);
  flushSync(() =>
    root.render(
      h(Held, { name: "outer" }, h("p", { id: "words" }, "the words"), h("a", { ...pressed("link"), href: "#x" }, "a link"), h("div", { "data-album": "" }, h("button", pressed("picture")), h("audio", { id: "sound" })), h(Held, { name: "inner" }, h("span", { id: "said" }))),
    ),
  );
  const on = (id: string) => dom.document.getElementById(id)!;
  const touch = (id: string, type: string, more: Record<string, unknown> = {}) => on(id).dispatchEvent(new dom.PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 1, isPrimary: true, clientX: 100, clientY: 100, ...more }) as never);
  const menu = (id: string) => on(id).dispatchEvent(new dom.MouseEvent("contextmenu", { bubbles: true, cancelable: true }) as never);
  const click = (id: string) => on(id).dispatchEvent(new dom.MouseEvent("click", { bubbles: true, cancelable: true }) as never);
  return { holds, clicks, touch, menu, click, gone: () => (flushSync(() => root.unmount()), host.remove()) };
}

describe("a finger held on a message", () => {
  test("holds after less than half a second, once, and not before", async () => {
    const at = await drawn();
    at.touch("words", "pointerdown");
    jest.advanceTimersByTime(449);
    expect(at.holds).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(at.holds).toEqual(["outer"]);
    jest.advanceTimersByTime(5_000);
    expect(at.holds).toEqual(["outer"]);
    at.gone();
  });

  test("held still it may drift a little; moved, lifted, taken by a scroll or joined by a second finger, it is let go of", async () => {
    const at = await drawn();
    at.touch("words", "pointerdown");
    at.touch("words", "pointermove", { clientX: 106, clientY: 108 });
    jest.advanceTimersByTime(450);
    expect(at.holds).toEqual(["outer"]);
    const lets: [string, Record<string, unknown>][] = [["pointermove", { clientY: 111 }], ["pointermove", { clientX: 89 }], ["pointerup", {}], ["pointercancel", {}], ["pointerdown", { pointerId: 2, isPrimary: false }]];
    for (const [type, more] of lets) {
      at.touch("words", "pointerdown");
      jest.advanceTimersByTime(300);
      at.touch("words", type, more);
      jest.advanceTimersByTime(5_000);
      expect({ type, holds: at.holds.length }).toEqual({ type, holds: 1 });
    }
    at.gone();
  });

  test("a mouse's button held is no hold, and its right click is the browser's own; a finger's menu does not come up", async () => {
    const at = await drawn();
    at.touch("words", "pointerdown", { pointerType: "mouse" });
    jest.advanceTimersByTime(5_000);
    expect(at.holds).toEqual([]);
    expect(at.menu("words")).toBe(true);
    at.touch("words", "pointerdown");
    expect(at.menu("words")).toBe(false);
    // And a mouse after it has its own again.
    at.touch("words", "pointerdown", { pointerType: "mouse" });
    expect(at.menu("words")).toBe(true);
    at.gone();
  });

  test("a link keeps its own long press and a player its line; over a picture sent with it, it is the message that is held", async () => {
    const at = await drawn();
    for (const own of ["link", "sound"]) {
      at.touch(own, "pointerdown");
      jest.advanceTimersByTime(5_000);
      expect({ own, holds: at.holds, menu: at.menu(own) }).toEqual({ own, holds: [], menu: true });
    }
    at.touch("picture", "pointerdown");
    jest.advanceTimersByTime(450);
    expect(at.holds).toEqual(["outer"]);
    at.gone();
  });

  test("the finger that held is lifted without pressing what is under it, and the next press is a press", async () => {
    const at = await drawn();
    at.touch("picture", "pointerdown");
    jest.advanceTimersByTime(450);
    at.touch("picture", "pointerup");
    expect(at.click("picture")).toBe(false);
    expect(at.clicks).toEqual([]);
    at.click("picture");
    expect(at.clicks).toEqual(["picture"]);
    at.gone();
  });

  test("lifted with no click at all, as after the browser's own long press, the press after it is not swallowed in its place", async () => {
    const at = await drawn();
    const held = (lifted: string) => {
      at.touch("picture", "pointerdown");
      jest.advanceTimersByTime(450);
      at.touch("picture", lifted);
    };
    held("pointerup");
    at.touch("link", "pointerdown", { pointerType: "mouse" });
    at.click("link");
    expect(at.clicks).toEqual(["link"]);
    // Pressed with no pointer: a key, or whoever reads the page aloud.
    for (const lifted of ["pointerup", "pointercancel"]) {
      held(lifted);
      jest.advanceTimersByTime(399);
      at.click("picture");
      held(lifted);
      jest.advanceTimersByTime(400);
      at.click("picture");
    }
    expect(at.clicks).toEqual(["link", "picture", "picture"]);
    at.gone();
  });

  test("a message inside another is held by itself", async () => {
    const at = await drawn();
    at.touch("said", "pointerdown");
    jest.advanceTimersByTime(5_000);
    expect(at.holds).toEqual(["inner"]);
    at.gone();
  });

  test("one that goes while it is held does nothing after", async () => {
    const at = await drawn();
    at.touch("words", "pointerdown");
    at.gone();
    jest.advanceTimersByTime(5_000);
    expect(at.holds).toEqual([]);
  });
});
