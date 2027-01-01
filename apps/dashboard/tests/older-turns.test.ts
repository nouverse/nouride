/**
 * The older part of a conversation put before the newest one its page opened on (`commons/lib/older-turns.ts`): each turn,
 * line and notice once, the newest part's word for what is in both, and read again before the two no longer meet.
 */

import { afterEach, expect, test } from "bun:test";
import type { ChatEvent, ChatTurn, RoomMessage, Transcript } from "@nouride/wire";
import { partsOf } from "@/commons/lib/chat-parts";
import { isOutrun, withOlder } from "@/commons/lib/older-turns";

const turn = (at: number, reply = `answered ${at}`): ChatTurn => ({ id: `t${at}`, agentId: "nouva", chatId: "c", status: "done", prompt: `asked ${at}`, reply, toolCalls: 0, startedAt: at, endedAt: at + 1, steps: [] });
const line = (at: number, id = `m${at}`) => ({ id, at, text: id, senderId: "u", gatewayId: "web", chatId: "c" }) as RoomMessage;
const notice = (at: number) => ({ id: `e${at}`, at, kind: "note", text: `at ${at}` }) as unknown as ChatEvent;
const some = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, n) => from + n);
const transcript = (more: Partial<Transcript>): Transcript => ({ session: null, earlier: [], turns: [], events: [], messages: [], ...more });

const OLDER = transcript({ earlier: [{ role: "user", content: "before the log", timestamp: 1 }], turns: some(10, 50).map((at) => turn(at, "as it was")), events: [notice(45), notice(12)] });

test("what is older comes before the newest part, and what both have is the newest part's", () => {
  const newest = transcript({ turns: some(30, 52).map((at) => turn(at)), events: [notice(51), notice(45)], more: 30, made: [] });
  const whole = withOlder(newest, OLDER);
  expect(whole.turns.map((one) => one.startedAt)).toEqual(some(10, 52));
  expect(whole.turns.filter((one) => one.reply === "as it was").map((one) => one.startedAt)).toEqual(some(10, 29));
  expect(whole.events!.map((one) => one.at)).toEqual([51, 45, 12]);
  expect(whole.earlier).toEqual(OLDER.earlier);
  // It is all there now: nothing is left out, and nothing is counted beside its turns.
  expect([whole.more, whole.made]).toEqual([undefined, undefined]);
});

test("a turn that is in neither part's place is not lost: two agents asked in one message, the cut between them", () => {
  // Both were asked at 30. The one that began at 31 was one too many, and the newest part begins with the message.
  const messages = [line(30), line(40)];
  const newest = transcript({ turns: [turn(32), turn(41)], messages, more: 30 });
  const older = transcript({ turns: [turn(20), turn(31), turn(32), turn(41)], messages: [line(19), ...messages] });
  const whole = withOlder(newest, older);
  expect(whole.turns.map((one) => one.startedAt)).toEqual([20, 31, 32, 41]);
  expect(whole.messages!.map((one) => one.at)).toEqual([19, 30, 40]);
});

test("a turn that is gone from the newest part since is not drawn from the older one", () => {
  const newest = transcript({ turns: [turn(40), turn(42)], more: 40 });
  expect(withOlder(newest, transcript({ turns: some(38, 42).map((at) => turn(at)) })).turns.map((one) => one.startedAt)).toEqual([38, 39, 40, 42]);
});

test("a line kept in the newest part from long before it is drawn once", () => {
  const newest = transcript({ turns: [turn(50)], messages: [line(5), line(50)], more: 49 });
  const older = transcript({ turns: [turn(20), turn(50)], messages: [line(5), line(19), line(50)] });
  expect(withOlder(newest, older).messages!.map((one) => one.at).sort((a, b) => a - b)).toEqual([5, 19, 50]);
});

test("where people only talk, the lines are put together by themselves", () => {
  const older = transcript({ turns: [turn(3)], messages: some(1, 400).map((at) => line(at)) });
  const whole = withOlder(transcript({ messages: some(281, 400).map((at) => line(at)), more: 281 }), older);
  expect(whole.messages).toHaveLength(400);
  expect(whole.turns.map((one) => one.startedAt)).toEqual([3]);
});

test("a conversation that is all there, or whose older part was not read, is the answer itself", () => {
  const whole = transcript({ turns: [turn(1)] });
  expect(withOlder(whole, OLDER)).toBe(whole);
  const part = transcript({ turns: [turn(30)], more: 30 });
  expect(withOlder(part, undefined)).toBe(part);
});

test("drawn again with nothing new, it is the same lists: a new one each time reads as a change", () => {
  const newest = transcript({ turns: [turn(30)], more: 30 });
  expect(withOlder(newest, OLDER)).toBe(withOlder(newest, OLDER));
  expect(withOlder(newest, { ...OLDER })).not.toBe(withOlder(newest, OLDER));
});

test("the older part is read again while the two still meet", () => {
  const after = (came: number) => transcript({ turns: some(21 + came, 50 + came).map((at) => turn(at)), more: 21 + came });
  expect(isOutrun(after(20), OLDER)).toBe(false);
  expect(isOutrun(after(21), OLDER)).toBe(true);
  const room = transcript({ messages: some(1, 400).map((at) => line(at)) });
  const talk = (came: number) => transcript({ messages: some(281 + came, 400 + came).map((at) => line(at)), more: 281 + came });
  expect(isOutrun(talk(80), room)).toBe(false);
  expect(isOutrun(talk(81), room)).toBe(true);
});

const real = globalThis.fetch;
afterEach(() => void (globalThis.fetch = real));

test("a conversation is asked for where the one request of an opening has it, and its older part as a whole", async () => {
  const asked: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    asked.push(String(input));
    return Response.json(OLDER);
  }) as unknown as typeof fetch;
  const { api } = await import("@/commons/lib/api");
  await api.transcript("ses/1");
  await api.roomTurns("room 1");
  expect(asked).toEqual([partsOf({ sessionId: "ses/1" })[0].path, partsOf({ roomChatId: "room 1" })[0].path]);
  await api.olderTurns({ sessionId: "ses/1" });
  await api.olderTurns({ roomChatId: "room 1" });
  expect(asked.slice(2)).toEqual(["/api/control/sessions/ses%2F1/turns?steps=fold", "/api/control/rooms/room%201/turns?steps=fold"]);
});
