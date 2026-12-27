/**
 * The migration that brings topics and pins, on a database as the release before it left it (schema 112): a room there was is a room still, with its
 * name and its agents, a topic of nothing and with nothing pinned; and it can have both from then on.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { RoomPinStore } from "@/modules/rooms/room-pins.store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { tempDir } from "../helpers.ts";

const LOCAL = "web:dashboard";
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

test("a room made before there were topics comes through as it was, and can have topics and pins", async () => {
  const dir = tempDir("topics-upgrade");
  cleanup.push(() => removePath(dir));
  const path = join(dir, "nouride.db");
  const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 112));
  old.prepare("INSERT INTO chat_rooms (gateway_id, chat_id, title, created_by, created_at) VALUES (?, 'room-1', 'Launch', 'mira', 7)").run(LOCAL);
  old.prepare("INSERT INTO chat_members (gateway_id, chat_id, agent_id, added_at) VALUES (?, 'room-1', 'nouva', 7)").run(LOCAL);
  old.close();

  const db = await openAndMigrate(path);
  cleanup.push(() => db.close());
  const [rooms, pins] = [new RoomStore(db), new RoomPinStore(db)];
  const room = rooms.get(LOCAL, "room-1")!;
  expect(room).toMatchObject({ title: "Launch", createdBy: "mira", createdAt: 7 });
  expect(room.members.map((member) => member.agentId)).toEqual(["nouva"]);
  expect("topic" in room).toBe(false);
  expect(pins.forChat(LOCAL, "room-1")).toEqual([]);

  rooms.create({ gatewayId: LOCAL, chatId: "room-2", agentIds: ["nouva"], title: "Permits", topic: { of: "room-1" } });
  pins.add(LOCAL, "room-1", { id: "m1", name: "Mira", text: "We open on Monday.", at: 9 });
  expect(rooms.get(LOCAL, "room-2")!.topic).toEqual({ of: "room-1" });
  expect(pins.forChat(LOCAL, "room-1")).toEqual([{ id: "m1", name: "Mira", text: "We open on Monday.", at: 9 }]);
});
