/** A picture on the web in a text: the press is for the address that was pressed, and no other that takes its place. */

import { expect, test } from "bun:test";
import { createElement } from "react";
import { useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

test("a text rewritten in place holds its new address, whether the old picture was shown or did not load", async () => {
  const { createRoot } = await import("react-dom/client");
  const { Markdown } = await import("@/commons/components/ui/Markdown");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const draw = (address: string) => root.render(createElement(Markdown, { source: `![a](${address})` }));
  const fetched = () => [...host.querySelectorAll("img")].map((img) => img.getAttribute("src"));
  const held = () => host.querySelector('[data-picture="held"]')?.textContent ?? "";

  draw("https://example.com/a.png");
  await eventually(() => Boolean(host.querySelector("button")), 2_000, "the held picture");
  host.querySelector("button")!.click();
  await eventually(() => fetched().length === 1, 2_000, "the pressed picture");
  draw("https://other.example/?data=secret");
  await eventually(() => held().includes("other.example"), 2_000, "the new address held");
  expect(fetched()).toEqual([]);

  host.querySelector("button")!.click();
  await eventually(() => fetched().length === 1, 2_000, "the second pressed");
  host.querySelector("img")!.dispatchEvent(new window.Event("error"));
  await eventually(() => held().includes("could not be shown"), 2_000, "the one that did not load");
  draw("https://third.example/c.png");
  await eventually(() => held().includes("third.example"), 2_000, "the third held");
  expect(held()).not.toContain("could not be shown");
  expect(host.querySelector("button")?.textContent).toBe("Show picture");
  root.unmount();
  host.remove();
});
