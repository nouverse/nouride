/**
 * A room's topics and pins (`web/control/routes/room-topics.ts`): a topic is a room of its own that names the room it
 * was made in, and a pin keeps the words it was made of. Over the real stores and both of the rooms' routes.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import type { Room, RoomPin } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { PINS_MAX, RoomPinStore } from "@/modules/rooms/room-pins.store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { registerRoomTopicRoutes } from "@/modules/web/control/routes/room-topics.ts";
import { registerRoomRoutes } from "@/modules/web/control/routes/rooms.ts";
import { tempDir, turnStore } from "../helpers.ts";

const LOCAL = "web:dashboard";
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

interface Answer {
  status: number;
  body: { room: Room; pins: RoomPin[]; error?: string };
}

async function mount() {
  const dataDir = tempDir("room-topics");
  cleanup.push(() => removePath(dataDir));
  const db = await openAndMigrate(join(dataDir, "test.db"));
  cleanup.push(() => db.close());
  const rooms = new RoomStore(db);
  const roomMessages = new RoomMessageStore(db);
  const chatEvents = new ChatEventStore(db);
  const turns = turnStore(db);
  const agents = ["nouva", "nestor"];
  const who = { name: "mira", role: "operator" };
  const deps = {
    local: { id: LOCAL },
    rooms,
    roomPins: new RoomPinStore(db),
    roomMessages,
    chatEvents,
    turns,
    sessions: new SessionStore(db),
    pipeline: { roomMention: () => null, untaggedAnswerer: () => null, cancelTurnsInChat: () => 0, endConversation: async () => ({ stopped: 0, turns: 0, notices: 0 }), deleteFilesOfRoom: async () => 0 },
    ctx: { config: { people: [] } },
    audit: { record: () => undefined },
    registry: { get: (id: string) => (agents.includes(id) ? { config: { id } } : undefined), enabled: () => agents.map((id) => ({ config: { id } })) },
  };
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: who.name, role: who.role, user: { id: who.name, username: who.name } });
    await next();
  });
  registerRoomRoutes(app as never, deps as never);
  registerRoomTopicRoutes(app as never, deps as never);
  const send = async (method: string, path: string, body?: unknown): Promise<Answer> => {
    const answer = await app.request(path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: (await answer.json()) as Answer["body"] };
  };
  const room = async (title: string, topic?: { of: string; tag?: string }) => (await send("POST", "/rooms", { agentIds: agents, title, ...(topic ? { topic } : {}) })).body.room;
  const said = (chatId: string, id: string, text: string, by = "mira") => roomMessages.record({ id, gatewayId: LOCAL, chatId, senderId: by, senderName: by === "mira" ? "Mira" : by, text, at: 5 });
  return { send, room, said, who, turns, roomMessages, events: (chatId: string) => chatEvents.forChat(LOCAL, chatId).map((event) => event.text) };
}

describe("a topic", () => {
  test("is a room that names the one it was made in, tagged, marked as done and opened again", async () => {
    const h = await mount();
    const parent = await h.room("Launch");
    const topic = await h.room("Port permits", { of: parent.chatId, tag: "Research" });
    expect(topic.topic).toEqual({ of: parent.chatId, tag: "Research" });
    expect(h.events(topic.chatId)).toEqual(['mira started the topic "Port permits" of the room "Launch", with nouva, nestor.']);

    const done = await h.send("PUT", `/rooms/${topic.chatId}/topic`, { done: true });
    expect(done.body.room.topic).toEqual({ of: parent.chatId, tag: "Research", doneAt: expect.any(Number) as number });
    const open = await h.send("PUT", `/rooms/${topic.chatId}/topic`, { done: false, tag: null });
    expect(open.body.room.topic).toEqual({ of: parent.chatId });
    expect((await h.send("GET", `/rooms/${parent.chatId}`)).body.room.topic).toBeUndefined();
  });

  test("is made only in a room that is there, that the person may open, and that is no topic itself", async () => {
    const h = await mount();
    const parent = await h.room("Launch");
    const topic = await h.room("Port permits", { of: parent.chatId });
    const make = (of: unknown, more = {}) => h.send("POST", "/rooms", { agentIds: ["nouva"], title: "x", topic: { of, ...more } });
    expect((await make("web-none")).status).toBe(404);
    expect((await make(topic.chatId)).status).toBe(400);
    expect((await make(7)).status).toBe(400);
    expect((await make(parent.chatId, { tag: "x".repeat(41) })).status).toBe(400);
    h.who.name = "someone-else";
    expect((await make(parent.chatId)).status).toBe(404);
    expect((await h.send("PUT", `/rooms/${topic.chatId}/topic`, { done: true })).status).toBe(404);
  });

  test("needs a name, and a room that is no topic has nothing to mark as done", async () => {
    const h = await mount();
    const parent = await h.room("Launch");
    expect((await h.send("POST", "/rooms", { agentIds: ["nouva"], topic: { of: parent.chatId } })).status).toBe(400);
    expect((await h.send("PUT", `/rooms/${parent.chatId}/topic`, { done: true })).status).toBe(400);
  });

  test("is a room of its own once the room it was made in is deleted", async () => {
    const h = await mount();
    const parent = await h.room("Launch");
    const topic = await h.room("Port permits", { of: parent.chatId, tag: "Research" });
    expect((await h.send("DELETE", `/rooms/${parent.chatId}`)).status).toBe(200);
    const left = (await h.send("GET", `/rooms/${topic.chatId}`)).body.room;
    expect({ title: left.title, topic: left.topic }).toEqual({ title: "Port permits", topic: undefined });
  });
});

describe("a pin", () => {
  test("keeps what a person or an agent said, newest pin first, after the message itself is gone", async () => {
    const h = await mount();
    const room = await h.room("Launch");
    h.said(room.chatId, "m1", "The permit is due Friday");
    const turn = h.turns.begin({ sessionId: "s1", agentId: "nouva", gatewayId: LOCAL, chatId: room.chatId, prompt: "when?" });
    h.turns.finish(turn, { status: "done", reply: "<think>which one</think>On **Friday**." });
    await h.send("PUT", `/rooms/${room.chatId}/pins/m1`);
    await h.send("PUT", `/rooms/${room.chatId}/pins/${turn}`);
    h.roomMessages.deleteForChat(LOCAL, room.chatId);
    const { pins } = (await h.send("GET", `/rooms/${room.chatId}/pins`)).body;
    expect(pins).toEqual([
      { id: turn, agentId: "nouva", text: "On **Friday**.", at: expect.any(Number) as number },
      { id: "m1", name: "Mira", text: "The permit is due Friday", at: 5 },
    ]);
  });

  test("is made once, taken off, and gone with its room", async () => {
    const h = await mount();
    const room = await h.room("Launch");
    h.said(room.chatId, "m1", "One");
    await h.send("PUT", `/rooms/${room.chatId}/pins/m1`);
    expect((await h.send("PUT", `/rooms/${room.chatId}/pins/m1`)).body.pins).toHaveLength(1);
    expect((await h.send("DELETE", `/rooms/${room.chatId}/pins/m1`)).body.pins).toEqual([]);
    await h.send("PUT", `/rooms/${room.chatId}/pins/m1`);
    await h.send("DELETE", `/rooms/${room.chatId}`);
    expect((await h.send("GET", `/rooms/${room.chatId}/pins`)).status).toBe(404);
  });

  test("is refused for what was said in another room, for one too many, and for an account that only looks", async () => {
    const h = await mount();
    const [room, other] = [await h.room("Launch"), await h.room("Finance")];
    h.said(other.chatId, "theirs", "Not from here");
    expect((await h.send("PUT", `/rooms/${room.chatId}/pins/theirs`)).status).toBe(404);
    const elsewhere = h.turns.begin({ sessionId: "s2", agentId: "nouva", gatewayId: LOCAL, chatId: other.chatId, prompt: "x" });
    h.turns.finish(elsewhere, { status: "done", reply: "Nor this" });
    expect((await h.send("PUT", `/rooms/${room.chatId}/pins/${elsewhere}`)).status).toBe(404);
    for (let n = 0; n <= PINS_MAX; n += 1) h.said(room.chatId, `m${n}`, `Line ${n}`);
    for (let n = 0; n < PINS_MAX; n += 1) await h.send("PUT", `/rooms/${room.chatId}/pins/m${n}`);
    expect((await h.send("PUT", `/rooms/${room.chatId}/pins/m${PINS_MAX}`)).status).toBe(409);
    h.who.role = "viewer";
    expect((await h.send("DELETE", `/rooms/${room.chatId}/pins/m0`)).status).toBe(403);
  });
});

describe("who may do what", () => {
  /** Every route of a room's topics and pins, as one account finds them on a room and on its topic. */
  const doors = async (h: Awaited<ReturnType<typeof mount>>, chatId: string, messageId: string) => ({
    start: (await h.send("POST", "/rooms", { agentIds: ["nouva"], title: "x", topic: { of: chatId } })).status,
    file: (await h.send("PUT", `/rooms/${chatId}/topic`, { tag: "Ops" })).status,
    read: (await h.send("GET", `/rooms/${chatId}/pins`)).status,
    pin: (await h.send("PUT", `/rooms/${chatId}/pins/${messageId}`)).status,
    unpin: (await h.send("DELETE", `/rooms/${chatId}/pins/${messageId}`)).status,
  });

  async function twoRooms() {
    const h = await mount();
    const parent = await h.room("Launch");
    const topic = await h.room("Port permits", { of: parent.chatId, tag: "Research" });
    h.said(parent.chatId, "p1", "In the room");
    h.said(topic.chatId, "t1", "In the topic");
    await h.send("PUT", `/rooms/${parent.chatId}/pins/p1`);
    await h.send("PUT", `/rooms/${topic.chatId}/pins/t1`);
    return { h, parent, topic };
  }

  test("an account that is in neither finds neither, and changes nothing", async () => {
    const { h, parent, topic } = await twoRooms();
    h.who.name = "ola";
    const none = { start: 404, file: 404, read: 404, pin: 404, unpin: 404 };
    expect(await doors(h, parent.chatId, "p1")).toEqual(none);
    expect(await doors(h, topic.chatId, "t1")).toEqual(none);
    h.who.name = "mira";
    expect((await h.send("GET", `/rooms/${parent.chatId}/pins`)).body.pins.map(({ id }) => id)).toEqual(["p1"]);
    expect((await h.send("GET", `/rooms/${topic.chatId}`)).body.room.topic).toEqual({ of: parent.chatId, tag: "Research" });
  });

  test("who spoke in a topic and not in its room has the topic alone", async () => {
    const { h, parent, topic } = await twoRooms();
    h.said(topic.chatId, "t2", "I am here too", "ola");
    h.who.name = "ola";
    expect(await doors(h, topic.chatId, "t2")).toEqual({ start: 400, file: 200, read: 200, pin: 200, unpin: 200 });
    expect(await doors(h, parent.chatId, "p1")).toEqual({ start: 404, file: 404, read: 404, pin: 404, unpin: 404 });
    // Nor through the topic: a message of the room is not one of the topic's.
    expect((await h.send("PUT", `/rooms/${topic.chatId}/pins/p1`)).status).toBe(404);
  });

  test("an account that only looks reads the pins of a room it is in, and is refused every change", async () => {
    const { h, parent, topic } = await twoRooms();
    h.who.role = "viewer";
    const looks = { start: 403, file: 403, read: 200, pin: 403, unpin: 403 };
    expect(await doors(h, parent.chatId, "p1")).toEqual(looks);
    expect(await doors(h, topic.chatId, "t1")).toEqual(looks);
  });
});
