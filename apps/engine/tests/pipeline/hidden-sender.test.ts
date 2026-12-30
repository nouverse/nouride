/**
 * A message whose writer the platform keeps back (`MessageEnvelope.senderHidden`), as an admin's who remains anonymous in
 * a Telegram group. It gets no answer and lets nobody in, and the chat is told why, once, by the bot that would have
 * answered a person who wrote the same. It said nothing at all, which reads as a bot that is broken.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MessageEnvelope } from "@nouride/shared";
import { envelope as envelopeAt, FakeGateway } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
});

const WHY = "I can't tell who wrote this.";

/** Our bots in one group, each its own connection, and nobody let in. */
async function room(bots: string[], agents: Record<string, unknown> = {}) {
  const connections = Object.fromEntries(bots.map((id) => [id, new FakeGateway(`telegram:${id}`, "telegram")]));
  const told: { gatewayId: string; chatId: string; replyTo?: string; text: string }[] = [];
  const notifier = { toChat: async (target: { gatewayId: string; chatId: string; replyTo?: string }, text: string) => (told.push({ ...target, text }), true), alert: async () => true, alertAsk: async () => true };
  const bench = await pipelineBench({
    turns: [{ text: "should not happen" }],
    agents: bots,
    config: {
      agents: { mentions_enabled: true, ...agents },
      security: { access: { mode: "pair" } },
      gateways: { telegram: Object.fromEntries(bots.map((id) => [id, { enabled: true, token: `t-${id}`, agent: id }])) },
    },
    gateways: Object.values(connections),
    deps: { notifier: notifier as never },
  });
  cleanup.push(bench.dispose);
  bench.pipeline.setTools(new Map());
  bench.pipeline.attach();
  let n = 0;
  return {
    bench,
    /** One message, a copy to every bot; `perBot` is what one bot's platform says of its own copy. What was said of it in the chat. */
    async say(over: Partial<MessageEnvelope>, perBot: (bot: string) => Partial<MessageEnvelope> = () => ({})) {
      const message = envelopeAt({ id: `m-${++n}`, timestamp: Date.now(), chatType: "group", chatId: "room-1", senderId: "1087968824", senderName: "Group", senderIsBot: true, senderHidden: WHY, ...over });
      for (const id of bots) connections[id]!.receive({ ...message, gatewayId: `telegram:${id}`, ...perBot(id) });
      await bench.pipeline.idle();
      return told.splice(0);
    },
  };
}

describe("a message whose writer the platform keeps back", () => {
  test("is not answered, and the chat is told why once, under that message", async () => {
    const h = await room(["nouva"]);
    expect(await h.say({ text: "are you there?" })).toEqual([{ gatewayId: "telegram:nouva", chatId: "room-1", replyTo: "m-1", text: WHY }]);
    expect(await h.say({ text: "hello?" })).toEqual([]);
    expect(await h.say({ text: "hello?", mentionsSelf: true })).toEqual([]);
    // Another chat has not been told.
    expect(await h.say({ text: "are you there?", chatId: "room-2" })).toMatchObject([{ chatId: "room-2", text: WHY }]);
    expect(h.bench.requests).toEqual([]);
    // Nobody was asked to let that id in: everybody who writes so has it.
    expect(h.bench.db.prepare("SELECT * FROM sender_access").all()).toEqual([]);
  });

  test("is told by the bot that it was for, and by none where a person would get no answer either", async () => {
    const h = await room(["nouva", "nox"], { groups_require_mention: true });
    expect(await h.say({ text: "just talking" })).toEqual([]);
    expect(await h.say({ text: "look at this", mentions: ["nox"] }, (bot) => (bot === "nox" ? { mentionsSelf: true, mentions: [] } : {}))).toMatchObject([{ gatewayId: "telegram:nox", text: WHY }]);
    // The chat knows by now, whichever of its bots is asked next.
    expect(await h.say({ text: "and you?" }, (bot) => (bot === "nouva" ? { mentionsSelf: true } : {}))).toEqual([]);
    expect(await h.say({ text: "look at this", chatId: "room-2" }, (bot) => (bot === "nouva" ? { repliesToSelf: true, replyTo: "x" } : {}))).toMatchObject([{ gatewayId: "telegram:nouva", text: WHY }]);
  });

  test("says nothing for a bot that is only a bot", async () => {
    const h = await room(["nouva"]);
    expect(await h.say({ text: "are you there?", mentionsSelf: true, senderHidden: undefined })).toEqual([]);
  });
});
