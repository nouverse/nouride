/**
 * A Telegram group that becomes a supergroup: the same people and the same talk, under another id.
 *
 * Telegram tells every bot of the group, and each twice: in the new chat where it came from, in the old one where it
 * went. The new chat counts its messages from 1 again. By the old id nothing is sent any more, and the refusal names
 * the new one; a message of the old chat is found by the old id alone, to be edited, quoted or pressed a button under,
 * as long as it stands. `MovedChats` keeps the two ids as one chat, and this is where a message and a call go by it.
 */

import type { Transformer } from "grammy";
import type { Message } from "grammy/types";
import { messageIdIn, type MovedChats } from "@nouride/shared";

/** What a service message says of a move: the id the group had and the one it has. Null for every other message. */
export function telegramMove(message: Pick<Message, "chat" | "migrate_to_chat_id" | "migrate_from_chat_id">): { from: string; to: string } | null {
  const here = String(message.chat.id);
  if (message.migrate_to_chat_id !== undefined) return { from: here, to: String(message.migrate_to_chat_id) };
  if (message.migrate_from_chat_id !== undefined) return { from: String(message.migrate_from_chat_id), to: here };
  return null;
}

/** A chat, with its topic folded in: a topic thread is a conversation of its own — `-100123:45`. */
export function foldChatId(chatId: number | string, threadId: number | undefined): string {
  return threadId ? `${chatId}:${threadId}` : String(chatId);
}

/**
 * Where a message is filed: its chat as it is known here, its forum topic folded in, and the id a number of that chat
 * is kept by. A thread id alone is not a topic: in a group without topics a reply carries the reply chain's, and
 * folding that in made every reply a new, empty conversation. A topic is never a moved chat: a group has topics only
 * once it is a supergroup, and then under the id it keeps.
 */
export function filedAt(message: { chat: { id: number }; message_thread_id?: number; is_topic_message?: boolean }, chats: MovedChats): { chatId: string; idOf: (number: number) => string } {
  const chat = String(message.chat.id);
  if (message.is_topic_message && message.message_thread_id) return { chatId: foldChatId(chat, message.message_thread_id), idOf: String };
  const chatId = chats.knownAs(chat);
  return { chatId, idOf: (number) => messageIdIn(chatId, chat, number) };
}

/** What a call to Telegram says of where it goes, as far as this reads it. */
interface Addressed {
  chat_id?: number | string;
  message_id?: number;
  reply_parameters?: { message_id: number; chat_id?: number | string };
}

/**
 * The transformer that takes a call where its chat is now. A call about a message that stands stays with the chat the
 * message is in, which it names itself. Telegram's refusal for a group that moved is the word for the move where none
 * came (a daemon that was off for longer than Telegram keeps them): it is taken, and the call is made once more.
 */
export function followingMoves(chats: MovedChats): Transformer {
  return async (prev, method, payload, signal) => {
    const call = payload as Addressed;
    if (call.chat_id === undefined || call.message_id !== undefined) return await prev(method, payload, signal);
    const asked = String(call.chat_id);
    const answer = await prev(method, sentTo(payload, asked, chats.sendTo(asked)), signal);
    const went = answer.ok ? undefined : answer.parameters?.migrate_to_chat_id;
    if (went === undefined) return answer;
    chats.told(asked, String(went));
    return await prev(method, sentTo(payload, asked, String(went)), signal);
  };
}

/**
 * A call as it goes to `to`. What it quotes is named with its chat where that is not the one it goes to: by the number
 * alone Telegram looks in the chat the message goes to, and finds nothing there or another message.
 */
function sentTo<P>(payload: P, asked: string, to: string): P {
  const { reply_parameters: quote } = payload as Addressed;
  if (!quote) return to === asked ? payload : { ...payload, chat_id: to };
  const { chat_id: quotedIn = asked, ...number } = quote;
  return { ...payload, chat_id: to, reply_parameters: String(quotedIn) === to ? number : { ...number, chat_id: quotedIn } };
}
