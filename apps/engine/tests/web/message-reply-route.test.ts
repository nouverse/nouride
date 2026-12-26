/**
 * A message of the dashboard's chat sent as a reply: `replyTo` of `POST /chat/send` (`web/control/routes/chat-send.ts`,
 * `web/control/said-here.ts`). The page sends the id of the message it answers and no words. The daemon reads them,
 * and fills what a reply on a chat app fills, so an agent reads the two alike. Over the real pipeline, the dashboard's
 * own connection and the chat's routes.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { TransientSecrets } from "@nouride/secrets";
import type { ChatSent, Transcript } from "@nouride/wire";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { RoomPinStore } from "@/modules/rooms/room-pins.store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { registerRoomTopicRoutes } from "@/modules/web/control/routes/room-topics.ts";
import { UploadStore } from "@/modules/web/control/uploads.ts";
import { conversationOf } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";

const LOCAL = "web:dashboard";
const ACCOUNTS = [
  { id: "u1", username: "mira", displayName: "Mira", role: "operator" },
  { id: "u2", username: "rudi", displayName: "", role: "admin" },
];
/** A GitHub token's shape, made here rather than written out: a scanner reads the source too. */
const TOKEN = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;
const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (char) => char.charCodeAt(0));

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0).reverse()) bench.dispose();
});

type Sent = { status: number; body: ChatSent & { error?: string; plain?: string } };

async function dashboard(answers: NonNullable<BenchOptions["turns"]> = [{ text: "Tuesday or Friday." }, { text: "Friday it is." }, { text: "Noted." }]) {
  const local = new LocalGateway();
  let stores!: { rooms: RoomStore; roomMessages: RoomMessageStore; chatEvents: ChatEventStore };
  let uploads!: UploadStore;
  const bench = await pipelineBench({
    agents: [{ id: "nouva", identity: "# IDENTITY\n- **Name:** Nouva\n" }, { id: "nero", identity: "# IDENTITY\n- **Name:** Nero\n" }],
    gateways: [local],
    turns: answers,
    config: { agents: { mentions_enabled: true, groups_require_mention: true }, daemon: { orchestrator: "nouva" } },
    deps: ({ db, dataDir }) => {
      stores = { rooms: new RoomStore(db), roomMessages: new RoomMessageStore(db), chatEvents: new ChatEventStore(db) };
      uploads = new UploadStore(join(dataDir, "uploads"));
      return { ...stores, heldSecrets: new TransientSecrets(), attachmentIndex: new ChatAttachmentIndex(db), attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 1_000_000 }) };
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
  registerChatRoutes(app as never, deps as never);
  registerRoomTopicRoutes(app as never, deps as never);
  const send = async (body: Record<string, unknown>): Promise<Sent> => {
    const answer = await app.request("/chat/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: answer.status, body: (await answer.json()) as Sent["body"] };
  };
  return {
    bench,
    ...stores,
    send,
    /** Sent, answered, and its turn over. */
    say: async (body: Record<string, unknown>) => {
      const sent = await send(body);
      await bench.pipeline.idle();
      return sent.body;
    },
    as: (username: string) => void (who = ACCOUNTS.find((account) => account.username === username)!),
    transcript: async (path: string) => (await (await app.request(path)).json()) as Transcript,
    room: (chatId: string, agentIds: string[], topic?: { of: string }) => void stores.rooms.create({ gatewayId: LOCAL, chatId, agentIds, title: chatId, createdBy: "mira", ...(topic ? { topic } : {}) }),
    /** The turns of a chat, oldest first, each with whose it is, what was asked and what that answers. */
    turns: (chatId: string) => bench.turns.forChat(LOCAL, chatId),
    /** The last thing the `n`-th request to a model says. */
    read: (n: number) => String(conversationOf(bench.requests[n]?.messages ?? []).at(-1)?.content),
    upload: async (name: string) => ({ path: (await uploads.save({ name, mimeType: "image/png", bytes: PIXEL })).path, mimeType: "image/png", filename: name }),
  };
}

describe("in a chat with one agent", () => {
  test("an answer is quoted by its turn's id, with the daemon's own words of it, and the line is there on the next read", async () => {
    const h = await dashboard();
    const first = await h.say({ chatId: "web-1", agent: "nouva", text: "when does the boat leave?" });
    const [answer] = h.turns("web-1");
    // Words of the page's own beside the id are not read: nobody puts any in an agent's mouth.
    await h.say({ sessionId: first.sessionId, text: "the second", replyTo: answer!.id, quotedText: "Never." });
    expect(h.read(1)).toStartWith("> [Nouva]: Tuesday or Friday.\n\nthe second");

    const quoted = [{ id: answer!.id, name: "Nouva", agentId: "nouva", text: "Tuesday or Friday." }];
    const read = await h.transcript(`/sessions/${encodeURIComponent(first.sessionId)}/turns`);
    expect(read.turns.map((turn) => ({ prompt: turn.prompt, quoted: turn.quoted }))).toEqual([
      { prompt: "when does the boat leave?", quoted: undefined },
      { prompt: "the second", quoted },
    ]);
    // Its first message was no reply: the model read no quote over it.
    expect(h.read(0)).not.toContain("> ");
  });

  test("a person's own message is quoted by the id its send was answered with, under the name its agent knows them by", async () => {
    const h = await dashboard();
    const first = await h.say({ chatId: "web-1", agent: "nouva", text: "book the ferry" });
    await h.say({ sessionId: first.sessionId, text: "for two", replyTo: first.messageId });
    expect(h.read(1)).toStartWith("> [Mira]: book the ferry\n\nfor two");
    expect(h.turns("web-1").at(-1)!.quoted).toEqual([{ id: first.messageId, name: "Mira", text: "book the ferry" }]);
    // An admin who answers it there answers Mira's words, not their own, and is known by their username where that is all there is.
    h.as("rudi");
    const second = await h.say({ sessionId: first.sessionId, text: "by card", replyTo: first.messageId });
    expect(h.read(2)).toStartWith("> [Mira]: book the ferry\n\nby card");
    h.as("mira");
    await h.say({ sessionId: first.sessionId, text: "fine", replyTo: second.messageId });
    expect(h.read(3)).toStartWith("> [rudi]: by card\n\nfine");
  });

  test("a message its agent read while it worked is there to answer too", async () => {
    const h = await dashboard();
    const first = await h.say({ chatId: "web-1", agent: "nouva", text: "book the ferry" });
    const [turn] = h.turns("web-1");
    h.bench.turns.step(turn!.id, "steer", "for two", { messageId: "m-before" });
    h.bench.turns.step(turn!.id, "steer", "not on a Sunday", { messageId: "m-steer" });
    await h.say({ sessionId: first.sessionId, text: "or a Monday", replyTo: "m-steer" });
    expect(h.read(1)).toStartWith("> not on a Sunday\n\nor a Monday");
    expect(h.turns("web-1").at(-1)!.quoted).toEqual([{ id: "m-steer", text: "not on a Sunday" }]);
  });

  test("an id of another conversation, of a message that is gone and of nothing at all are refused alike, and nothing is written", async () => {
    const h = await dashboard();
    const here = await h.say({ chatId: "web-1", agent: "nouva", text: "book the ferry" });
    const other = await h.say({ chatId: "web-2", agent: "nouva", text: "the other matter" });
    const [answer] = h.turns("web-2");
    const refused = { status: 404, body: { error: "no such message in this conversation", plain: "The message you are answering is not there any more. Take the reply off, then send." } };
    for (const replyTo of [other.messageId, answer!.id, "turn_none", ""]) expect(await h.send({ sessionId: here.sessionId, text: "yes", replyTo })).toEqual(refused as never);

    h.bench.turns.deleteForSession(here.sessionId);
    expect(await h.send({ sessionId: here.sessionId, text: "yes", replyTo: here.messageId })).toEqual(refused as never);
    // A chat not begun holds no message, and a refused one is not begun: nobody's empty conversation is left in the list.
    expect(await h.send({ chatId: "web-3", agent: "nouva", text: "yes", replyTo: here.messageId })).toEqual(refused as never);
    expect(h.bench.sessions.find("ses_nouva:web:dashboard:web-3")).toBeFalsy();

    expect((await h.send({ sessionId: other.sessionId, text: "yes", replyTo: 7 })).status).toBe(400);
    await h.bench.pipeline.idle();
    expect(h.bench.requests).toHaveLength(2);
  });

  test("what the daemon wrote to wake its agent is nobody's message", async () => {
    const h = await dashboard();
    const first = await h.say({ chatId: "web-1", agent: "nouva", text: "book the ferry" });
    const woke = h.bench.turns.begin({ sessionId: first.sessionId, agentId: "nouva", gatewayId: LOCAL, chatId: "web-1", prompt: "job 7 finished", messageId: "job:7", senderId: "nouride:system" });
    h.bench.turns.finish(woke, { status: "done", reply: "It is booked." });
    expect((await h.send({ sessionId: first.sessionId, text: "which?", replyTo: "job:7" })).status).toBe(404);
    await h.say({ sessionId: first.sessionId, text: "which?", replyTo: woke });
    expect(h.read(1)).toStartWith("> [Nouva]: It is booked.\n\nwhich?");
  });

  test("a credential in the words answered stays the handle it was kept as", async () => {
    const h = await dashboard();
    const first = await h.say({ chatId: "web-1", agent: "nouva", text: `deploy with ${TOKEN} please` });
    const handle = /\$TMP_SECRET_[0-9A-F]{12}/.exec(first.text)?.[0];
    expect(handle).toBeDefined();
    await h.say({ sessionId: first.sessionId, text: "to staging", replyTo: first.messageId });
    expect(h.read(1)).toStartWith(`> [Mira]: deploy with ${handle} please\n\nto staging`);
    // And one an agent said, kept as it said it, is taken out of the quote as it is out of a chat app's.
    const said = h.bench.turns.begin({ sessionId: first.sessionId, agentId: "nouva", gatewayId: LOCAL, chatId: "web-1", prompt: "/key" });
    h.bench.db.prepare("UPDATE turn_records SET status = 'done', reply = ? WHERE id = ?").run(`it is ${TOKEN}`, said);
    await h.say({ sessionId: first.sessionId, text: "use that", replyTo: said });
    expect(h.read(2)).toMatch(/> \[Nouva\]: it is \$TMP_SECRET_[0-9A-F]{12}\n\nuse that/);
    expect(JSON.stringify(h.bench.requests)).not.toContain(TOKEN);
    expect(JSON.stringify(h.turns("web-1").map((turn) => turn.quoted))).not.toContain(TOKEN);
  });

  test("a picture sent with no words is called by its name, and the picture goes with it", async () => {
    const h = await dashboard();
    const first = await h.say({ chatId: "web-1", agent: "nouva", attachments: [await h.upload("harbour.png")] });
    // What its agent sent back on that turn is no file of the person's.
    h.bench.turns.addAttachment(h.turns("web-1")[0]!.id, { name: "tides.pdf", mimeType: "application/pdf", kind: "file", direction: "out" });
    await h.say({ sessionId: first.sessionId, text: "which boat is this?", replyTo: first.messageId });
    expect(h.turns("web-1").at(-1)!.quoted).toEqual([{ id: first.messageId, name: "Mira", text: "harbour.png" }]);
    const asked = JSON.stringify(conversationOf(h.bench.requests[1]!.messages).at(-1));
    expect(asked).toContain("> [Mira]: harbour.png");
    expect(asked).toContain("data:image/png;base64,");
    // The same words typed, with no file, are words.
    const typed = await h.say({ sessionId: first.sessionId, text: "(attachment)" });
    await h.say({ sessionId: first.sessionId, text: "I meant the map", replyTo: typed.messageId });
    expect(h.turns("web-1").at(-1)!.quoted![0]!.text).toBe("(attachment)");
  });

  test("an answer is what the chat draws of it: the question it asked, the file it sent, why there is none", async () => {
    const h = await dashboard();
    const first = await h.say({ chatId: "web-1", agent: "nouva", text: "book the ferry" });
    const made = (reply: string, more: { error?: string } = {}) => {
      const id = h.bench.turns.begin({ sessionId: first.sessionId, agentId: "nouva", gatewayId: LOCAL, chatId: "web-1", prompt: "x" });
      h.bench.turns.finish(id, { status: more.error ? "failed" : "done", reply, ...more });
      return id;
    };
    const quoteOf = async (replyTo: string) => {
      const sent = await h.send({ sessionId: first.sessionId, text: "this one", replyTo });
      await h.bench.pipeline.idle();
      return sent.status === 200 ? h.turns("web-1").at(-1)!.quoted?.[0]?.text : sent.status;
    };
    const asked = made("I asked you which.");
    h.bench.turns.askedQuestion(asked, { text: "Which boat?", choices: ["The first", "The second"] });
    expect(await quoteOf(asked)).toBe("Which boat?");
    expect(await quoteOf(made("<think>two of them</think>The **first**."))).toBe("The **first**.");
    const sent = made("");
    h.bench.turns.addAttachment(sent, { name: "in.png", mimeType: "image/png", kind: "image", direction: "in" });
    h.bench.turns.addAttachment(sent, { name: "tickets.pdf", mimeType: "application/pdf", kind: "file", direction: "out" });
    expect(await quoteOf(sent)).toBe("tickets.pdf");
    expect(await quoteOf(made("", { error: "The model did not answer." }))).toBe("The model did not answer.");
    // One that said nothing, and gave no reason, is not there to answer.
    expect(await quoteOf(made(""))).toBe(404);
  });

  test("a long answer is handed over as far as a chat app's message goes, and less of it is kept", async () => {
    const long = `${"a tide table line. ".repeat(400)}THE END`;
    const h = await dashboard([{ text: long }, { text: "Noted." }]);
    const first = await h.say({ chatId: "web-1", agent: "nouva", text: "the tides?" });
    const [answer] = h.turns("web-1");
    await h.say({ sessionId: first.sessionId, text: "until when?", replyTo: answer!.id });
    const [quote] = h.read(1).split("\n\n");
    expect(quote).toHaveLength("> [Nouva]: ".length + 4_000);
    expect(quote).toEndWith("…");
    expect(h.turns("web-1").at(-1)!.quoted![0]!.text).toHaveLength(500);
  });
});

describe("in a room", () => {
  const ran = (h: Awaited<ReturnType<typeof dashboard>>, chatId = "r1") => h.turns(chatId).map((turn) => `${turn.agentId}: ${turn.prompt}`);

  test("an answer is quoted, and the reply reaches the agent it answers with no tag", async () => {
    const h = await dashboard();
    h.room("r1", ["nouva", "nero"]);
    await h.say({ chatId: "r1", text: "@nero when does the boat leave?" });
    const [answer] = h.turns("r1");
    // Whoever answers with no tag here is another one, which a reply to Nero's answer is not for.
    await h.say({ chatId: "r1", text: "nice weather" });
    const reply = await h.say({ chatId: "r1", text: "the second", replyTo: answer!.id });
    expect(ran(h)).toEqual(["nero: when does the boat leave?", "nouva: nice weather", "nero: the second"]);
    expect(h.read(2)).toContain("> [Nero]: Tuesday or Friday.\n\nthe second");

    const quoted = [{ id: answer!.id, name: "Nero", agentId: "nero", text: "Tuesday or Friday." }];
    const read = await h.transcript("/rooms/r1/turns");
    expect(read.messages!.map((message) => ({ text: message.text, quoted: message.quoted }))).toEqual([
      { text: "@nero when does the boat leave?", quoted: undefined },
      { text: "nice weather", quoted: undefined },
      { text: "the second", quoted },
    ]);
    // That line is there to answer in its turn, by the id its send was answered with.
    await h.say({ chatId: "r1", text: "@nouva is that right?", replyTo: reply.messageId });
    expect(ran(h).at(-1)).toBe("nouva: is that right?");
    expect(h.read(3)).toContain("> [Mira]: the second\n\nis that right?");
  });

  test("with a tag of another agent, both answer it", async () => {
    const h = await dashboard();
    h.room("r1", ["nouva", "nero"]);
    await h.say({ chatId: "r1", text: "@nero when does the boat leave?" });
    await h.say({ chatId: "r1", text: "@nouva is he right?", replyTo: h.turns("r1")[0]!.id });
    expect(ran(h).slice(1).sort()).toEqual(["nero: @nouva is he right?", "nouva: @nouva is he right?"]);
  });

  test("an agent taken out of the room since is not woken by a reply to what it said there", async () => {
    const h = await dashboard();
    h.room("r1", ["nouva", "nero"]);
    await h.say({ chatId: "r1", text: "@nero when does the boat leave?" });
    h.rooms.remove(LOCAL, "r1", "nero");
    await h.say({ chatId: "r1", text: "the second", replyTo: h.turns("r1")[0]!.id });
    expect(ran(h).at(-1)).toBe("nouva: the second");
    expect(h.read(1)).toContain("> [Nero]: Tuesday or Friday.");
  });

  test("a reply to what a person said is for whoever answers there with no tag, though another agent has answered it", async () => {
    const h = await dashboard();
    h.room("r1", ["nouva", "nero"]);
    const said = await h.say({ chatId: "r1", text: "@nero the boat leaves on Friday" });
    await h.say({ chatId: "r1", text: "and comes back on Sunday", replyTo: said.messageId });
    expect(ran(h)).toEqual(["nero: the boat leaves on Friday", "nouva: and comes back on Sunday"]);
    expect((await h.transcript("/rooms/r1/turns")).messages!.at(-1)!.quoted).toEqual([{ id: said.messageId, name: "Mira", text: "@nero the boat leaves on Friday" }]);
  });

  test("a topic is a conversation of its own: what was said in its room, or in a chat, is not there to answer", async () => {
    const h = await dashboard();
    h.room("r1", ["nouva", "nero"]);
    h.room("t1", ["nouva", "nero"], { of: "r1" });
    const said = await h.say({ chatId: "r1", text: "@nero when does the boat leave?" });
    const alone = await h.say({ chatId: "web-1", agent: "nouva", text: "book the ferry" });
    // And in a chat of the same id on another connection, which is another chat.
    const elsewhere = h.bench.turns.begin({ sessionId: "ses_nero:telegram:main:t1", agentId: "nero", gatewayId: "telegram:main", chatId: "t1", prompt: "x" });
    h.bench.turns.finish(elsewhere, { status: "done", reply: "Said on Telegram." });
    const ids = [said.messageId, h.turns("r1")[0]!.id, alone.messageId, h.turns("web-1")[0]!.id, elsewhere];
    for (const replyTo of ids) expect((await h.send({ chatId: "t1", text: "@nouva this one", replyTo })).status).toBe(404);
    expect((await h.transcript("/rooms/t1/turns")).messages).toEqual([]);
    expect((await h.send({ chatId: "r1", text: "@nouva this one", replyTo: said.messageId })).status).toBe(200);
  });

  test("files sent with no words are pinned and quoted by their names", async () => {
    const h = await dashboard();
    h.room("r1", ["nouva", "nero"]);
    const sent = await h.say({ chatId: "r1", attachments: [await h.upload("harbour.png"), await h.upload("map.png")] });
    await h.say({ chatId: "r1", text: "@nero where is this?", replyTo: sent.messageId });
    expect(h.turns("r1").at(-1)!.quoted).toEqual([{ id: sent.messageId, name: "Mira", text: "harbour.png, map.png" }]);
  });
});
