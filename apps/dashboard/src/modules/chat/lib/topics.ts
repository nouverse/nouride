/**
 * A room's topics as the Chats page lists them, and the words a topic or an answer starts from. Pure.
 *
 * A topic is a room that names the room it was made in (`ChatListRoom.topic`). In the list it is inside that room's
 * row; one whose room is not in the reader's list is a row of its own, so no conversation is ever out of reach.
 */

import type { ChatListRoom, RoomTopic } from "@nouride/wire";

export type TopicRoom = ChatListRoom & { topic: RoomTopic };

export const TITLE_MAX = 100;
/** As the daemon holds it to. */
export const TAG_MAX = 40;
const SUGGESTED_MAX = 60;
const QUOTE_MAX = 200;
const USUAL_TAGS = ["Research", "Finance", "Hiring", "Ops"];

const isTopic = (room: ChatListRoom): room is TopicRoom => room.topic !== undefined;

const openThenNewest = (a: TopicRoom, b: TopicRoom): number => Number(Boolean(a.topic.doneAt)) - Number(Boolean(b.topic.doneAt)) || b.at - a.at;

/** A room as its row shows it: with the newest that happened in it or in one of its topics. */
function withNewest(room: ChatListRoom, topics: readonly TopicRoom[]): ChatListRoom {
  const working = room.working || topics.some((topic) => topic.working);
  const newest = topics.reduce<ChatListRoom>((latest, topic) => (topic.at > latest.at ? topic : latest), room);
  if (newest === room) return { ...room, working };
  return { ...room, working, at: newest.at, ...(newest.last ? { last: { ...newest.last, text: `# ${newest.title ?? "Topic"}: ${newest.last.text}` } } : {}) };
}

/** The list's rooms with each topic taken out of it and put under its room. */
export function foldTopics(rooms: readonly ChatListRoom[]): { rooms: ChatListRoom[]; topicsOf: (chatId: string) => TopicRoom[] } {
  const ids = new Set(rooms.map(({ chatId }) => chatId));
  const inside = rooms.filter(isTopic).filter(({ topic }) => ids.has(topic.of));
  const topicsOf = (chatId: string) => inside.filter(({ topic }) => topic.of === chatId).sort(openThenNewest);
  const folded = new Set(inside.map(({ chatId }) => chatId));
  return { rooms: rooms.filter(({ chatId }) => !folded.has(chatId)).map((room) => withNewest(room, topicsOf(room.chatId))), topicsOf };
}

/** A name for a topic started from a message: its first line of its own words, cut at a word. */
export function suggestName(text: string): string {
  const line = text.split("\n").map((one) => one.trim()).find((one) => one && !one.startsWith(">")) ?? "";
  const words = line.replace(/(^|\s)@[\w-]+/g, " ").replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
  if (words.length <= SUGGESTED_MAX) return words;
  const cut = words.slice(0, SUGGESTED_MAX + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 1)).trim().slice(0, SUGGESTED_MAX);
}

/** A message on one line, without the marks of its Markdown. */
export const preview = (text: string): string =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|?)+\s*$/gm, " ")
    .replace(/^\s*(?:#{1,6}|>)\s+/gm, "")
    .replace(/[*`]+/g, "")
    .replaceAll("|", " ")
    .replace(/\s+/g, " ")
    .trim();

export const quoted = (who: string, text: string): string => `${`**${who}:** ${text.trim()}`.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n")}\n\n`;

/** For an answer in the same conversation, where the agent has the whole message already. */
export function quotedShort(who: string, text: string): string {
  const line = preview(text);
  return quoted(who, line.length > QUOTE_MAX ? `${line.slice(0, QUOTE_MAX).trimEnd()}…` : line);
}

/** The tags a new topic is offered: the usual ones, and those its room uses. */
export const tagsFor = (topics: readonly TopicRoom[]): string[] => [...new Set([...USUAL_TAGS, ...topics.flatMap(({ topic }) => topic.tag ?? [])])];
