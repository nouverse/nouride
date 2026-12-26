/**
 * Replies folded into one message (`pipeline/quoted.ts`): a person who answers two of an agent's messages while it
 * works, sends a photo and then a reply, or left both waiting at a restart, has them answered as one message. Each reply
 * keeps what it answers, over its own words.
 *
 * Only the first message's was kept. "Not this one", sent as a reply to an older question, reached its agent as words
 * about nothing, and in a room a photo followed by a reply to what Nix said was answered by nobody.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MessageEnvelope } from "@nouride/shared";
import { mergeEnvelopes } from "@/modules/pipeline/messages.ts";
import { quotedRefs, withQuotedContext } from "@/modules/pipeline/quoted.ts";
import { messageAttachmentRefs } from "@/modules/attachments/chat-attachments.store.ts";
import { conversationOf, envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { cliChat } from "./chats-by-hand.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0).reverse()) bench.dispose();
});

const reply = (id: string, text: string, to: string, quotedText = `what ${to} said`): MessageEnvelope => envelope({ id, text, replyTo: to, quotedText, quotedSender: "Nouva" });
const words = (id: string, text: string): MessageEnvelope => envelope({ id, text });
/** Several messages as one, and as its agent reads it. */
const read = (...messages: MessageEnvelope[]): string => {
  const merged = messages.reduce(mergeEnvelopes);
  return withQuotedContext(merged, merged.text);
};

describe("several messages answered as one", () => {
  test("a later reply's quote stands over its own words, never over what was said before it", () => {
    expect(read(words("m1", "yes, go ahead"), reply("m2", "not this one", "q7"))).toBe("yes, go ahead\n\n> [Nouva]: what q7 said\n\nnot this one");
    expect(read(reply("m1", "yes", "q1"), reply("m2", "no", "q2"), words("m3", "thanks"))).toBe("> [Nouva]: what q1 said\n\nyes\n\n> [Nouva]: what q2 said\n\nno\n\nthanks");
  });

  test("two replies to one message in a row quote it once; to another part of it, or after another, again", () => {
    expect(read(reply("m1", "yes", "q1"), reply("m2", "tomorrow", "q1"))).toBe("> [Nouva]: what q1 said\n\nyes\n\ntomorrow");
    expect(read(reply("m1", "yes", "q1", "the first part"), reply("m2", "no", "q1", "the second"))).toBe("> [Nouva]: the first part\n\nyes\n\n> [Nouva]: the second\n\nno");
    expect(read(reply("m1", "yes", "q1"), reply("m2", "no", "q2"), reply("m3", "at nine", "q1"))).toContain("no\n\n> [Nouva]: what q1 said\n\nat nine");
  });

  test("its words are found as the message they were, not inside another's or a quote's", () => {
    // "yes" is in the message after it, and in the quote that message answers.
    expect(read(words("m1", "hold on"), reply("m2", "yes", "q1"), reply("m3", "yes, and the tests", "q2", "yes?"))).toBe("hold on\n\n> [Nouva]: what q1 said\n\nyes\n\n> [Nouva]: yes?\n\nyes, and the tests");
    // And in one that answers nothing, at its start or at its end.
    for (const later of ["yes, and the tests", "CI says yes"]) expect(read(words("m1", "hold on"), reply("m2", "yes", "q1"), words("m3", later))).toBe(`hold on\n\n> [Nouva]: what q1 said\n\nyes\n\n${later}`);
    // The same word for two questions is kept once, under both.
    expect(read(reply("m1", "yes", "q1"), reply("m2", "yes", "q2"))).toBe("> [Nouva]: what q1 said\n\n> [Nouva]: what q2 said\n\nyes");
  });

  test("a picture sent as a reply has no words: its quote comes last, over the note of its file", () => {
    expect(read(words("m1", "and this?"), reply("m2", "", "q1"))).toBe("and this?\n\n> [Nouva]: what q1 said");
  });

  test("words a command handed on in their place have every quote in front", () => {
    const merged = mergeEnvelopes(reply("m1", "/btw is it done?", "q1"), reply("m2", "and this?", "q2"));
    expect(withQuotedContext(merged, "Answer the side question.")).toBe("> [Nouva]: what q1 said\n\n> [Nouva]: what q2 said\n\nAnswer the side question.");
  });

  test("what was folded once is folded again with what it answered", () => {
    const first = mergeEnvelopes(words("m1", "one"), reply("m2", "two", "q2"));
    const second = mergeEnvelopes(reply("m3", "three", "q3"), reply("m4", "four", "q4"));
    expect(read(first, second)).toBe("one\n\n> [Nouva]: what q2 said\n\ntwo\n\n> [Nouva]: what q3 said\n\nthree\n\n> [Nouva]: what q4 said\n\nfour");
  });

  test("a message that answers nothing adds nothing to what the one it joins answers", () => {
    for (const first of [words("m1", "one"), reply("m1", "one", "q1")]) expect(mergeEnvelopes(first, words("m2", "two"))).not.toHaveProperty("alsoReplied");
    expect(read(words("m1", "one"), words("m2", "two"))).toBe("one\n\ntwo");
    expect(read(reply("m1", "one", "q1"), words("m2", "two"))).toBe("> [Nouva]: what q1 said\n\none\n\ntwo");
  });

  test("the files of every message it answers are looked for", () => {
    const merged = mergeEnvelopes(reply("m1", "this", "q1"), reply("m2", "or this", "q2"));
    expect(quotedRefs(merged, 4)).toEqual([...messageAttachmentRefs(merged, "q1", 4), ...messageAttachmentRefs(merged, "q2", 4)]);
  });
});

describe("in a chat", () => {
  test("two replies sent while the agent worked, and never read by that turn, are its next question, each with its quote", async () => {
    const c = await cliChat(benches);
    const first = await c.ask("m1", "look at both branches");
    await first.step();
    c.say("m2", "yes, merge it", { replyTo: "q1", quotedText: "Merge the first?", quotedSender: "Nouva" });
    c.say("m3", "leave it", { replyTo: "q2", quotedText: "And the second?", quotedSender: "Nouva" });
    first.end("Looked at both.");
    const next = await c.turn(2);
    expect(next.req.userMessage.content).toBe("> [Nouva]: Merge the first?\n\nyes, merge it\n\n> [Nouva]: And the second?\n\nleave it");
    next.end("Merged the first.");
    await c.made.pipeline.idle();
  });

  test("a line taken into a turn at work is answered with the message it replies to, though it was folded in", async () => {
    // A restart folds what waited into one message, and the turn the agent carries on with reads it as it works.
    const asked: string[] = [];
    const c = await cliChat(benches, {
      configure: (config) => void (config.queue.steerReply = true),
      fetch: () => (async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { messages?: { content?: string }[] };
        asked.push(body.messages?.[1]?.content ?? "");
        return Response.json({ choices: [{ message: { content: "Leaving the second alone." }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 5 } });
      }) as unknown as typeof fetch,
    });
    const first = await c.ask("m1", "look at both branches");
    await first.step();
    const { id: _id, text: _text, ...folded } = mergeEnvelopes(words("m2", "go on"), reply("m3", "leave it", "q2", "And the second?"));
    c.say("m3", "go on\n\nleave it", { ...folded, timestamp: Date.now() });
    first.end("Looked at both.");
    (await c.turn(2)).end("Left it.");
    await c.made.pipeline.idle();
    expect(asked.join("\n")).toContain('Their message replies to this one from Nouva: "And the second?"');
  });
});

/** Two bots in one group that answers only who is addressed, each with its own copy of every message. */
async function room(turns = 4) {
  const bots = ["nouva", "nix"];
  const connections = Object.fromEntries(bots.map((id) => [id, new FakeGateway(`telegram:${id}`, "telegram")])) as Record<string, FakeGateway>;
  const bench = await pipelineBench({
    turns: Array.from({ length: turns }, (_, i) => ({ text: `answer ${i + 1}` })),
    agents: bots,
    config: {
      agents: { mentions_enabled: true, groups_require_mention: true },
      gateways: { telegram: Object.fromEntries(bots.map((id) => [id, { enabled: true, token: `t-${id}`, agent: id }])) },
    },
    gateways: Object.values(connections),
  });
  benches.push(bench);
  bench.pipeline.setTools(new Map());
  bench.pipeline.attach();
  /** One message as `bot`'s connection is handed it: a reply to what `to` said is to the bot itself on that bot's copy. */
  const copy = (bot: string, id: string, text: string, to?: string, over: Partial<MessageEnvelope> = {}) =>
    envelope({ id, text, gatewayId: `telegram:${bot}`, chatType: "group", chatId: "room-1", senderId: "operator", timestamp: Date.now(), ...(to ? { replyTo: `${to}-said`, quotedText: `what ${to} said`, quotedSender: to, ...(to === bot ? { repliesToSelf: true } : {}) } : {}), ...over });
  const speakers = () => bots.filter((id) => connections[id]!.sent.length > 0);
  return { bench, bots, connections, copy, speakers };
}

describe("in a room that answers only who is addressed", () => {
  test("a photo, then a reply to what Nix said: Nix answers, with the words it is about", async () => {
    const r = await room();
    const photo = { attachments: [{ type: "image" as const, mimeType: "image/jpeg", url: "file:///tmp/none.jpg" }] };
    for (const bot of r.bots) {
      r.connections[bot]!.receive(r.copy(bot, "m1", "", undefined, photo));
      r.connections[bot]!.receive(r.copy(bot, "m2", "is it this one?", "nix"));
    }
    await r.bench.pipeline.idle();
    expect(r.speakers()).toEqual(["nix"]);
    expect(String(conversationOf(r.bench.requests[0]?.messages ?? []).at(-1)?.content)).toContain("> [nix]: what nix said\n\nis it this one?");
  });

  test("a photo, then a reply whose platform says only that it is to Nix's own: Nix answers", async () => {
    const r = await room();
    const photo = { attachments: [{ type: "image" as const, mimeType: "image/jpeg", url: "file:///tmp/none.jpg" }] };
    for (const bot of r.bots) {
      r.connections[bot]!.receive(r.copy(bot, "m1", "", undefined, photo));
      r.connections[bot]!.receive(r.copy(bot, "m2", "is it this one?", undefined, bot === "nix" ? { repliesToSelf: true } : {}));
    }
    await r.bench.pipeline.idle();
    expect(r.speakers()).toEqual(["nix"]);
  });

  test("two replies left waiting at a restart, one to each: each agent answers", async () => {
    const r = await room();
    const now = Date.now();
    const rows = r.bots.flatMap((bot) => [r.copy(bot, "m1", "yes", "nouva"), r.copy(bot, "m2", "no", "nix")]).map((one) => ({
      id: `${one.gatewayId}:room-1:${one.id}`, gatewayId: one.gatewayId, chatId: "room-1", receivedAt: now, sentAt: now, status: "queued" as const, envelope: one,
    }));
    r.bench.pipeline.inbox.reopen(rows, now);
    await r.bench.pipeline.idle();
    expect(r.speakers()).toEqual(["nouva", "nix"]);
  });

  test("the words a later reply quotes are not told again as something overheard", async () => {
    const r = await room();
    r.connections.nix!.receive(r.copy("nix", "m0", "the build is red", undefined, { senderId: "budi", senderName: "Budi" }));
    await r.bench.pipeline.idle();
    const photo = { attachments: [{ type: "image" as const, mimeType: "image/jpeg", url: "file:///tmp/none.jpg" }] };
    r.connections.nix!.receive(r.copy("nix", "m1", "nix: this is what I see", undefined, photo));
    r.connections.nix!.receive(r.copy("nix", "m2", "is it this?", undefined, { replyTo: "m0", quotedText: "the build is red", quotedSender: "Budi" }));
    await r.bench.pipeline.idle();
    const asked = String(conversationOf(r.bench.requests[0]?.messages ?? []).at(-1)?.content);
    expect(asked.split("the build is red")).toHaveLength(2);
    expect(asked).toContain("> [Budi]: the build is red\n\nis it this?");
  });
});
