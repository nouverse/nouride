/**
 * Coming back to a conversation that went on while the dashboard was closed: the Chats page draws a line where what came
 * since this browser last saw it begins (`unread-line.ts`, read from `use-seen.ts`), with how much came, and keeps it
 * there once the conversation is marked read.
 */

import { describe, expect, test } from "bun:test";
import type { ChatListGroup, ChatListPayload, ChatListRoom, ChatTurn, LiveTurn, RoomMessage } from "@nouride/wire";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE, type MountedApp } from "./mount-harness.ts";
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
/** This browser's reader is Nouva's and Nox's, a chat with each: `ses_1` and `ses_2`. */
const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const LIST: ChatListPayload = {
  gone: [],
  agents: [{ agentId: "nouva", sessionId: "ses_1", at: NOW - 60_000, last: { from: "agent", name: "nouva", text: "the newest" }, working: false, helpers: 0 }],
  rooms: [],
  groups: [],
};

/** A room of the dashboard's, and a group on Telegram, each with Nouva in it. */
const ROOM = { gatewayId: "web:dashboard", chatId: "room_1", title: "Launch", createdAt: NOW - 7_200_000, members: [{ agentId: "nouva", addedAt: NOW - 7_200_000 }] };
const ROOM_ROW: ChatListRoom = { chatId: "room_1", title: "Launch", members: ["nouva"], at: NOW, last: { from: "agent", name: "nouva", text: "the newest" }, working: false, untagged: "nouva" };
const GROUP: ChatListGroup = { platform: "telegram", chatId: "-100", name: "Nouverse Office", agents: ["nouva"], sessions: [{ agentId: "nouva", sessionId: "ses_g1", gatewayId: "telegram:nouva" }], at: NOW, working: false, people: 1 };

const unreadLines = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-unread-line]")];
/** What this browser had read of the row before the page is opened, and what it has read of it now. */
const readTo = (at: number, row = "agent:nouva") => dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { [row]: at }, groups: 0 }));
const read = (row = "agent:nouva"): number => JSON.parse(dom.localStorage.getItem("nouride-chat-seen") ?? "{}").rows?.[row] ?? 0;
/** The conversation as the daemon answers for it: what is over, and what is at work there. */
const conversation = (turns: ChatTurn[], live: LiveTurn | null = null, list = LIST) => ({
  "/chat-list": { status: 200, body: list },
  "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns, events: [], messages: [] } },
  "/sessions/ses_1/live": { status: 200, body: { turn: live, jobs: [] } },
});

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
    // Under what was asked: the reader's own words are nothing new to them.
    expect(seen.before).toContain("question t3");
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

  test("what the daemon woke the agent for came with the answer: the line is over its note", async () => {
    readTo(LAST_SEEN);
    const woken: ChatTurn = { ...turn("t3", 60_000, "The port is done."), prompt: "A helper finished", system: true };
    answer(conversation([turn("t1", 3_600_000, "read an hour ago"), woken]));
    let after = "";
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => unreadLines(host).length === 1, 3_000, "the unread line");
      after = (host.textContent ?? "").split("1 new message")[1] ?? "";
    });
    expect(after).toStartWith("Nouride started this turn");
    expect(after).toContain("The port is done.");
  });

  test("a turn begun since on what was asked elsewhere, still at work: the line is over its agent, under the question", async () => {
    readTo(LAST_SEEN);
    const atWork = { ...turn("t2", 0, ""), status: "running", startedAt: NOW - 60_000, endedAt: undefined, cursor: 0, steps: [] } as unknown as LiveTurn;
    answer(conversation([turn("t1", 3_600_000, "read an hour ago")], atWork));
    let around: string[] = [];
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => unreadLines(host).length === 1, 3_000, "the unread line");
      around = (host.textContent ?? "").split("1 new message");
    });
    expect(around[0]).toContain("question t2");
    expect(around[1]).toStartWith("Nouva");
  });

  // Stopped before a word of it, by the person who then opened the conversation again: over their own message it said
  // "1 new message". The list dates such a row by what the person said, so that is as far as it had been read.
  for (const { what, reply, lines } of [
    { what: "a turn stopped before it said a word is no new message", reply: "", lines: 0 },
    { what: "one stopped with something said is", reply: "Once upon a time, there", lines: 1 },
  ]) {
    test(what, async () => {
      const began = NOW - 120_000;
      readTo(began);
      answer(conversation([turn("t1", 3_600_000, "read an hour ago"), { ...turn("t2", 90_000, reply), status: "cancelled", startedAt: began }]));
      let seen = -1;
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => host.textContent?.includes("question t2") === true && read() > began, 3_000, "the conversation, and its row marked read");
        seen = unreadLines(host).length;
      });
      expect(seen).toBe(lines);
    });
  }

  // Live in the sandbox: a message sent, the page opened again while the agent worked on it, and its answer came under
  // "1 new message", which stood over the person's own words.
  test("the answer to a turn that was at work when the conversation was opened again, on what the reader had sent, draws none", async () => {
    const began = NOW - 10_000;
    const before = [turn("t1", 3_600_000, "read an hour ago")];
    const atWork = { ...turn("t2", 0, ""), status: "running", startedAt: began, endedAt: undefined, cursor: 0, steps: [] } as unknown as LiveTurn;
    readTo(began);
    answer(conversation(before, atWork));
    const seen = { working: -1, answered: -1 };
    await renderPage("/chat/ses_1", async (host, app) => {
      await eventually(() => host.textContent?.includes("question t2") === true, 3_000, "the turn at work");
      seen.working = unreadLines(host).length;
      answer(conversation([...before, { ...turn("t2", 0, "answered just now"), startedAt: began, endedAt: NOW + 4_000 }]));
      await app.queryClient.invalidateQueries();
      await eventually(() => host.textContent?.includes("answered just now") === true, 6_000, "its answer");
      seen.answered = unreadLines(host).length;
    });
    expect(seen).toEqual({ working: 0, answered: 0 });
  });

  // The list is asked every few seconds. Opened again within them, the page drew the line over the message just sent.
  test("what is read in the open conversation marks its row at once, before the list has heard of it", async () => {
    const began = NOW - 1_000;
    readTo(NOW - 90_000);
    const before = [turn("t1", 3_600_000, "read an hour ago"), turn("t2", 90_000, "read too")];
    const atWork = { ...turn("t3", 0, ""), status: "running", startedAt: began, endedAt: undefined, cursor: 0, steps: [] } as unknown as LiveTurn;
    // As the list was before the message was sent, and is until it is asked again.
    const list = { ...LIST, agents: LIST.agents.map((one) => ({ ...one, at: NOW - 90_000 })) };
    answer(conversation(before, atWork, list));
    const seen = { sent: 0, answered: 0 };
    await renderPage("/chat/ses_1", async (host, app) => {
      await eventually(() => host.textContent?.includes("question t3") === true, 2_000, "the turn at work");
      await eventually(() => read() > NOW - 90_000, 500, "its row marked").catch(() => undefined);
      seen.sent = read();
      answer(conversation([...before, { ...turn("t3", 0, "answered just now"), startedAt: began, endedAt: NOW + 4_000 }], null, list));
      await app.queryClient.invalidateQueries({ queryKey: ["transcript", "ses_1"] });
      await eventually(() => host.textContent?.includes("answered just now") === true, 2_000, "its answer");
      await eventually(() => read() > began, 500, "its row marked").catch(() => undefined);
      seen.answered = read();
    });
    expect(seen).toEqual({ sent: began, answered: NOW + 4_000 });
  });

  // A row is the agent's newest conversation: a new chat with it takes the row over, and the page is told of it again.
  test("a new chat begun from the agent's last one is told which row it is too: what is read in it marks the row", async () => {
    const began = NOW - 500;
    readTo(NOW - 90_000);
    const at = NOW - 90_000;
    answer(conversation([turn("t1", 3_600_000, "read an hour ago")], null, { ...LIST, agents: LIST.agents.map((one) => ({ ...one, at })) }));
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_2", chatId: "web-2", messageId: "msg_1", agentId: "nouva" } } });
    let marked = 0;
    try {
      await renderPage("/chat/ses_1", async (host, app) => {
        await eventually(() => host.textContent?.includes("read an hour ago") === true, 2_000, "the last conversation");
        host.querySelector<HTMLElement>('a[aria-label^="New chat with"]')!.click();
        await eventually(() => app.location().endsWith("/chat"), 2_000, "a chat not begun");
        answer({
          "/chat-list": { status: 200, body: { ...LIST, agents: LIST.agents.map((one) => ({ ...one, sessionId: "ses_2", at })) } },
          "/sessions/ses_2/turns": { status: 200, body: { ...transcript, turns: [], events: [], messages: [] } },
          "/sessions/ses_2/notes": { status: 404, body: { error: "no notes" } },
          "/sessions/ses_2/live": { status: 200, body: { turn: { ...turn("t9", 0, ""), sessionId: "ses_2", status: "running", startedAt: began, endedAt: undefined, cursor: 0, steps: [] }, jobs: [] } },
        });
        type(host.querySelector("textarea")!, "question t9");
        const send = () => host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
        await eventually(() => send()?.disabled === false, 2_000, "send enabled");
        send()!.click();
        await eventually(() => app.location().endsWith("/chat/ses_2"), 2_000, "the new conversation");
        await eventually(() => read() > at, 1_500, "its row marked").catch(() => undefined);
        marked = read();
      });
    } finally {
      posted.restore();
    }
    expect(marked).toBe(began);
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

// Each went from an open chat to another and back, or to another page: within minutes, while the page still kept it.
describe("a conversation opened again as this page had kept it", () => {
  const READ = [turn("t1", 3_600_000, "read an hour ago"), turn("t2", 60_000, "read too")];
  const CAME: ChatTurn = { ...turn("t3", 0, "came while away"), startedAt: NOW + 1_000, endedAt: NOW + 4_000 };
  const line = (agentId: string, sessionId: string, at: number) => ({ ...LIST.agents[0]!, agentId, sessionId, at });
  const row = { ...ROOM_ROW, at: NOW - 60_000 };
  /** What is in all three: the chat with Nouva, the room, and the group, as the daemon has them now. */
  const world = (turns: ChatTurn[]) => {
    const at = turns.at(-1)!.endedAt!;
    const there = (more: object) => ({ status: 200, body: { ...transcript, events: [], messages: [], turns, ...more } });
    return {
      "/status": { status: 200, body: { ...STATUS, agents: [...STATUS.agents, { ...STATUS.agents[0]!, id: "nox" }] } },
      "/chat-list": { status: 200, body: { ...LIST, agents: [line("nouva", "ses_1", at), line("nox", "ses_2", NOW - 200_000)], rooms: [{ ...row, at }], groups: [{ ...GROUP, at }] } },
      "/sessions/ses_1/turns": there({}),
      "/sessions/ses_1/live": { status: 200, body: { turn: { ...turns.at(-1)!, cursor: 0, steps: [] }, jobs: [] } },
      "/sessions/ses_2/turns": there({ turns: [turn("n1", 200_000, "said by Nox")] }),
      "/sessions/ses_2/live": { status: 200, body: { turn: null, jobs: [] } },
      "/sessions/ses_2/notes": { status: 404, body: { error: "no notes" } },
      "/rooms/room_1": { status: 200, body: { room: ROOM } },
      "/rooms/room_1/turns": there({ session: null, room: ROOM }),
      "/rooms/room_1/live": { status: 200, body: { turns: [], jobs: [] } },
      "/sessions/ses_g1/turns": there({}),
    };
  };
  const link = (host: HTMLElement, to: string) => [...host.querySelectorAll<HTMLAnchorElement>("a")].find((one) => one.getAttribute("href")?.endsWith(to))!;
  /** Opened, read to its end, and left by a link of the page: what is said there until `back` is said while away. */
  async function away(host: HTMLElement, app: MountedApp, to: string): Promise<void> {
    await eventually(() => host.textContent?.includes("read too") === true && link(host, to) !== undefined, 3_000, "the conversation");
    link(host, to).click();
    await eventually(() => app.location().endsWith(to) && host.textContent?.includes("read too") === false, 3_000, "somewhere else");
  }

  for (const { what, at, row, to } of [
    { what: "a chat, back from another", at: "/chat/ses_1", row: "agent:nouva", to: "/chat/ses_2" },
    { what: "a chat, back from another page", at: "/chat/ses_1", row: "agent:nouva", to: "/work" },
    { what: "a room, back from a chat", at: "/chat/room/room_1", row: "room:room_1", to: "/chat/ses_2" },
    { what: "a group, back from another page", at: "/chat/group/telegram/-100", row: "group:telegram:-100", to: "/work" },
  ]) {
    test(`${what}: what came meanwhile is there, under the line`, async () => {
      readTo(NOW - 60_000, row);
      answer(world(READ));
      const seen = { before: -1, after: [] as (string | null)[], over: "" };
      await renderPage(at, async (host, app) => {
        await eventually(() => host.textContent?.includes("read too") === true, 3_000, "the conversation");
        seen.before = unreadLines(host).length;
        await away(host, app, to);
        answer(world([...READ, CAME]));
        app.back();
        await eventually(() => host.textContent?.includes("came while away") === true && read(row) > NOW, 3_000, "what came, and its row marked read");
        seen.after = unreadLines(host).map((one) => one.textContent);
        // Under what was asked, where the question stands with its answer: only what the agent said is new.
        const [above = "", under = ""] = (host.textContent ?? "").split("1 new message");
        seen.over = under.includes("came while away") && !under.includes("question t3") && !above.includes("came while away") ? "what came" : `${above.slice(-80)} | ${under.slice(0, 80)}`;
      });
      expect(seen).toEqual({ before: 0, after: ["1 new message"], over: "what came" });
    });
  }

  test("a message sent there before it has been read again is under no line", async () => {
    readTo(NOW - 60_000);
    answer(world(READ));
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_1", chatId: "web-1", messageId: "msg_1", agentId: "nouva" } } });
    let lines = -1;
    try {
      await renderPage("/chat/ses_1", async (host, app) => {
        await away(host, app, "/chat/ses_2");
        const sent = { ...CAME, messageId: "msg_1", prompt: "sent at once", reply: "", status: "running", endedAt: undefined, cursor: 0, steps: [] };
        // The read of it does not come back for as long as the test runs.
        answer({ ...world(READ), "/sessions/ses_1/turns": { status: 200, body: {}, hold: true } });
        app.back();
        await eventually(() => host.textContent?.includes("read too") === true, 3_000, "the conversation as it was kept");
        type(host.querySelector("textarea")!, "sent at once");
        const send = () => host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
        await eventually(() => send()?.disabled === false, 2_000, "send enabled");
        answer({ ...world(READ), "/sessions/ses_1/turns": { status: 200, body: {}, hold: true }, "/sessions/ses_1/live": { status: 200, body: { turn: sent, jobs: [] } } });
        send()!.click();
        await eventually(() => read() === CAME.startedAt, 3_000, "its turn at work, and the row marked");
        lines = unreadLines(host).length;
      });
    } finally {
      posted.restore();
    }
    expect(lines).toBe(0);
  });
});

describe("in a group on a chat app, read here", () => {
  const ROW = "group:telegram:-100";
  const groups = (at: number): ChatListPayload => ({
    ...LIST,
    groups: [{ ...GROUP, at }],
  });
  const inGroup = <T extends ChatTurn>(one: T): T => ({ ...one, sessionId: "ses_g1", chatId: "-100" });
  const group = (turns: ChatTurn[], at: number, messages: RoomMessage[] = []) => ({ "/chat-list": { status: 200, body: groups(at) }, "/sessions/ses_g1/turns": { status: 200, body: { ...transcript, turns: turns.map(inGroup), events: [], messages } } });
  const BEFORE = turn("t1", 3_600_000, "read an hour ago");

  for (const { what, reply, lines } of [
    { what: "what an agent answered since is under the line", reply: "Deployed to the box.", lines: 1 },
    { what: "a turn stopped before it said a word is not", reply: "", lines: 0 },
  ]) {
    test(what, async () => {
      readTo(NOW - 120_000, ROW);
      answer(group([BEFORE, { ...turn("t2", 90_000, reply), status: reply ? "done" : "cancelled" }], NOW - 60_000));
      let seen = -1;
      await renderPage("/chat/group/telegram/-100", async (host) => {
        await eventually(() => host.textContent?.includes("question t2") === true && read(ROW) > NOW - 120_000, 3_000, "the group, and its row marked read");
        seen = unreadLines(host).length;
      });
      expect(seen).toBe(lines);
    });
  }

  test("what a person said there since is not, and a turn at work since is", async () => {
    const said = (id: string, text: string, ago: number): RoomMessage => ({ id, gatewayId: "telegram:nouva", chatId: "-100", senderId: "902", senderName: "Rani", text, at: NOW - ago });
    const messages = [said("m1", "question t1", 3_606_000), said("m2", "thanks everyone", 90_000)];
    const seen = { person: -1, atWork: [] as string[], above: false };
    readTo(NOW - 120_000, ROW);
    answer(group([BEFORE], NOW - 90_000, messages));
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await eventually(() => host.textContent?.includes("thanks everyone") === true && read(ROW) > NOW - 120_000, 3_000, "the group, and its row marked read");
      seen.person = unreadLines(host).length;
    });
    readTo(NOW - 120_000, ROW);
    const list = groups(NOW - 60_000);
    answer({
      ...group([BEFORE], NOW - 60_000, [...messages, said("m3", "question t2", 61_000)]),
      "/chat-list": { status: 200, body: { ...list, groups: list.groups.map((one) => ({ ...one, working: true })) } },
      "/sessions/ses_g1/live": { status: 200, body: { turn: { ...inGroup(turn("t2", 0, "")), status: "running", startedAt: NOW - 60_000, endedAt: undefined, cursor: 0, steps: [] }, jobs: [] } },
    });
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await eventually(() => host.textContent?.includes("question t2") === true && read(ROW) > NOW - 120_000, 3_000, "the turn at work, and the row marked read");
      seen.atWork = unreadLines(host).map((one) => one.textContent ?? "");
      seen.above = (host.textContent ?? "").split("1 new message")[0]?.includes("thanks everyone") === true;
    });
    // Counted by what agents said, and drawn under what the person had said before the one at work.
    expect(seen).toEqual({ person: 0, atWork: ["1 new message"], above: true });
  });

  test("an answer that comes while it is open is read as it comes: no line over it, and the row marked at once", async () => {
    readTo(NOW - 60_000, ROW);
    answer(group([BEFORE], NOW - 60_000));
    const seen = { lines: -1, read: 0 };
    await renderPage("/chat/group/telegram/-100", async (host, app) => {
      await eventually(() => host.textContent?.includes("read an hour ago") === true, 3_000, "the group");
      answer(group([BEFORE, { ...turn("t2", 0, "Deployed just now."), startedAt: NOW + 1_000, endedAt: NOW + 4_000 }], NOW - 60_000));
      await app.queryClient.invalidateQueries();
      await eventually(() => host.textContent?.includes("Deployed just now.") === true, 3_000, "the new answer");
      await eventually(() => read(ROW) > NOW, 500, "its row marked").catch(() => undefined);
      Object.assign(seen, { lines: unreadLines(host).length, read: read(ROW) });
    });
    expect(seen).toEqual({ lines: 0, read: NOW + 4_000 });
  });
});
