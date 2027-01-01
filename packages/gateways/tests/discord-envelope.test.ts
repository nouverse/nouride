/**
 * What a Discord message becomes before the engine sees it — `discordEnvelope`, on messages shaped the way discord.js hands
 * them over. The decisions in it (`stripLeadingSelfMention`, `writtenMentions`, `worthDelivering`) each had a test; the
 * method that strings them together had none until a mutation sweep of the untested areas.
 */

import { describe, expect, test } from "bun:test";
import { ChannelType, MessageFlags, MessageFlagsBitField, MessageType } from "discord.js";
import type { MessageEnvelope } from "@nouride/shared";
import { discordEnvelope, stripLeadingSelfMention } from "../src/channels/discord/envelope.ts";

const SELF = "8888888888888888888";
const OTHER = "1111111111111111111";

function message(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "900",
    createdTimestamp: 1_700_000_000_000,
    channelId: "300",
    channel: { type: ChannelType.GuildText },
    author: { id: "5", username: "ann", bot: false },
    member: { displayName: "Ann" },
    content: "halo",
    attachments: new Map(),
    mentions: { users: new Map() },
    reference: null,
    client: { user: { id: SELF } },
    fetchReference: async () => {
      throw new Error("gone");
    },
    ...over,
  };
}

async function envelopeOf(over: Record<string, unknown> = {}): Promise<Omit<MessageEnvelope, "raw"> | null> {
  const envelope = await discordEnvelope(message(over) as never, "discord:main");
  if (!envelope) return null;
  const { raw: _raw, ...rest } = envelope;
  return rest;
}

describe("a Discord message, as an envelope", () => {
  test("in a server channel, every field", async () => {
    expect(await envelopeOf()).toEqual({
      id: "900",
      timestamp: 1_700_000_000_000,
      gateway: "discord",
      gatewayId: "discord:main",
      chatId: "300",
      chatType: "channel",
      senderId: "5",
      senderAlso: ["@ann"],
      senderName: "Ann",
      text: "halo",
      mentions: [],
    });
  });

  test("our tag comes off a command; who the text tags is said by name and id", async () => {
    const users = new Map([
      [SELF, { id: SELF, username: "nouva" }],
      [OTHER, { id: OTHER, username: "nero" }],
    ]);
    const envelope = await envelopeOf({ content: `<@${SELF}> /approve <@${OTHER}>`, mentions: { users } });
    expect(envelope).toMatchObject({ text: `/approve <@${OTHER}>`, mentionsSelf: true, mentions: ["nouva", "nero", SELF, OTHER] });
  });

  test("a direct message is a dm, a group DM a group; no member is the author's username; a bot is marked", async () => {
    const dm = await envelopeOf({ channel: { type: ChannelType.DM }, member: null, author: { id: "6", username: "bob", bot: true } });
    const group = await envelopeOf({ channel: { type: ChannelType.GroupDM } });
    expect(dm).toMatchObject({ chatType: "dm", senderName: "bob", senderIsBot: true });
    expect(group!.chatType).toBe("group");
  });

  test("a reply carries what it replies to, even when that message cannot be read", async () => {
    expect((await envelopeOf({ reference: { messageId: "55" } }))!.replyTo).toBe("55");
  });

  test("a reply to this bot's own message says so; to anybody else's, or a link to ours, does not", async () => {
    const ours = await envelopeOf({ reference: { messageId: "55" }, mentions: { users: new Map(), repliedUser: { id: SELF } } });
    expect(ours!.repliesToSelf).toBe(true);
    // Not a mention: a reply pings its author, and that ping is not an address (`tagsUser`).
    expect(ours!.mentionsSelf).toBeUndefined();
    const theirs = await envelopeOf({ reference: { messageId: "55" }, mentions: { users: new Map(), repliedUser: { id: OTHER } } });
    expect(theirs!.repliesToSelf).toBeUndefined();
    expect((await envelopeOf({ mentions: { users: new Map(), repliedUser: { id: SELF } } }))!.repliesToSelf).toBeUndefined();
  });

  test("an attachment with no words is a message, with the attachment", async () => {
    const attachments = new Map([["a", { url: "https://cdn/x.png", name: "x.png", contentType: "image/png", size: 3 }]]);
    const envelope = await envelopeOf({ content: "", attachments });
    expect(envelope).toMatchObject({ text: "", attachments: [{ type: "image", url: "https://cdn/x.png" }] });
  });

  test("nothing said, nothing attached and nobody tagged is not a message", async () => {
    expect(await envelopeOf({ content: "  " })).toBeNull();
  });

  test("what Discord posts of its own is not a message, though it is in a person's name and holds words", async () => {
    // A thread renamed and one started: the words are its title. discord.js says `system` of every such type.
    for (const type of [MessageType.ChannelNameChange, MessageType.ThreadCreated]) expect(await envelopeOf({ type, system: true, content: "Trip to Bali" })).toBeNull();
    expect((await envelopeOf({ type: MessageType.Reply, system: false, content: "Trip to Bali" }))?.text).toBe("Trip to Bali");
  });

  test("the collections discord.js may leave out are read as empty", async () => {
    expect(await envelopeOf({ attachments: undefined, mentions: undefined, client: { user: null } })).toMatchObject({ text: "halo", mentions: [] });
    expect(await envelopeOf({ mentions: {} })).toMatchObject({ text: "halo", mentions: [] });
  });
});

describe("a forwarded message", () => {
  const file = { url: "https://cdn/x.png", name: "x.png", contentType: "image/png", size: 3 };
  /** As discord.js hands one over: nothing of its own, what was forwarded in a snapshot, a reference to where from. */
  const forward = (snapshot: { content: string; attachments: Map<string, unknown>; flags?: MessageFlagsBitField }) => ({
    content: "",
    channel: { type: ChannelType.DM },
    reference: { type: 1, messageId: "1", channelId: "2" },
    messageSnapshots: new Map([["1", snapshot]]),
    fetchReference: async () => ({ content: "the original, somewhere else", author: { username: "bo" } }),
  });

  test("arrives with what it carries, marked as forwarded and as no reply to anything", async () => {
    const envelope = await envelopeOf(forward({ content: "the meeting moved to 3pm", attachments: new Map([["a", file]]) }));

    expect(envelope).toMatchObject({ text: "the meeting moved to 3pm", forwarded: true, attachments: [{ type: "image", url: "https://cdn/x.png" }] });
    expect(envelope).not.toHaveProperty("replyTo");
    expect(envelope).not.toHaveProperty("quotedText");
  });

  test("a file alone arrives too, and a tag inside the forwarded words addresses nobody", async () => {
    expect(await envelopeOf(forward({ content: "", attachments: new Map([["a", file]]) }))).toMatchObject({ forwarded: true, attachments: [{ type: "image" }] });
    const tagged = await envelopeOf(forward({ content: `ask <@${SELF}> about it`, attachments: new Map() }));
    expect(tagged).toMatchObject({ mentions: [] });
    expect(tagged).not.toHaveProperty("mentionsSelf");
  });

  test("a voice message is its sender speaking; one passed on is somebody else, and a sound file they picked is a file", async () => {
    const attachments = new Map([["a", { url: "https://cdn/voice-message.ogg", contentType: "audio/ogg", size: 3, duration: 4 }]]);
    const flags = new MessageFlagsBitField(MessageFlags.IsVoiceMessage);
    const sound = { url: "https://cdn/voice-message.ogg", mimeType: "audio/ogg", size: 3, duration: 4 };

    expect((await envelopeOf({ content: "", attachments, flags }))?.attachments).toEqual([{ type: "voice", ...sound }]);
    expect((await envelopeOf(forward({ content: "", attachments, flags })))?.attachments).toEqual([{ type: "voice", forwarded: true, ...sound }]);
    expect((await envelopeOf({ content: "", attachments, flags: new MessageFlagsBitField() }))?.attachments).toEqual([{ type: "audio", ...sound }]);
  });
});

describe("stripLeadingSelfMention before the bot knows who it is", () => {
  test("strips nothing", () => {
    expect(stripLeadingSelfMention("<@undefined> hi", undefined)).toBe("<@undefined> hi");
  });
});
