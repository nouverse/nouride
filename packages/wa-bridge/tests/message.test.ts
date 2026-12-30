/**
 * How an incoming WhatsApp message becomes what the agent is told — `src/message.ts`, with no socket.
 *
 * These used to sit inside the code that held the connection, where nothing reached them without a live session:
 * text, quote, mentions and media could regress with every test green.
 */

import { describe, expect, test } from "bun:test";
import { proto, type WAMessage } from "@whiskeysockets/baileys";
import {
  contextInfoOf,
  editEvent,
  extensionFor,
  incoming,
  incomingEdit,
  mediaKind,
  mediaSize,
  messageEvent,
  selfIdsOf,
  textOf,
  textOfContent,
} from "../src/message.ts";

const DM = "628111111111@s.whatsapp.net";
const GROUP = "120363000000000001@g.us";
const MEMBER = "100000000000001@lid";

function message(content: Record<string, unknown> | null, key: Partial<WAMessage["key"]> = {}, extra: Partial<WAMessage> = {}): WAMessage {
  return {
    key: { remoteJid: DM, id: "MSG1", fromMe: false, ...key },
    message: content,
    pushName: "Mira",
    messageTimestamp: 1_760_000_000,
    ...extra,
  } as WAMessage;
}

describe("textOf", () => {
  test("a plain message, an extended one, and each caption", () => {
    expect(textOf(message({ conversation: "halo" }))).toBe("halo");
    expect(textOf(message({ extendedTextMessage: { text: "with a quote" } }))).toBe("with a quote");
    expect(textOf(message({ imageMessage: { caption: "a photo" } }))).toBe("a photo");
    expect(textOf(message({ videoMessage: { caption: "a clip" } }))).toBe("a clip");
    expect(textOf(message({ documentMessage: { caption: "the report" } }))).toBe("the report");
  });

  test("nothing to read is the empty string, not a throw", () => {
    expect(textOf(message(null))).toBe("");
    expect(textOf(message({ audioMessage: { mimetype: "audio/ogg" } }))).toBe("");
  });
});

describe("contextInfoOf", () => {
  test("found on whichever content type carries it — an image's caption as well as a text", () => {
    const info = { mentionedJid: [MEMBER], stanzaId: "Q1" };
    expect(contextInfoOf(message({ extendedTextMessage: { text: "x", contextInfo: info } }))).toEqual(info);
    expect(contextInfoOf(message({ imageMessage: { caption: "x", contextInfo: info } }))).toEqual(info);
  });

  test("none when no content type has one", () => {
    expect(contextInfoOf(message({ conversation: "plain" }))).toBeNull();
    expect(contextInfoOf(message(null))).toBeNull();
  });
});

describe("textOfContent — the quoted message", () => {
  test("its text or caption, and a document's name when it has no caption", () => {
    expect(textOfContent({ conversation: "earlier" })).toBe("earlier");
    expect(textOfContent({ imageMessage: { caption: "that photo" } })).toBe("that photo");
    expect(textOfContent({ documentMessage: { fileName: "invoice.pdf" } })).toBe("[document: invoice.pdf]");
    expect(textOfContent({ documentMessage: { caption: "see this", fileName: "invoice.pdf" } })).toBe("see this");
  });

  test("not an object is no text", () => {
    expect(textOfContent(null)).toBe("");
    expect(textOfContent("text")).toBe("");
  });
});

describe("mediaKind", () => {
  test("each kind, with the type it says or the one it is assumed to be", () => {
    expect(mediaKind(message({ imageMessage: { mimetype: "image/png" } }))).toEqual({ kind: "image", mimeType: "image/png" });
    expect(mediaKind(message({ imageMessage: {} }))).toEqual({ kind: "image", mimeType: "image/jpeg" });
    expect(mediaKind(message({ videoMessage: {} }))).toEqual({ kind: "video", mimeType: "video/mp4" });
    expect(mediaKind(message({ audioMessage: {} }))).toEqual({ kind: "audio", mimeType: "audio/ogg" });
    expect(mediaKind(message({ documentMessage: { mimetype: "application/pdf" } }))).toEqual({ kind: "file", mimeType: "application/pdf" });
    expect(mediaKind(message({ documentMessage: {} }))).toEqual({ kind: "file", mimeType: "application/octet-stream" });
  });

  test("a voice note is told from an audio file, and a round video note from a video: recorded as it was sent", () => {
    expect(mediaKind(message({ audioMessage: { mimetype: "audio/ogg; codecs=opus", ptt: true } }))).toEqual({ kind: "audio", mimeType: "audio/ogg; codecs=opus", recorded: true });
    expect(mediaKind(message({ audioMessage: { mimetype: "audio/mpeg", ptt: false } }))).toEqual({ kind: "audio", mimeType: "audio/mpeg" });
    expect(mediaKind(message({ ptvMessage: { mimetype: "video/mp4" } }))).toEqual({ kind: "video", mimeType: "video/mp4", recorded: true });
    expect(mediaKind(message({ ptvMessage: {} }))).toEqual({ kind: "video", mimeType: "video/mp4", recorded: true });
  });

  test("a round video note is a message somebody sent, though it holds no words, and says what it weighs", () => {
    const round = message({ ptvMessage: { mimetype: "video/mp4", fileLength: 2048 } });
    expect(incoming(round)).toEqual({ chatId: DM, text: "", media: { kind: "video", mimeType: "video/mp4", recorded: true } });
    expect(mediaSize(round)).toBe(2048);
  });

  test("text is not media", () => {
    expect(mediaKind(message({ conversation: "hi" }))).toBeNull();
    expect(mediaKind(message(null))).toBeNull();
  });

  test("a document keeps the name it was sent with — the agent is told `laporan.xlsx`, not `01-file.bin`", () => {
    const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    expect(mediaKind(message({ documentMessage: { mimetype: xlsx, fileName: "Sampel KK 1.1.xlsx" } }))).toEqual({ kind: "file", mimeType: xlsx, fileName: "Sampel KK 1.1.xlsx" });
    // A name is a name, not a path.
    expect(mediaKind(message({ documentMessage: { mimetype: "application/pdf", fileName: "../../etc/passwd" } }))?.fileName).toBe("passwd");
    // Saved under the name's extension when its type is not one we map, and never anything but letters and digits.
    expect(extensionFor(xlsx, "Sampel KK 1.1.xlsx")).toBe("xlsx");
    expect(extensionFor(xlsx, "weird.x/../y")).toBe("bin");
    expect(extensionFor("application/pdf", "scan.PDF")).toBe("pdf");
  });

  test("a saved file's extension follows its type, and an unknown type is bin", () => {
    expect(extensionFor("image/jpeg")).toBe("jpg");
    expect(extensionFor("audio/ogg")).toBe("ogg");
    expect(extensionFor("application/x-unknown")).toBe("bin");
  });
});

describe("incoming — which messages the engine is told about", () => {
  test("one with text, and one with only media", () => {
    expect(incoming(message({ conversation: "hi" }))).toEqual({ chatId: DM, text: "hi", media: null });
    expect(incoming(message({ audioMessage: { mimetype: "audio/ogg" } }))).toEqual({
      chatId: DM,
      text: "",
      media: { kind: "audio", mimeType: "audio/ogg" },
    });
  });

  test("not our own, not a status broadcast, not one with nothing to say", () => {
    expect(incoming(message({ conversation: "echo" }, { fromMe: true }))).toBeNull();
    expect(incoming(message({ conversation: "story" }, { remoteJid: "status@broadcast" }))).toBeNull();
    expect(incoming(message({ conversation: "   " }))).toBeNull();
    expect(incoming(message(null))).toBeNull();
    expect(incoming(message({ conversation: "hi" }, { remoteJid: undefined }))).toBeNull();
  });
});

/**
 * A file sent with a caption arrives wrapped: `documentWithCaptionMessage.message.documentMessage`, not
 * `documentMessage`. Read at the top level it had no text and no media, so `incoming` dropped it without a word —
 * a person had to send the file and then the message (2026-10-23). A disappearing chat wraps every message the same
 * way (`ephemeralMessage`), and a view-once one in `viewOnceMessage`.
 */
describe("a wrapped message — a captioned file, a disappearing chat", () => {
  const captioned = (caption: string, extra: Record<string, unknown> = {}) => ({
    documentWithCaptionMessage: {
      message: { documentMessage: { caption, fileName: "laporan.pdf", mimetype: "application/pdf", ...extra } },
    },
  });

  test("a file sent with a caption is let through, with its caption and as a file", () => {
    const found = incoming(message(captioned("tolong cek file ini")));
    expect(found).toEqual({ chatId: DM, text: "tolong cek file ini", media: { kind: "file", mimeType: "application/pdf", fileName: "laporan.pdf" } });
  });

  test("in a group, the tag on a captioned file is seen", () => {
    const tagged = message(captioned("@nouva cek ini", { contextInfo: { mentionedJid: ["999@lid"] } }), { remoteJid: GROUP, participant: MEMBER });
    expect(contextInfoOf(tagged)?.mentionedJid).toEqual(["999@lid"]);
    const found = incoming(tagged)!;
    expect(messageEvent(tagged, found, ["999@lid"]).mentions).toEqual(["999@lid"]);
  });

  test("a disappearing chat's text and a view-once photo are let through", () => {
    expect(incoming(message({ ephemeralMessage: { message: { conversation: "halo" } } }))?.text).toBe("halo");
    expect(mediaKind(message({ viewOnceMessage: { message: { imageMessage: { mimetype: "image/jpeg", caption: "lihat" } } } }))).toEqual({ kind: "image", mimeType: "image/jpeg" });
  });

  test("a captioned file quoted by a reply says its caption", () => {
    expect(textOfContent(captioned("ini kontraknya"))).toBe("ini kontraknya");
  });
});

describe("selfIdsOf", () => {
  test("both of our addresses, without the device suffix", () => {
    expect(selfIdsOf({ id: "628999999999:12@s.whatsapp.net", lid: "100000000000009:12@lid" })).toEqual([
      "628999999999@s.whatsapp.net",
      "100000000000009@lid",
    ]);
    expect(selfIdsOf(undefined)).toEqual([]);
  });
});

describe("the sender's other address", () => {
  // WhatsApp delivers most people under a hidden id and names the number beside it. A list of numbers let in ahead
  // matched nobody until the number came along with the message.
  const LID = "100000000000001@lid";
  const also = (m: WAMessage, phoneOf?: (lid: string) => string | null) => messageEvent(m, incoming(m)!, [], undefined, phoneOf).senderAlso;

  test("a DM under a hidden id carries the number the message names, without its device", () => {
    expect(also(message({ conversation: "hi" }, { remoteJid: LID, remoteJidAlt: "628111111111:12@s.whatsapp.net" } as never))).toEqual(["628111111111@s.whatsapp.net"]);
  });

  test("in a group it is the participant's, not the chat's", () => {
    const m = message({ conversation: "hi" }, { remoteJid: GROUP, participant: LID, participantAlt: "628222222222@s.whatsapp.net", remoteJidAlt: "628999999999@s.whatsapp.net" } as never);
    expect(also(m)).toEqual(["628222222222@s.whatsapp.net"]);
  });

  test("where the message names none, the session is asked for the number behind a hidden id, and only for one", () => {
    const asked: string[] = [];
    const phoneOf = (lid: string) => (asked.push(lid), "628333333333@s.whatsapp.net");
    expect(also(message({ conversation: "hi" }, { remoteJid: LID }), phoneOf)).toEqual(["628333333333@s.whatsapp.net"]);
    expect(also(message({ conversation: "hi" }), phoneOf)).toBeUndefined();
    expect(asked).toEqual([LID]);
  });

  test("nothing where none is known, or where it is the address the message already has", () => {
    expect(also(message({ conversation: "hi" }, { remoteJid: LID }), () => null)).toBeUndefined();
    expect(also(message({ conversation: "hi" }, { remoteJid: DM, remoteJidAlt: DM } as never))).toBeUndefined();
  });
});

describe("messageEvent", () => {
  test("a DM: the chat is the sender, and nothing optional is invented", () => {
    const m = message({ conversation: "hi" });
    expect(messageEvent(m, incoming(m)!, [])).toEqual({
      type: "message",
      id: "MSG1",
      chatId: DM,
      chatType: "dm",
      senderId: DM,
      senderName: "Mira",
      text: "hi",
      timestamp: 1_760_000_000_000,
    });
  });

  test("a group: the sender is the participant, with the tag, the quote and who wrote it", () => {
    const m = message(
      {
        extendedTextMessage: {
          text: "@bot what about this?",
          contextInfo: {
            mentionedJid: ["100000000000009@lid", null],
            stanzaId: "Q1",
            participant: "100000000000002@lid",
            quotedMessage: { conversation: "the plan for friday" },
          },
        },
      },
      { remoteJid: GROUP, participant: MEMBER },
    );
    const event = messageEvent(m, incoming(m)!, ["100000000000009@lid"]);
    expect(event).toMatchObject({
      chatId: GROUP,
      chatType: "group",
      senderId: MEMBER,
      replyTo: "Q1",
      mentions: ["100000000000009@lid"],
      quotedText: "the plan for friday",
      quotedSender: "100000000000002@lid",
      selfIds: ["100000000000009@lid"],
    });
  });

  test("a message WhatsApp marks forwarded says so, on whichever content carries the mark; one not marked says nothing", () => {
    const forwarded = { isForwarded: true, forwardingScore: 1 };
    const text = message({ extendedTextMessage: { text: "Oke Kak, aku cek dulu ya", contextInfo: forwarded } }, { remoteJid: GROUP, participant: MEMBER });
    expect(messageEvent(text, incoming(text)!, []).forwarded).toBe(true);
    const photo = message({ imageMessage: { caption: "ini fotonya", mimetype: "image/jpeg", contextInfo: forwarded } }, { remoteJid: GROUP, participant: MEMBER });
    expect(messageEvent(photo, incoming(photo)!, []).forwarded).toBe(true);
    // A reply carries `contextInfo` too, and is the sender's own words.
    const reply = message({ extendedTextMessage: { text: "setuju", contextInfo: { stanzaId: "Q1", isForwarded: false } } }, { remoteJid: GROUP, participant: MEMBER });
    expect("forwarded" in messageEvent(reply, incoming(reply)!, [])).toBe(false);
    const plain = message({ conversation: "halo" });
    expect("forwarded" in messageEvent(plain, incoming(plain)!, [])).toBe(false);
  });

  test("the media saved for it travels with it", () => {
    const m = message({ imageMessage: { caption: "look", mimetype: "image/png" } });
    const media = { path: "/media/a.png", mimeType: "image/png", kind: "image", caption: "look" };
    expect(messageEvent(m, incoming(m)!, [], media).media).toEqual(media);
  });
});

/**
 * A person's edit, as WhatsApp sends it: a protocol message — wrapped in `editedMessage` — naming the message it
 * changes, with what that message says now. `incoming` says nothing about one (it has no text of its own); this does.
 */
describe("incomingEdit and editEvent — an edit", () => {
  const EDIT = proto.Message.ProtocolMessage.Type.MESSAGE_EDIT;
  const edit = (now: Record<string, unknown>, over: { type?: number; of?: string | null } = {}) => ({
    editedMessage: {
      message: { protocolMessage: { type: over.type ?? EDIT, key: { remoteJid: GROUP, id: over.of === undefined ? "ORIG1" : over.of }, editedMessage: now } },
    },
  });

  test("is found, with the message it changes and what that says now — read for tags and quotes like any message", () => {
    const m = message(edit({ extendedTextMessage: { text: "@bot lunch at 1?", contextInfo: { mentionedJid: [MEMBER] } } }), { remoteJid: GROUP, id: "EDIT1", participant: "100000000000002@lid" }, { messageTimestamp: 1_760_000_090 });
    const found = incomingEdit(m);
    expect(found).toMatchObject({ chatId: GROUP, text: "@bot lunch at 1?", media: null, of: "ORIG1" });
    expect(editEvent(m, found!, [MEMBER])).toEqual({
      type: "message",
      id: "EDIT1",
      chatId: GROUP,
      chatType: "group",
      senderId: "100000000000002@lid",
      senderName: "Mira",
      text: "@bot lunch at 1?",
      timestamp: 1_760_000_090_000,
      mentions: [MEMBER],
      selfIds: [MEMBER],
      edits: "ORIG1",
    });
  });

  test("a plain text edit, unwrapped, is one too", () => {
    const m = message({ protocolMessage: { type: EDIT, key: { id: "ORIG2" }, editedMessage: { conversation: "fixed" } } });
    expect(incomingEdit(m)).toMatchObject({ chatId: DM, text: "fixed", of: "ORIG2" });
  });

  test("not our own, not another protocol message, not one naming no message, and not one left with no words", () => {
    expect(incomingEdit(message(edit({ conversation: "x" }), { fromMe: true }))).toBeNull();
    expect(incomingEdit(message(edit({ conversation: "x" }, { type: proto.Message.ProtocolMessage.Type.REVOKE })))).toBeNull();
    expect(incomingEdit(message(edit({ conversation: "x" }, { of: null })))).toBeNull();
    expect(incomingEdit(message(edit({ conversation: "   " })))).toBeNull();
    expect(incomingEdit(message(edit({ conversation: "x" }), { remoteJid: "status@broadcast" }))).toBeNull();
    // An ordinary message is not an edit — and an edit is not an ordinary message.
    expect(incomingEdit(message({ conversation: "hello" }))).toBeNull();
    expect(incoming(message(edit({ conversation: "x" })))).toBeNull();
  });
});
