/**
 * A room's transcript holds its newest turns, and no message from before the oldest of them: sent on their own, older
 * messages read as if the agents had never answered.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import { sessionIdFor } from "@nouride/shared";
import type { Transcript } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { tempDir, turnStore } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

const ROOM = { gatewayId: "web:dashboard", chatId: "room-1" };

/** A room where `answered` messages each had a turn, and one nobody answered was said before them all. */
async function room(answered: number): Promise<Transcript> {
  const dataDir = tempDir("long-room");
  cleanup.push(() => removePath(dataDir));
  const db = await openAndMigrate(join(dataDir, "test.db"));
  cleanup.push(() => db.close());
  const turns = turnStore(db);
  const said = new RoomMessageStore(db);
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "u0", username: "admin" } });
    await next();
  });
  registerChatRoutes(app as never, { local: { id: ROOM.gatewayId }, sessions: new SessionStore(db), turns, roomMessages: said, rooms: { hasMembers: () => true, membersOf: () => ["nouva"], get: () => null }, audit: { record: () => undefined }, ctx: { config: { daemon: {}, people: [] } } } as never);
  const say = (id: string, at: number) => said.record({ ...ROOM, id, senderId: "u0", text: id, at });
  say("aside", 1);
  for (let i = 0; i < answered; i += 1) {
    say(`m${i}`, 10 + i);
    const turn = turns.begin({ ...ROOM, sessionId: sessionIdFor({ agentId: "nouva", ...ROOM }), agentId: "nouva", prompt: `m${i}`, messageId: `m${i}` });
    turns.finish(turn, { status: "done", reply: "ok" });
  }
  return (await (await app.request(`/rooms/${ROOM.chatId}/turns`)).json()) as Transcript;
}

test("a room past its limit of turns sends no message older than the oldest turn it sends", async () => {
  const transcript = await room(201);
  expect(transcript.turns).toHaveLength(200);
  expect(transcript.messages!.map((message) => message.id)).toEqual(transcript.turns.map((turn) => turn.messageId!));
});

test("a room within it keeps everything said, answered or not", async () => {
  const transcript = await room(200);
  expect(transcript.turns).toHaveLength(200);
  expect(transcript.messages!).toHaveLength(201);
  expect(transcript.messages![0]?.id).toBe("aside");
});
