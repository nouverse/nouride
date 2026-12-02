/**
 * The side menu on Chats: folded to its icons there, from a laptop's width up, so the list and the conversation fit;
 * every other page keeps its names; Expand is kept in this browser, so Chats opens the way it was left. And beside an
 * automation's canvas, which folds it the same way and keeps a choice of its own.
 */

import { describe, expect, test } from "bun:test";
import { menuOpenKey } from "../src/commons/lib/side-menu-fold.ts";
import { dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const KEPT = "nouride-chat-menu-open";
const KEPT_CANVAS = "nouride-automation-menu-open";
const foldedAt = async (path: string) => (await renderPage(path)).includes('aria-label="Expand the menu"');
const folded = (host: HTMLElement) => host.querySelector('button[aria-label="Expand the menu"]');

describe("the side menu on Chats", () => {
  test("folds to its icons on Chats, keeps every page's names elsewhere, and Expand is kept in this browser", async () => {
    const seen: Record<string, unknown> = {};
    try {
      await renderPage("/chat", async (host) => {
        await eventually(() => folded(host) !== null, 3_000, "the folded menu");
        seen.chats = true;
        (folded(host) as HTMLElement).click();
        await eventually(() => folded(host) === null, 2_000, "expanded");
        seen.kept = dom.localStorage.getItem(KEPT);
      });
      seen.again = (await renderPage("/chat")).includes('aria-label="Expand the menu"');
      seen.agents = (await renderPage("/agents")).includes('aria-label="Expand the menu"');
      dom.localStorage.removeItem(KEPT);
      seen.agentsFolded = (await renderPage("/agents")).includes('aria-label="Expand the menu"');
    } finally {
      dom.localStorage.removeItem(KEPT);
    }
    expect(seen.chats).toBe(true);
    expect(seen.kept).toBe("true");
    // Expanded once, Chats opens expanded; another page never folds.
    expect(seen.again).toBe(false);
    expect(seen.agents).toBe(false);
    expect(seen.agentsFolded).toBe(false);
  });

  test("folded, every page of the menu is still a link, named for whoever cannot see its icon", async () => {
    let names: string[] = [];
    await renderPage("/chat", async (host) => {
      await eventually(() => folded(host) !== null, 3_000, "the folded menu");
      const nav = folded(host)!.closest("div.flex.h-full")?.querySelector('nav[aria-label="Menu"]');
      names = [...(nav?.querySelectorAll("a") ?? [])].map((link) => link.getAttribute("aria-label") ?? "");
    });
    expect(names).toEqual(expect.arrayContaining(["Home", "Chats", "Work", "Agents", "Skills", "Memory", "Settings"]));
  });
});

describe("the side menu beside an automation's canvas", () => {
  test("which pages fold it, and under whose kept choice: Chats, and an automation's own address but not the list of them", () => {
    expect(["/chat", "/chat/ses_1", "/automations/new", "/automations/cron_1", "/automations/new/"].map(menuOpenKey)).toEqual([KEPT, KEPT, KEPT_CANVAS, KEPT_CANVAS, KEPT_CANVAS]);
    expect(["/automations", "/automations/", "/automations/cron_1/runs", "/automation/new", "/work", "/"].map(menuOpenKey)).toEqual([null, null, null, null, null, null]);
  });

  test("folds on a new automation and on one opened, and the list of automations keeps the whole menu", async () => {
    expect([await foldedAt("/automations/new"), await foldedAt("/automations/cron_1"), await foldedAt("/automations")]).toEqual([true, true, false]);
  });

  test("its choice is its own: expanded there, Chats still folds; and expanded on Chats, the canvas still folds", async () => {
    // One choice for both was the first thing tried in the head: a browser that had the menu open beside Chats would
    // then never see it fold beside a canvas, which is the browser that asked for this.
    const seen: Record<string, unknown> = {};
    try {
      await renderPage("/automations/new", async (host) => {
        await eventually(() => folded(host) !== null, 3_000, "the folded menu");
        (folded(host) as HTMLElement).click();
        await eventually(() => folded(host) === null, 2_000, "expanded");
        seen.kept = [dom.localStorage.getItem(KEPT_CANVAS), dom.localStorage.getItem(KEPT)];
        // Expanded, its head offers the fold again, as on Chats.
        const fold = host.querySelector('button[aria-label="Fold the menu to icons"]') as HTMLElement | null;
        seen.offersFold = fold !== null;
        fold?.click();
        await eventually(() => folded(host) !== null, 2_000, "folded again");
        seen.keptFolded = dom.localStorage.getItem(KEPT_CANVAS);
        (folded(host) as HTMLElement).click();
        await eventually(() => folded(host) === null, 2_000, "expanded once more");
      });
      seen.canvasAgain = await foldedAt("/automations/new");
      seen.anotherAutomation = await foldedAt("/automations/cron_1");
      seen.chats = await foldedAt("/chat");
      dom.localStorage.removeItem(KEPT_CANVAS);
      dom.localStorage.setItem(KEPT, "true");
      seen.canvasWithChatsOpen = await foldedAt("/automations/new");
      seen.chatsOpen = await foldedAt("/chat");
    } finally {
      dom.localStorage.removeItem(KEPT);
      dom.localStorage.removeItem(KEPT_CANVAS);
    }
    expect(seen.kept).toEqual(["true", null]);
    expect(seen.offersFold).toBe(true);
    expect(seen.keptFolded).toBe("false");
    // Left expanded, every automation's canvas opens expanded, and Chats is as it was.
    expect([seen.canvasAgain, seen.anotherAutomation, seen.chats]).toEqual([false, false, true]);
    expect([seen.canvasWithChatsOpen, seen.chatsOpen]).toEqual([true, false]);
  });
});
