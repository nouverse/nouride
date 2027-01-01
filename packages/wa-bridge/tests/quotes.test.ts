/** A reply quotes the message it answers — `src/quotes.ts`, from the handler's command to what Baileys is asked to send. */

import { expect, test } from "bun:test";
import { generateWAMessageContent, generateWAMessageFromContent } from "@whiskeysockets/baileys";
import { Handler, type Link, type Sock } from "../src/handler.ts";
import { BRIDGE_PROTOCOL_VERSION } from "../src/protocol.ts";
import { Quotes } from "../src/quotes.ts";
import { speaker } from "../src/say.ts";

const GROUP = "120363000000000001@g.us";

/** The options and text of the one message a `send` command with this `replyTo` hands the socket. */
async function sentFor(quotes: Quotes, replyTo: string) {
  const calls: unknown[][] = [];
  const sock = { sendMessage: async (...args: unknown[]) => void calls.push(args), sendPresenceUpdate: async () => {} } as unknown as Sock;
  const link = { currentSocket: () => sock, isLinked: () => true, start: async () => {}, idToSend: () => "OUT1", quoted: (chat: string, id: string) => quotes.of(chat, id) } as unknown as Link;
  const handler = new Handler(link, { sessionDir: "/unused", sessionKey: "k".repeat(64) }, speaker({ write: () => {}, exit: () => {} }, ""));
  await handler.handleLine(JSON.stringify({ type: "hello", version: BRIDGE_PROTOCOL_VERSION, sessionDir: "/unused" }));
  await handler.handleLine(JSON.stringify({ type: "send", id: "c1", chatId: GROUP, text: "yes", replyTo, timeoutMs: 1_000 }));
  return calls[0] as [string, { text: string }, { messageId: string; quoted?: Parameters<typeof generateWAMessageFromContent>[2]["quoted"] }];
}

test("a reply names the message it answers, whose it is and its first words", async () => {
  const quotes = new Quotes();
  quotes.keep({ remoteJid: GROUP, id: "ABC", participant: "628111@s.whatsapp.net", fromMe: false }, `who is coming? ${"x".repeat(400)}`);
  const [, payload, options] = await sentFor(quotes, "ABC");
  // Through Baileys' own building of the message, to see what a phone is told.
  const content = await generateWAMessageContent(payload, {} as never);
  const made = generateWAMessageFromContent(GROUP, content, { ...options, userJid: "628999@s.whatsapp.net" });
  const context = made.message!.extendedTextMessage!.contextInfo!;
  expect([context.stanzaId, context.participant]).toEqual(["ABC", "628111@s.whatsapp.net"]);
  expect(context.quotedMessage?.conversation).toBe(`who is coming? ${"x".repeat(185)}`);
});

test("one the bridge does not know is sent plain", async () => {
  const [, , options] = await sentFor(new Quotes(), "OLD");
  expect(options).toEqual({ messageId: "OUT1" });
});

test("only the newest few hundred are kept", () => {
  const quotes = new Quotes();
  for (let n = 0; n <= 500; n++) quotes.keep({ remoteJid: GROUP, id: `m${n}` }, "hi");
  expect([quotes.of(GROUP, "m0"), quotes.of(GROUP, "m1")?.key.id, quotes.of(GROUP, "m500")?.key.id]).toEqual([undefined, "m1", "m500"]);
});

// The engine marks a message read by its chat and id alone; WhatsApp's receipt in a group names who wrote it.
test("the read receipt of a group's message names who wrote it", async () => {
  const quotes = new Quotes();
  quotes.keep({ remoteJid: GROUP, id: "ABC", participant: "628111@s.whatsapp.net", fromMe: false }, "who is coming?");
  const read: unknown[] = [];
  const sock = { readMessages: async (keys: unknown[]) => void read.push(...keys) } as unknown as Sock;
  const link = { currentSocket: () => sock, isLinked: () => true, start: async () => {}, quoted: (chat: string, id: string) => quotes.of(chat, id) } as unknown as Link;
  const handler = new Handler(link, { sessionDir: "/unused", sessionKey: "k".repeat(64) }, speaker({ write: () => {}, exit: () => {} }, ""));
  await handler.handleLine(JSON.stringify({ type: "hello", version: BRIDGE_PROTOCOL_VERSION, sessionDir: "/unused" }));
  await handler.handleLine(JSON.stringify({ type: "read", chatId: GROUP, messageId: "ABC" }));
  expect(read).toEqual([{ remoteJid: GROUP, id: "ABC", participant: "628111@s.whatsapp.net", fromMe: false }]);
});
