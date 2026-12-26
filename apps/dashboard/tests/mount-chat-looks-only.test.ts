/**
 * What a chat offers an account that only looks. The daemon refuses every change such an account asks for, and the page
 * offered it History's Rename and Delete, the conversation's own, a room's menu, a box to write in, and a new chat or a
 * room to begin: each led to a refusal. Every case is drawn for an account that may write too, so a control that went
 * for everybody would show.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { barLayout } from "./bar-layout.ts";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
let layout: ReturnType<typeof barLayout> | undefined;
afterEach(() => {
  layout?.restore();
  layout = undefined;
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const ok = (body: unknown) => ({ status: 200, body });
const ME = WIRE["/auth/me"] as { user: object };
const as = (role: "viewer" | "operator" | "admin") => ({ "/auth/me": ok({ ...ME, role, user: { ...ME.user, role } }) });
const HISTORY = { "/sessions?agent=nouva": ok({ sessions: [{ id: "ses_old", agentId: "nouva", chatId: "web-old", gatewayId: "web:dashboard", updatedAt: Date.now(), title: "Masak besar" }], total: 1 }) };

const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
/** Another agent beside the one whose chat is open, and nobody has talked to it. */
const KURO = { "/status": ok({ ...STATUS, agents: [...STATUS.agents, { ...STATUS.agents[0], id: "kuro", displayName: "Kuro" }] }) };

const body = () => dom.document.body as unknown as HTMLElement;
const button = (label: string) => body().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
/** The rows of the menu that is open, by their words. */
const menuRows = () => [...body().querySelectorAll("li button")].map((one) => one.textContent?.trim() ?? "").filter((words) => /rename|delete|work notes/i.test(words));
const box = () => body().querySelector("textarea");
const note = () => body().querySelector('[data-nothing-written="account"]')?.textContent ?? null;

describe("an account that only looks", () => {
  test.each([["viewer", false], ["operator", true]] as const)("History's rows, for a %s", async (role, writes) => {
    answer({ ...as(role), ...HISTORY });
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector('button[aria-label$="\'s conversations"]') !== null, 3_000, "History");
      (host.querySelector('button[aria-label$="\'s conversations"]') as HTMLElement).click();
      const row = () => [...body().querySelectorAll('[data-drawer="left"] a')].find((one) => one.textContent?.includes("Masak besar"));
      await eventually(() => row() !== undefined, 3_000, "the row, which both read");
      expect(button("More for “Masak besar”") !== null).toBe(writes);
    });
  });

  test.each([["viewer", ["Work notes"]], ["operator", ["Work notes", "Rename", "Delete conversation"]]] as const)("a conversation's own menu, for a %s", async (role, rows) => {
    answer(as(role));
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => button("More for this conversation") !== null, 3_000, "its menu");
      button("More for this conversation")!.click();
      await eventually(() => menuRows().length > 0, 2_000, "the menu open");
      expect(menuRows().map((words) => words.split(" · ")[0]!)).toEqual([...rows]);
    });
  });

  test.each([["viewer", false], ["operator", true]] as const)("a phone's sheet, for a %s", async (role, writes) => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(as(role));
    await renderPage("/chat/ses_1", async (host) => {
      const titles = () => [...body().querySelectorAll("[data-conversation-more-rows] span.font-semibold")].map((one) => one.textContent ?? "");
      await eventually(() => host.querySelector("[data-conversation-more]") !== null && titles().includes("Work notes"), 3_000, "the sheet");
      expect(titles().filter((title) => /New chat|Rename|Delete/.test(title))).toEqual(writes ? ["New chat", "Rename", "Delete this conversation"] : []);
    });
  });

  test.each([["viewer", false, "Nothing said here yet"], ["operator", true, "Say hi to Kuro"]] as const)("a chat or a room to begin, for a %s", async (role, writes, unsaid) => {
    answer({ ...as(role), ...HISTORY, ...KURO });
    await renderPage("/chat/ses_1", async (host) => {
      const kuro = () => [...host.querySelectorAll('aside[aria-label="Chats"] a')].find((one) => one.textContent?.includes("Kuro"));
      await eventually(() => kuro() !== undefined && host.querySelector('button[aria-label$="\'s conversations"]') !== null, 3_000, "the list and the bar");
      (host.querySelector('button[aria-label$="\'s conversations"]') as HTMLElement).click();
      const inHistory = () => [...body().querySelectorAll('[data-drawer="left"] a')].map((one) => one.textContent ?? "");
      await eventually(() => inHistory().some((words) => words.includes("Masak besar")), 3_000, "History");
      expect({
        list: button("Start a chat or a room") !== null,
        bar: host.querySelector('header a[aria-label="New chat with Nouva"]') !== null,
        history: inHistory().some((words) => words.includes("New chat with Nouva")),
        row: kuro()!.textContent?.includes(unsaid),
      }).toEqual({ list: writes, bar: writes, history: writes, row: true });
    });
  });

  test.each([["viewer", ["History"]], ["operator", ["History", "New chat"]]] as const)("the menu of a bar with no room for its buttons, for a %s", async (role, rows) => {
    answer(as(role));
    layout = barLayout({ words: 10, icons: 20, packed: 300 });
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector('header[data-fit="packed"]') !== null && button("More for this conversation") !== null, 3_000, "the narrow bar");
      button("More for this conversation")!.click();
      const open = () => [...body().querySelectorAll("li button, li a")].map((one) => one.textContent?.trim() ?? "").filter((words) => /^(History|New chat)$/.test(words));
      await eventually(() => open().length > 0, 2_000, "the menu open");
      expect(open()).toEqual([...rows]);
    });
  });

  test.each([["viewer", false], ["operator", true]] as const)("a list with nobody talked to yet, for a %s", async (role, writes) => {
    answer({ ...as(role), "/chat-list": ok({ agents: [], gone: [], rooms: [], groups: [] }) });
    await renderPage("/chat", async (host) => {
      const list = () => host.querySelector('aside[aria-label="Chats"]')?.textContent ?? "";
      await eventually(() => list().includes("Nobody has been talked to here yet."), 3_000, "the list");
      expect(list().includes("Pick an agent to say hi.")).toBe(writes);
    });
  });

  test.each([["viewer", "An admin makes the first one on Agents."], ["admin", "Make an agent on Agents, and you can talk to it here."]] as const)("a list with no agent, for a %s", async (role, words) => {
    answer({ ...as(role), "/status": ok({ ...STATUS, agents: [] }), "/chat-list": ok({ agents: [], gone: [], rooms: [], groups: [] }) });
    await renderPage("/chat", async (host) => {
      const list = () => host.querySelector('aside[aria-label="Chats"]')?.textContent ?? "";
      await eventually(() => list().includes("No agents yet"), 3_000, "the list");
      expect(list()).toContain(words);
    });
  });

  test.each([["viewer", false], ["operator", true]] as const)("Home's greeting, for a %s", async (role, writes) => {
    answer(as(role));
    await renderPage("/", async (host) => {
      await eventually(() => host.querySelector(".hero-soft h1") !== null, 3_000, "Home");
      expect([...host.querySelectorAll(".hero-soft a")].some((one) => one.textContent?.includes("New chat"))).toBe(writes);
    });
  });

  test.each([["viewer", false], ["operator", true]] as const)("a room's box, for a %s", async (role, writes) => {
    const room = { gatewayId: "web:dashboard", chatId: "room_1", title: "Build crew", createdAt: 1, members: [{ agentId: "elsewhere", addedAt: 1 }] };
    answer({ ...as(role), "/rooms/room_1": ok({ room }) });
    await renderPage("/chat/room/room_1", async (host) => {
      await eventually(() => host.querySelector("header h2")?.textContent === "Build crew", 3_000, "the room's bar");
      await eventually(() => box() !== null || note() !== null, 3_000, "what is under it");
      expect([box() !== null, note() !== null]).toEqual([writes, !writes]);
    });
  });

  test.each(["/chat/ses_1", "/chat?agent=nouva"])("no box where it could not write, and words saying why: %s", async (address) => {
    const seen: Record<string, { box: boolean; note: string | null; asked: boolean; openers: boolean }> = {};
    for (const role of ["viewer", "operator"] as const) {
      answer(as(role));
      await renderPage(address, async (host) => {
        await eventually(() => (role === "viewer" ? note() !== null : box() !== null), 3_000, `what a ${role} is given`);
        seen[role] = { box: box() !== null, note: note(), asked: host.textContent?.includes("Ask a question") ?? false, openers: [...host.querySelectorAll("button")].some((one) => one.textContent?.includes("introduce yourself")) };
      });
    }
    const fresh = address.includes("?");
    expect(seen).toEqual({
      viewer: { box: false, note: "Read-only. Your account can look at chats and not write in them. An admin can change that.", asked: false, openers: false },
      operator: { box: true, note: null, asked: fresh, openers: fresh },
    });
  });
});
