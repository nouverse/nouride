/**
 * A room's topics and pins: what keeps a room that holds many subjects readable.
 *
 * A topic is made as any room is (`POST /rooms`, with the room it is a topic of) and is one: its own members, its own
 * history, its own page. Here is what only a topic has, its tag and whether it is done, and the pins every room has.
 */

import type { Room, RoomPin } from "@nouride/wire";
import { atLeast, type Principal } from "@/modules/users/auth.ts";
import { PINS_MAX } from "@/modules/rooms/room-pins.store.ts";
import type { RoomTopic } from "@/modules/rooms/rooms.store.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { mayOpen, readerOf } from "../whose.ts";

const TAG_MAX = 40;

type Refused = { error: string; status: 400 | 404 };

/** A tag as it was sent: absent, taken off (`null`), or a word or two. */
function tagOf(value: unknown): string | null | undefined | Refused {
  if (value === undefined || value === null) return value;
  if (typeof value !== "string" || value.trim().length > TAG_MAX) return { error: `a topic's tag is up to ${TAG_MAX} characters`, status: 400 };
  return value.trim() || null;
}

/** The room of this account's under that id, or null: one it did not make and never spoke in is not there. */
function roomFor(deps: ControlDeps, principal: Principal, chatId: string) {
  const local = deps.local?.id;
  const room = local ? (deps.rooms?.get(local, chatId) ?? null) : null;
  return room && mayOpen(deps, readerOf(principal, deps.ctx.config.people), { gatewayId: room.gatewayId, chatId }) ? room : null;
}

/** What a new room is a topic of, as `POST /rooms` was sent it, or why it cannot be. */
export function topicAsked(deps: ControlDeps, principal: Principal, asked: unknown, title: string | undefined): { topic: RoomTopic; parent: Room } | Refused {
  const { of, tag: word } = (asked ?? {}) as Record<string, unknown>;
  if (typeof of !== "string") return { error: "topic.of must be the id of the room it is a topic of", status: 400 };
  if (!title) return { error: "a topic needs a title: it is what tells it from the others of its room", status: 400 };
  const parent = roomFor(deps, principal, of);
  if (!parent) return { error: "no such room", status: 404 };
  if (parent.topic) return { error: "a topic has no topics of its own: make it in the room", status: 400 };
  const tag = tagOf(word);
  if (typeof tag === "object" && tag) return tag;
  return { topic: { of, ...(tag ? { tag } : {}) }, parent };
}

/** A new room's first line, for its agents: a topic's says what it is about and which room it came from. */
export function startedWords(actor: string, agentIds: readonly string[], title?: string, parent?: Room): string {
  if (!parent) return `${actor} started this room with ${agentIds.join(", ")}.`;
  const from = parent.title ?? parent.members.map((member) => member.agentId).join(", ");
  return `${actor} started the topic "${title}" of the room "${from}", with ${agentIds.join(", ")}.`;
}

export function registerRoomTopicRoutes(control: ControlApp, deps: ControlDeps): void {
  /** File a topic under another tag, mark it as done, or open it again. What is not sent stays as it is. */
  control.put("/rooms/:chatId/topic", async (c) => {
    if (!deps.rooms) return c.json({ error: "rooms are not available" }, 501);
    if (!atLeast(c.get("principal"), "operator")) return c.json({ error: "operator only" }, 403);
    const room = roomFor(deps, c.get("principal"), c.req.param("chatId"));
    if (!room) return c.json({ error: "no such room" }, 404);
    if (!room.topic) return c.json({ error: "this room is not a topic" }, 400);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const tag = tagOf(body.tag);
    if (typeof tag === "object" && tag) return c.json({ error: tag.error, plain: `A tag is up to ${TAG_MAX} characters.` }, 400);
    const { of, tag: tagWas, doneAt: doneWas } = room.topic;
    const tagNow = tag === undefined ? tagWas : tag;
    const doneAt = body.done === true ? (doneWas ?? Date.now()) : body.done === false ? undefined : doneWas;
    deps.rooms.setTopic(room.gatewayId, room.chatId, { of, ...(tagNow ? { tag: tagNow } : {}), ...(doneAt ? { doneAt } : {}) });
    return c.json({ room: deps.rooms.get(room.gatewayId, room.chatId)! } satisfies { room: Room });
  });

  control.get("/rooms/:chatId/pins", (c) => {
    if (!deps.roomPins) return c.json({ error: "rooms are not available" }, 501);
    const room = roomFor(deps, c.get("principal"), c.req.param("chatId"));
    if (!room) return c.json({ error: "no such room" }, 404);
    return c.json({ pins: deps.roomPins.forChat(room.gatewayId, room.chatId) } satisfies { pins: RoomPin[] });
  });

  /** Pin a message by its id, or an agent's answer by its turn's. The words are read here, never sent. */
  control.put("/rooms/:chatId/pins/:messageId", (c) => {
    if (!deps.roomPins) return c.json({ error: "rooms are not available" }, 501);
    if (!atLeast(c.get("principal"), "operator")) return c.json({ error: "operator only" }, 403);
    const room = roomFor(deps, c.get("principal"), c.req.param("chatId"));
    if (!room) return c.json({ error: "no such room" }, 404);
    const { gatewayId, chatId } = room;
    const pins = deps.roomPins.forChat(gatewayId, chatId);
    const messageId = c.req.param("messageId");
    if (pins.some((pin) => pin.id === messageId)) return c.json({ pins } satisfies { pins: RoomPin[] });
    const pin = saidThere(deps, gatewayId, chatId, messageId);
    if (!pin) return c.json({ error: "no such message in this room" }, 404);
    if (pins.length >= PINS_MAX) {
      return c.json({ error: `a room keeps ${PINS_MAX} pins`, plain: `This room has ${PINS_MAX} pins, as many as it keeps. Take one off first.` }, 409);
    }
    deps.roomPins.add(gatewayId, chatId, pin);
    return c.json({ pins: deps.roomPins.forChat(gatewayId, chatId) } satisfies { pins: RoomPin[] });
  });

  control.delete("/rooms/:chatId/pins/:messageId", (c) => {
    if (!deps.roomPins) return c.json({ error: "rooms are not available" }, 501);
    if (!atLeast(c.get("principal"), "operator")) return c.json({ error: "operator only" }, 403);
    const room = roomFor(deps, c.get("principal"), c.req.param("chatId"));
    if (!room) return c.json({ error: "no such room" }, 404);
    deps.roomPins.remove(room.gatewayId, room.chatId, c.req.param("messageId"));
    return c.json({ pins: deps.roomPins.forChat(room.gatewayId, room.chatId) } satisfies { pins: RoomPin[] });
  });
}

/** What was said in this room under an id: a person's message, or an agent's answer by its turn. Null for anything else. */
function saidThere(deps: ControlDeps, gatewayId: string, chatId: string, id: string): RoomPin | null {
  const message = deps.roomMessages?.find(gatewayId, chatId, id);
  if (message?.text.trim()) return { id, ...(message.senderName ? { name: message.senderName } : {}), text: message.text, at: message.at };
  const turn = deps.turns?.get(id);
  if (turn?.gatewayId !== gatewayId || turn.chatId !== chatId) return null;
  // The answer as the chat draws it: the question it asked, or its reply without the reasoning a provider put in it.
  const text = turn.question?.text ?? turn.reply.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "").trim();
  return text ? { id, agentId: turn.agentId, text, at: turn.endedAt ?? turn.startedAt } : null;
}
