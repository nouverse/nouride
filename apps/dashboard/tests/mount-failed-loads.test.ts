/**
 * A list that could not be read says so, and does not say it is empty: People read "Nobody yet" with no error at all,
 * and a person thought everybody was gone.
 */

import { describe, expect, test } from "bun:test";
import { answer, press, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const WORDS = "Nouride could not read that just now.";

const PAGES: [page: string, route: string, empty: string][] = [
  ["/people", "/people", "Nobody yet"],
  ["/secrets", "/secrets", "No secrets yet"],
  ["/users", "/users", "No user accounts registered"],
  ["/models", "/providers", "No providers yet"],
  ["/agents/nora/gateways", "/gateways", "No connections configured"],
  ["/mcp", "/mcp/library", "No connectors yet"],
];

describe("a list that could not be read", () => {
  for (const [page, route, empty] of PAGES) {
    test(`${page} says so and not that there is nothing`, async () => {
      answer({
        "/status": { status: 200, body: { agents: [{ id: "nora", displayName: "Nora", access: "pair" }] } },
        [route]: { status: 500, body: { error: "boom", plain: WORDS } },
      });
      let text = "";
      await renderPage(page, async (host) => {
        await eventually(() => host.textContent?.includes(WORDS) === true, 4_000, "the error");
        text = host.textContent ?? "";
      });
      expect(text).not.toContain(empty);
    }, 20_000);
  }
});

describe("a request that failed is said", () => {
  test("/system: the sizes of Nouride's own files are not left counting", async () => {
    answer({ "/system/folder-sizes": { status: 500, body: { error: "boom", plain: WORDS } } });
    await renderPage("/system", async (host) => {
      await eventually(() => host.textContent?.includes(WORDS) === true, 4_000, "the error");
      expect(host.textContent).not.toContain("Counting how much");
    });
  }, 20_000);

  test("/update: Check again that did not go through", async () => {
    await renderPage("/update", async (host) => {
      await eventually(() => [...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Check again"), 4_000, "the page");
      answer({ "/update": { status: 500, body: { error: "boom", plain: WORDS } } });
      press(host, "Check again");
      await eventually(() => host.textContent?.includes(WORDS) === true, 4_000, "the error");
    });
  }, 20_000);
});
