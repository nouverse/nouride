/**
 * Buttons on Telegram: an inline keyboard under the last part of a message, a press on one — a `callback_query`,
 * asked for by the poll — handed to the engine and always answered, and a message settled with its keyboard taken away.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ButtonPress, MessageButton, PressAnswer } from "@nouride/shared";
import { pollingOptions } from "../src/channels/telegram/gateway.ts";
import { startedTelegram, type ApiAnswer, type ApiCall } from "./telegram-harness.ts";
import { eventually } from "./wait.ts";

const restores: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const restore of restores.splice(0)) await restore();
});

async function started(answer?: (call: ApiCall) => ApiAnswer) {
  const t = await startedTelegram(answer);
  restores.push(t.restore);
  return t;
}

/** Telegram has been told about `count` presses — the adapter answers each after the engine has, not as it arrives. */
const answered = (t: Awaited<ReturnType<typeof started>>, count: number, edits = 0) =>
  eventually(() => t.called("answerCallbackQuery").length === count && t.called("editMessageText").length === edits, 2_000, "the press answered");

const BUTTONS: MessageButton[] = [
  { label: "Approve", data: "approval:once:apr_1", style: "positive" },
  { label: "Deny", data: "approval:deny:apr_1", style: "negative" },
];
const KEYBOARD = { inline_keyboard: [[{ text: "Approve", callback_data: "approval:once:apr_1" }, { text: "Deny", callback_data: "approval:deny:apr_1" }]] };

/** A press on message 7 in chat 42, as a poll delivers it. */
const pressing = (over: Record<string, unknown> = {}) => ({
  callback_query: {
    id: "cq1",
    chat_instance: "ci",
    from: { id: 9, is_bot: false, first_name: "Ann" },
    data: "approval:once:apr_1",
    message: { message_id: 7, date: 1_700_000_000, chat: { id: 42, type: "private" }, text: "approve?" },
    ...over,
  },
});

describe("a message with buttons", () => {
  test("carries them as an inline keyboard — on its last part only; the adapter says it can (`Gateway.buttons`)", async () => {
    const t = await started();
    expect(t.gateway.buttons).toBe(true);
    await t.gateway.send({ gatewayId: "telegram:main", chatId: "42", text: "approve?", buttons: BUTTONS });
    expect(t.called("sendMessage").map((call) => call.payload.reply_markup)).toEqual([KEYBOARD]);

    // Another chat, so Telegram's pace of one message a second in a chat waits only between this one's own parts.
    await t.gateway.send({ gatewayId: "telegram:main", chatId: "43", text: `${"a".repeat(4_000)}\n\n${"b".repeat(1_000)}`, buttons: BUTTONS });
    const parts = t.called("sendMessage").slice(1);
    expect(parts).toHaveLength(2);
    expect(parts.map((call) => call.payload.reply_markup)).toEqual([undefined, KEYBOARD]);
  });

  test("draws them eight to a row: a list's twenty numbers are three rows, an answer's two are one, as before", async () => {
    const t = await started();
    const numbers: MessageButton[] = Array.from({ length: 20 }, (_, index) => ({ label: String(index + 1), data: `draft:show:dft_${index + 1}` }));
    await t.gateway.send({ gatewayId: "telegram:main", chatId: "42", text: "20 drafts", buttons: numbers });
    const rows = (t.called("sendMessage")[0]!.payload.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] }).inline_keyboard;
    expect(rows.map((row) => row.length)).toEqual([8, 8, 4]);
    // In the order given, none lost and none twice.
    expect(rows.flat().map((button) => button.text)).toEqual(numbers.map((button) => button.label));
    expect(rows[2]![3]).toEqual({ text: "20", callback_data: "draft:show:dft_20" });

    await t.gateway.send({ gatewayId: "telegram:main", chatId: "43", text: "eight", buttons: numbers.slice(0, 8) });
    expect((t.called("sendMessage")[1]!.payload.reply_markup as { inline_keyboard: unknown[][] }).inline_keyboard.map((row) => row.length)).toEqual([8]);
  });

  test("stacked, one to a row, each as wide as the message: a person's choices in their own words", async () => {
    const t = await started();
    const choices: MessageButton[] = ["Keep the old router", "Buy the new one", "Ask me again next week"].map((label, index) => ({ label, data: `choice:c1:${index}` }));
    await t.gateway.send({ gatewayId: "telegram:main", chatId: "42", text: "Which way?", buttons: choices, stacked: true });
    const rows = (t.called("sendMessage")[0]!.payload.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] }).inline_keyboard;
    expect(rows).toEqual(choices.map((choice) => [{ text: choice.label, callback_data: choice.data }]));
  });

  test("keeps them when its formatting is refused and it is sent again plain", async () => {
    let refused = false;
    const t = await started((call) =>
      call.method === "sendMessage" && call.payload.parse_mode && !refused
        ? ((refused = true), { refused: { code: 400, description: "Bad Request: can't parse entities" } })
        : { result: { message_id: 8, date: 0, chat: { id: 42, type: "private" } } },
    );
    await t.gateway.send({ gatewayId: "telegram:main", chatId: "42", text: "approve?", buttons: BUTTONS });
    expect(t.called("sendMessage").map((call) => [Boolean(call.payload.parse_mode), call.payload.reply_markup])).toEqual([
      [true, KEYBOARD],
      [false, KEYBOARD],
    ]);
  });
});

/**
 * A message's links (`OutboundMessage.links`): the daemon's way to a page a turn made, drawn as buttons that open their
 * address, below any others. Telegram refuses some addresses outright (`http://localhost:…`, "Wrong HTTP URL") and the
 * whole message with them: the answer then goes with its links as lines, never lost to a button.
 */
describe("a message with links", () => {
  const LINK = { label: "Open page", url: "http://192.168.0.20:18490/dashboard/artifacts/nova/artifacts/kopi/index.html?from=ses_1" };

  test("draws each as a button that opens it, in a row below the message's other buttons, on its last part", async () => {
    const t = await started();
    await t.gateway.send({ gatewayId: "telegram:main", chatId: "42", text: "Here is the page.", links: [LINK] });
    await t.gateway.send({ gatewayId: "telegram:main", chatId: "43", text: "approve?", buttons: BUTTONS, links: [LINK] });
    expect(t.called("sendMessage").map((call) => call.payload.reply_markup)).toEqual([
      { inline_keyboard: [[{ text: "Open page", url: LINK.url }]] },
      { inline_keyboard: [...KEYBOARD.inline_keyboard, [{ text: "Open page", url: LINK.url }]] },
    ]);
  });

  test("an address Telegram refuses goes as a line of the message, the other buttons kept, and the answer arrives", async () => {
    const t = await started((call) =>
      call.method === "sendMessage" && JSON.stringify(call.payload.reply_markup ?? {}).includes('"url"')
        ? { refused: { code: 400, description: "Bad Request: inline keyboard button URL 'http://localhost:18490/x' is invalid: Wrong HTTP URL" } }
        : { result: { message_id: 8, date: 0, chat: { id: 42, type: "private" } } },
    );
    const local = { label: "Open page", url: "http://localhost:18490/x" };
    const ids = await t.gateway.send({ gatewayId: "telegram:main", chatId: "42", text: "approve?", buttons: BUTTONS, links: [local] });
    expect(ids).toEqual(["8"]);
    const sent = t.called("sendMessage");
    expect(sent).toHaveLength(2);
    expect(sent[1]!.payload.reply_markup).toEqual(KEYBOARD);
    expect(String(sent[1]!.payload.text)).toContain("Open page: http://localhost:18490/x");
    expect(String(sent[1]!.payload.text)).toStartWith("approve?");
  });
});

describe("a press", () => {
  test("a notice and a rewrite longer than Telegram takes are cut before an emoji, not through it", async () => {
    const t = await started();
    t.gateway.onPress(async () => ({ notice: `${"n".repeat(199)}🦊`, settled: `${"a".repeat(4095)}🦊` }));
    await t.update(pressing());
    await answered(t, 1, 1);
    await t.gateway.editMessage("42", "7", `${"b".repeat(4095)}🦊`);
    expect(t.called("answerCallbackQuery").map((call) => call.payload.text)).toEqual(["n".repeat(199)]);
    expect(t.called("editMessageText").map((call) => call.payload.text)).toEqual(["a".repeat(4095), "b".repeat(4095)]);
  });

  test("goes to the engine as the press it is, is answered with the engine's notice, and settles the message it says to", async () => {
    const t = await started();
    const presses: ButtonPress[] = [];
    t.gateway.onPress(async (press) => (presses.push(press), { notice: "Approved.", settled: "✅ Approved by **Ann**" }));
    await t.update(pressing());
    await answered(t, 1, 1);

    expect(presses).toEqual([{ gatewayId: "telegram:main", chatId: "42", chatType: "dm", messageId: "7", data: "approval:once:apr_1", senderId: "9", senderName: "Ann" }]);
    expect(t.called("answerCallbackQuery").map((call) => call.payload)).toEqual([{ callback_query_id: "cq1", text: "Approved." }]);
    expect(t.called("editMessageText").map((call) => call.payload)).toEqual([
      { chat_id: "42", message_id: 7, text: "✅ Approved by <b>Ann</b>", parse_mode: "HTML", reply_markup: { inline_keyboard: [] }, link_preview_options: { is_disabled: true } },
    ]);
  });

  test("carries the presser's username beside their id, as a message of theirs does", async () => {
    const t = await started();
    const presses: ButtonPress[] = [];
    t.gateway.onPress(async (press) => (presses.push(press), {}));
    await t.update(pressing({ from: { id: 9, is_bot: false, first_name: "Ann", username: "Ann_B" } }));
    await answered(t, 1);
    expect(presses[0]).toMatchObject({ senderId: "9", senderAlso: ["@ann_b"] });
  });

  test("in a topic, its chat is the topic; in a group, a group", async () => {
    const t = await started();
    const presses: ButtonPress[] = [];
    t.gateway.onPress(async (press) => (presses.push(press), { settled: "done" }));
    await t.update(pressing({ message: { message_id: 7, date: 1, chat: { id: -1005, type: "supergroup" }, message_thread_id: 3, is_topic_message: true, text: "x" } }));
    await answered(t, 1, 1);
    expect(presses[0]).toMatchObject({ chatId: "-1005:3", chatType: "group" });
    // Settled in its chat — the topic is not part of the address Telegram edits by.
    expect(t.called("editMessageText")[0]?.payload).toMatchObject({ chat_id: "-1005", message_id: 7 });
  });

  test("on a reply in a group without topics, its chat is the group's", async () => {
    const t = await started();
    const presses: ButtonPress[] = [];
    t.gateway.onPress(async (press) => (presses.push(press), {}));
    await t.update(pressing({ message: { message_id: 7, date: 1, chat: { id: -1005, type: "supergroup" }, message_thread_id: 3, text: "x" } }));
    await answered(t, 1);
    expect(presses[0]?.chatId).toBe("-1005");
  });

  test("is always answered — with nothing to say, with nobody listening, and when the engine throws — or the button spins", async () => {
    const t = await started();
    await t.update(pressing());
    await answered(t, 1);
    t.gateway.onPress(async (): Promise<PressAnswer> => ({}));
    await t.update(pressing({ id: "cq2" }));
    await answered(t, 2);
    t.gateway.onPress(async () => {
      throw new Error("engine bug");
    });
    await t.update(pressing({ id: "cq3" }));
    await answered(t, 3);

    expect(t.called("answerCallbackQuery").map((call) => call.payload)).toEqual([
      { callback_query_id: "cq1" },
      { callback_query_id: "cq2" },
      { callback_query_id: "cq3", text: "That did not go through. Answer with the command in the message instead." },
    ]);
    expect(t.called("editMessageText")).toEqual([]);
  });

  test("on a message too old for Telegram to say where it is, is answered and nothing else", async () => {
    const t = await started();
    const presses: ButtonPress[] = [];
    t.gateway.onPress(async (press) => (presses.push(press), { notice: "x" }));
    await t.update(pressing({ message: undefined }));
    await answered(t, 1);
    expect(presses).toEqual([]);
    expect(t.called("answerCallbackQuery").map((call) => call.payload)).toEqual([{ callback_query_id: "cq1" }]);
  });

  test("the poll asks Telegram for presses", () => {
    expect(pollingOptions().allowed_updates).toEqual(["message", "edited_message", "callback_query"]);
  });
});

describe("settling a message", () => {
  test("rewrites it plain, its keyboard still taken away, when Telegram refuses the formatting", async () => {
    const t = await started((call) =>
      call.method === "editMessageText" && call.payload.parse_mode ? { refused: { code: 400, description: "Bad Request: can't parse entities" } } : { result: true },
    );
    expect(await t.gateway.settleButtons("42", "7", "✅ Approved by **Ann**")).toBe(true);
    expect(t.called("editMessageText").map((call) => [call.payload.text, call.payload.reply_markup])).toEqual([
      ["✅ Approved by <b>Ann</b>", { inline_keyboard: [] }],
      ["✅ Approved by Ann", { inline_keyboard: [] }],
    ]);
  });

  test("says so when Telegram will not have it at all", async () => {
    const t = await started((call) => (call.method === "editMessageText" ? { refused: { code: 400, description: "Bad Request: message to edit not found" } } : { result: true }));
    expect(await t.gateway.settleButtons("42", "7", "done")).toBe(false);
  });

  test("goes on opening what it opened: its link under it, alone or below the buttons it keeps", async () => {
    const t = await started();
    const open = { label: "Open", url: "https://agents.example.com/dashboard/missions/msn_1" };
    expect(await t.gateway.settleButtons("42", "7", "✏️ **The menu** changed", [], [open])).toBe(true);
    expect(await t.gateway.settleButtons("42", "7", "⏸ still open", BUTTONS, [open])).toBe(true);
    expect(t.called("editMessageText").map((call) => call.payload.reply_markup)).toEqual([
      { inline_keyboard: [[{ text: "Open", url: open.url }]] },
      { inline_keyboard: [...KEYBOARD.inline_keyboard, [{ text: "Open", url: open.url }]] },
    ]);
  });

  test("a link Telegram will not draw as a button goes as a line of the settled message, the buttons it keeps still under it", async () => {
    const t = await started((call) => (call.method === "editMessageText" && JSON.stringify(call.payload.reply_markup).includes('"url"') ? { refused: { code: 400, description: "Bad Request: inline keyboard button URL 'http://localhost:18490/x' is invalid: Wrong HTTP URL" } } : { result: true }));
    expect(await t.gateway.settleButtons("42", "7", "✏️ changed", BUTTONS, [{ label: "Open", url: "http://localhost:18490/x" }])).toBe(true);
    const edits = t.called("editMessageText");
    expect(edits).toHaveLength(2);
    expect(edits[1]!.payload).toMatchObject({ text: "✏️ changed\n\nOpen: http://localhost:18490/x", reply_markup: KEYBOARD });
  });

  test("a press that settles a message keeps the link its answer names", async () => {
    const t = await started();
    const open = { label: "Open", url: "https://agents.example.com/dashboard/missions/msn_1" };
    t.gateway.onPress(async () => ({ settled: "Answered by Ann", links: [open] }));
    await t.update(pressing());
    await answered(t, 1, 1);
    expect(t.called("editMessageText")[0]?.payload).toMatchObject({ text: "Answered by Ann", reply_markup: { inline_keyboard: [[{ text: "Open", url: open.url }]] } });
  });

  test("said again with its keyboard, for a question still open — an edit without one takes it away (0.8.7)", async () => {
    const t = await started();
    expect(await t.gateway.settleButtons("42", "7", "⏸ **nix** is waiting", BUTTONS)).toBe(true);
    expect(t.called("editMessageText").map((call) => [call.payload.text, call.payload.reply_markup])).toEqual([["⏸ <b>nix</b> is waiting", KEYBOARD]]);
  });
});
