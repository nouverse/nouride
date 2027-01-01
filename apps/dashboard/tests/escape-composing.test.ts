/**
 * Escape that ends an input method's composition belongs to the word being written: a drawer, a sheet or the floating
 * chat under it stays open.
 */

import { expect, test } from "bun:test";
import { dom, useMountHarness } from "./mount-harness.ts";

useMountHarness();

test("Escape during a composition leaves the panel open; a plain one closes it", async () => {
  const { createElement, useRef } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { useEscape } = await import("@/commons/hooks/use-escape");
  let closed = 0;
  const Panel = () => {
    const panel = useRef<HTMLDivElement>(null);
    useEscape(true, panel, () => void closed++);
    return createElement("div", { ref: panel });
  };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Panel)));
  const escape = (more: KeyboardEventInit) => document.dispatchEvent(new (dom as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...more }));
  escape({ isComposing: true });
  escape({ keyCode: 229 });
  expect(closed).toBe(0);
  escape({});
  expect(closed).toBe(1);
  root.unmount();
  host.remove();
});
