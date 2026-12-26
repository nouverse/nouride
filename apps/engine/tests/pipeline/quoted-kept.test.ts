/**
 * What a message answers is kept beside its words (`commons/quoted-messages.ts`, `quotedOf` in `pipeline/quoted.ts`):
 * on the turn that answers it, on the room's own line, on a message read by a turn at work and in the event stream.
 *
 * It was kept in the words. A turn's question held the quote in front, so a conversation begun by a reply was named by
 * the message its person had answered, a restart said it had been working on that, and a room's line said nothing of it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MessageEnvelope, Tool } from "@nouride/shared";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { mergeEnvelopes } from "@/modules/pipeline/messages.ts";
import { quotedOf } from "@/modules/pipeline/quoted.ts";
import { toTurnPayload } from "@/modules/turns/transcript.ts";
import { conversationOf, envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { cliChat } from "./chats-by-hand.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0).reverse()) bench.dispose();
});

const QUESTION = "Which one shall I merge,\nthe first or the second?";
const ANSWERS = { replyTo: "q1", quotedText: QUESTION, quotedSender: "Nouva" };
const KEPT = [{ id: "q1", name: "Nouva", text: QUESTION }];

async function chat(options: BenchOptions = {}) {
  let rooms: RoomMessageStore | undefined;
  const gateway = new FakeGateway("telegram:main");
  const bench = await pipelineBench({
    turns: Array.from({ length: 6 }, (_, i) => ({ text: `answer ${i + 1}` })),
    gateway,
    ...options,
    deps: (made) => ({ roomMessages: (rooms = new RoomMessageStore(made.db)) }),
  });
  benches.push(bench);
  bench.pipeline.attach();
  const say = async (id: string, text: string, over: Partial<MessageEnvelope> = {}) => {
    gateway.receive(envelope({ id, text, timestamp: Date.now(), ...over }));
    await bench.pipeline.idle();
  };
  const turns = () => bench.turns.forChat("telegram:main", "chat-1");
  const read = (request = 0) => String(conversationOf(bench.requests[request]?.messages ?? []).at(-1)?.content);
  return { bench, say, turns, read, rooms: () => rooms!.forChat("telegram:main", "chat-1") };
}

describe("a reply in a one-to-one chat", () => {
  test("the turn's question is the person's words alone, what they answer beside them, and the agent reads both", async () => {
    const c = await chat();
    await c.say("m1", "the second", ANSWERS);
    const [turn] = c.turns();
    expect(turn!.prompt).toBe("the second");
    expect(turn!.quoted).toEqual(KEPT);
    // To whoever draws the conversation, and in the list that names it.
    expect(toTurnPayload(turn!)).toMatchObject({ prompt: "the second", quoted: KEPT });
    expect(c.bench.turns.titles().get(turn!.sessionId)).toBe("the second");
    expect(c.read()).toStartWith("> [Nouva]: Which one shall I merge,\n> the first or the second?\n\nthe second\n");
    // And to whoever follows the stream, as its contract has it.
    const start = c.bench.events.list({ limit: 50 }).find((row) => row.kind === "turn" && row.data.phase === "start")!;
    expect(start.data).toMatchObject({ prompt: "the second", quoted: KEPT });
  });

  test("a message that answers nothing keeps nothing", async () => {
    const c = await chat();
    await c.say("m1", "merge the second");
    expect(c.bench.db.prepare("SELECT quoted FROM turn_records").all()).toEqual([{ quoted: null }]);
    expect(c.turns()[0]).not.toHaveProperty("quoted");
    expect(toTurnPayload(c.turns()[0]!)).not.toHaveProperty("quoted");
    expect(c.bench.events.list({ limit: 50 }).some((row) => "quoted" in row.data)).toBe(false);
  });

  test("a command sent as a reply keeps what it answered with its answer", async () => {
    const c = await chat();
    await c.say("m1", "/status", ANSWERS);
    expect(c.bench.requests).toHaveLength(0);
    expect(c.turns()[0]).toMatchObject({ prompt: "/status", quoted: KEPT, status: "done" });
    const note = c.bench.events.list({ limit: 50 }).find((row) => row.kind === "turn" && row.data.phase === "note")!;
    expect(note.data).toMatchObject({ prompt: "/status", quoted: KEPT });
  });

  test("what it answers counts for the reminders on the message too: the subject is often there alone", async () => {
    const c = await chat({ agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["web_search"]\n' });
    const search: Tool = { requiresApproval: false, definition: { name: "web_search", description: "searches", parameters: { type: "object", properties: {} } }, execute: async () => ({ content: "", isError: false }) };
    c.bench.pipeline.setTools(new Map([["web_search", search]]));
    await c.say("m1", "what is it now?", { replyTo: "q1", quotedText: "The price of gold was 1.9 million." });
    await c.say("m2", "and why?", { replyTo: "q2", quotedText: "It went up." });
    const sent = (request: number) => JSON.stringify(c.bench.requests[request]!.messages.at(-1));
    expect(sent(0)).toContain("check with `web_search`");
    expect(sent(1)).not.toContain("check with `web_search`");
  });

  test("files alone sent as a reply still say so, with what they answer", async () => {
    const c = await chat();
    await c.say("m1", "", { ...ANSWERS, attachments: [{ type: "image", mimeType: "image/png", url: "file:///nowhere/a.png", filename: "a.png" }] });
    expect(c.turns()[0]).toMatchObject({ prompt: "(attachment)", quoted: KEPT });
  });
});

describe("in a group", () => {
  const inGroup = { chatType: "group", senderName: "Rina" } as const;

  test("the room's own line keeps what it answers, whether or not an agent answered it", async () => {
    const c = await chat({ config: { agents: { groups_require_mention: true } } });
    await c.say("m1", "I would take the second", { ...inGroup, replyTo: "p7", quotedText: "Which one?", quotedSender: "Mira" });
    await c.say("m2", "@nouva do that", { ...inGroup, mentions: ["nouva"], ...ANSWERS });
    await c.say("m3", "thanks", inGroup);
    expect(c.rooms().map(({ text, quoted }) => ({ text, quoted }))).toEqual([
      { text: "I would take the second", quoted: [{ id: "p7", name: "Mira", text: "Which one?" }] },
      { text: "@nouva do that", quoted: KEPT },
      { text: "thanks", quoted: undefined },
    ]);
    expect(c.bench.db.prepare("SELECT quoted FROM chat_messages WHERE id = 'm3'").all()).toEqual([{ quoted: null }]);
    expect(c.turns().map(({ prompt, quoted }) => ({ prompt, quoted }))).toEqual([{ prompt: "do that", quoted: KEPT }]);
  });

  test("a tag alone is recorded as the tag, not as a file nobody sent, and under a message it is asked about that message", async () => {
    const c = await chat();
    // As an adapter hands it over: it took its own bot's tag off, and nothing was behind it.
    const tag = { ...inGroup, mentions: ["nouva"], mentionsSelf: true };
    await c.say("m1", "", { ...tag, ...ANSWERS });
    await c.say("m2", "", tag);
    expect(c.turns().map(({ prompt, quoted }) => ({ prompt, quoted }))).toEqual([{ prompt: "@Nouva", quoted: KEPT }, { prompt: "@Nouva", quoted: undefined }]);
    expect(c.read()).toContain("> [Nouva]: Which one shall I merge,");
    expect(c.read(1)).toContain("tagged with no words");
  });
});

describe("a message sent while a turn works", () => {
  test("is drawn on that turn with its own id and what it answers, and becomes the next question with both", async () => {
    const c = await cliChat(benches);
    const first = await c.ask("m1", "look at both branches");
    await first.step();
    c.say("m2", "leave the first", { replyTo: "q1", quotedText: "Merge the first?", quotedSender: "Nouva" });
    c.say("m3", "and tell me");
    const drawn = () => c.made.turns.forChat("telegram:main", "chat-1")[0]!.steps.filter((step) => step.kind === "steer").map(({ text, messageId, quoted }) => ({ text, messageId, quoted }));
    expect(drawn()).toEqual([
      { text: "leave the first", messageId: "m2", quoted: [{ id: "q1", name: "Nouva", text: "Merge the first?" }] },
      { text: "and tell me", messageId: "m3", quoted: undefined },
    ]);
    // Drawn again where it was edited before the turn read it, and still the same message.
    c.say("m2:edited:1", "leave both", { edit: { of: "m2", sentAt: Date.now() }, replyTo: "q1", quotedText: "Merge the first?", quotedSender: "Nouva" });
    expect(drawn().map(({ text, messageId }) => ({ text, messageId }))).toEqual([{ text: "and tell me", messageId: "m3" }, { text: "✎ leave both", messageId: "m2" }]);
    first.end("Looked at both.");
    (await c.turn(2)).end("Left them.");
    await c.made.pipeline.idle();
    const next = c.made.turns.forChat("telegram:main", "chat-1").at(-1)!;
    expect(next.prompt).toBe("leave both\n\nand tell me");
    expect(next.quoted).toEqual([{ id: "q1", name: "Nouva", text: "Merge the first?" }]);
  });
});

describe("how much is kept", () => {
  const reply = (id: string, over: Partial<MessageEnvelope>) => envelope({ id, text: `words of ${id}`, replyTo: `to-${id}`, quotedText: `asked in ${id}`, ...over });

  test("of several replies that became one question, each one's, in the order they were said", () => {
    expect(quotedOf([reply("m1", {}), envelope({ id: "m2", text: "and" }), reply("m3", { quotedSender: "Mira" }), reply("m4", { quotedAgent: "nero" })].reduce(mergeEnvelopes))).toEqual([
      { id: "to-m1", text: "asked in m1" },
      { id: "to-m3", name: "Mira", text: "asked in m3" },
      { id: "to-m4", agentId: "nero", text: "asked in m4" },
    ]);
  });

  test("the first 500 characters of a long one, ten of them at most, and none that says nothing", () => {
    const [long] = quotedOf(reply("m1", { quotedText: `  ${"word ".repeat(200)}` }));
    expect(long!.text.length).toBeLessThanOrEqual(500);
    expect(long!.text.startsWith("word word")).toBe(true);
    expect(long!.text.endsWith("word…")).toBe(true);
    expect(quotedOf(Array.from({ length: 14 }, (_, i) => reply(`m${i}`, {})).reduce(mergeEnvelopes))).toHaveLength(10);
    // A picture answered without a word of its own: an id, and nothing to show.
    expect(quotedOf(envelope({ id: "m1", text: "this one", replyTo: "p1" }))).toEqual([]);
    expect(quotedOf(envelope({ id: "m1", text: "this one", replyTo: "p1", quotedText: "  " }))).toEqual([]);
  });
});
