/**
 * What is said in a room that is open here, from another device or by somebody else, and starts no turn this page sees at
 * work: words no agent is to answer, a command and its answer. The room's live feed has neither, and each came in only
 * once the window had been left and looked at again. Through the whole app, on the room's own page.
 */

import { describe, expect, test } from "bun:test";
import { answer, renderPage, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { answered, line, NOW, ok, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();

type Pages = ReturnType<typeof roomPages>;
const BEFORE = { messages: [line("m1", "when does the boat leave?")], turns: [answered("t1", "nix", "On Friday.")] };
/** The same with the room's row at `at`, and its topic's a second before it. */
const moved = (pages: Pages, at: number): Pages => {
  const list = pages["/chat-list"]!.body as { rooms: { at: number }[] };
  return { ...pages, "/chat-list": ok({ ...list, rooms: list.rooms.map((row, i) => ({ ...row, at: at - i * 1_000 })) }) };
};
/** The list asked again, as the page does by itself every few seconds. */
const listed = (app: MountedApp) => app.queryClient.refetchQueries({ queryKey: ["chat-list"] });

/** How often a room was read whole. */
function countReads() {
  const reads: Record<string, number> = {};
  const under = globalThis.fetch;
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const [, chatId] = /\/rooms\/([^/]+)\/turns$/.exec(new URL(String(input), "http://localhost").pathname) ?? [];
    if (chatId) reads[chatId] = (reads[chatId] ?? 0) + 1;
    return under(input, init);
  }) as typeof fetch;
  return { reads, restore: () => void (globalThis.fetch = under) };
}

describe("said in a room that is open, from elsewhere", () => {
  for (const { what, more, says } of [
    { what: "words no agent is to answer", more: { messages: [...BEFORE.messages, line("m2", "bring a coat", { at: NOW })] }, says: "bring a coat" },
    { what: "a command's answer", more: { turns: [...BEFORE.turns, answered("t2", "nouva", "Nothing is running.", { prompt: "/jobs", startedAt: NOW, endedAt: NOW + 5 })] }, says: "Nothing is running." },
  ]) {
    test(`${what}: there with the list's next read`, async () => {
      answer(roomPages(BEFORE));
      await renderPage("/chat/room/room_1", async (host, app) => {
        await eventually(() => host.textContent?.includes("On Friday.") === true, 4_000, "the room");
        answer(moved(roomPages({ ...BEFORE, ...more }), NOW));
        await listed(app);
        await eventually(() => host.textContent?.includes(says) === true, 2_000, "what was said");
      });
    });
  }

  test("with nothing said, a room is read once each time it is opened, and not with the list", async () => {
    answer(moved(roomPages(BEFORE), NOW - 60_000));
    const { reads, restore } = countReads();
    const counted: unknown[] = [];
    try {
      await renderPage("/chat/room/room_1", async (host, app) => {
        const there = () => host.textContent?.includes("On Friday.") === true;
        /** Once it is so and nothing is being read: how often each has been. */
        const count = async (so: () => boolean, what: string) => {
          await eventually(so, 4_000, what);
          for (let i = 0; i < 2; i += 1) await listed(app);
          await eventually(() => app.queryClient.isFetching() === 0, 2_000, "nothing being read");
          counted.push({ ...reads });
        };
        const go = (to: string) => host.querySelector<HTMLElement>(`a[href$="${to}"]`)!.click();
        await count(there, "the room");
        go("/chat/room/room_2");
        await count(() => app.location() === "/chat/room/room_2" && !there(), "its topic");
        app.back();
        await count(there, "the room again");
        go("/work");
        await count(() => app.location() === "/work" && !there(), "another page");
        app.back();
        await count(there, "the room, from another page");
      });
    } finally {
      restore();
    }
    expect(counted).toEqual([{ room_1: 1 }, { room_1: 1, room_2: 1 }, { room_1: 2, room_2: 1 }, { room_1: 2, room_2: 1 }, { room_1: 3, room_2: 1 }]);
  });
});
