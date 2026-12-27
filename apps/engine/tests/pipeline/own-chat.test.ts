/**
 * The one-to-one somebody has with a connection, by the id the platform gives that chat. On Telegram it is the account's;
 * on Discord a channel of its own, so what was put to the account stood under a name no answer from that chat carried.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { ownChatOf } from "@/modules/pipeline/known-rooms.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { tempDir } from "../helpers.ts";

const DISCORD = "discord:nova";
let dir: string;
let db: SqliteDb;
let sessions: SessionStore;
let roomMessages: RoomMessageStore;

beforeEach(async () => {
  dir = tempDir("own-chat");
  db = await openAndMigrate(join(dir, "test.db"));
  sessions = new SessionStore(db);
  roomMessages = new RoomMessageStore(db);
});
afterEach(() => {
  db.close();
  removePath(dir);
});

/** A conversation there that this account opened, moved last at `at`. */
function opened(chatId: string, account: string, at: number, gatewayId = DISCORD): void {
  sessions.keepOpened({ agentId: "nova", gatewayId, chatId }, `${gatewayId.split(":")[0]}:${account}`);
  db.prepare("UPDATE sessions SET updated_at = ? WHERE chat_id = ? AND gateway = ?").run(at, chatId, gatewayId);
}
const own = (account: string, gatewayId = DISCORD) => ownChatOf({ sessions, roomMessages }, gatewayId, account);

test("the chat they opened there, the one that moved last", () => {
  opened("channel-1", "214", 1);
  opened("channel-2", "214", 2);
  expect(own("214")).toBe("channel-2");
});

test("never a group they spoke first in, nor somebody else's chat, nor theirs on another connection", () => {
  opened("channel-1", "214", 1);
  opened("general", "214", 5);
  roomMessages.record({ id: "m1", gatewayId: DISCORD, chatId: "general", senderId: "214", text: "hello all" });
  opened("channel-of-999", "999", 6);
  opened("channel-elsewhere", "214", 7, "discord:nix");
  expect(own("214")).toBe("channel-1");
  expect(own("214", "discord:nix")).toBe("channel-elsewhere");
});

test("nor a chat this process has heard is a group, before its first line is kept", () => {
  opened("general", "214", 5);
  expect(ownChatOf({ sessions, roomMessages }, DISCORD, "214", { of: () => "channel" })).toBeUndefined();
});

test("nothing for an account that has not written there", () => {
  opened("channel-1", "214", 1);
  expect(own("21")).toBeUndefined();
  expect(own("214", "telegram:nova")).toBeUndefined();
});
