/**
 * What an agent was sent while it worked and its turn never read (`pipeline/given-back.ts`): asked next, in the order it
 * came. It went to the end of the chat's queue, and a message that had waited there, sent after it, was answered first.
 *
 * And what waits meanwhile, as the conversation's page is told of it (`TurnControl.messagesWaiting`): a message with a
 * file was on no record until its own turn began, so a page opened or come back to before that did not have it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MessageEnvelope } from "@nouride/shared";
import { envelope, eventually, isNaming } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const benches: Bench[] = [];
const clock = Date.now;
afterEach(() => {
  Date.now = clock;
  for (const bench of benches.splice(0)) bench.dispose();
});

const PHOTO = { attachments: [{ type: "image" as const, mimeType: "image/jpeg", url: "file:///tmp/none.jpg" }] };

/** A chat whose agent writes each of its `answers` once the test lets it, so what is sent meanwhile is never read. */
async function chat(...answers: string[]) {
  const held: (() => void)[] = [];
  const bench = await pipelineBench({
    turns: answers.map((text) => ({ text })),
    configure: (config) => void (config.queue.steerReply = false),
    fetch: (scripted) =>
      (async (url: string, init?: RequestInit) => {
        if (!isNaming(String(init?.body))) await new Promise<void>((go) => held.push(go));
        return await scripted(url, init);
      }) as unknown as typeof fetch,
  });
  benches.push(bench);
  bench.pipeline.attach();
  const writing = (count: number) => eventually(() => held.length === count, 4_000, `answer ${count} being written`);
  return {
    writing,
    say: (id: string, text: string, over: Partial<MessageEnvelope> = {}) => bench.gateway.receive(envelope({ id, text, timestamp: Date.now(), ...over })),
    /** Lets the `count`-th answer go. */
    answer: (count: number) => held[count - 1]!(),
    /** Closes the moment a file is held for, in case more come with it. */
    closeBurst: () => void bench.pipeline.idle(),
    done: () => bench.pipeline.idle(),
    asked: () => bench.turns.forChat("telegram:main", "chat-1").map((turn) => turn.prompt),
    waits: (chatId = "chat-1") => bench.pipeline.messagesWaiting({ agentId: "nouva", gatewayId: "telegram:main", chatId }),
  };
}

describe("what a turn never read", () => {
  test("is asked before what waited and came after it, though all of it came in one moment", async () => {
    const c = await chat("migrated", "all five", "the sixth");
    c.say("m1", "migrate the database");
    await c.writing(1);
    // A platform's clock is to the second, and a quick hand sends several within one: here within one millisecond.
    const now = clock();
    Date.now = () => now;
    const five = [2, 3, 4, 5, 6].map((n) => `also step ${n}`);
    five.forEach((text, at) => c.say(`m${at + 2}`, text));
    // Past what one turn reads: it waits in the queue.
    c.say("m7", "and one more thing");
    Date.now = clock;
    for (const count of [1, 2, 3]) {
      await c.writing(count);
      c.answer(count);
    }
    await c.done();
    expect(c.asked()).toEqual(["migrate the database", five.join("\n\n"), "and one more thing"]);
  });

  test("is not made one message around a file sent between: what is asked of it is read after it", async () => {
    const c = await chat("migrated", "I will", "a cat", "black");
    c.say("m1", "migrate the database");
    await c.writing(1);
    c.say("m2", "look at this one next");
    c.say("m3", "", PHOTO);
    c.closeBurst();
    c.say("m4", "what colour is it?");
    for (const count of [1, 2, 3, 4]) {
      await c.writing(count);
      c.answer(count);
    }
    await c.done();
    expect(c.asked()).toEqual(["migrate the database", "look at this one next", "(attachment)", "what colour is it?"]);
  });
});

describe("what waits, for the conversation's page", () => {
  test("is what no turn has taken yet, the oldest first: read or asked, it is on a turn's record", async () => {
    const c = await chat("migrated", "I will", "a cat");
    c.say("m1", "migrate the database");
    await c.writing(1);
    expect(c.waits()).toEqual([]);
    c.say("m2", "nouva: and tell me how long it took");
    // Held for a moment, in case more come with it: it waits from the start.
    c.say("m3", "", { ...PHOTO, replyTo: "m0", quotedText: "Which of them?", quotedSender: "Nouva" });
    const photo = { id: "m3", text: "", files: 1, quoted: [{ id: "m0", name: "Nouva", text: "Which of them?" }] };
    expect(c.waits()).toEqual([{ id: "m2", text: "and tell me how long it took" }, photo]);
    expect(c.waits("chat-2")).toEqual([]);

    c.answer(1);
    await c.writing(2);
    expect(c.waits()).toEqual([photo]);
    c.answer(2);
    c.closeBurst();
    await c.writing(3);
    expect(c.waits()).toEqual([]);
    c.answer(3);
    await c.done();
  });

  test("is not said of a group, whose messages are on its own record as they come", async () => {
    const c = await chat("migrated", "I will");
    const group = { chatId: "group-1", chatType: "group" as const, mentionsSelf: true };
    c.say("g1", "nouva: migrate the database", group);
    await c.writing(1);
    c.say("g2", "nouva: and tell me how long it took", group);
    // Read by the turn at its next step, as a message in a group is once it is known whose it is.
    await eventually(() => benches[0]!.inbox.queuedIn("telegram:main", "group-1").length === 1, 4_000, "the second handed to the turn");
    expect(c.waits("group-1")).toEqual([]);
    c.answer(1);
    await c.writing(2);
    c.answer(2);
    await c.done();
  });
});
