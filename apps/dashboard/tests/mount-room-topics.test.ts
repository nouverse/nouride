/**
 * A room's topics, pins and schedules on the Chats page (`use-room-topics.tsx`), through the whole app: the brief over
 * the chat, a message's menu, the form that starts a topic from it, a topic's own bar, and the list beside it all.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ChatListRoom, RoomPin, RoomTopic } from "@nouride/wire";
import { answer, buttons, dom, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.localStorage.clear();
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const ok = (body: unknown) => ({ status: 200, body });
const NOW = Date.now();
const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const ME = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
const agent = (id: string) => ({ ...STATUS.agents[0], id, displayName: id[0]!.toUpperCase() + id.slice(1), headline: null });
const AUTOMATION = (WIRE["/automations"] as { automations: Record<string, unknown>[] }).automations[0]!;
const reportsTo = (id: string, chatId: string, more: Record<string, unknown> = {}) => ({ ...AUTOMATION, id, name: id, enabled: true, delivery: { mode: "announce" }, target: { gatewayId: "web:dashboard", chatId }, ...more });

const listed = (chatId: string, title: string, at: number, topic?: RoomTopic): ChatListRoom => ({ chatId, title, members: ["nouva", "nix"], at, working: false, ...(topic ? { topic } : {}) });
const ROOMS = [
  listed("room_1", "Launch", NOW - 600_000),
  listed("room_2", "Port permits", NOW - 60_000, { of: "room_1", tag: "Research" }),
  listed("room_3", "Old pricing", NOW - 30_000, { of: "room_1", doneAt: NOW }),
];
const opened = ({ chatId, title, members, topic }: ChatListRoom) => ({ gatewayId: "web:dashboard", chatId, title, createdAt: NOW - 900_000, ...(topic ? { topic } : {}), members: members.map((agentId) => ({ agentId, addedAt: NOW - 900_000 })) });
const MESSAGES = [{ id: "m1", gatewayId: "web:dashboard", chatId: "room_1", senderId: "mira", senderName: "Mira", text: "@nouva Look into the port permits", at: NOW - 700_000 }];
const PINS: RoomPin[] = [{ id: "gone", agentId: "nix", text: "The **deadline** is Friday.\nThen the berth.", at: NOW - 800_000 }];

const pages = (more: Record<string, { status: number; body: unknown }> = {}, me: Record<string, unknown> = ME) => ({
  "/auth/me": ok(me),
  "/status": ok({ ...STATUS, orchestrator: "nouva", agents: ["nouva", "nix"].map(agent) }),
  "/chat-list": ok({ agents: [], rooms: ROOMS, groups: [], gone: [] }),
  "/automations": ok({ ...(WIRE["/automations"] as object), automations: [reportsTo("Morning brief", "room_1"), reportsTo("Off", "room_1", { enabled: false }), reportsTo("Quiet", "room_1", { delivery: { mode: "none" } }), reportsTo("Elsewhere", "room_9")] }),
  ...Object.fromEntries(
    ROOMS.flatMap((one) => [
      [`/rooms/${one.chatId}`, ok({ room: opened(one) })],
      [`/rooms/${one.chatId}/live`, ok({ turns: [], jobs: [] })],
      [`/rooms/${one.chatId}/turns`, ok({ session: null, room: opened(one), earlier: [], turns: [], events: [], messages: one.chatId === "room_1" ? MESSAGES : [] })],
      [`/rooms/${one.chatId}/pins`, ok({ pins: one.chatId === "room_1" ? PINS : [] })],
    ]),
  ),
  ...more,
});

const brief = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-room-brief]");
const tabs = (host: HTMLElement) => [...brief(host)!.querySelectorAll('[role="group"] button')].map((tab) => tab.textContent);
const tab = (host: HTMLElement, name: string) => [...brief(host)!.querySelectorAll<HTMLElement>('[role="group"] button')].find((one) => one.textContent?.startsWith(name))!;
const topicLinks = (root: ParentNode) => [...root.querySelectorAll('a[href*="/chat/room/"]')].map((link) => link.querySelector(".font-semibold")?.textContent);
const body = (host: HTMLElement) => host.ownerDocument.body;
const menuButton = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-message="m1"] button[aria-label="More for this message"]');
const menuItem = (host: HTMLElement, name: string) => [...body(host).querySelectorAll<HTMLElement>("li button")].find((one) => one.textContent?.trim() === name);
const drawn = (host: HTMLElement) => eventually(() => brief(host) !== null && tabs(host).join() === "Pins1,Topics2,Scheduled1", 4_000, "the brief");
/** Every write but a POST, which `recordPosts` has. */
function recordWrites(answers: Record<string, unknown>) {
  const writes: string[] = [];
  const under = globalThis.fetch;
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname.replace(/^\/api\/control/, "");
    const asked = `${init?.method ?? "GET"} ${path}`;
    if (!(asked in answers)) return under(input, init);
    writes.push(init?.body ? `${asked} ${String(init.body)}` : asked);
    return Promise.resolve(new Response(JSON.stringify(answers[asked]), { status: 200, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  return { writes, restore: () => void (globalThis.fetch = under) };
}

describe("the brief over a room's chat", () => {
  test("counts its pins, its topics and the automations that are on and report here; the topics are open ones first", async () => {
    answer(pages());
    await renderPage("/chat/room/room_1", async (host) => {
      await drawn(host);
      expect(topicLinks(brief(host)!)).toEqual(["Port permits", "Old pricing"]);
      tab(host, "Scheduled").click();
      await eventually(() => brief(host)!.textContent!.includes("Morning brief"), 2_000, "the schedule");
      expect(brief(host)!.textContent).toContain("every day at 07:00");
      expect(brief(host)!.textContent).not.toContain("Elsewhere");
      const add = [...brief(host)!.querySelectorAll("a")].find((link) => link.textContent?.trim() === "New schedule")!;
      expect(new URL(add.getAttribute("href")!, "http://x").searchParams.get("chat")).toBe("room_1");
    });
  });

  test("a pin whose message is not on the page is read there, whole; unpinned, it is gone", async () => {
    answer(pages());
    const sent = recordWrites({ "DELETE /rooms/room_1/pins/gone": { pins: [] } });
    try {
      await renderPage("/chat/room/room_1", async (host) => {
        await drawn(host);
        tab(host, "Pins").click();
        await eventually(() => brief(host)!.textContent!.includes("The deadline is Friday. Then the berth."), 2_000, "the pin on one line");
        [...brief(host)!.querySelectorAll<HTMLElement>("li button")][0]!.click();
        await eventually(() => brief(host)!.textContent!.includes("The **deadline** is Friday.\nThen the berth."), 2_000, "the pin whole");
        brief(host)!.querySelector<HTMLElement>('button[aria-label="Unpin what Nix said"]')!.click();
        await eventually(() => tabs(host)[0] === "Pins0", 2_000, "the pin gone");
      });
      expect(sent.writes).toEqual(["DELETE /rooms/room_1/pins/gone"]);
    } finally {
      sent.restore();
    }
  });

  test("an account that only looks reads it all and is offered nothing it would be refused", async () => {
    answer(pages({}, { ...ME, role: "viewer", user: { ...ME.user, role: "viewer" } }));
    await renderPage("/chat/room/room_1", async (host) => {
      await drawn(host);
      expect(menuButton(host)).toBeNull();
      expect(buttons(brief(host)!)).not.toContain("New topic");
      tab(host, "Pins").click();
      await eventually(() => brief(host)!.textContent!.includes("The deadline"), 2_000, "the pins");
      expect(brief(host)!.querySelector('button[aria-label^="Unpin"]')).toBeNull();
    });
  });
});

describe("a message's menu", () => {
  test("starts a topic from it: named after it, with the room's agents, and its words waiting in the new topic's box", async () => {
    const made = listed("room_4", "Look into the port permits", NOW, { of: "room_1", tag: "Research" });
    answer(pages({ "/rooms/room_4": ok({ room: opened(made) }), "/rooms/room_4/live": ok({ turns: [], jobs: [] }), "/rooms/room_4/turns": ok({ session: null, room: opened(made), earlier: [], turns: [], events: [], messages: [] }), "/rooms/room_4/pins": ok({ pins: [] }) }));
    const sent = recordPosts({ "/rooms": ok({ room: opened(made) }) });
    try {
      await renderPage("/chat/room/room_1", async (host, app) => {
        await eventually(() => menuButton(host) !== null, 4_000, "the message's menu");
        menuButton(host)!.click();
        await eventually(() => menuItem(host, "Start topic") !== undefined, 2_000, "the menu");
        menuItem(host, "Start topic")!.click();
        await eventually(() => body(host).querySelector('[role="dialog"][aria-label="Start topic"]') !== null, 2_000, "the form");
        press(body(host), "Research");
        await eventually(() => body(host).querySelector('[aria-pressed="true"]')?.textContent === "Research", 2_000, "the tag");
        press(body(host), "Create topic");
        await eventually(() => app.location() === "/chat/room/room_4", 4_000, "the new topic");
        await eventually(() => host.querySelector<HTMLTextAreaElement>("[data-composer]")?.value === "@nouva Look into the port permits", 4_000, "its words in the box");
      });
      expect(sent.posts.filter(({ path }) => path === "/rooms")).toEqual([{ path: "/rooms", body: { agentIds: ["nouva", "nix"], title: "Look into the port permits", topic: { of: "room_1", tag: "Research" } } }]);
    } finally {
      sent.restore();
    }
  });

  test("the form takes the keys as it opens, on its name; on a phone it waits for a tap, whose keyboard would come up over it", async () => {
    for (const [width, has] of [[1024, "What it is about"], [390, "Start topic"]] as const) {
      dom.happyDOM.setViewport({ width, height: 844 });
      answer(pages());
      await renderPage("/chat/room/room_1", async (host) => {
        await drawn(host);
        press(brief(host)!, "New topic");
        const form = () => [...body(host).querySelectorAll('[role="dialog"][aria-label="Start topic"]')].find((one) => !one.closest("[inert]"));
        await eventually(() => form()?.contains(host.ownerDocument.activeElement) === true, 2_000, "the form in focus");
        const at = host.ownerDocument.activeElement!;
        expect(at.getAttribute("placeholder") ?? at.getAttribute("aria-label")).toBe(has);
      });
    }
  });

  test("pins it by its id, and then offers to unpin it", async () => {
    answer(pages());
    const sent = recordWrites({ "PUT /rooms/room_1/pins/m1": { pins: [{ id: "m1", name: "Mira", text: "x", at: NOW }, ...PINS] } });
    try {
      await renderPage("/chat/room/room_1", async (host) => {
        await eventually(() => menuButton(host) !== null, 4_000, "the message's menu");
        menuButton(host)!.click();
        await eventually(() => menuItem(host, "Pin") !== undefined, 2_000, "the menu");
        menuItem(host, "Pin")!.click();
        await eventually(() => tabs(host)[0] === "Pins2", 2_000, "the pin");
        menuButton(host)!.click();
        await eventually(() => menuItem(host, "Unpin") !== undefined, 2_000, "Unpin in its place");
      });
      expect(sent.writes).toEqual(["PUT /rooms/room_1/pins/m1"]);
    } finally {
      sent.restore();
    }
  });
});

describe("a topic", () => {
  test("its bar goes back to its room and says which that is", async () => {
    answer(pages());
    await renderPage("/chat/room/room_2", async (host) => {
      const back = () => host.querySelector('header a[aria-label="Back to the room"]');
      await eventually(() => back() !== null, 4_000, "the way back");
      expect(back()!.getAttribute("href")).toBe("/dashboard/chat/room/room_1");
      expect(back()!.closest("header")!.textContent).toContain("Topic in Launch · Research · 2 agents and you");
      // One level deep: a topic has the other two.
      await eventually(() => brief(host) !== null, 2_000, "the brief");
      expect(tabs(host)).toEqual(["Pins0", "Scheduled0"]);
    });
  });

  test("in the list it is in its room's row, which is the one marked; a search finds it by its own name", async () => {
    answer(pages());
    await renderPage("/chat/room/room_2", async (host) => {
      const rows = () => [...host.querySelectorAll<HTMLElement>('aside[aria-label="Chats"] a[href*="/chat/room/"]')];
      await eventually(() => rows().length > 0, 4_000, "the list");
      expect(rows().map((row) => [row.getAttribute("href"), row.getAttribute("aria-current")])).toEqual([["/dashboard/chat/room/room_1", "page"]]);
      const search = host.querySelector<HTMLInputElement>('aside[aria-label="Chats"] input')!;
      type(search, "permits");
      await eventually(() => rows().map((row) => row.getAttribute("href")).join() === "/dashboard/chat/room/room_2", 2_000, "the topic found");
    });
  });
});
