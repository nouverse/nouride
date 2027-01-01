/**
 * The events of the conversation a page opens on (`commons/lib/chat-stream.ts`): asked for as the page opens where this
 * device keeps the conversation, and gone on with by the conversation as it is drawn. And, by itself, what leaves none
 * of them open. What a conversation does with its events is in `chat-event-stream.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Transcript } from "@nouride/wire";
import type { ChatPlace } from "@/commons/lib/chat-parts";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { FakeEventSource } from "./fake-event-source.ts";
import { before, calm, farAway, looked, NOTHING, ok, open, READ, ROOM, says, TRANSCRIPT, turn, useKeptChats } from "./kept-chats-harness.ts";
import { answer, dom } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useKeptChats();
const lent = borrowedGlobals();
beforeEach(() => lent.borrow({ EventSource: FakeEventSource }));
afterEach(() => {
  FakeEventSource.opened = [];
  lent.giveBack();
});

const streams = () => FakeEventSource.opened.map(({ url }) => Object.fromEntries(new URL(url, "http://localhost").searchParams));
const ofChat = { tail: "1", chat: "web-1", gateway: "web:dashboard" };
/** Read here before, so that this device keeps it. */
async function kept(path?: string, words?: string): Promise<void> {
  await before(path, words);
  FakeEventSource.opened = [];
}

describe("the events of the conversation a page opens on", () => {
  test.each([
    ["a conversation", "/chat/ses_1", "kept words", ofChat],
    ["a room", "/chat/room/room_1", "answered in the room", { tail: "1", chat: "room_1", gateway: "web:dashboard" }],
  ])("%s this device keeps: asked for before anything is drawn, and those it goes on with", async (_, path, words, its) => {
    await kept(path, words);
    let early: unknown;
    const page = async (host: HTMLElement, app: Parameters<typeof calm>[0]) => {
      await eventually(() => says(host, words), 3_000, "what was kept");
      await calm(app);
      expect([streams(), FakeEventSource.opened[0]!.closed]).toEqual([[its], false]);
    };
    await open(path, page, async () => void (early = streams()));
    expect([early, FakeEventSource.opened[0]!.closed]).toEqual([[its], true]);
  });

  test("of one it does not keep, whose chat is not known yet, they are asked for once it is read", async () => {
    await kept();
    let early: unknown;
    const page = (host: HTMLElement) => eventually(() => says(host, "the other chat's words") && FakeEventSource.opened.length > 0, 3_000, "the conversation and its events");
    await open("/chat/ses_2", page, async () => void (early = streams()));
    expect([early, streams()]).toEqual([[], [{ ...ofChat, chat: "web-2" }]]);
  });

  test("what they say before it is drawn is acted on as it is", async () => {
    await kept();
    const far = farAway();
    const page = async () => {
      // An approval about to be asked: read again, though it was asked for as the page opened.
      await eventually(() => far.asked.includes("/api/control/approvals"), 2_000, "the approvals");
      expect(far.asked).not.toContain("/api/control/sessions/ses_1/live");
      far.arrives();
      // And what goes on, sooner than a conversation at rest is looked at (4 s).
      await eventually(() => far.asked.includes("/api/control/sessions/ses_1/live"), 2_000, "what goes on");
    };
    await open("/chat/ses_1", page, async () => FakeEventSource.opened[0]!.says("waiting", { step: 3 }));
  });

  test("open before it is drawn, it polls as rarely as with any open stream", async () => {
    await kept();
    answer({ ...READ, "/sessions/ses_1/live": ok({ turn: { ...turn("t9", ""), status: "running", endedAt: undefined, cursor: 0 }, jobs: [] }) });
    const far = farAway();
    const page = async () => {
      far.arrives();
      await eventually(() => far.opens.length > 0, 3_000, "what goes on");
      const from = Date.now();
      await eventually(() => far.asked.includes("/api/control/sessions/ses_1/live"), 4_000, "the next look");
      // Every two seconds under an open stream, every half second without one.
      expect(Date.now() - from).toBeGreaterThan(1_000);
    };
    await open("/chat/ses_1", page, async () => FakeEventSource.opened[0]!.opens());
  });

  test("refused by a daemon that is still starting, they are asked for again by the conversation", async () => {
    await kept();
    await open("/chat/ses_1", () => eventually(() => FakeEventSource.opened.length === 2, 2_000, "asked for again"), async () => FakeEventSource.opened[0]!.refused());
    expect(streams()).toEqual([ofChat, ofChat]);
  });
});

describe("a stream asked for as the page opens", () => {
  const CHAT: ChatPlace = { sessionId: "ses_1" };
  async function opens(place = CHAT, held: Transcript | null = TRANSCRIPT): Promise<FakeEventSource | undefined> {
    const { QueryClient } = await import("@tanstack/react-query");
    const { transcriptKey } = await import("@/commons/lib/chat-parts");
    const { openStream } = await import("@/commons/lib/chat-stream");
    const client = new QueryClient();
    if (held) client.setQueryData(transcriptKey(place), held);
    openStream(client, place);
    return FakeEventSource.opened.at(-1);
  }
  const streamAt = async (url: string) => (await import("@/commons/lib/chat-stream")).streamAt(url);
  const isLeft = () => dom.window.dispatchEvent(new dom.Event("pagehide"));
  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => {
    isLeft();
    looked("visible");
    jest.useRealTimers();
  });

  test.each([
    ["the page is left", isLeft],
    ["another tab is looked at", () => looked("hidden")],
    ["its conversation is not drawn in ten seconds", () => jest.advanceTimersByTime(10_000)],
    ["another conversation is the one drawn", () => streamAt("/elsewhere")],
  ])("is closed when %s", async (_, happens) => {
    const early = (await opens())!;
    jest.advanceTimersByTime(9_999);
    expect(early.closed).toBe(false);
    await happens();
    expect(early.closed).toBe(true);
    // And is nobody's from then on.
    expect((await streamAt(early.url)).source).not.toBe(early as unknown as EventSource);
  });

  test("is the conversation's alone once it is drawn: that one closes it", async () => {
    const early = (await opens())!;
    expect((await streamAt(early.url)).source).toBe(early as unknown as EventSource);
    jest.advanceTimersByTime(60_000);
    isLeft();
    looked("hidden");
    expect(early.closed).toBe(false);
    // Once: what opens there next is a new one.
    expect((await streamAt(early.url)).source).not.toBe(early as unknown as EventSource);
  });

  test.each([
    ["in a tab nobody looks at", CHAT, TRANSCRIPT, "hidden"],
    ["of a conversation that is not kept", CHAT, null, "visible"],
    ["of a room whose gateway is not known", { roomChatId: "room_1" }, NOTHING as Transcript, "visible"],
  ] as const)("is not there %s", async (_, place, held, state) => {
    looked(state);
    expect(await opens(place, held)).toBeUndefined();
  });

  test("is of a room by its own chat and gateway", async () => {
    expect((await opens({ roomChatId: "room_1" }, { ...NOTHING, room: ROOM } as Transcript))!.url).toBe("/api/control/events/stream?tail=1&chat=room_1&gateway=web%3Adashboard");
  });
});
