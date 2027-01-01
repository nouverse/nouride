/**
 * A sender let in ahead by what a person can write down: a phone number on WhatsApp, an id or a username on Telegram
 * and Discord. One reader takes the written form for each platform (`senderIdWritten`), and each message carries
 * the sender's other id beside the one it arrives under (`MessageEnvelope.senderAlso`), so the two meet at the door.
 *
 * WhatsApp delivers most people under a hidden id (`…@lid`), not their number: a list of ten thousand numbers let in
 * ahead would have matched nobody.
 */

import { describe, expect, test } from "bun:test";
import { ChannelType } from "discord.js";
import { MovedChats } from "@nouride/shared";
import { discordEnvelope, handleAlso } from "../src/channels/discord/envelope.ts";
import { hiddenSender, telegramEnvelope, usernameAlso } from "../src/channels/telegram/envelope.ts";
import { whatsappEnvelope } from "../src/channels/whatsapp/envelope.ts";
import { listedNobody, listedOn, senderIdWritten, senderNameKind, senderRefused, senderShown } from "../src/index.ts";

test("which of a sender's ids is a name that may be somebody else's one day, and which is their account's own", () => {
  for (const connection of ["telegram:main", "discord:main", "telegram"]) {
    expect(senderNameKind(connection, "@sam_lee")).toBe("username");
    expect(senderNameKind(connection, "5550001111")).toBeNull();
  }
  expect(senderNameKind("whatsapp:main", "6281234567890@s.whatsapp.net")).toBe("number");
  expect(senderNameKind("whatsapp:main", "100000000000001@lid")).toBeNull();
  // One platform's name is not another's, and a platform with no such names has accounts alone.
  expect(senderNameKind("whatsapp:main", "@sam_lee")).toBeNull();
  expect(senderNameKind("telegram:main", "6281234567890@s.whatsapp.net")).toBeNull();
  expect(senderNameKind("web:main", "@sam_lee")).toBeNull();
});

describe("WhatsApp", () => {
  test("a number with its country code, however it is written, is WhatsApp's address of it", () => {
    for (const written of ["6281234567890", "+62 812-3456-7890", " +62 (812) 3456.7890 ", "62 812 3456 7890"]) expect(senderIdWritten("whatsapp:main", written)).toBe("6281234567890@s.whatsapp.net");
    expect(senderIdWritten("whatsapp:main", "14155550123")).toBe("14155550123@s.whatsapp.net");
    // WhatsApp's own addresses as they are.
    expect(senderIdWritten("whatsapp:main", "6281234567890@s.whatsapp.net")).toBe("6281234567890@s.whatsapp.net");
    expect(senderIdWritten("whatsapp:main", "100000000000001@lid")).toBe("100000000000001@lid");
  });

  test("the local way from 0, too few or too many digits, and words are nobody's", () => {
    for (const written of ["081234567890", "0812-3456-7890", "1234567", "1234567890123456", "phone", "sam@example.com", "+62 812 abc", "", "120363000000000001@g.us"]) expect(senderIdWritten("whatsapp:main", written)).toBeNull();
  });

  test("a message under a hidden id carries the number beside it, and one with none carries nothing", () => {
    const event = { type: "message" as const, id: "M1", chatId: "100000000000001@lid", chatType: "dm" as const, senderId: "100000000000001@lid", senderName: "Mira", text: "halo", timestamp: 1 };
    const self = { gatewayId: "whatsapp:main" };
    expect(whatsappEnvelope({ ...event, senderAlso: ["6281234567890@s.whatsapp.net"] }, self)).toMatchObject({ senderId: "100000000000001@lid", senderAlso: ["6281234567890@s.whatsapp.net"] });
    expect("senderAlso" in whatsappEnvelope(event, self)!).toBe(false);
    expect("senderAlso" in whatsappEnvelope({ ...event, senderAlso: [] }, self)!).toBe(false);
  });

  test("what another of the daemon's numbers sent is a bot's; anything else from any address is a person's", () => {
    const event = { type: "message" as const, id: "M2", chatId: "g-shop@g.us", chatType: "group" as const, senderId: "77665544@lid", senderName: "Nora", text: "the stock is in", timestamp: 1 };
    const self = { gatewayId: "whatsapp:home" };
    expect(whatsappEnvelope({ ...event, sentHere: true }, self)).toMatchObject({ senderIsBot: true });
    expect("senderIsBot" in whatsappEnvelope(event, self)!).toBe(false);
  });
});

describe("Telegram", () => {
  test("an account's id as it is; its username, however it is written, as @name in lower case", () => {
    expect(senderIdWritten("telegram:main", "5550001111")).toBe("5550001111");
    for (const written of ["@Sam_Lee", "sam_lee", "t.me/Sam_Lee", "https://t.me/sam_lee", " @sam_lee "]) expect(senderIdWritten("telegram:main", written)).toBe("@sam_lee");
  });

  test("a phone number, a name too short and a name that is no username are nobody's: a bot is shown no number", () => {
    for (const written of ["+62 812 3456 7890", "6281234567890", "14155550123", "@abc", "sam lee", "1sam_lee", "sam-lee", ""]) expect(senderIdWritten("telegram:main", written)).toBeNull();
  });

  test("the ids after ten digits, which no phone number with its country code begins as, are an account's", () => {
    for (const id of ["10000000001", "11999999999"]) expect(senderIdWritten("telegram:main", id)).toBe(id);
  });

  test("a message carries its sender's username beside the id, lower case, and none where they have none", () => {
    const from = { id: 5550001111, is_bot: false, first_name: "Sam" };
    const message = (more: Record<string, unknown>) => ({ message_id: 1, date: 1_700_000_000, chat: { id: 5550001111, type: "private" }, text: "halo", from: { ...from, ...more } }) as never;
    const self = { gatewayId: "telegram:main", me: { id: 1, username: "bot" }, chats: new MovedChats() };
    expect(telegramEnvelope(message({ username: "Sam_Lee" }), self)).toMatchObject({ senderId: "5550001111", senderAlso: ["@sam_lee"] });
    expect("senderAlso" in telegramEnvelope(message({}), self)!).toBe(false);
    expect(usernameAlso(undefined)).toEqual({});
  });

  test("one sent in the group's or a channel's name says what its writer can do, and nobody else's says anything", () => {
    const group = { id: -100200, type: "supergroup" as const, title: "Family" };
    const channel = { id: -100900, type: "channel" as const, title: "News" };
    const message = (from: Record<string, unknown>, sender_chat?: unknown) => ({ message_id: 1, date: 1_700_000_000, chat: group, text: "halo", from: { first_name: "x", ...from }, ...(sender_chat ? { sender_chat } : {}) }) as never;
    const self = { gatewayId: "telegram:main", me: { id: 1, username: "bot" }, chats: new MovedChats() };
    const asGroup = telegramEnvelope(message({ id: 1087968824, is_bot: true, username: "GroupAnonymousBot" }, group), self)!;
    expect(asGroup).toMatchObject({ senderIsBot: true, senderHidden: expect.stringContaining("“Remain anonymous”") });
    expect(asGroup.senderHidden).toContain("in the group's name");
    const asChannel = telegramEnvelope(message({ id: 136817688, is_bot: true, username: "Channel_Bot" }, channel), self)!;
    expect(asChannel.senderHidden).toContain("in a channel's name");
    expect(asChannel.senderHidden).toContain("your own account beside the message box");
    // Another bot, a person, and what a channel's own group is handed of each of its posts.
    expect(hiddenSender(message({ id: 5, is_bot: true }))).toEqual({});
    expect(hiddenSender(message({ id: 9, is_bot: false }))).toEqual({});
    expect(hiddenSender(message({ id: 777000, is_bot: false, first_name: "Telegram" }, channel))).toEqual({});
  });
});

describe("Discord", () => {
  test("an account's id as it is; its username as @name in lower case; digits too short to be an id, and words, nobody's", () => {
    expect(senderIdWritten("discord:main", "1111111111111111111")).toBe("1111111111111111111");
    for (const written of ["Sam.Lee", "@sam.lee", " sam.lee "]) expect(senderIdWritten("discord:main", written)).toBe("@sam.lee");
    for (const written of ["12345", "sam lee", "sam#1234", "s", ""]) expect(senderIdWritten("discord:main", written)).toBeNull();
  });

  test("a message carries its sender's username beside the id, only where Discord holds that name for one account", async () => {
    const message = (author: Record<string, unknown>) =>
      ({ id: "900", createdTimestamp: 1_700_000_000_000, channelId: "300", channel: { type: ChannelType.DM }, author: { id: "5", bot: false, ...author }, member: null, content: "halo", attachments: new Map(), mentions: { users: new Map() }, reference: null, client: { user: { id: "8888888888888888888" } }, fetchReference: async () => { throw new Error("gone"); } }) as never;
    expect(await discordEnvelope(message({ username: "Sam.Lee", discriminator: "0" }), "discord:main")).toMatchObject({ senderId: "5", senderAlso: ["@sam.lee"] });
    // An older `name#1234` account shares its name with others: a name several hold lets nobody in.
    expect(handleAlso({ username: "sam", discriminator: "1234" })).toEqual({});
    expect(handleAlso({ username: "sam" })).toEqual({ senderAlso: ["@sam"] });
  });
});

describe("any of them", () => {
  test("a connection's id and its platform's name read alike; where a platform writes no form of its own, an id is as written, whole", () => {
    expect(senderIdWritten("whatsapp", "+62 812-3456-7890")).toBe("6281234567890@s.whatsapp.net");
    expect(senderIdWritten("plain:main", " u-1 ")).toBe("u-1");
    expect(senderIdWritten("plain:main", "u 1")).toBeNull();
    // A name every object has is no platform.
    expect(senderIdWritten("constructor:main", "u-1")).toBe("u-1");
  });

  test("who is refused is told what to write: the country code where that is what is missing, never a guess at it", () => {
    expect(senderRefused("whatsapp:main", " 0812-3456-7890 ")).toBe('"0812-3456-7890" has no country code. Write the number with it, as in +62 812 3456 7890.');
    expect(senderRefused("whatsapp:main", "Sam")).toBe('"Sam" is no WhatsApp number. Write one with its country code, as in +62 812 3456 7890.');
    expect(senderRefused("telegram:main", "+62 812 3456 7890")).toContain("Write its @username, or its id in digits.");
    expect(senderRefused("discord:main", "sam#1234")).toBe('"sam#1234" is no Discord account. Write its username, or its id in digits.');
    expect(senderRefused("plain:main", "u 1")).toBe('"u 1" is no sender\'s id: one has no spaces in it.');
  });

  test("an id is shown as a person knows it: a number for WhatsApp's address of one, anything else as it is", () => {
    expect(["6281234567890@s.whatsapp.net", "100000000000001@lid", "5550001111", "@sam_lee"].map(senderShown)).toEqual(["+6281234567890", "100000000000001@lid", "5550001111", "@sam_lee"]);
  });
});

describe("a list kept in a file", () => {
  const ALL = ["whatsapp:main", "whatsapp:shop", "telegram:main", "discord:main"];
  /** What an entry is read as there: it counts as it stands beside. */
  const on = (connection: string, entry: string, connections = ALL) => listedOn(connection, [entry], connections).at(-1);

  test("an entry that says where it counts is read there as it may be typed: on its connection, or on every one of its platform", () => {
    for (const entry of ["whatsapp:main:+62 812-3456-7890", "whatsapp:main:6281234567890@s.whatsapp.net", "whatsapp:6281234567890", " whatsapp:main:6281234567890 "]) expect(on("whatsapp:main", entry)).toBe("6281234567890@s.whatsapp.net");
    expect(on("whatsapp:shop", "whatsapp:+62 812 3456 7890")).toBe("6281234567890@s.whatsapp.net");
    expect(on("telegram:main", "telegram:main:@Sam_Lee")).toBe("@sam_lee");
    // Another connection's is nobody's here.
    for (const elsewhere of ["whatsapp:shop:6281234567890", "telegram:main:5550001111", "discord:main:sam.lee"]) expect(senderIdWritten("whatsapp:main", on("whatsapp:main", elsewhere)!)).toBeNull();
  });

  test("one that does not counts everywhere, and is a phone number where nothing else here could be meant by it", () => {
    for (const entry of ["6281234567890", "+62 812 3456 7890"]) expect(on("whatsapp:shop", entry)).toBe("6281234567890@s.whatsapp.net");
    expect(on("telegram:main", "5550001111")).toBe("5550001111");
    // Ten digits are a Telegram account and a number in Singapore: with both apps here, a stranger with that number is not let in.
    expect(on("whatsapp:main", "6581234567")).toBe("6581234567");
    expect(on("whatsapp:main", "+6581234567")).toBe("6581234567@s.whatsapp.net");
    expect(on("whatsapp:main", "6581234567", ["whatsapp:main", "discord:main"])).toBe("6581234567@s.whatsapp.net");
  });

  test("every entry counts as it stands too, whatever it is read as", () => {
    expect(listedOn("telegram:main", ["boss", "telegram:main:Sam_Lee", "5550001111"], ["telegram:main"])).toEqual(["boss", "@boss", "Sam_Lee", "@sam_lee", "5550001111"]);
  });

  test("a username is read where one app here has usernames; with two it counts as it is written, and no further", () => {
    expect(on("telegram:main", "Sam_Lee", ["telegram:main", "whatsapp:main"])).toBe("@sam_lee");
    expect(on("telegram:main", "Sam_Lee")).toBe("Sam_Lee");
    expect(on("telegram:main", "@sam_lee")).toBe("@sam_lee");
  });

  test("an entry nobody who writes here can be is told apart from one that lets somebody in, and from one for a connection that is gone", () => {
    for (const nobody of ["0812-3456-7890", "whatsapp:main:0812-3456-7890", "whatsapp:Sam", "Sam Lee", "Sam_Lee", "phone:6281234567890", ""]) expect([nobody, listedNobody(nobody, ALL)]).toEqual([nobody, true]);
    for (const somebody of ["6281234567890", "whatsapp:main:+62 812 3456 7890", "whatsapp:628123456789", "5550001111", "6581234567", "@sam_lee", "discord:main:sam.lee", "100000000000001@lid", "whatsapp:old:0812", "telegram:old:5550001111"]) expect([somebody, listedNobody(somebody, ALL)]).toEqual([somebody, false]);
    // A platform that writes ids its own way, and an install with no connection at all, have nothing to say.
    expect(listedNobody("boss", ["plain:main"])).toBe(false);
    expect(listedNobody("0812", [])).toBe(false);
  });
});
