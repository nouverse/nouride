/**
 * Buttons on Telegram: an inline keyboard under a message, and a press on one — a `callback_query` — as the
 * engine reads it. What a press means is the engine's; carrying out its answer is the adapter's (`gateway.ts`).
 */

import type { CallbackQuery, InlineKeyboardMarkup } from "grammy/types";
import type { ButtonPress, MessageButton, MessageLink } from "@nouride/shared";
import { chatTypeOf, displayName, usernameAlso, type TelegramSelf } from "./envelope.ts";
import { filedAt } from "./moved.ts";

/** How many buttons stand in one row: past it a button is too narrow for a thumb, a list's numbers above all. */
const PER_ROW = 8;

/**
 * The buttons as Telegram draws them under a message, eight to a row: an answer's two or three are one row, as before.
 * `stacked`: one to a row, each as wide as the message (`OutboundMessage.stacked`). `links` below them, a row of their
 * own, each a button that opens its address (`OutboundMessage.links`).
 */
export function inlineKeyboard(buttons: readonly MessageButton[], stacked = false, links: readonly MessageLink[] = []): InlineKeyboardMarkup {
  const perRow = stacked ? 1 : PER_ROW;
  const rows: InlineKeyboardMarkup["inline_keyboard"][number][] = [];
  for (let at = 0; at < buttons.length; at += perRow) {
    rows.push(buttons.slice(at, at + perRow).map((button) => ({ text: button.label, callback_data: button.data })));
  }
  if (links.length > 0) rows.push(links.map((link) => ({ text: link.label, url: link.url })));
  return { inline_keyboard: rows };
}

/**
 * Whether Telegram refused a message for a link button's address. It refuses some it cannot open from a phone
 * (`http://localhost:…`, "Wrong HTTP URL") and with it the whole message, which the answer would be lost with.
 */
export function refusedLinkButton(description: string): boolean {
  return /button URL/i.test(description);
}

/** No buttons: what a settled message is edited with, so its keyboard goes rather than being left as it was. */
export const NO_BUTTONS: InlineKeyboardMarkup = { inline_keyboard: [] };

/**
 * A press, as the engine reads one: where the message is — its topic folded into the chat, as every message's is — who
 * pressed, and what the button carries. Null for one with no message to answer about: a press on a message too old for
 * Telegram to say where it is, or one without the data our buttons carry.
 */
export function telegramPress(query: CallbackQuery, self: Pick<TelegramSelf, "gatewayId" | "chats">): ButtonPress | null {
  const message = query.message;
  if (!message || query.data === undefined) return null;
  const { chatId, idOf } = filedAt(message, self.chats);
  return {
    gatewayId: self.gatewayId,
    chatId,
    chatType: chatTypeOf(message.chat.type),
    messageId: idOf(message.message_id),
    data: query.data,
    senderId: String(query.from.id),
    senderName: displayName(query.from),
    ...usernameAlso(query.from),
  };
}
