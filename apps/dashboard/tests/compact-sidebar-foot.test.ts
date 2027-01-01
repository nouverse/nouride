/**
 * The menu folded to its icons: the same pages as the menu with its names, in its order and its two groups, then Expand
 * and under it More, which holds the look, Reload and Sign out. It was five pages and a More holding the other five on
 * any window under 820 px tall, a height taken when the foot was four buttons: on a laptop with room for every page
 * the folded menu and the expanded one did not match.
 *
 * Whether the pages fit is measured on the rail (`useRailFits`). Where they do not, all of the pages after the daily
 * four move into More, over a line and the buttons, each with what waits on it. The pages scroll with no bar drawn,
 * either way.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { RAIL_GROUP_GAP, railFits } from "../src/commons/hooks/use-rail-fits.ts";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

/** A tile's height here; the DOM under test lays nothing out, so the rail's room and its tiles' height are said. */
const TILE = 53;
/** What nine pages and what eight need: no padding and no gap between tiles is read from a page with no stylesheet. */
const [NINE, EIGHT] = [9 * TILE + RAIL_GROUP_GAP, 8 * TILE + RAIL_GROUP_GAP];

let room = 0;
const laid = borrowedGlobals();
/** The rail's pages given `height` to stand in, each tile `TILE` tall, until the test ends. */
function railRoom(height: number): void {
  room = height;
  const inRail = (element: Element) => element.matches('nav[aria-label="Menu"]') && element.closest("div.w-\\[5\\.5rem\\]") !== null;
  laid.stub(dom.window.HTMLElement.prototype, {
    get clientHeight() { return inRail(this) ? room : 0; },
    get offsetHeight() { return this.tagName === "A" && this.parentElement !== null && inRail(this.parentElement) ? TILE : 0; },
  });
}

afterEach(() => {
  laid.giveBack();
  dom.localStorage.removeItem("nouride-menu-folded");
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const tiles = (host: HTMLElement) => {
  const expand = host.querySelector('button[aria-label="Expand the menu"]');
  return [...(expand?.parentElement?.children ?? [])].map((one) => one.getAttribute("aria-label"));
};
/** The folded menu's pages, by name, in order. */
const pages = (host: HTMLElement) => [...host.querySelectorAll('nav[aria-label="Menu"] a')].map((one) => one.getAttribute("aria-label"));
const menu = () => (dom.document.body as unknown as HTMLElement).querySelector<HTMLElement>('ul[role="menu"]');
/** More's lines: a line's role where it has one of its own, the words of what is pressed otherwise. */
const lines = () => [...menu()!.children].map((line) => line.getAttribute("role") ?? line.querySelector("[role=menuitem]")?.textContent?.trim());
const more = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('button[aria-label="More"]')!;
const opened = async (host: HTMLElement) => {
  more(host).click();
  await eventually(() => menu() !== null, 2_000, "More's menu");
};
/** Nothing waiting on a page after the daily four: no fact or document to review, no request to talk to the agents, no skill drafted. */
const QUIET = {
  "/memory/proposals": { status: 200, body: { proposals: [] } },
  "/knowledge": { status: 200, body: { collections: [] } },
  "/access": { status: 200, body: { senders: [] } },
  "/skills/drafts": { status: 200, body: { enabled: true, pending: [], recent: [] } },
};
const drafts = (n: number) => ({ "/skills/drafts": { status: 200, body: { enabled: true, pending: Array.from({ length: n }, (_, at) => ({ id: `d${at}`, name: `draft-${at}`, description: "", agent: "nouva", createdAt: 0 })), recent: [] } } });
const ALL = ["Home", "Chats", "Work", "Agents", "Skills", "Connectors", "Memory", "System", "Settings"];
/** `location.reload` counted, and given back. */
function reloadsCounted(): { count: () => number; restore: () => void } {
  const location = dom.window.location as unknown as { reload: () => void };
  const real = Object.getOwnPropertyDescriptor(location, "reload");
  let reloads = 0;
  Object.defineProperty(location, "reload", { configurable: true, writable: true, value: () => void (reloads += 1) });
  return {
    count: () => reloads,
    restore: () => {
      if (real) Object.defineProperty(location, "reload", real);
      else delete (location as { reload?: unknown }).reload;
    },
  };
}

describe("the folded menu", () => {
  test("with room: every page of the menu in its order and its two groups, then Expand over More, and More is the look, Reload and Sign out alone", async () => {
    railRoom(NINE);
    const reload = reloadsCounted();
    // Something waiting on a page: with the page in the rail, its count is on its tile and More has no dot.
    answer(drafts(3));
    try {
      await renderPage("/chat", async (host) => {
        await eventually(() => pages(host).length === 9, 4_000, "the folded menu's nine pages");
        expect(pages(host)).toEqual(ALL);
        expect(tiles(host)).toEqual(["Expand the menu", "More"]);
        // The room between the four of every day and the rest, once: over Skills, as the menu with its names has it.
        expect([...host.querySelectorAll<HTMLElement>('nav[aria-label="Menu"] a')].map((one) => one.style.marginTop)).toEqual(["", "", "", "", `${RAIL_GROUP_GAP}px`, "", "", "", ""]);
        await eventually(() => host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/skills"] [data-tile-count] .badge') !== null, 3_000, "Skills' count on its tile");
        expect([more(host).textContent?.trim(), more(host).getAttribute("aria-expanded"), more(host).querySelector("[data-more-dot]")]).toEqual(["More", "false", null]);
        await opened(host);
        expect([menu()!.getAttribute("aria-label"), more(host).getAttribute("aria-expanded")]).toEqual(["More", "true"]);
        // No page, no "Pages" over them and no line: what the menu with its names has beside the person's name.
        expect(lines()).toEqual(["Night", "Reload", "Sign out"]);
        // Beside the rail, its foot level with More's: over More it would cover the tiles it opened from.
        expect([menu()!.style.position, menu()!.style.left !== "", menu()!.style.bottom !== "", menu()!.style.top]).toEqual(["fixed", true, true, ""]);
        [...menu()!.querySelectorAll<HTMLElement>("[role=menuitem]")][1]!.click();
        expect(reload.count()).toBe(1);
        await eventually(() => menu() === null, 2_000, "More closed once a line is pressed");
      });
    } finally {
      reload.restore();
    }
  });

  test("without room: the four of every day, and More holds every other page, a line, then the look, Reload and Sign out", async () => {
    railRoom(NINE - 1);
    const reload = reloadsCounted();
    answer(QUIET);
    try {
      await renderPage("/chat", async (host, app) => {
        await eventually(() => tiles(host).length > 0 && pages(host).length === 4, 4_000, "the folded menu's four pages");
        // All of the others at once, never the last few: the four are a phone's tab bar.
        expect(pages(host)).toEqual(["Home", "Chats", "Work", "Agents"]);
        expect(tiles(host)).toEqual(["Expand the menu", "More"]);
        expect(more(host).querySelector("[data-more-dot]")).toBeNull();
        await opened(host);
        // One menu, in this order: the pages under their name, a line, the foot's buttons.
        expect(lines()).toEqual(["presentation", "Skills", "Connectors", "Memory", "System", "Settings", "separator", "Night", "Reload", "Sign out"]);
        expect(menu()!.firstElementChild!.textContent?.trim()).toBe("Pages");
        const pressed = [...menu()!.querySelectorAll<HTMLElement>("[role=menuitem]")];
        expect(pressed.slice(0, 5).map((one) => one.getAttribute("href"))).toEqual(["/dashboard/skills", "/dashboard/mcp", "/dashboard/memories", "/dashboard/system", "/dashboard/settings"]);
        pressed[6]!.click();
        expect(reload.count()).toBe(1);
        await eventually(() => menu() === null, 2_000, "More closed once a line is pressed");
        // A page in it is a link: pressed, it is the page.
        await opened(host);
        [...menu()!.querySelectorAll<HTMLElement>("[role=menuitem]")][0]!.click();
        await eventually(() => app.location().endsWith("/skills") && menu() === null, 3_000, "Skills, and More closed");
      });
    } finally {
      reload.restore();
    }
  });

  test("it is the rail's own room that decides, to the pixel, and never the window's height", async () => {
    // A tall window whose rail is a pixel short, and a short one whose rail has the room: the old rule said the reverse of both.
    for (const [window, rail, whole] of [[900, NINE - 1, false], [640, NINE, true]] as const) {
      dom.happyDOM.setViewport({ width: 1280, height: window });
      railRoom(rail);
      await renderPage("/chat", async (host) => {
        await eventually(() => tiles(host).length > 0 && pages(host).length === (whole ? 9 : 4), 4_000, `the folded menu at ${window}px with ${rail}px for its pages`);
        expect([window, pages(host)]).toEqual([window, whole ? ALL : ALL.slice(0, 4)]);
      });
    }
  });

  test("a member's menu is a page shorter, and fits where an admin's does not", async () => {
    railRoom(EIGHT);
    await renderPage("/chat", async (host) => {
      await eventually(() => tiles(host).length > 0 && pages(host).length === 4, 4_000, "an admin's four");
    });
    const me = WIRE["/auth/me"] as { user: Record<string, unknown> };
    answer({ "/auth/me": { status: 200, body: { ...me, role: "member", user: { ...me.user, role: "member" } } } });
    await renderPage("/chat", async (host) => {
      await eventually(() => tiles(host).length > 0 && pages(host).length === 8, 4_000, "a member's eight");
      expect(pages(host)).toEqual(ALL.filter((name) => name !== "System"));
    });
  });

  test("a window made shorter moves the pages into More, and made taller gives them back", async () => {
    railRoom(NINE);
    answer(QUIET);
    await renderPage("/chat", async (host) => {
      await eventually(() => pages(host).length === 9, 4_000, "every page");
      room = NINE - 40;
      dom.window.dispatchEvent(new dom.Event("resize"));
      await eventually(() => pages(host).length === 4, 2_000, "the four, once the rail is shorter");
      await opened(host);
      expect(lines().slice(0, 7)).toEqual(["presentation", "Skills", "Connectors", "Memory", "System", "Settings", "separator"]);
      more(host).click();
      room = NINE;
      dom.window.dispatchEvent(new dom.Event("resize"));
      await eventually(() => pages(host).length === 9, 2_000, "every page again");
    });
  });

  test("what waits on a page in More: a dot on More, never a number, and the page's own count on its line", async () => {
    railRoom(NINE - 1);
    // As the daemon's own fixtures have it: three things to review in Memory, one request on Access; and 120 skills drafted.
    answer(drafts(120));
    await renderPage("/chat", async (host) => {
      await eventually(() => host.querySelector('button[aria-label="More"] [data-more-dot]') !== null, 4_000, "More's dot");
      // The dot says something waits; the tile says "More" and no number.
      expect(more(host).textContent?.trim()).toBe("More");
      // Work's own count stays on its tile, as on a phone's tab bar.
      expect(host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/work"] [data-tile-count]')).not.toBeNull();
      await opened(host);
      const counts = [...menu()!.querySelectorAll<HTMLElement>("[role=menuitem]")].map((line) => [line.querySelector("span.truncate")?.textContent ?? line.textContent?.trim(), line.querySelector(".badge")?.textContent ?? null]);
      expect(counts.slice(0, 5)).toEqual([["Skills", "99+"], ["Connectors", null], ["Memory", "3"], ["System", null], ["Settings", "1"]]);
    });
  });

  test("on one of Settings' pages, Settings is the page you are on: its tile with room, More and its line without", async () => {
    dom.localStorage.setItem("nouride-menu-folded", "true");
    railRoom(NINE);
    await renderPage("/models", async (host) => {
      await eventually(() => pages(host).length === 9, 4_000, "the folded menu on Models");
      expect([...host.querySelectorAll('nav[aria-label="Menu"] a[aria-current="page"]')].map((one) => one.getAttribute("aria-label"))).toEqual(["Settings"]);
      expect((more(host).getAttribute("class") ?? "").split(/\s+/)).not.toContain("font-semibold");
    });
    railRoom(NINE - 1);
    await renderPage("/models", async (host) => {
      await eventually(() => tiles(host).length > 0 && pages(host).length === 4, 4_000, "the four on Models");
      expect(host.querySelector('nav[aria-label="Menu"] a[aria-current="page"]')).toBeNull();
      expect((more(host).getAttribute("class") ?? "").split(/\s+/)).toEqual(expect.arrayContaining(["font-semibold", "text-secondary"]));
      await opened(host);
      expect([...menu()!.querySelectorAll('[role=menuitem][aria-current="page"]')].map((one) => one.querySelector("span.truncate")?.textContent)).toEqual(["Settings"]);
    });
  });

  test("a page's count starts at its icon's middle and grows to the right, off the icon", async () => {
    answer(drafts(120));
    await renderPage("/chat", async (host) => {
      await eventually(() => host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/skills"] [data-tile-count] .badge') !== null, 4_000, "Skills' count");
      const count = host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/skills"] [data-tile-count]')!;
      expect(count.textContent).toBe("99+");
      expect((count.getAttribute("class") ?? "").split(/\s+/)).toEqual(expect.arrayContaining(["left-1/2", "ml-1.5"]));
    });
  });

  test("its pages scroll with no bar drawn, up or across", async () => {
    await renderPage("/chat", async (host) => {
      await eventually(() => host.querySelector('nav[aria-label="Menu"]') !== null, 4_000, "the folded menu's pages");
      const words = (host.querySelector('nav[aria-label="Menu"]')!.getAttribute("class") ?? "").split(/\s+/);
      expect(words).toEqual(expect.arrayContaining(["overflow-y-auto", "overflow-x-hidden", "[scrollbar-width:none]", "[&::-webkit-scrollbar]:hidden"]));
    });
  });
});

describe("whether the folded menu's pages fit", () => {
  // The rail as a browser lays it out: 53 px a tile, 2 px between two, 12 px over the first and under the last.
  const rail = (roomFor: number, count = 9) => railFits({ room: roomFor, tile: 53, gap: 2, padding: 24, count });

  test("the pages, the gaps between them, the padding and the room between the two groups, against the room there is", () => {
    const need = 24 + 9 * 53 + 8 * 2 + RAIL_GROUP_GAP;
    expect([rail(need), rail(need - 1), rail(need + 200)]).toEqual([true, false, true]);
    // One page fewer needs a tile and a gap less.
    expect([rail(need - 55, 8), rail(need - 56, 8)]).toEqual([true, false]);
  });

  test("a rail not laid out yet holds every page, as the menu with its names does", () => {
    expect([railFits({ room: 0, tile: 53, gap: 2, padding: 24, count: 9 }), railFits({ room: 600, tile: 0, gap: 0, padding: 0, count: 9 })]).toEqual([true, true]);
  });
});
