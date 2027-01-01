/**
 * The dashboard's own chat over the real pipeline: its connection, the routes of the chat, its list, a room and the
 * Groups page, the uploads and the list of files, with an account of an operator and one of an admin signed in by turns. For a test of what a message
 * sent there leaves behind, and what the page is handed of it.
 */

import { afterEach } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { TransientSecrets } from "@nouride/secrets";
import type { Gateway } from "@nouride/shared";
import type { ChatSent, Transcript } from "@nouride/wire";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import { NamedFilesStore } from "@/modules/pipeline/named-files.store.ts";
import { RoomPinStore } from "@/modules/rooms/room-pins.store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { registerChatListRoutes } from "@/modules/web/control/routes/chat-list.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { registerGroupRoutes } from "@/modules/web/control/routes/groups.ts";
import { registerRoomTopicRoutes } from "@/modules/web/control/routes/room-topics.ts";
import { registerRoomRoutes } from "@/modules/web/control/routes/rooms.ts";
import { UploadStore } from "@/modules/web/control/uploads.ts";
import { conversationOf } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions, type Made } from "../pipeline-bench.ts";

export const LOCAL = "web:dashboard";
const ACCOUNTS = [
  { id: "u1", username: "mira", displayName: "Mira", role: "operator" },
  { id: "u2", username: "rudi", displayName: "", role: "admin" },
  { id: "u3", username: "sari", displayName: "Sari", role: "operator" },
];
export const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (char) => char.charCodeAt(0));

type Sent = { status: number; body: ChatSent & { error?: string; plain?: string } };

interface ChatOptions {
  /** What the model answers, request by request. */
  answers?: NonNullable<BenchOptions["turns"]>;
  /** Connections beside the dashboard's own. */
  gateways?: Gateway[];
  /** `[queue]`, as an operator writes it. */
  queue?: Record<string, unknown>;
  /** Any dependency of the pipeline beside the ones here. */
  deps?: (made: Made) => Partial<PipelineDeps>;
}

/** Makes one per call and puts each away after its test. Called once, at the top of the file. */
export function dashboardChats() {
  const benches: Bench[] = [];
  afterEach(() => {
    for (const bench of benches.splice(0).reverse()) bench.dispose();
  });
  return (options?: ChatOptions) => dashboardChat(benches, options);
}

async function dashboardChat(benches: Bench[], { answers = [{ text: "Tuesday or Friday." }, { text: "Friday it is." }, { text: "Noted." }], gateways = [], queue, deps: more }: ChatOptions = {}) {
  const local = new LocalGateway();
  let stores!: { rooms: RoomStore; roomMessages: RoomMessageStore; chatEvents: ChatEventStore; attachmentIndex: ChatAttachmentIndex };
  let uploads!: UploadStore;
  const bench = await pipelineBench({
    agents: [{ id: "nouva", identity: "# IDENTITY\n- **Name:** Nouva\n" }, { id: "nero", identity: "# IDENTITY\n- **Name:** Nero\n" }],
    gateways: [local, ...gateways],
    turns: answers,
    config: { agents: { mentions_enabled: true, groups_require_mention: true }, daemon: { orchestrator: "nouva" }, ...(queue ? { queue } : {}) },
    deps: (made) => {
      const { db, dataDir } = made;
      const attachmentIndex = new ChatAttachmentIndex(db);
      stores = { rooms: new RoomStore(db), roomMessages: new RoomMessageStore(db), chatEvents: new ChatEventStore(db), attachmentIndex };
      uploads = new UploadStore(join(dataDir, "uploads"), attachmentIndex);
      return { ...stores, heldSecrets: new TransientSecrets(), attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 1_000_000 }), uploads, namedFiles: new NamedFilesStore(db), ...more?.(made) };
    },
  });
  benches.push(bench);
  bench.pipeline.attach();
  let who = ACCOUNTS[0]!;
  const deps = {
    ...stores,
    roomPins: new RoomPinStore(bench.db),
    local,
    uploads,
    sessions: bench.sessions,
    turns: bench.turns,
    registry: bench.registry,
    pipeline: bench.pipeline,
    users: { byId: (id: string) => ACCOUNTS.find((account) => account.id === id) ?? null },
    ctx: { config: bench.config },
    audit: { record: () => undefined },
  };
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: who.username, role: who.role, user: who });
    await next();
  });
  for (const register of [registerChatRoutes, registerRoomRoutes, registerRoomTopicRoutes, registerChatListRoutes, registerGroupRoutes]) register(app as never, deps as never);
  const send = async (body: Record<string, unknown>): Promise<Sent> => {
    const answer = await app.request("/chat/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: answer.status, body: (await answer.json()) as Sent["body"] };
  };
  return {
    bench,
    ...stores,
    local,
    uploads,
    send,
    /** Sent, answered, and its turn over. */
    say: async (body: Record<string, unknown>) => {
      const sent = await send(body);
      await bench.pipeline.idle();
      return sent.body;
    },
    as: (username: string) => void (who = ACCOUNTS.find((account) => account.username === username)!),
    get: (path: string) => app.request(path),
    remove: (path: string) => app.request(path, { method: "DELETE" }),
    transcript: async (path: string) => (await (await app.request(path)).json()) as Transcript,
    room: (chatId: string, agentIds: string[], topic?: { of: string }) => void stores.rooms.create({ gatewayId: LOCAL, chatId, agentIds, title: chatId, createdBy: "mira", ...(topic ? { topic } : {}) }),
    /** The turns of a chat, oldest first, each with whose it is, what was asked and what that answers. */
    turns: (chatId: string, gatewayId = LOCAL) => bench.turns.forChat(gatewayId, chatId),
    /** The last thing the `n`-th request to a model says. */
    read: (n: number) => String(conversationOf(bench.requests[n]?.messages ?? []).at(-1)?.content),
    upload: async (name: string, bytes = PIXEL, mimeType = "image/png") => ({ path: (await uploads.save({ name, mimeType, bytes })).path, mimeType, filename: name }),
  };
}
