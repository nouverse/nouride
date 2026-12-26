/**
 * What is sent from the dashboard's chat stays on the page until the conversation shows it (`use-pending-messages.ts`):
 * drawn once at every moment, in its own words, whatever else was sent meanwhile and however long it stands behind a
 * turn. One place held the last one sent: a picture that waited went off the page with the next message or took its
 * words, and one sent before the page had seen the turn that read it was drawn twice and then said to have no agent.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ChatTurn, LiveTurn, RoomMessage, TurnStep } from "@nouride/wire";
import { json, useConversationHook, type View } from "./conversation-hook.ts";
import { eventually } from "./wait.ts";

const mount = useConversationHook();
const clock = Date.now;
let moved = 0;
beforeEach(() => {
  moved = 0;
  Date.now = () => clock() + moved;
});
afterEach(() => {
  Date.now = clock;
});

const HALF_A_MINUTE = 31_000;
const FILE = [{ path: "/uploads/a.png", mimeType: "image/png", filename: "a.png" }];

const turn = (id: string, messageId: string, prompt: string, more: Partial<ChatTurn> = {}): ChatTurn => ({ id, agentId: "ren", chatId: "dev-1", sessionId: "s1", messageId, status: "running", prompt, reply: "", toolCalls: 0, startedAt: 1_000, steps: [], ...more });
const over = (one: ChatTurn): ChatTurn => ({ ...one, status: "done", reply: "Done.", endedAt: 2_000 });
const readIn = (messageId: string, text: string): TurnStep => ({ seq: 1, at: 1_500, kind: "steer", text, ms: 0, messageId });
const line = (id: string, text: string): RoomMessage => ({ id, gatewayId: "web:dashboard", chatId: "room_1", senderId: "acc_mira", senderName: "Mira", text, at: 1_000 });

interface Held {
  body: { text: string; chatId?: string; attachments?: unknown };
  take: (messageId: string, more?: { text?: string; sessionId?: string }) => void;
  refuse: (error: string) => void;
}

/** The daemon the page asks: what it holds is the test's to change, and each send waits for the test's answer. */
function daemon() {
  const held = {
    /** The newest turn: the one at work, or the last to end. */
    live: null as ChatTurn | null,
    /** A side question is being answered. */
    aside: false,
    /** A finished turn recorded beside the one at work. */
    newer: undefined as string | undefined,
    recorded: [] as ChatTurn[],
    /** Where set, a read of the history is answered once this is. */
    history: undefined as Promise<void> | undefined,
    /** The room's turns at work, and what was said in it. */
    atWork: [] as ChatTurn[],
    messages: [] as RoomMessage[],
    sends: [] as Held[],
    /** Live reads asked for: one is asked once the one before is taken in. */
    lives: 0,
  };
  /** The turn with the steps this page has not had: `after` counts those of the turn it names. */
  const liveOf = (one: ChatTurn, asked: URLSearchParams): LiveTurn => {
    const after = asked.get("turn") === one.id ? Number(asked.get("after")) : 0;
    return { ...one, steps: one.steps.filter((step) => step.seq > after), cursor: one.steps.at(-1)?.seq ?? after };
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(input), "http://localhost");
    // No answer is there before the page has drawn what it asked it for: the draw is queued already, and goes first.
    await new Promise((drawn) => setImmediate(drawn));
    if (pathname.endsWith("/chat/send")) {
      const body = JSON.parse(String(init!.body)) as Held["body"];
      return new Promise<Response>((resolve) => {
        const chat = body.chatId ? { chatId: body.chatId, room: true } : { sessionId: "s1", chatId: "dev-1", agentId: "ren" };
        held.sends.push({ body, take: (messageId, more) => resolve(json({ ...chat, messageId, text: body.text, ...more })), refuse: (error) => resolve(json({ error }, 409)) });
      });
    }
    if (pathname.endsWith("/rooms/room_1/live")) {
      held.lives += 1;
      return json({ turns: held.atWork, jobs: [] });
    }
    if (pathname.endsWith("/live")) {
      held.lives += 1;
      return json({ turn: held.live && liveOf(held.live, searchParams), jobs: [], ...(held.aside ? { aside: true } : {}), ...(held.newer ? { newer: held.newer } : {}) });
    }
    if (pathname.endsWith("/rooms/room_1/turns")) return json({ session: null, room: null, earlier: [], turns: [], events: [], messages: held.messages });
    if (pathname.endsWith("/turns")) {
      await held.history;
      const session = { id: "s1", agentId: "ren", chatId: "dev-1", gatewayId: "web:dashboard", updatedAt: 1, writable: true };
      return json({ session, earlier: [], turns: held.recorded, events: [], messages: [] });
    }
    return json({});
  }) as typeof fetch;
  return held;
}
type Daemon = ReturnType<typeof daemon>;

/** The page has taken in two more live reads. */
const read = async (held: Daemon) => {
  const from = held.lives;
  await eventually(() => held.lives >= from + 3, 6_000, "two more live reads");
};
const waits = (view: View, ...words: string[]) => eventually(() => JSON.stringify(view.waits()) === JSON.stringify(words), 3_000, `drawn as sent: ${words.join(" | ") || "nothing"}; drawn: ${view.waits().join(" | ")}`);
const said = (view: View) => view.latest()?.error?.message ?? null;
async function send(view: View, held: Daemon, text: string, files: typeof FILE = []): Promise<Held> {
  const before = held.sends.length;
  view.latest()!.send(text, { files });
  await eventually(() => held.sends.length === before + 1, 2_000, `sent: ${text}`);
  return held.sends.at(-1)!;
}
/** A page on a conversation as `held` has it, closed after. */
async function on(held: Daemon, check: (view: View) => Promise<void>, options?: Parameters<typeof mount>[0]): Promise<void> {
  const view = await mount(options);
  try {
    await eventually(() => held.lives > 0 && view.latest()?.loading === false, 3_000, "the conversation read");
    await check(view);
  } finally {
    view.unmount();
  }
}
/** How often a draw had these words: as sent, as a turn's question, in a turn at work, or as a room's message. */
function times(one: View["drawn"][number], words: string): number {
  const turns = [...one.turns, ...one.liveTurns];
  return [...one.pending.map((each) => each.text), ...turns.map((each) => each.prompt), ...turns.flatMap((each) => each.steps.map((step) => step.text)), ...one.messages.map((each) => each.text)].filter((each) => each === words).length;
}

describe("messages that stand behind a turn", () => {
  test("each is there in the order it was sent, until a turn of its own asks it", async () => {
    const held = daemon();
    held.live = turn("turn_1", "m0", "build it");
    await on(held, async (view) => {
      const first = await send(view, held, "", FILE);
      first.take("m1", { text: "" });
      const second = await send(view, held, "and this one", FILE);
      await waits(view, "1 file", "and this one");
      second.take("m2");
      held.recorded = [over(held.live!)];
      held.live = turn("turn_2", "m1", "(attachment)");
      await waits(view, "and this one");
      held.live = turn("turn_3", "m2", "and this one");
      await waits(view);
    });
  });

  test("on record once, it is not drawn as sent again where its turn is in neither read for a while", async () => {
    const held = daemon();
    await on(held, async (view) => {
      (await send(view, held, "build it")).take("m1");
      await waits(view, "build it");
      held.live = turn("turn_1", "m1", "build it");
      await waits(view);
      const from = view.drawn.length;
      // Over, and the history read before it was written there.
      held.live = null;
      await eventually(() => view.latest()!.liveTurns.length === 0 && view.latest()!.turns.length === 0, 3_000, "its turn in neither");
      expect(view.drawn.slice(from).flatMap((one) => one.pending)).toEqual([]);
    });
  });

  test("words read into the turn meanwhile are that turn's: what waits keeps its own, and its turn is known", async () => {
    const held = daemon();
    held.live = turn("turn_1", "m0", "build it");
    await on(held, async (view) => {
      (await send(view, held, "look at this", FILE)).take("m1");
      (await send(view, held, "and be quick")).take("m2");
      await waits(view, "look at this", "and be quick");
      held.live = { ...held.live!, steps: [readIn("m2", "and be quick")] };
      await waits(view, "look at this");
      const from = view.drawn.length;
      let answered = () => {};
      held.history = new Promise((resolve) => (answered = resolve));
      held.recorded = [over(held.live)];
      held.live = turn("turn_2", "m1", "look at this");
      await waits(view);
      answered();
      await eventually(() => view.latest()!.turns.length === 1, 2_000, "the first turn in the history");
      // At every moment, each once: the exchange that was over is not off the page until the history is read again.
      expect(view.drawn.slice(from).flatMap((one) => ["build it", "and be quick", "look at this"].filter((words) => times(one, words) !== 1))).toEqual([]);
      expect(view.drawn.slice(from).filter((one) => one.pending.some((each) => each.text === "and be quick"))).toEqual([]);
    });
  });

  test("the wait for an agent is not counted while a turn is at work, nor over at once where it ends", async () => {
    const held = daemon();
    held.live = turn("turn_1", "m0", "build it");
    await on(held, async (view) => {
      (await send(view, held, "look at this", FILE)).take("m1");
      await read(held);
      moved += 10 * HALF_A_MINUTE;
      await read(held);
      // Between two turns: the first is over, and the one that asks it has not begun.
      held.live = over(held.live!);
      held.recorded = [held.live];
      await read(held);
      expect([said(view), view.waits()]).toEqual([null, ["look at this"]]);
      moved += HALF_A_MINUTE;
      await waits(view);
      expect(said(view)).toContain("no agent started on it");
    });
  }, 20_000);

  test("an answer to a command takes the command alone, and a turn begun leaves one still being answered", async () => {
    const held = daemon();
    held.live = turn("turn_1", "m0", "build it");
    await on(held, async (view) => {
      (await send(view, held, "/btw how long is left?")).take("m1");
      held.aside = true;
      (await send(view, held, "look at this", FILE)).take("m2");
      (await send(view, held, "/status")).take("m3");
      await waits(view, "/btw how long is left?", "look at this", "/status");
      held.recorded = [over(turn("turn_s", "m3", "/status"))];
      held.newer = "turn_s";
      await waits(view, "/btw how long is left?", "look at this");
      held.recorded = [...held.recorded, over(held.live!)];
      held.live = turn("turn_2", "m2", "look at this");
      held.newer = undefined;
      await waits(view, "/btw how long is left?");
    });
  });
});

describe("two sent one after the other", () => {
  test("the second, read into a turn the page had not seen yet, is drawn once, and nobody is said to have missed it", async () => {
    const held = daemon();
    await on(held, async (view) => {
      (await send(view, held, "hello")).take("m1");
      const second = await send(view, held, "one more thing");
      await waits(view, "hello", "one more thing");
      second.take("m2");
      held.live = turn("turn_1", "m1", "hello", { steps: [readIn("m2", "one more thing")] });
      await waits(view);
      expect(times(view.latest()!, "one more thing")).toBe(1);
      // What a page that still held it said, half a minute on.
      moved += HALF_A_MINUTE;
      await read(held);
      held.live = over(held.live);
      held.recorded = [held.live];
      await eventually(() => view.latest()!.liveTurns[0]?.status === "done", 3_000, "the turn over");
      expect([said(view), times(view.latest()!, "one more thing")]).toEqual([null, 1]);
    });
  });

  test("a burst that became one turn, known by its last message, takes the ones before it with it: not one still on its way", async () => {
    const held = daemon();
    await on(held, async (view) => {
      (await send(view, held, "the first", FILE)).take("m1");
      const late = await send(view, held, "on its way", FILE);
      (await send(view, held, "the last", FILE)).take("m3");
      await waits(view, "the first", "on its way", "the last");
      held.live = turn("turn_1", "m3", "the first\n\nthe last");
      await waits(view, "on its way");
      late.refuse("ren is asleep");
      await waits(view);
    });
  });

  test("one refused goes, and the other stays as it was", async () => {
    const held = daemon();
    await on(held, async (view) => {
      const first = await send(view, held, "the first", FILE);
      const second = await send(view, held, "the second", FILE);
      await waits(view, "the first", "the second");
      second.refuse("ren is asleep");
      await waits(view, "the first");
      first.take("m1", { text: "the first, as kept" });
      await waits(view, "the first, as kept");
    });
  });
});

describe("a send the daemon has not answered", () => {
  test("is not said to have been taken, however long it is out: the wait begins with its answer", async () => {
    const held = daemon();
    await on(held, async (view) => {
      const slow = await send(view, held, "hello");
      for (const _ of [1, 2]) {
        moved += HALF_A_MINUTE;
        await read(held);
        expect([said(view), view.waits()]).toEqual([null, ["hello"]]);
      }
      slow.take("m1");
      await read(held);
      expect(said(view)).toBeNull();
      await send(view, held, "and one still on its way");
      await read(held);
      moved += HALF_A_MINUTE;
      await waits(view, "and one still on its way");
      expect(said(view)).toContain("no agent started on it");
    });
  }, 20_000);

  test("one that waits begins its wait again with the next, and is not let go of for it", async () => {
    const held = daemon();
    await on(held, async (view) => {
      (await send(view, held, "hello")).take("m1");
      await read(held);
      moved += HALF_A_MINUTE - 5_000;
      (await send(view, held, "still there?")).take("m2");
      await read(held);
      moved += 10_000;
      await read(held);
      expect([said(view), view.waits()]).toEqual([null, ["hello", "still there?"]]);
    });
  }, 20_000);
});

test("a new chat's first message of files alone is there in the conversation it starts, before any turn is", async () => {
  const held = daemon();
  let named = "";
  const fresh = await mount({ onSession: (id) => (named = id) });
  await eventually(() => fresh.latest() !== null, 2_000, "the new chat");
  (await send(fresh, held, "", FILE)).take("m1", { text: "", sessionId: "s9" });
  await eventually(() => named === "s9", 2_000, "its conversation named");
  fresh.unmount();
  await on(held, async (view) => {
    await waits(view, "1 file");
    held.live = turn("turn_1", "m1", "(attachment)");
    await waits(view);
  }, { sessionId: "s9" });
});

describe("a room", () => {
  const ROOM = { roomChatId: "room_1" };

  test("a message sent while an agent works there is on the page at every moment, once, until the room's own record of it is", async () => {
    const held = daemon();
    held.atWork = [turn("turn_1", "m0", "build it", { chatId: "room_1", agentId: "nix" })];
    await on(held, async (view) => {
      const from = view.drawn.length;
      const sent = await send(view, held, "to the room");
      // On a slow line: the room is asked again and again before the send is answered.
      moved += 2_000;
      await read(held);
      held.messages = [line("m1", "to the room")];
      sent.take("m1");
      await eventually(() => view.latest()!.messages.length === 1, 2_000, "the room's record");
      const since = view.drawn.slice(from);
      const first = since.findIndex((one) => times(one, "to the room") > 0);
      expect(since.slice(first).map((one) => times(one, "to the room")).filter((count) => count !== 1)).toEqual([]);
      expect(view.waits()).toEqual([]);
    }, ROOM);
  });

  test("one whose record was lost on the way back is read again, and no agent is said to have missed it", async () => {
    const held = daemon();
    await on(held, async (view) => {
      (await send(view, held, "to the room")).take("m1");
      await read(held);
      expect(view.waits()).toEqual(["to the room"]);
      held.messages = [line("m1", "to the room")];
      moved += HALF_A_MINUTE;
      await eventually(() => view.latest()!.messages.length === 1, 3_000, "the room read again");
      expect([said(view), view.waits()]).toEqual([null, []]);
    }, ROOM);
  });
});
