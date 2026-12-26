/**
 * A room being opened: what its page shows from the press on its row until the room has been read.
 *
 * For that moment, a long one on a slow line, the page was the orchestrator's: its name in the bar with History and New
 * chat, and "Message Nouva…" in the box of a room. A room is several agents', and nothing on its page is one agent's.
 * Through the whole app, with the read of the room held back.
 */

import { describe, expect, test } from "bun:test";
import { heldPosts } from "./message-harness.ts";
import { answer, dom, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { ok, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ROOM = "/chat/room/room_1";
const body = () => dom.document.body as unknown as HTMLElement;
const pane = (host: HTMLElement) => host.querySelector<HTMLElement>('[role="region"][aria-label="Conversation"]')!;
const bar = (host: HTMLElement) => pane(host)?.querySelector<HTMLElement>("header") ?? null;
const box = (host: HTMLElement) => pane(host)?.querySelector<HTMLTextAreaElement>("textarea[data-composer]") ?? null;
const row = (host: HTMLElement) => host.querySelector<HTMLElement>('a[href$="/chat/room/room_1"]');
const settings = () => body().querySelector('[role="dialog"][aria-label="Room settings"]');

type Pages = ReturnType<typeof roomPages>;
const held = (pages: Pages): Pages => ({ ...pages, "/rooms/room_1": { status: 200, body: {}, hold: true } as Pages[string] });
/** The read held back is let go of, and asked again: this time it is answered. */
async function read(app: MountedApp, pages: Pages): Promise<void> {
  answer(pages);
  await app.queryClient.cancelQueries({ queryKey: ["rooms", "room_1"], exact: true });
  void app.queryClient.refetchQueries({ queryKey: ["rooms", "room_1"], exact: true });
}
async function openFromTheList(host: HTMLElement, app: MountedApp): Promise<void> {
  await eventually(() => row(host) !== null, 4_000, "the room's row");
  row(host)!.click();
  await eventually(() => app.location() === ROOM && bar(host)?.textContent?.startsWith("Launch") === true, 4_000, "the room's bar");
}

describe("a room being opened", () => {
  test("its bar is drawn by its row in the list, and its box is the room's, before the room has been read", async () => {
    answer(held(roomPages({})));
    await renderPage("/chat", async (host, app) => {
      await openFromTheList(host, app);
      expect([bar(host)!.textContent, box(host)!.placeholder]).toEqual(["Launch2 agents and you", "Message the room…"]);
      expect(pane(host).querySelector('[aria-busy="true"]')).not.toBeNull();
      await read(app, roomPages({}));
      await eventually(() => pane(host).textContent?.includes("2 agents are in this room.") === true, 4_000, "the room");
      expect([bar(host)!.textContent, box(host)!.placeholder]).toEqual(["Launch2 agents and you", "Message the room"]);
    });
  });

  test("one in no list of the reader's has no name in its bar until it is read, and nobody else's", async () => {
    const pages = roomPages({ row: null });
    answer(held(pages));
    await renderPage(ROOM, async (host, app) => {
      await eventually(() => box(host)?.placeholder === "Message the room…", 4_000, "the room's box");
      expect(bar(host)!.textContent).toBe("");
      expect([...bar(host)!.querySelectorAll("a, button")].map((one) => one.getAttribute("aria-label"))).toEqual(["Back to chats"]);
      await read(app, pages);
      await eventually(() => bar(host)!.textContent === "Launch2 agents and you", 4_000, "the room's bar");
    });
  });

  test("its settings asked for before it has been read open once it has", async () => {
    answer(held(roomPages({})));
    await renderPage("/chat", async (host, app) => {
      await openFromTheList(host, app);
      bar(host)!.querySelector<HTMLElement>('button[aria-label="Room settings"]')!.click();
      expect(settings()).toBeNull();
      await read(app, roomPages({}));
      await eventually(() => settings() !== null, 4_000, "the settings");
    });
  });
});

describe("a room is no one agent's", () => {
  test("a message of a room nobody named, refused once its writer is elsewhere, is told by the room's agents", async () => {
    const pages = roomPages({});
    const { title: _named, ...room } = (pages["/rooms/room_1"]!.body as { room: Record<string, unknown> }).room;
    answer({ ...pages, "/rooms/room_1": ok({ room }) });
    const { waiting, restore } = heldPosts("/chat/send");
    try {
      await renderPage(ROOM, async (host, app) => {
        await eventually(() => box(host)?.placeholder === "Message the room", 4_000, "the room");
        type(box(host)!, "clean the build");
        const send = () => host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
        await eventually(() => send()?.disabled === false, 2_000, "ready to send");
        send()!.click();
        await eventually(() => waiting.length === 1, 2_000, "sent");
        host.querySelector<HTMLElement>('nav[aria-label="Menu"] a[href="/dashboard/skills"]')!.click();
        await eventually(() => app.location() === "/skills" && box(host) === null, 4_000, "another page");
        waiting[0]!.answer({ status: 409, body: { error: "the room is full" } });
        await eventually(() => body().querySelector(".toast")?.textContent?.startsWith("Your message to Nouva, Nix was not sent.") === true, 2_000, "the room by its agents");
      });
    } finally {
      restore();
    }
  });

  test("one of its agents gone from the daemon does not keep it to read", async () => {
    const pages = roomPages({});
    const at = pages["/rooms/room_1/turns"]!.body as Record<string, unknown>;
    answer({ ...pages, "/rooms/room_1/turns": ok({ ...at, session: { id: "ses_ghost", agentId: "ghost", chatId: "room_1", gatewayId: "web:dashboard", updatedAt: 1, writable: true } }) });
    await renderPage(ROOM, async (host) => {
      await eventually(() => pane(host)?.textContent?.includes("2 agents are in this room.") === true, 4_000, "the room");
      expect(pane(host).querySelector("[data-nothing-written]")).toBeNull();
      expect(box(host)).not.toBeNull();
    });
  });
});
