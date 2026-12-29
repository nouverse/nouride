/**
 * The order a channel's messages reach the engine in. A reply's quote, a linked message and a thread's opener are each
 * fetched before the message is handed on, and whatever came after must not get there first.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { ChannelType, Client, Events } from "discord.js";
import type { MessageEnvelope } from "@nouride/shared";
import { DiscordGateway } from "../src/channels/discord/gateway.ts";
import { eventually } from "./wait.ts";

const restores: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const restore of restores.splice(0)) await restore();
});

async function started() {
  const login = spyOn(Client.prototype, "login").mockImplementation(async function (this: Client) {
    this.emit(Events.ClientReady, this as never);
    return "token";
  });
  const gateway = new DiscordGateway({ id: "discord:main", platform: "discord", token: "t", resilience: { healthCheckIntervalMs: 3_600_000 } });
  restores.push(() => login.mockRestore(), () => gateway.stop());
  const envelopes: MessageEnvelope[] = [];
  gateway.onMessage((envelope) => envelopes.push(envelope));
  await gateway.start();
  const client = (gateway as unknown as { client: Client }).client;
  return { client, envelopes };
}

const message = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    createdTimestamp: 1_700_000_000_000,
    editedTimestamp: null,
    channelId: "300",
    channel: { type: ChannelType.GuildText },
    author: { id: "5", username: "ann", bot: false },
    content: `message ${id}`,
    attachments: new Map(),
    mentions: { users: new Map() },
    reference: null,
    client: { user: { id: "100" } },
    ...over,
  }) as never;

/** A reply whose quote is fetched only when `arrive` is called. */
function slowReply(id: string) {
  const quote = Promise.withResolvers<unknown>();
  return { it: message(id, { reference: { messageId: "1" }, fetchReference: () => quote.promise }), arrive: () => quote.resolve({ content: "quoted", author: { username: "bo" } }) };
}

describe("a channel's messages", () => {
  test("reach the engine in the order they came, however long a quote takes to fetch — another channel's do not wait", async () => {
    const { client, envelopes } = await started();
    const reply = slowReply("1001");

    client.emit(Events.MessageCreate, reply.it);
    client.emit(Events.MessageCreate, message("1002"));
    client.emit(Events.MessageUpdate, {} as never, message("1002", { editedTimestamp: 1_700_000_090_000, partial: false }));
    client.emit(Events.MessageCreate, message("2001", { channelId: "400" }));
    await eventually(() => envelopes.length === 1, 2_000, "the other channel's message");
    expect(envelopes.map((envelope) => envelope.id)).toEqual(["2001"]);

    reply.arrive();
    await eventually(() => envelopes.length === 4, 2_000, "the rest");
    expect(envelopes.map((envelope) => envelope.id)).toEqual(["2001", "1001", "1002", "1002:edited:1700000090000"]);
  });

  test("one that could not be taken in holds none of the ones after it", async () => {
    const { client, envelopes } = await started();
    const reply = slowReply("1000");

    // It fails while it still waits for its turn behind the reply.
    client.emit(Events.MessageCreate, reply.it);
    client.emit(Events.MessageCreate, message("1001", { author: null }));
    client.emit(Events.MessageCreate, message("1002"));
    // One turn of the event loop, for the failure to happen before the quote arrives.
    await new Promise((next) => setImmediate(next));
    reply.arrive();

    await eventually(() => envelopes.length === 2, 2_000, "the message after");
    expect(envelopes.map((envelope) => envelope.id)).toEqual(["1000", "1002"]);
  });
});
