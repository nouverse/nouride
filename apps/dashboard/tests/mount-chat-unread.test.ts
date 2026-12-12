/**
 * Coming back to a conversation that went on while the dashboard was closed: the Chats page draws a line where what came
 * since this browser last saw it begins (`unread-line.ts`, read from `use-seen.ts`), with how much came, and keeps it
 * there once the conversation is marked read.
 */

import { describe, expect, test } from "bun:test";
import type { ChatListPayload, ChatTurn } from "@nouride/wire";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const transcript = WIRE["/sessions/ses_1/turns"] as { turns: ChatTurn[] } & Record<string, unknown>;
const NOW = Date.now();
/** When this browser last had the conversation open: between the second turn and the third. */
const LAST_SEEN = NOW - 30 * 60_000;

const turn = (id: string, endedAgo: number, reply: string): ChatTurn => ({
  ...transcript.turns[0]!,
  id,
  prompt: `question ${id}`,
  reply,
  startedAt: NOW - endedAgo - 5_000,
  endedAt: NOW - endedAgo,
});
const LIST: ChatListPayload = {
  gone: [],
  agents: [{ agentId: "nouva", sessionId: "ses_1", at: NOW - 60_000, last: { from: "agent", name: "nouva", text: "the newest" }, working: false, helpers: 0 }],
  rooms: [],
  groups: [],
};

const unreadLines = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-unread-line]")];

describe("a line where the unread messages begin", () => {
  test("over the first answer after the last seen, with the count of what came, and still there once it is marked read", async () => {
    dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { "agent:nouva": LAST_SEEN }, groups: 0 }));
    const turns = [turn("t1", 3 * 3_600_000, "read long ago"), turn("t2", 3_600_000, "read an hour ago"), turn("t3", 20 * 60_000, "new, twenty minutes ago"), turn("t4", 60_000, "the newest")];
    answer({
      "/chat-list": { status: 200, body: LIST },
      "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns, events: [], messages: [] } },
      "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } },
    });
    const seen = { line: "", before: "", after: "", marked: 0, still: 0 };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => unreadLines(host).length === 1, 3_000, "the unread line");
      const text = host.textContent ?? "";
      seen.line = unreadLines(host)[0]!.textContent ?? "";
      const at = text.indexOf(seen.line);
      seen.before = text.slice(0, at);
      seen.after = text.slice(at);
      // Opening it marks it read up to its newest line; the line stays where the reader left off.
      await eventually(() => (JSON.parse(dom.localStorage.getItem("nouride-chat-seen") ?? "{}").rows?.["agent:nouva"] ?? 0) > LAST_SEEN, 2_000, "marked read");
      seen.marked = JSON.parse(dom.localStorage.getItem("nouride-chat-seen") ?? "{}").rows["agent:nouva"];
      seen.still = unreadLines(host).length;
    });
    expect(seen.line).toBe("2 new messages");
    expect(seen.before).toContain("read an hour ago");
    expect(seen.before).not.toContain("new, twenty minutes ago");
    expect(seen.after).toContain("new, twenty minutes ago");
    expect(seen.after).toContain("the newest");
    expect(seen.marked).toBe(NOW - 60_000);
    expect(seen.still).toBe(1);
  });

  test("a conversation read to its end draws none", async () => {
    dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { "agent:nouva": NOW }, groups: 0 }));
    answer({
      "/chat-list": { status: 200, body: LIST },
      "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns: [turn("t1", 3_600_000, "read an hour ago"), turn("t2", 60_000, "read too")], events: [], messages: [] } },
      "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } },
    });
    const seen = { lines: -1 };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.textContent?.includes("read too") === true, 3_000, "the conversation");
      seen.lines = unreadLines(host).length;
    });
    expect(seen.lines).toBe(0);
  });

  test("an answer that comes while the conversation is open draws none: a message sent in one opened again is not under \"1 new message\"", async () => {
    // Read to its end when it was last open. The reader sends a message, and its turn comes into the conversation.
    dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { "agent:nouva": NOW - 60_000 }, groups: 0 }));
    const read = [turn("t1", 3_600_000, "read an hour ago"), turn("t2", 60_000, "read too")];
    const routes = (turns: ChatTurn[]) => ({
      "/chat-list": { status: 200, body: LIST },
      "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns, events: [], messages: [] } },
      "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } },
    });
    answer(routes(read));
    const seen = { before: -1, after: -1, there: false };
    await renderPage("/chat/ses_1", async (host, app) => {
      await eventually(() => host.textContent?.includes("read too") === true, 3_000, "the conversation");
      seen.before = unreadLines(host).length;
      // Its answer ends a moment from now: after everything this browser had seen.
      answer(routes([...read, { ...turn("t3", 0, "answered just now"), startedAt: NOW + 1_000, endedAt: NOW + 4_000 }]));
      await app.queryClient.invalidateQueries();
      await eventually(() => host.textContent?.includes("answered just now") === true, 3_000, "the new answer");
      seen.there = true;
      seen.after = unreadLines(host).length;
    });
    expect(seen).toEqual({ before: 0, after: 0, there: true });
  });

  test("scrolled up from the end of a conversation read there, the way back to the newest counts nothing", async () => {
    dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { "agent:nouva": LAST_SEEN }, groups: 0 }));
    const turns = [turn("t1", 3_600_000, "read an hour ago"), turn("t2", 20 * 60_000, "new, twenty minutes ago"), turn("t3", 60_000, "the newest")];
    answer({
      "/chat-list": { status: 200, body: LIST },
      "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns, events: [], messages: [] } },
      "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } },
    });
    // happy-dom lays nothing out: the conversation is said to be 2000 pixels tall, 500 of them shown.
    const proto = (dom as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
    const before = ["scrollHeight", "clientHeight"].map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)] as const);
    Object.defineProperty(proto, "scrollHeight", { configurable: true, get: () => 2_000 });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get: () => 500 });
    const seen = { label: "" };
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => unreadLines(host).length === 1, 3_000, "the unread line");
        const box = [...host.querySelectorAll<HTMLElement>(".overflow-y-auto")].find((el) => el.textContent?.includes("new, twenty minutes ago"))!;
        box.scrollTop = 1_500;
        box.dispatchEvent(new (box.ownerDocument.defaultView as unknown as typeof globalThis).Event("scroll"));
        box.scrollTop = 200;
        box.dispatchEvent(new (box.ownerDocument.defaultView as unknown as typeof globalThis).Event("scroll"));
        await eventually(() => host.querySelector('[aria-label^="Go to the newest message"]') !== null, 2_000, "the way back");
        seen.label = host.querySelector('[aria-label^="Go to the newest message"]')!.getAttribute("aria-label") ?? "";
      });
    } finally {
      for (const [key, was] of before) {
        if (was) Object.defineProperty(proto, key, was);
        else delete (proto as Record<string, unknown>)[key];
      }
    }
    // The line still says what came since the last visit; the button has nothing below to count.
    expect(seen.label).toBe("Go to the newest message");
  });
});
