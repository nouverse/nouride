/**
 * A Telegram group that becomes a supergroup: another id, and message numbers that begin at 1 again. Telegram tells
 * each bot twice, refuses what is sent to the old id, and finds an old message by the old id alone: what it was seen to
 * do with two bots in one group is what these tests answer with.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { MovedChats, type OutboundMessage } from "@nouride/shared";
import { createGateways } from "../src/index.ts";
import { ME, startedTelegram, type ApiAnswer, type ApiCall } from "./telegram-harness.ts";

const OLD = "-5100";
const NEW = "-1006000";

const restores: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const restore of restores.splice(0)) await restore();
});

/** Telegram after the move: by the old id nothing new is sent, and what was sent is in the chat it went to. */
const afterTheMove = (call: ApiCall): ApiAnswer => {
  if (!call.method.startsWith("send")) return { result: call.method === "getChat" ? { id: Number(call.payload.chat_id), type: "supergroup", title: `title of ${String(call.payload.chat_id)}` } : true };
  if (String(call.payload.chat_id) === OLD) return { refused: { code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: Number(NEW) } } };
  const sent = { message_id: 9, date: 0, chat: { id: Number(call.payload.chat_id), type: "supergroup" } };
  return { result: call.method === "sendChatAction" ? true : call.method === "sendMediaGroup" ? [sent, { ...sent, message_id: 10 }] : sent };
};

async function started(chats = new MovedChats(), answer = afterTheMove) {
  const t = await startedTelegram(answer, chats);
  restores.push(t.restore);
  return { ...t, chats, send: (msg: Partial<OutboundMessage>) => t.gateway.send({ gatewayId: t.gateway.id, chatId: OLD, text: "hi", ...msg }) };
}

/** Telegram's own two words for the move, each as its own message. */
const cameFrom = { message: { message_id: 1, date: 2, chat: { id: Number(NEW), type: "supergroup", title: "Home" }, from: { id: 1087968824, is_bot: true, first_name: "Group", username: "GroupAnonymousBot" }, migrate_from_chat_id: Number(OLD) } };
const wentTo = { message: { message_id: 88, date: 2, chat: { id: Number(OLD), type: "group", title: "Home" }, from: { id: 9, is_bot: false, first_name: "Ann" }, migrate_to_chat_id: Number(NEW) } };
const said = (over: Record<string, unknown> = {}) => ({ message: { message_id: 5, date: 3, chat: { id: Number(NEW), type: "supergroup", title: "Home" }, from: { id: 9, is_bot: false, first_name: "Ann" }, text: "halo", ...over } });
const pressed = (chat: Record<string, unknown>, message_id: number) => ({ callback_query: { id: "q", chat_instance: "c", from: { id: 9, is_bot: false, first_name: "Ann" }, data: "ap:yes", message: { message_id, date: 1, chat, text: "May I?" } } });

describe("the word for the move", () => {
  test("is taken from either of Telegram's two messages, once, and is nobody's message to answer", async () => {
    for (const order of [[cameFrom, wentTo], [wentTo, cameFrom], [wentTo], [cameFrom]]) {
      const kept: string[] = [];
      const t = await started(new MovedChats([], (from, to) => (kept.push(`${from} ${to}`), from)));
      for (const word of order) await t.update(word);
      expect(kept).toEqual([`${OLD} ${NEW}`]);
      expect(t.envelopes).toEqual([]);
    }
  });

  test("is one for all the bots of the group", async () => {
    const kept: string[] = [];
    const chats = new MovedChats([], (from, to) => (kept.push(`${from} ${to}`), from));
    const first = await started(chats);
    await first.update(cameFrom);
    const second = await started(chats);
    await second.update(cameFrom);
    await second.update(wentTo);
    await first.update(wentTo);
    expect(kept).toEqual([`${OLD} ${NEW}`]);
    await second.update(said());
    expect(second.envelopes[0]?.chatId).toBe(OLD);
  });

  test("is kept by whoever makes the connections: each of Telegram's is made with that one list", async () => {
    const asked: string[] = [];
    const chats = new MovedChats([{ from: OLD, to: NEW, knownAs: OLD }]);
    const instance = (name: string) => ({ id: `telegram:${name}`, platform: "telegram" as const, name, enabled: true, tokenSecret: "bot" });
    const made = await createGateways([instance("one"), instance("two")], () => "1:a", undefined, (platform) => (asked.push(platform), chats));
    expect(asked).toEqual(["telegram", "telegram"]);
    for (const gateway of made.values()) expect([gateway.otherChatId?.(OLD), gateway.otherChatId?.(NEW), gateway.otherChatId?.("-7")]).toEqual([NEW, NEW, undefined]);
  });

  test("is read in the refusal of a send where Telegram's messages never came, and the send arrives", async () => {
    const t = await started();
    expect(await t.send({ text: "late" })).toEqual([`${NEW}~9`]);
    expect(t.called("sendMessage").map((call) => call.payload.chat_id)).toEqual([OLD, NEW]);
    await t.send({ text: "again" });
    // Known from then on: nothing is sent to the old id to be refused once more.
    expect(t.called("sendMessage").map((call) => call.payload.chat_id)).toEqual([OLD, NEW, NEW]);
    await t.update(said());
    expect(t.envelopes[0]?.chatId).toBe(OLD);
  });
});

describe("a group that moved, until the daemon starts again", () => {
  test("is the chat it was, and a message of the new one says which chat its number is of", async () => {
    const t = await started();
    await t.update(cameFrom);
    await t.update(said({ reply_to_message: { message_id: 3, date: 2, chat: { id: Number(NEW), type: "supergroup" }, from: { id: 8, is_bot: false, first_name: "Bo" }, text: "what Bo said" } }));
    expect(t.envelopes[0]).toMatchObject({ chatId: OLD, id: `${NEW}~5`, replyTo: `${NEW}~3`, chatType: "group" });
    await t.update({ edited_message: { ...said({ text: "halo semua" }).message, edit_date: 4 } });
    expect(t.envelopes[1]).toMatchObject({ chatId: OLD, id: `${NEW}~5:edited:4000`, edit: { of: `${NEW}~5` } });
    // One that was still on its way from the old chat keeps its own number.
    await t.update(said({ chat: { id: Number(OLD), type: "group" } }));
    expect(t.envelopes[2]).toMatchObject({ chatId: OLD, id: "5" });
  });

  test("everything sent to it goes where it is now: words, a file, an album, typing, its title", async () => {
    const t = await started();
    await t.update(cameFrom);
    const picture = { type: "image" as const, mimeType: "image/png", buffer: new Uint8Array([1]), filename: "a.png" };
    expect(await t.send({ text: "hi" })).toEqual([`${NEW}~9`]);
    expect(await t.send({ text: "", attachments: [picture] })).toEqual([`${NEW}~9`]);
    expect(await t.send({ text: "", attachments: [picture, picture], together: true })).toEqual([`${NEW}~9`, `${NEW}~10`]);
    await t.gateway.setTyping(OLD);
    expect(await t.gateway.roomTitle(OLD)).toBe(`title of ${NEW}`);
    expect(new Set(t.calls.map((call) => String(call.payload.chat_id)))).toEqual(new Set([NEW]));
    expect(t.calls.map((call) => call.method)).toEqual(["sendMessage", "sendPhoto", "sendMediaGroup", "sendChatAction", "getChat"]);
  });

  test("an answer quotes the message it answers, wherever that is", async () => {
    const t = await started();
    await t.update(cameFrom);
    await t.send({ replyTo: "773" });
    await t.send({ replyTo: `${NEW}~5` });
    await t.send({ replyTo: "msg_internal" });
    expect(t.called("sendMessage").map((call) => call.payload.reply_parameters)).toEqual([
      // By the number alone Telegram would look in the new chat, where 773 is another message or none.
      { message_id: 773, chat_id: OLD, allow_sending_without_reply: true },
      { message_id: 5, allow_sending_without_reply: true },
      undefined,
    ]);
  });

  test("a button under an old message and one under a new message are each pressed, and settled where they are", async () => {
    const t = await started();
    await t.update(cameFrom);
    const presses: { chatId: string; messageId: string }[] = [];
    t.gateway.onPress(async (press) => (presses.push({ chatId: press.chatId, messageId: press.messageId }), { settled: "Allowed." }));
    await t.update(pressed({ id: Number(OLD), type: "group" }, 7));
    await t.update(pressed({ id: Number(NEW), type: "supergroup" }, 7));
    expect(presses).toEqual([
      { chatId: OLD, messageId: "7" },
      { chatId: OLD, messageId: `${NEW}~7` },
    ]);
    expect(t.called("editMessageText").map(({ payload }) => [String(payload.chat_id), payload.message_id])).toEqual([[OLD, 7], [NEW, 7]]);
    // The id a send answered with is the one the same message is pressed and edited by.
    const [id] = await t.send({ text: "working" });
    await t.gateway.editMessage(OLD, id!, "done");
    const edit = t.called("editMessageText").at(-1)!.payload;
    expect([String(edit.chat_id), edit.message_id]).toEqual([NEW, 9]);
  });
});

describe("a group that moved, once everything kept of it did too", () => {
  const moved = () => new MovedChats([{ from: OLD, to: NEW, knownAs: NEW }]);

  test("goes by its new id, and a message of the old chat by both", async () => {
    const t = await started(moved());
    await t.update(said());
    expect(t.envelopes[0]).toMatchObject({ chatId: NEW, id: "5" });
    expect(await t.send({ chatId: NEW, replyTo: "5" })).toEqual(["9"]);
    await t.send({ chatId: NEW, replyTo: `${OLD}~773` });
    // What still names the old id arrives too, and the number says which chat it is of.
    expect(await t.send({ chatId: OLD })).toEqual([`${NEW}~9`]);
    expect(t.called("sendMessage").map((call) => [call.payload.chat_id, call.payload.reply_parameters])).toEqual([
      [NEW, { message_id: 5, allow_sending_without_reply: true }],
      [NEW, { message_id: 773, chat_id: OLD, allow_sending_without_reply: true }],
      [NEW, undefined],
    ]);
  });

  test("an old message's button still says which message it is under", async () => {
    const t = await started(moved());
    const presses: unknown[] = [];
    t.gateway.onPress(async (press) => (presses.push([press.chatId, press.messageId]), { settled: "Allowed." }));
    await t.update(pressed({ id: Number(OLD), type: "group" }, 7));
    expect(presses).toEqual([[NEW, `${OLD}~7`]]);
    const edit = t.called("editMessageText")[0]!.payload;
    expect([String(edit.chat_id), edit.message_id]).toEqual([OLD, 7]);
  });
});

describe("what did not move", () => {
  test("a topic of the new group is a conversation of its own, by the id it keeps", async () => {
    const t = await started();
    await t.update(cameFrom);
    await t.update(said({ message_thread_id: 45, is_topic_message: true }));
    expect(t.envelopes[0]).toMatchObject({ chatId: `${NEW}:45`, id: "5" });
    const answer = (call: ApiCall): ApiAnswer => ({ result: { message_id: 9, date: 0, chat: { id: Number(call.payload.chat_id), type: "supergroup" }, message_thread_id: 45, is_topic_message: true } });
    const topic = await started(t.chats, answer);
    expect(await topic.send({ chatId: `${NEW}:45`, replyTo: "5" })).toEqual(["9"]);
    expect(topic.called("sendMessage")[0]?.payload).toMatchObject({ chat_id: NEW, message_thread_id: 45, reply_parameters: { message_id: 5 } });
  });

  test("another chat, and a refusal that names no new id, are as they were", async () => {
    const gone: ApiAnswer = { refused: { code: 403, description: "Forbidden: bot was kicked from the group chat" } };
    const t = await started(new MovedChats(), (call) => (String(call.payload.chat_id) === "-7" ? gone : afterTheMove(call)));
    await t.update(cameFrom);
    await t.update(said({ chat: { id: 42, type: "private" } }));
    expect(t.envelopes[0]).toMatchObject({ chatId: "42", id: "5" });
    await t.send({ chatId: "42", replyTo: "5" });
    expect(t.called("sendMessage")[0]?.payload).toMatchObject({ chat_id: "42", reply_parameters: { message_id: 5, allow_sending_without_reply: true } });
    await expect(t.send({ chatId: "-7" })).rejects.toThrow("bot was kicked");
    expect(t.called("sendMessage")).toHaveLength(2);
    expect(t.envelopes.some((envelope) => envelope.senderId === String(ME.id))).toBe(false);
  });
});
