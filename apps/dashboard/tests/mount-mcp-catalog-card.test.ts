/**
 * A card of the connector catalog (`McpExplore`): its badges on one side, wrapping where they must, and Add on the
 * other, at the card's foot.
 *
 * They were one wrapping row with a spacer between them. Once a card's badges filled the line the button wrapped
 * without its spacer: alone at the left of a second line on one card, beside a wrapped "site" on the next, bottom
 * right on a third. A page of results read as three different cards.
 */

import { describe, expect, test } from "bun:test";
import type { McpCatalogCard } from "@nouride/wire";
import { answer, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const card = (over: Partial<McpCatalogCard> & Pick<McpCatalogCard, "name">): McpCatalogCard => ({ version: "1.0.0", description: "What it does.", publisher: "example.com", runsVia: "remote", ...over });
/** One with every badge a card can carry, and one with none but its maker's. */
const FULL = card({ name: "com.example/full", title: "Full", pinned: 1, publisher: "github.com/example-of-a-long-name", needs: ["Authorization", "X-Workspace"], link: "https://example.com" });
const BARE = card({ name: "com.example/bare" });

async function cards(): Promise<Record<string, { foot: string; footChildren: string[]; badges: string; inBadges: string[]; button: string; column: string; footIsLast: boolean }>> {
  answer({ "/mcp/catalog": { status: 200, body: { entries: [FULL, BARE], total: 2, syncedAt: null } } });
  const seen: Awaited<ReturnType<typeof cards>> = {};
  await renderPage("/mcp", async (host) => {
    ([...host.querySelectorAll('[role="tab"]')].find((entry) => entry.textContent?.includes("Explore")) as HTMLElement).click();
    await eventually(() => host.querySelectorAll("[data-catalog-card]").length === 2, 3_000, "the two cards");
    for (const item of host.querySelectorAll<HTMLElement>("[data-catalog-card]")) {
      const foot = item.querySelector<HTMLElement>("[data-catalog-foot]")!;
      const button = [...item.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Add")!;
      const badges = foot.firstElementChild as HTMLElement;
      seen[item.querySelector("p")!.textContent!.trim()] = {
        column: item.className,
        foot: foot.className,
        footChildren: [...foot.children].map((child) => child.tagName),
        badges: badges.className,
        inBadges: [...badges.children].map((child) => child.textContent!.trim()),
        button: button.className,
        footIsLast: item.lastElementChild === foot,
      };
    }
  });
  return seen;
}

describe("a card of the connector catalog", () => {
  test("Add is beside the badges, never among them: the badges wrap, and the button stays where it is", async () => {
    const seen = await cards();
    for (const name of ["Full", "com.example/bare"]) {
      const one = seen[name]!;
      // Two things side by side: the badges' own row, then the button.
      expect({ name, children: one.footChildren }).toEqual({ name, children: ["DIV", "BUTTON"] });
      expect(one.foot.split(" ")).toEqual(expect.arrayContaining(["flex", "items-end", "justify-between"]));
      expect(one.foot.split(" ")).not.toContain("flex-wrap");
      // What wraps is the badges' row alone, which may shrink; the button never does.
      expect(one.badges.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-wrap", "min-w-0"]));
      expect(one.button.split(" ")).toContain("shrink-0");
    }
    // Every badge and the site's link are in the badges' row, however many a card carries.
    expect(seen.Full!.inBadges).toEqual(["pick", "by github.com/example-of-a-long-name", "Authorization", "X-Workspace", "site"]);
    expect(seen["com.example/bare"]!.inBadges).toEqual(["by example.com"]);
  });

  test("that row is the card's last, held to its foot: across a row of the grid every Add stands at one height", async () => {
    const seen = await cards();
    for (const one of Object.values(seen)) {
      expect(one.footIsLast).toBe(true);
      expect(one.column.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-col"]));
      expect(one.foot.split(" ")).toContain("mt-auto");
    }
  });
});

describe("the connector catalog when it does not answer", () => {
  test("a search says it could not be reached, and never that nothing matches", async () => {
    const plain = "The list of connectors could not be reached. Try again in a moment.";
    answer({ "/mcp/catalog": { status: 424, body: { error: "the MCP catalog did not answer: HTTP 503", plain } } });
    const html = await renderPage("/mcp", async (host) => {
      ([...host.querySelectorAll('[role="tab"]')].find((entry) => entry.textContent?.includes("Explore")) as HTMLElement).click();
      await eventually(() => host.querySelector('input[aria-label="Search the catalog"]') !== null, 3_000, "the search");
      const input = host.querySelector('input[aria-label="Search the catalog"]') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, "github");
      input.dispatchEvent(new (input.ownerDocument.defaultView as unknown as typeof globalThis).Event("input", { bubbles: true }));
      (input.closest("form")!.querySelector('button[type="submit"]') as HTMLElement).click();
      await eventually(() => host.textContent!.includes("Matching “github”") && host.textContent!.includes(plain), 3_000, "the failure");
    });
    expect(html).not.toContain("Nothing matches");
  });
});
