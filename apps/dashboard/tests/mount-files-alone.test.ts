/**
 * A message of files alone, drawn in a conversation: its files, and no bubble of words under them. The daemon keeps a
 * stand-in where such a message's words would be, and the page drew it as what the person wrote. In a room, whose
 * messages are lines of their own, the files were not drawn at all, and one of files alone was an empty line.
 */

import { describe, expect, test } from "bun:test";
import type { ChatTurn, RoomMessage } from "@nouride/wire";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const RECORDED = WIRE["/sessions/ses_1/turns"] as { turns: ChatTurn[] } & Record<string, unknown>;
const asked = (over: Partial<ChatTurn>): ChatTurn => ({ ...RECORDED.turns[0]!, id: "turn_f", reply: "A quiz about regression.", steps: [], ...over });
const shown = (turn: ChatTurn, session: Record<string, unknown> = {}) =>
  answer({
    "/sessions/ses_1/turns": { status: 200, body: { ...RECORDED, session: { ...(RECORDED.session as Record<string, unknown>), ...session }, turns: [turn] } },
    "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } },
    "/turns/turn_f": { status: 404, body: { error: "no record" } },
  });
const PICTURE = { name: "quiz.png", mimeType: "image/png", kind: "image", direction: "in" as const };
/** The reader's own bubbles: what they wrote, drawn at the right. */
const bubbles = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>(".items-end .bg-secondary\\/20")].map((bubble) => bubble.textContent ?? "");

describe("a message of files alone in a conversation", () => {
  test("is its files, with no words under them; words that came with files are drawn", async () => {
    shown(asked({ prompt: "(attachment)", attachments: [PICTURE] }));
    const alone = { words: [] as string[], page: "" };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => (host.textContent ?? "").includes("A quiz about regression."), 3_000, "the answer");
      alone.words = bubbles(host);
      alone.page = host.textContent ?? "";
    });
    expect(alone.words).toEqual([]);
    expect(alone.page).not.toContain("(attachment)");
    // The file itself is there, by its name.
    expect(alone.page).toContain("quiz.png");

    shown(asked({ prompt: "what is this quiz about?", attachments: [PICTURE] }));
    let withWords: string[] = [];
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => (host.textContent ?? "").includes("A quiz about regression."), 3_000, "the answer");
      withWords = bubbles(host);
    });
    expect(withWords).toEqual(["what is this quiz about?"]);
  });

  test("the same of a person's on a chat app, read from the dashboard: their name, their files, and no words they did not write", async () => {
    shown(asked({ prompt: "(attachment)", attachments: [PICTURE], senderName: "Sam" }), { gatewayId: "telegram:nouva", chatId: "814", writable: false });
    let said = "";
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector('[data-person="Sam"]') !== null && (host.textContent ?? "").includes("A quiz about regression."), 3_000, "Sam's message and the answer");
      said = host.querySelector('[data-person="Sam"]')?.textContent ?? "";
    });
    expect(said).toContain("quiz.png");
    expect(said).not.toContain("(attachment)");
  });
});

describe("the files of a message in a room", () => {
  const AT = "/chats/web%3Adashboard/room_1/messages/m1/files";
  const line = (over: Partial<RoomMessage>): RoomMessage => ({ id: "m1", gatewayId: "web:dashboard", chatId: "room_1", senderId: "u1", senderName: "Mira", text: "", at: 1_800_000_000_000, ...over });
  const room = (messages: RoomMessage[]) => {
    const opened = { gatewayId: "web:dashboard", chatId: "room_1", title: "Launch", createdAt: 1, members: [{ agentId: "nouva", addedAt: 1 }] };
    answer({
      "/rooms/room_1": { status: 200, body: { room: opened } },
      "/rooms/room_1/live": { status: 200, body: { turns: [], jobs: [] } },
      "/rooms/room_1/pins": { status: 200, body: { pins: [] } },
      // Nobody has answered here yet: there is no session a file could be asked of.
      "/rooms/room_1/turns": { status: 200, body: { session: null, room: opened, earlier: [], turns: [], events: [], messages } },
    });
  };
  const DOCUMENT = { name: "plan.pdf", mimeType: "application/pdf", kind: "file", bytes: 2_048 };

  test("are drawn with it: a picture to look at, a file to open, one that is not here by its name", async () => {
    room([line({ attachments: [{ ...PICTURE, url: `${AT}/0` }, { ...DOCUMENT, url: `${AT}/1` }, { name: "old.zip", mimeType: "application/zip", kind: "file" }] }), line({ id: "m2", text: "look at these", at: 1_800_000_001_000 })]);
    await renderPage("/chat/room/room_1", async (host) => {
      const pictures = () => [...host.querySelectorAll<HTMLImageElement>('img[alt="quiz.png"]')];
      await eventually(() => bubbles(host).length === 1 && pictures().length > 0, 3_000, "the second message, and the picture's turn");
      expect(bubbles(host)).toEqual(["look at these"]);
      expect(pictures().map((image) => image.getAttribute("src"))).toEqual([`/api/control${AT}/0`]);
      const rows = host.querySelector("[data-file-rows]")!;
      expect([...rows.querySelectorAll("a")].map((link) => new URL(link.href, "http://x").searchParams.get("src"))).toEqual([`/api/control${AT}/0`, `/api/control${AT}/1`]);
      expect(rows.textContent).toContain("old.zipapplication/zip · not on this server");
    });
  });

  test("the same in a group on a chat app, under the name of who sent it", async () => {
    const said = line({ gatewayId: "telegram:nouva", chatId: "-100", senderName: "Sam", attachments: [{ ...PICTURE, url: "/chats/telegram%3Anouva/-100/messages/m1/files/0" }] });
    answer({
      "/sessions/ses_1/turns": { status: 200, body: { ...RECORDED, session: { ...(RECORDED.session as Record<string, unknown>), gatewayId: "telegram:nouva", chatId: "-100", writable: false }, turns: [], messages: [said] } },
      "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } },
    });
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector('[data-person="Sam"] img[alt="quiz.png"]') !== null, 3_000, "Sam's picture");
      expect(host.querySelector('[data-person="Sam"] img[alt="quiz.png"]')!.getAttribute("src")).toBe("/api/control/chats/telegram%3Anouva/-100/messages/m1/files/0");
    });
  });
});
