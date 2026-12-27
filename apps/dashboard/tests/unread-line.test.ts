import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatTurn, TurnAttachment } from "@nouride/wire";
import { turnMarked } from "../src/commons/lib/stream-marks.ts";
import { newBelow, newWords, nextReadMark, openingOf, unreadFrom } from "../src/commons/lib/unread-line.ts";
import { ToNewest } from "../src/commons/components/chat/ToNewest.tsx";

const agent = (at: number) => ({ fromAgent: true, at });
const person = (at: number) => ({ fromAgent: false, at });

describe("where the unread part of a conversation begins", () => {
  test("over the first thing an agent said after the last seen, counting what agents said from there", () => {
    expect(unreadFrom([agent(10), person(20), agent(30), person(40), agent(50)], 25)).toEqual({ index: 2, count: 2 });
  });

  test("a person's message after the last seen does not open it, and is not counted", () => {
    expect(unreadFrom([agent(10), person(30), agent(40)], 25)).toEqual({ index: 2, count: 1 });
  });

  test("everything read: none; nothing known of what was seen: none", () => {
    expect(unreadFrom([agent(10), agent(20)], 25)).toBeNull();
    expect(unreadFrom([agent(10), agent(30)], undefined)).toBeNull();
  });

  test("nothing read before it: no line over the first message, and still the count", () => {
    expect(unreadFrom([agent(30), agent(40)], 25)).toEqual({ index: null, count: 2 });
  });

  test("a new conversation that opens with a notice, not an agent's words: still nothing read before it, so no line over the person's first message", () => {
    // The daemon's notice of a credential taken out of the first message comes before the turn it belongs to.
    expect(unreadFrom([person(30), agent(40)], 25)).toEqual({ index: null, count: 1 });
    // The same notice in a conversation read before: the line is drawn, over the first answer after it.
    expect(unreadFrom([agent(10), person(30), agent(40)], 25)).toEqual({ index: 2, count: 1 });
  });
});

describe("what comes while a conversation is open is read as it comes", () => {
  /** A turn: begun when the person sent it, said when its answer ended. */
  const turn = (began: number, said: number) => ({ fromAgent: true, at: said, began });

  test("a message sent in a conversation opened again draws no line over it, while it is answered or after", () => {
    // Read to its end (last seen 25), opened with its two turns there; then the reader sends one at 60.
    const opening = openingOf(null, { scope: "ses_1", loaded: true, entries: [turn(5, 10), turn(15, 20)] });
    expect(opening).toEqual({ scope: "ses_1", newest: 15, said: 20 });
    expect(unreadFrom([turn(5, 10), turn(15, 20), turn(60, 60)], 25, opening!)).toBeNull();
    expect(unreadFrom([turn(5, 10), turn(15, 20), turn(60, 95)], 25, opening!)).toBeNull();
    // Without the opening, which is how it was read: a line over the reader's own message.
    expect(unreadFrom([turn(5, 10), turn(15, 20), turn(60, 95)], 25)).toEqual({ index: 2, count: 1 });
  });

  test("what came while the reader was away is still unread, counted without what comes after the opening", () => {
    const entries = [turn(5, 10), turn(30, 40), turn(45, 50)];
    const opening = openingOf(null, { scope: "ses_1", loaded: true, entries });
    expect(unreadFrom([...entries, turn(60, 95)], 25, opening!)).toEqual({ index: 1, count: 2 });
    // A turn still running when it was opened, begun while the reader was away, was there: its answer, ending after, is
    // part of what is unread.
    const atWork = openingOf(null, { scope: "ses_1", loaded: true, entries: [turn(5, 10), turn(30, 30)] });
    expect(unreadFrom([turn(5, 10), turn(30, 30)], 25, atWork!)).toEqual({ index: 1, count: 1 });
    expect(unreadFrom([turn(5, 10), turn(30, 70)], 25, atWork!)).toEqual({ index: 1, count: 1 });
  });

  // Sent a message, reloaded the page while the agent worked, and watched the answer come under "1 new message".
  test("a conversation opened again while the agent works on what the reader sent: its answer, coming while it is open, is read as it comes", () => {
    const entries = [turn(5, 10), turn(30, 30)];
    // Last seen as the turn began: the reader was there.
    const opening = openingOf(null, { scope: "ses_1", loaded: true, entries });
    expect(opening).toEqual({ scope: "ses_1", newest: 30, said: 30 });
    expect(unreadFrom(entries, 30, opening!)).toBeNull();
    expect(unreadFrom([turn(5, 10), turn(30, 70)], 30, opening!)).toBeNull();
    // In a room: the one that had answered while the reader was away is unread, the one still at work since before is not.
    const room = [turn(28, 28), turn(29, 50)];
    const opened = openingOf(null, { scope: "room_1", loaded: true, entries: [turn(5, 10), ...room] });
    expect(unreadFrom([turn(5, 10), turn(28, 90), turn(29, 50)], 40, opened!)).toEqual({ index: 2, count: 1 });
  });

  test("the opening is taken once the entries are loaded, kept while the same conversation is open, and taken again for another", () => {
    expect(openingOf(null, { scope: "ses_1", loaded: false, entries: [] })).toBeNull();
    const first = openingOf(null, { scope: "ses_1", loaded: true, entries: [turn(5, 10)] })!;
    expect(openingOf(first, { scope: "ses_1", loaded: true, entries: [turn(5, 10), turn(60, 95)] })).toBe(first);
    expect(openingOf(first, { scope: "ses_2", loaded: true, entries: [turn(70, 80)] })).toEqual({ scope: "ses_2", newest: 70, said: 80 });
    // Opened empty: nothing was there, so nothing that comes is unread.
    const empty = openingOf(null, { scope: "ses_3", loaded: true, entries: [] })!;
    expect(unreadFrom([turn(60, 95)], 25, empty)).toBeNull();
  });
});

describe("what a turn is to read", () => {
  const over = (more: Partial<ChatTurn>): ChatTurn => ({ id: "t1", agentId: "nouva", chatId: "web-1", sessionId: "ses_1", status: "done", prompt: "a story, please", reply: "", toolCalls: 0, startedAt: 30, endedAt: 70, steps: [], ...more });

  test("its answer, by when it came: its words, a question with choices, the files it sent, or why there is none", () => {
    const answered = { at: 30, fromAgent: true, saidAt: 70 };
    expect(turnMarked(over({ reply: "Once upon a time." }), 30, false)).toEqual(answered);
    expect(turnMarked(over({ status: "cancelled", reply: "Once upon" }), 30, false)).toEqual(answered);
    expect(turnMarked(over({ question: { text: "Which one?", choices: ["This", "That"] } }), 30, false)).toEqual(answered);
    expect(turnMarked(over({ attachments: [{ name: "story.pdf", direction: "out" } as TurnAttachment] }), 30, false)).toEqual(answered);
    expect(turnMarked(over({ status: "failed", error: "the model is not responding" }), 30, false)).toEqual(answered);
    // Drawn above the turn that asked for it: its place is that one's, its words came when they came.
    expect(turnMarked(over({ reply: "Asked and answered." }), 20, false)).toEqual({ at: 20, fromAgent: true, saidAt: 70 });
  });

  test("nothing, where it ended with nothing said: stopped before a word, or a check with nothing to report", () => {
    const nothing = { at: 30, fromAgent: false, saidAt: 70 };
    expect(turnMarked(over({ status: "cancelled" }), 30, false)).toEqual(nothing);
    expect(turnMarked(over({ reply: "<think>nothing to say</think>" }), 30, false)).toEqual(nothing);
    // What the person sent with it is not the agent's.
    expect(turnMarked(over({ status: "cancelled", attachments: [{ name: "photo.jpg", direction: "in" } as TurnAttachment] }), 30, false)).toEqual(nothing);
  });

  test("one at work, from where it began, whatever it has said so far", () => {
    expect(turnMarked({ ...over({}), status: "running", endedAt: undefined } as unknown as ChatTurn, 30, true)).toEqual({ at: 30, fromAgent: true, saidAt: 30 });
  });
});

describe("the count on the way to the newest", () => {
  test("said on the button, and in what it is called; without one, the arrow alone", () => {
    const counted = renderToStaticMarkup(createElement(ToNewest, { onPress: () => {}, count: 3 }));
    expect(counted).toContain('aria-label="Go to the newest message, 3 new messages"');
    expect(counted).toContain('<span data-new-count="">3</span>');
    const plain = renderToStaticMarkup(createElement(ToNewest, { onPress: () => {} }));
    expect(plain).toContain('aria-label="Go to the newest message"');
    expect(plain).not.toContain("data-new-count");
    expect(newWords(1)).toBe("1 new message");
  });
});

describe("the count on the button counts only what came below the reader", () => {
  const scope = "ses_1";
  const opened = [agent(10), person(20), agent(30)];

  test("what was there while the reader was at the end is read, however much came since the conversation was opened", () => {
    // Open all day: each answer came while the reader was at the end.
    let mark = nextReadMark(null, { scope, away: false, entries: opened });
    const allDay = [...opened, ...Array.from({ length: 39 }, (_, index) => agent(100 + index))];
    mark = nextReadMark(mark, { scope, away: false, entries: allDay });
    // Then they scroll up to read an answer again: nothing below is new.
    mark = nextReadMark(mark, { scope, away: true, entries: allDay });
    expect(newBelow(allDay, mark)).toBe(0);
  });

  test("an answer that comes while the reader is up the conversation is counted, and read once they are back at the end", () => {
    let mark = nextReadMark(null, { scope, away: false, entries: opened });
    mark = nextReadMark(mark, { scope, away: true, entries: opened });
    const more = [...opened, person(40), agent(50), agent(60)];
    mark = nextReadMark(mark, { scope, away: true, entries: more });
    expect(newBelow(more, mark)).toBe(2);
    mark = nextReadMark(mark, { scope, away: false, entries: more });
    expect(newBelow(more, mark)).toBe(0);
  });

  test("another conversation is not read by this one's mark", () => {
    const mark = nextReadMark(null, { scope, away: false, entries: [agent(500)] });
    const other = nextReadMark(mark, { scope: "ses_2", away: true, entries: [agent(30)] });
    expect(other).toBeNull();
    expect(newBelow([agent(30)], other)).toBe(0);
  });
});
