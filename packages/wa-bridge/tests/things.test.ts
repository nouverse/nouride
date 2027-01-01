/**
 * What a person sends on WhatsApp that is neither words nor a file: a sticker, a place, contacts, a poll. Each was a
 * message with no text and no media, which `incoming` lets go of: nobody was told of it.
 *
 * Each is put through WhatsApp's own wire form first, as Baileys hands it over: a field left out is `null` there.
 */

import { describe, expect, test } from "bun:test";
import { proto, type WAMessage } from "@whiskeysockets/baileys";
import { incoming, mediaKind, mediaSize, messageEvent } from "../src/message.ts";

const DM = "628111111111@s.whatsapp.net";
const GROUP = "120363000000000001@g.us";
const ME = "100000000000009@lid";

const sent = (content: Record<string, unknown>, over: Partial<WAMessage["key"]> = {}): WAMessage =>
  ({ key: { remoteJid: DM, id: "MSG1", fromMe: false, ...over }, message: proto.Message.decode(proto.Message.encode(proto.Message.fromObject(content)).finish()), pushName: "Mira", messageTimestamp: 1_760_000_000 }) as WAMessage;
const told = (content: Record<string, unknown>, over: Partial<WAMessage["key"]> = {}) => {
  const message = sent(content, over);
  const found = incoming(message);
  return found && messageEvent(message, found, [ME]);
};

const PLACE = { degreesLatitude: -6.270564, degreesLongitude: 106.797936 };
const OPTIONS = [{ optionName: "Warung" }, { optionName: "At home" }];
const CARD = "BEGIN:VCARD\nVERSION:3.0\nN:;Ira;;;\nFN:Ira\nitem1.TEL;waid=15550102:+1 555 0102\nitem1.X-ABLabel:Mobile\nEND:VCARD";
/** What is left of that card once it is handed up. */
const READ = "FN:Ira\nitem1.TEL;waid=15550102:+1 555 0102";

describe("a sticker", () => {
  test("is the picture it is, still or moving, with its name and what it weighs", () => {
    for (const isAnimated of [false, true]) {
      const message = sent({ stickerMessage: { mimetype: "image/webp", isAnimated, fileLength: 34_567 } });
      expect(incoming(message)).toEqual({ chatId: DM, text: "", media: { kind: "image", mimeType: "image/webp", fileName: "sticker.webp" } });
      expect(mediaSize(message)).toBe(34_567);
    }
    expect(mediaKind(sent({ stickerMessage: {} }))).toMatchObject({ mimeType: "image/webp" });
  });

  test("one that is drawn by the phone as it plays has no picture to fetch, and is said", () => {
    const lottie = { stickerMessage: { mimetype: "application/was", isAnimated: true, isLottie: true, accessibilityLabel: "a cat that laughs" } };
    expect(told({ lottieStickerMessage: { message: lottie } })).toMatchObject({ text: "", thing: { kind: "sticker", label: "a cat that laughs" } });
    expect(told(lottie)).toMatchObject({ thing: { kind: "sticker", label: "a cat that laughs" } });
    expect(told({ stickerMessage: { mimetype: "application/was" } })?.thing).toEqual({ kind: "sticker" });
    expect(mediaKind(sent(lottie))).toBeNull();
  });
});

describe("a place, contacts and a poll", () => {
  test("a place: where it is, and the name and address it has on the map", () => {
    expect(told({ locationMessage: PLACE })).toMatchObject({ text: "", thing: { kind: "location", latitude: -6.270564, longitude: 106.797936 } });
    expect(told({ locationMessage: PLACE })!.thing).toEqual({ kind: "location", latitude: -6.270564, longitude: 106.797936 });
    expect(told({ locationMessage: { ...PLACE, name: "Example Coffee", address: "Jl. Example Raya 7", url: "https://example.com", comment: "come here" } })).toMatchObject({
      text: "come here",
      thing: { kind: "location", latitude: -6.270564, longitude: 106.797936, name: "Example Coffee", address: "Jl. Example Raya 7" },
    });
  });

  test("a live place says that it is one, with the words sent with it", () => {
    expect(told({ liveLocationMessage: { ...PLACE, caption: "on my way", sequenceNumber: 1 } })).toMatchObject({ text: "on my way", thing: { kind: "location", latitude: -6.270564, longitude: 106.797936, live: true } });
    expect(told({ locationMessage: { ...PLACE, isLive: true } })!.thing).toMatchObject({ live: true });
  });

  test("a place that says nowhere is no place", () => {
    expect(told({ locationMessage: { name: "somewhere" } })).toBeNull();
  });

  test("one contact and several, each by name, with the lines of its card that say how to reach them and no other", () => {
    const withPhoto = `${CARD.replace("END:VCARD", "")}PHOTO;BASE64:${"A".repeat(60)}\n ${"B".repeat(60_000)}\nNOTE:the key is under the mat\nEMAIL;TYPE=WORK:ira\n @example.com\nORG:Example Works;\nEND:VCARD`;
    expect(told({ contactMessage: { displayName: "Ira", vcard: CARD } })!.thing).toEqual({ kind: "contacts", contacts: [{ name: "Ira", card: READ }] });
    expect(told({ contactsArrayMessage: { displayName: "2 contacts", contacts: [{ displayName: "Ira", vcard: withPhoto }, { vcard: "FN:Bo" }, {}] } })!.thing).toEqual({
      kind: "contacts",
      contacts: [{ name: "Ira", card: `${READ}\nEMAIL;TYPE=WORK:ira@example.com\nORG:Example Works;` }, { card: "FN:Bo" }, {}],
    });
  });

  test("a card of thousands of lines is handed up as far as anybody's goes, and the next one after it whole", () => {
    const long = `FN:Sam\n${Array.from({ length: 5_000 }, (_, index) => `TEL:+${1_000_000 + index}`).join("\n")}`;
    const [sam, ira] = (told({ contactsArrayMessage: { contacts: [{ displayName: "Sam", vcard: long }, { displayName: "Ira", vcard: CARD }] } })!.thing as { contacts: { card: string }[] }).contacts;
    expect(sam!.card.split("\n")).toEqual(long.split("\n").slice(0, 50));
    expect(ira!.card).toBe(READ);
  });

  test("a poll of every version WhatsApp has sent: its question, its options, and whether one may pick several", () => {
    const poll = (selectableOptionsCount: number) => ({ name: "Where do we eat?", options: OPTIONS, selectableOptionsCount });
    const said = { kind: "poll" as const, question: "Where do we eat?", options: ["Warung", "At home"] };
    for (const version of ["pollCreationMessage", "pollCreationMessageV2", "pollCreationMessageV3", "pollCreationMessageV5"]) {
      expect(told({ [version]: poll(1) })!.thing).toEqual(said);
      // None said, or two: as many as there are, or that many.
      expect(told({ [version]: poll(0) })!.thing).toEqual({ ...said, several: true });
      expect(told({ [version]: poll(2) })!.thing).toEqual({ ...said, several: true });
    }
    expect(told({ pollCreationMessageV4: { message: { pollCreationMessage: poll(1) } } })!.thing).toEqual(said);
  });

  test("in a chat whose messages disappear it is under a wrapper, and told all the same", () => {
    expect(told({ ephemeralMessage: { message: { locationMessage: PLACE } } })?.thing).toMatchObject({ kind: "location" });
    expect(told({ ephemeralMessage: { message: { lottieStickerMessage: { message: { stickerMessage: { isLottie: true } } } } } })?.thing).toEqual({ kind: "sticker" });
  });

  test("who it is for, and that it was passed on, are read off it as off any message", () => {
    const contextInfo = { stanzaId: "Q1", participant: ME, quotedMessage: { conversation: "where are you?" }, isForwarded: true };
    expect(told({ locationMessage: { ...PLACE, contextInfo } }, { remoteJid: GROUP, participant: DM })).toMatchObject({
      chatType: "group",
      senderId: DM,
      replyTo: "Q1",
      quotedSender: ME,
      quotedText: "where are you?",
      forwarded: true,
      thing: { kind: "location" },
    });
    expect(told({ stickerMessage: { mimetype: "image/webp", contextInfo } }, { remoteJid: GROUP, participant: DM })).toMatchObject({ replyTo: "Q1", quotedSender: ME, forwarded: true });
  });

  test("a word about one quotes what it was", () => {
    const about = (quotedMessage: Record<string, unknown>) => told({ extendedTextMessage: { text: "what about this?", contextInfo: { stanzaId: "Q1", participant: DM, quotedMessage } } })!;
    expect(about({ contactMessage: { displayName: "Ira", vcard: CARD } })).toMatchObject({ text: "what about this?", quotedThing: { kind: "contacts", contacts: [{ name: "Ira", card: READ }] } });
    expect(about({ liveLocationMessage: { ...PLACE, caption: "on my way" } })).toMatchObject({ quotedText: "on my way", quotedThing: { kind: "location", live: true } });
    expect(about({ conversation: "hi" })).not.toHaveProperty("quotedThing");
    expect(about({ conversation: "hi" })).not.toHaveProperty("thing");
  });

  test("a vote on a poll, and the key a phone asks for, are still nobody's message", () => {
    expect(told({ pollUpdateMessage: { pollCreationMessageKey: { id: "P1" } } })).toBeNull();
    expect(told({ protocolMessage: { type: 3 } })).toBeNull();
  });
});
