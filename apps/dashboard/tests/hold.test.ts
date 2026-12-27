/**
 * A finger held on a message (`use-hold.ts`), by itself: how long it takes, what lets go of it, and what it leaves to
 * the browser. What a hold brings up is in `mount-message-row.test.ts`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  /** Whether the browser may choose a word there, which it asks before it does. */
  const chooses = (id: string) => on(id).dispatchEvent(new dom.Event("selectstart", { bubbles: true, cancelable: true }) as never);
  const click = (id: string) => on(id).dispatchEvent(new dom.MouseEvent("click", { bubbles: true, cancelable: true }) as never);
  return { holds, clicks, touch, menu, chooses, click, gone: () => (flushSync(() => root.unmount()), host.remove()) };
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

  test("the browser's own long press, which comes first, chooses no word: it would take the touch for it", async () => {
    const at = await drawn();
    at.touch("words", "pointerdown");
    jest.advanceTimersByTime(400);
    expect(at.chooses("words")).toBe(false);
    jest.advanceTimersByTime(50);
    expect(at.holds).toEqual(["outer"]);
    // One that waits longer than the hold does comes while the finger is still down.
    jest.advanceTimersByTime(1_000);
    expect(at.chooses("words")).toBe(false);
    for (const lifted of ["pointerup", "pointercancel"]) {
      at.touch("words", "pointerdown");
      at.touch("words", lifted);
      expect({ lifted, chooses: at.chooses("words") }).toEqual({ lifted, chooses: true });
    }
    at.touch("words", "pointerdown", { pointerType: "mouse" });
    expect(at.chooses("words")).toBe(true);
    at.touch("link", "pointerdown");
    expect(at.chooses("link")).toBe(true);
    // Lifted off a message that went meanwhile, it is lifted all the same.
    at.touch("words", "pointerdown");
    at.gone();
    dom.document.body.dispatchEvent(new dom.PointerEvent("pointerup", { bubbles: true, pointerType: "touch", pointerId: 1 }) as never);
    expect(dom.document.body.dispatchEvent(new dom.Event("selectstart", { bubbles: true, cancelable: true }) as never)).toBe(true);
  });

  test("Safari on an iPhone asks no page about its long press, and is told by the stylesheet, for what is held and not for a link in it", async () => {
    const at = await drawn();
    const css = readFileSync(join(import.meta.dir, "..", "src", "styles", "main.css"), "utf8");
    const told = /^@supports \(-webkit-touch-callout: none\) \{\n([\s\S]*?)\n\}/m.exec(css)?.[1] ?? "";
    const rules = [...told.matchAll(/^ {2}(\S.*) \{\n([\s\S]*?)\n {2}\}/gm)].map(([, of, says]) => [of, says!.trim().split(/\s*\n\s*/)]);
    expect(rules).toEqual([
      ["[data-hold]", ["-webkit-user-select: none;", "-webkit-touch-callout: none;"]],
      ["[data-hold] a:not([data-file-rows] a, [data-album] a)", ["-webkit-touch-callout: default;"]],
    ]);
    expect(dom.document.getElementById("words")!.closest("[data-hold]")?.id).toBe("outer");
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
