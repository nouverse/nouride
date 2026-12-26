/**
 * The files a message takes with it (`/chat/send`, over the real upload store): one that waited in the message's box
 * until its copy here was gone is refused by its name and nothing is sent, and a file is a spare copy, swept a day
 * later, only once a message really took it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { fileExistsSync, removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { UploadStore, type StoredUpload } from "@/modules/web/control/uploads.ts";
import { tempDir, turnStore } from "../helpers.ts";

const LOCAL = "web:dashboard";
const DAY = 24 * 60 * 60_000;

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

async function daemon() {
  const dataDir = tempDir("chat-files");
  cleanup.push(() => removePath(dataDir));
  const db = await openAndMigrate(join(dataDir, "test.db"));
  cleanup.push(() => db.close());
  const uploads = new UploadStore(join(dataDir, "uploads"), new ChatAttachmentIndex(db));
  const rooms = new RoomStore(db);
  const asleep = new Set<string>();
  const dispatched: { chatId: string; attachments?: { url: string }[] }[] = [];
  const agent = (id: string) => ({ config: { id, enabled: true, displayName: id } });
  const deps = {
    local: { id: LOCAL, dispatch: (request: (typeof dispatched)[number]) => (dispatched.push(request), { messageId: "msg_1", chatId: request.chatId, text: "" }) },
    sessions: new SessionStore(db),
    turns: turnStore(db),
    uploads,
    rooms,
    registry: { get: agent, enabled: () => [agent("ren")], isPaused: (id: string) => asleep.has(id) },
    pipeline: { answersWhilePaused: () => false },
    audit: { record: () => undefined },
    ctx: { config: { daemon: { orchestrator: "ren" }, people: [] } },
  };
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "token", actor: "token", role: "admin", user: null });
    await next();
  });
  registerChatRoutes(app as never, deps as never);
  const attach = (name: string) => uploads.save({ name, mimeType: "text/plain", bytes: new Uint8Array([1]) });
  const send = async (to: { agent?: string; chatId: string }, files: StoredUpload[]) => {
    const attachments = files.map((file) => ({ path: file.path, mimeType: file.mimeType, filename: file.name }));
    const res = await app.request("/chat/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...to, text: "look", attachments }) });
    return { status: res.status, body: (await res.json()) as { error?: string; plain?: string } };
  };
  /** The files left here a day and an hour from now. */
  const leftTomorrow = (files: StoredUpload[]) => {
    uploads.sweep(undefined, Date.now() + DAY + 60 * 60_000);
    return files.filter((file) => fileExistsSync(file.path)).map((file) => file.name);
  };
  return { attach, send, leftTomorrow, dispatched, rooms, asleep };
}

describe("a message with files", () => {
  test("is refused by the name of one that is gone, and nothing is sent", async () => {
    const h = await daemon();
    const [here, gone] = [await h.attach("here.txt"), await h.attach("gone.txt")];
    removePath(gone.path);
    const refused = await h.send({ agent: "ren", chatId: "web-1" }, [here, gone]);
    expect({ status: refused.status, plain: refused.body.plain }).toEqual({
      status: 400,
      plain: '"gone.txt" is not here any more: a file waits 7 days for its message to be sent. Take it out of the message and attach it again.',
    });
    expect(h.dispatched).toEqual([]);
  });

  test("leaves a spare copy of each, gone the next day; one attached and not sent waits on, and so does one whose message was refused", async () => {
    const h = await daemon();
    const [sent, waiting, refused] = [await h.attach("sent.txt"), await h.attach("waiting.txt"), await h.attach("refused.txt")];
    expect((await h.send({ agent: "ren", chatId: "web-1" }, [sent])).status).toBe(200);
    h.asleep.add("ren");
    expect((await h.send({ agent: "ren", chatId: "web-1" }, [refused])).status).toBe(409);
    expect(h.dispatched.map((one) => one.attachments?.map((file) => file.url))).toEqual([[sent.path]]);
    expect(h.leftTomorrow([sent, waiting, refused])).toEqual(["waiting.txt", "refused.txt"]);
  });

  test("into a room: the same", async () => {
    const h = await daemon();
    const room = h.rooms.create({ gatewayId: LOCAL, chatId: "room-1", agentIds: ["ren"] });
    const [sent, waiting] = [await h.attach("sent.txt"), await h.attach("waiting.txt")];
    expect((await h.send({ chatId: room.chatId }, [sent])).status).toBe(200);
    expect(h.dispatched.map((one) => one.chatId)).toEqual([room.chatId]);
    expect(h.leftTomorrow([sent, waiting])).toEqual(["waiting.txt"]);
  });
});
