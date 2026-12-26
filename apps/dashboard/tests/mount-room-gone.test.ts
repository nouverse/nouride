/**
 * A room that is not there: deleted before its address was opened (by Back in the browser, by a link kept somewhere), or
 * while it was open here, by somebody else or in another tab.
 *
 * Its page was a new chat with the orchestrator, greeting and box and all, at the room's address: what was written there
 * went to the room's id, and no answer was ever drawn. Through the whole app, on the room's own page.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { answered, line, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => void dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const ROOM = "/chat/room/room_1";
const NO_ROOM = { status: 404, body: { error: "no such room" } };
/** The pages of a room as the daemon answers once it has been deleted: everything of the room, and no row in the list. */
const DELETED = { ...roomPages({ row: null }), "/rooms/room_1": NO_ROOM, "/rooms/room_1/live": NO_ROOM, "/rooms/room_1/turns": NO_ROOM, "/rooms/room_1/pins": NO_ROOM };

const pane = (host: HTMLElement) => host.querySelector<HTMLElement>('[role="region"][aria-label="Conversation"]')!;
const SAYS = "This room is not here any more" + "It was deleted, or it is not one your account can open. Pick another from Chats.";
const saysGone = (host: HTMLElement) => eventually(() => pane(host)?.textContent === SAYS, 4_000, "that the room is gone");

/** How often the page asked for each address of the room. */
function countReads() {
  const reads: Record<string, number> = {};
  const under = globalThis.fetch;
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname.replace(/^\/api\/control/, "");
    if (path.startsWith("/rooms/")) reads[path] = (reads[path] ?? 0) + 1;
    return under(input, init);
  }) as typeof fetch;
  return { reads, restore: () => void (globalThis.fetch = under) };
}

describe("a room that is not there", () => {
  test("says so at its address, with nobody's greeting and no box, at once and not after asking four times", async () => {
    answer(DELETED);
    const { reads, restore } = countReads();
    try {
      await renderPage(ROOM, async (host) => {
        await saysGone(host);
        expect(pane(host).querySelectorAll("textarea, button, h2")).toHaveLength(0);
        expect(pane(host).querySelector("a")?.getAttribute("aria-label")).toBe("Back to chats");
      });
    } finally {
      restore();
    }
    // Once by the page, and once more as its live turns are not there either.
    expect(reads["/rooms/room_1"]).toBeLessThanOrEqual(2);
  });

  test("deleted while it is open here, it says so by itself", async () => {
    answer(roomPages({ messages: [line("m1", "when does the boat leave?")], turns: [answered("t1", "nix", "On Friday.")] }));
    await renderPage(ROOM, async (host) => {
      await eventually(() => pane(host)?.textContent?.includes("On Friday.") === true, 4_000, "the room");
      expect(pane(host).querySelector("textarea")).not.toBeNull();
      answer(DELETED);
      await saysGone(host);
    });
  });

  test("a daemon that cannot answer has deleted nothing: the room stays as it was read", async () => {
    const pages = roomPages({ messages: [line("m1", "when does the boat leave?")] });
    answer(pages);
    await renderPage("/chat", async (host, app) => {
      app.queryClient.setQueryDefaults(["rooms"], { retryDelay: 1 });
      const row = () => host.querySelector<HTMLElement>('a[href$="/chat/room/room_1"]');
      await eventually(() => row() !== null, 4_000, "the room's row");
      row()!.click();
      await eventually(() => pane(host)?.textContent?.includes("when does the boat leave?") === true, 4_000, "the room");
      answer({ ...pages, "/rooms/room_1": { status: 503, body: { error: "starting" } } });
      void app.queryClient.invalidateQueries({ queryKey: ["rooms", "room_1"], exact: true });
      await eventually(() => app.queryClient.getQueryState(["rooms", "room_1"])?.status === "error", 4_000, "asked again until it is given up");
      expect(pane(host).textContent).toContain("when does the boat leave?");
      expect(pane(host).querySelector('button[aria-label="Room settings"]')).not.toBeNull();
    });
  });
});
