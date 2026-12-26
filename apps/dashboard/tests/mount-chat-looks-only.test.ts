/**
 * What a chat offers an account that only looks. The daemon refuses every change such an account asks for, and the page
 * offered it History's Rename and Delete, the conversation's own, a room's menu and a box to write in: each led to a
 * refusal. Every case is drawn for an account that may write too, so a control that went for everybody would show.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const ok = (body: unknown) => ({ status: 200, body });
const ME = WIRE["/auth/me"] as { user: object };
const as = (role: "viewer" | "operator") => ({ "/auth/me": ok({ ...ME, role, user: { ...ME.user, role } }) });
const HISTORY = { "/sessions?agent=nouva": ok({ sessions: [{ id: "ses_old", agentId: "nouva", chatId: "web-old", gatewayId: "web:dashboard", updatedAt: Date.now(), title: "Masak besar" }], total: 1 }) };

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
      expect(titles().filter((title) => /Rename|Delete/.test(title))).toEqual(writes ? ["Rename", "Delete this conversation"] : []);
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
