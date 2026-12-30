/**
 * A credential a person sends in chat is taken out as the message arrives (`modules/pipeline/chat-secrets.ts`): a
 * handle in its place in everything the daemon keeps, shows or sends to a model, the value in memory only, and the
 * person told by the daemon. Proved where it matters — the database file and its WAL, the log lines, every request the
 * provider was sent and every message the platform was handed — through the pipeline boot builds.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TransientSecrets } from "@nouride/secrets";
import { addLogSink, type LoadedAgent, type MessageEnvelope } from "@nouride/shared";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { ChatSecrets } from "@/modules/pipeline/chat-secrets.ts";
import { secretScope } from "@/modules/tools/held-secrets.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { EDIT_WINDOW_MS } from "@/modules/pipeline/edit-rules.ts";
import { composeQuestion, secretsNote } from "@/modules/pipeline/messages.ts";
import { messagesToTranscript } from "@/modules/turns/transcript.ts";
import { envelope, eventually, FakeGateway, type scriptedOpenAI } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

/** A GitHub token's shape, made here rather than written out — a scanner reads the source too. */
const TOKEN = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;
const HANDLE = /\$TMP_SECRET_[0-9A-F]{12}/;

const logged: string[] = [];
let logging = false;
addLogSink((entry) => {
  if (logging) logged.push(JSON.stringify(entry));
});

const cleanup: (() => void)[] = [];
afterEach(() => {
  logging = false;
  logged.length = 0;
  for (const fn of cleanup.splice(0).reverse()) fn();
});

async function bench(turns: Parameters<typeof scriptedOpenAI>[0], o: { chatType?: MessageEnvelope["chatType"]; access?: Record<string, unknown>; provider?: string } = {}) {
  const gateway = new FakeGateway("telegram:nouva");
  const held = new TransientSecrets();
  let chatEvents: ChatEventStore | undefined;
  let roomMessages: RoomMessageStore | undefined;
  const made = await pipelineBench({
    turns,
    maxAttempts: 1,
    gateway,
    ...(o.access ? { config: { security: { access: o.access } } } : {}),
    configure: (config) => void (o.provider && (config.providers[o.provider] = config.providers.test!)),
    deps: (built) => {
      chatEvents = new ChatEventStore(built.db);
      roomMessages = new RoomMessageStore(built.db);
      return { heldSecrets: held, chatEvents, roomMessages };
    },
  });
  cleanup.push(made.dispose);
  made.pipeline.attach();
  const base = { gatewayId: "telegram:nouva", chatId: "814", chatType: o.chatType ?? "dm", senderId: "u1", senderName: "Gading" } as const;
  const say = (id: string, text: string, over: Partial<MessageEnvelope> = {}) => gateway.receive(envelope({ ...base, id, text, timestamp: Date.now(), ...over }));
  /** Everything this install wrote to disk: the database and its write-ahead log. */
  const disk = () => ["test.db", "test.db-wal"].map((file) => { try { return readFileSync(join(made.dataDir, file), "latin1"); } catch { return ""; } }).join("");
  return {
    ...made,
    gateway,
    held,
    say,
    disk,
    events: () => chatEvents!.forChat("telegram:nouva", "814"),
    room: () => roomMessages!.forChat("telegram:nouva", "814"),
    prompts: () => made.turns.forChat("telegram:nouva", "814").map((turn) => turn.prompt),
    sent: () => JSON.stringify(made.requests.map((request) => request.messages)),
    told: () => gateway.sent.map((message) => message.text),
  };
}

describe("a credential sent in a one-to-one chat", () => {
  test("never reaches the model, the database, a log line or the platform — a handle does, and the person is told", async () => {
    logging = true;
    const b = await bench([{ text: "on it" }]);
    b.say("m1", `deploy pakai token ${TOKEN} ya`);
    await b.pipeline.idle();
    logging = false;

    const handle = b.prompts()[0]?.match(HANDLE)?.[0];
    expect(handle).toBeDefined();
    // The turn's record keeps what the person wrote, the handle in its place, and nothing said to the model about it.
    expect(b.prompts()).toEqual([`deploy pakai token ${handle} ya`]);
    // The model reads the handle, and what it is and how to use it.
    expect(b.sent()).toContain(handle!);
    expect(b.sent()).toContain("took a credential out of the message below");
    // What the box run found the model needs told: the handle is the value in a command, and saving it is the
    // person's call — given "the hour" alone, an agent saved every token it was sent, over one already stored.
    expect(b.sent()).toContain("In an exec command the handle is the credential");
    expect(b.sent()).toContain("only if the person asks you to");
    expect(b.sent()).toContain("a GitHub token");
    // The daemon holds the value for this conversation, and only this one.
    expect(b.held.get(handle!, secretScope({ gatewayId: "telegram:nouva", chatId: "814" }))?.value).toBe(TOKEN);
    expect(b.held.get(handle!, secretScope({ gatewayId: "telegram:nouva", chatId: "999" }))).toBeUndefined();
    // Told, by the daemon: in the chat, and on the dashboard's timeline.
    const notice = b.told().find((text) => text.startsWith("🔒"));
    expect(notice).toContain(handle!);
    expect(notice).toContain("/secret undo");
    expect(b.events().map((event) => [event.kind, event.details?.handles])).toEqual([["secret", [handle]]]);

    // And nowhere it could be read back from.
    expect(b.sent()).not.toContain(TOKEN);
    expect(b.told().join("\n")).not.toContain(TOKEN);
    expect(logged.join("\n")).not.toContain(TOKEN);
    expect(logged.length).toBeGreaterThan(0);
    expect(b.disk()).not.toContain(TOKEN);
    expect(b.disk()).toContain(handle!);
  });

  test("a model named with its provider is none, though the provider is called as a credential is", async () => {
    const b = await bench([{ text: "ok" }], { provider: "acme-token-plan" });
    b.say("m1", "what about acme-token-plan:glm-5.2?");
    await b.pipeline.idle();
    expect(b.prompts()).toEqual(["what about acme-token-plan:glm-5.2?"]);
    expect(b.told()).toEqual(["ok"]);
  });

  test("sent again, it is the same handle, and the person is not told twice", async () => {
    const b = await bench([{ text: "ok" }, { text: "ok again" }]);
    b.say("m1", `token: ${TOKEN}`);
    await b.pipeline.idle();
    b.say("m2", `pakai ${TOKEN} lagi`);
    await b.pipeline.idle();

    const [first, second] = b.prompts().map((prompt) => prompt.match(HANDLE)?.[0]);
    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(b.told().filter((text) => text.startsWith("🔒"))).toHaveLength(1);
    // The model is still told what the handle in the second message is.
    expect(JSON.stringify(b.requests[1]?.messages.at(-1))).toContain("a GitHub token");
  });

  test("a sender the daemon does not let in is not told — and what they sent is not kept either", async () => {
    const b = await bench([{ text: "never" }], { access: { mode: "pair" } });
    b.say("m1", `here is my key ${TOKEN}`, { senderId: "stranger" });
    await b.pipeline.idle();

    expect(b.told().some((text) => text.startsWith("🔒"))).toBe(false);
    expect(b.requests).toHaveLength(0);
    expect(b.disk()).not.toContain(TOKEN);
  });
});

describe("on the dashboard", () => {
  test("a message a credential was taken from is drawn once — the model's note sits in front of the person's words", () => {
    // Found on the box: the note went after the words, so the conversation's stored copy no longer ended with the
    // turn's prompt, the cut missed, and the message showed twice — once with the note to the model in it.
    const handle = "$TMP_SECRET_6474EDF740A0";
    const prompt = `deploy pakai token ${handle} ya`;
    const stored = composeQuestion({ text: prompt, overheard: "", hasAttachments: false, secrets: secretsNote([{ handle, label: "a GitHub token" }]) });
    expect(stored.endsWith(prompt)).toBe(true);
    expect(messagesToTranscript([{ role: "user", content: stored, timestamp: 1 }], { before: 2, prompt })).toEqual([]);
  });
});

describe("in a room", () => {
  test("the room's own record of what was said keeps the handle", async () => {
    const b = await bench([{ text: "ok" }], { chatType: "group" });
    b.say("m1", `@nouva the deploy token is ${TOKEN}`, { mentions: ["nouva"] });
    await b.pipeline.idle();

    const [said] = b.room();
    expect(said?.text).toMatch(HANDLE);
    expect(said?.text).not.toContain(TOKEN);
    expect(b.disk()).not.toContain(TOKEN);
  });
});

describe("what a person quotes, and what they edit", () => {
  test("a credential in the message a reply quotes is taken out of the quote", async () => {
    const b = await bench([{ text: "ok" }]);
    b.say("m2", "pakai yang ini", { quotedText: `token baru: ${TOKEN}`, replyTo: "m1" });
    await b.pipeline.idle();

    expect(b.sent()).not.toContain(TOKEN);
    expect(b.sent()).toMatch(HANDLE);
    expect(b.disk()).not.toContain(TOKEN);
  });

  test("a credential written into an edit is taken out of the edit, and the person is told", async () => {
    const b = await bench([{ text: "ok" }, { text: "ok, with the token" }]);
    b.say("m1", "deploy it");
    await b.pipeline.idle();
    b.gateway.receive(
      envelope({ gatewayId: "telegram:nouva", chatId: "814", chatType: "dm", senderId: "u1", senderName: "Gading", id: "m1:edited", text: `deploy it with ${TOKEN}`, timestamp: Date.now(), edit: { of: "m1", sentAt: Date.now() } }),
    );
    await eventually(() => b.requests.length === 2, 4_000, "the edit answered");
    await b.pipeline.idle();

    expect(b.sent()).not.toContain(TOKEN);
    expect(b.told().some((text) => text.startsWith("🔒"))).toBe(true);
    expect(b.disk()).not.toContain(TOKEN);
  });
});

describe("ChatSecrets", () => {
  const from = (text: string, over: Partial<MessageEnvelope> = {}) => envelope({ gatewayId: "telegram:nouva", chatId: "814", senderId: "u1", text, ...over });

  test("leaves what a bot, the daemon or a put-back message says as it is", () => {
    const secrets = new ChatSecrets(new TransientSecrets());
    for (const message of [from(TOKEN, { senderIsBot: true }), from(TOKEN, { senderId: SYSTEM_SENDER }), from(TOKEN, { asWritten: true })]) {
      expect(secrets.take(message)).toEqual([]);
      expect(message.text).toBe(TOKEN);
    }
  });

  test("leaves a model said with its provider as it is, whatever a provider here is called, and takes a key said so", () => {
    const secrets = new ChatSecrets(new TransientSecrets(), Date.now, (name) => name === "acme-token-plan");
    for (const text of ["/model acme-token-plan:glm-5.2", "pakai acme-token-plan:deepseek-v4.1-flash-1214 ya", "(acme-token-plan:Kimi-K2.6)"]) {
      const message = from(text);
      expect([secrets.take(message), message.text]).toEqual([[], text]);
    }
    // Not after a blank, where a key is what a person writes, nor for one that is no provider here.
    for (const text of ["acme-token-plan:Zq9xW2vB7nM4kL8pTr3s", "acme-token-plan:9f8e7d6c5b4a39281706f5e4d3c2b1a0", "acme-token-plan: glm-5.2", "other-token-plan:glm-5.2"]) {
      const message = from(text);
      secrets.take(message);
      expect(message.text).toMatch(/^(?:acme|other)-token-plan: ?\$TMP_SECRET_[0-9A-F]{12}$/);
    }
    // A key known by how its maker begins it is one, however much like words the rest of it is.
    for (const [maker, more] of [["glpat-", 20], ["AIza", 35], ["GOCSPX-", 28], ["hf_", 34]] as const) {
      const message = from(`acme-token-plan:${maker}${"abcdefghijklmnopqrstuvwxyz".repeat(2).slice(0, more)}`);
      secrets.take(message);
      expect(message.text).toMatch(/^acme-token-plan:\$TMP_SECRET_[0-9A-F]{12}$/);
    }
  });

  test("`/secret set` keeps what follows the name whatever it looks like — says nothing of it, and is not put back", () => {
    const secrets = new ChatSecrets(new TransientSecrets());
    const message = from("/secret set wifi_kantor rumah123");
    // Nothing to tell: the command's own reply says what happened to the value.
    expect(secrets.take(message)).toEqual([]);
    const handle = message.text.match(/\$TMP_SECRET_[0-9A-F]{12}/)?.[0];
    expect(message.text).toBe(`/secret set wifi_kantor ${handle}`);
    expect(secrets.held.get(handle!, secretScope(message))?.value).toBe("rumah123");
    expect(secrets.putBack(message)).toEqual([]);
  });

  test("`/secret set` keeps the whole value where a part of it is known as a credential: an address with its password, a header", () => {
    const secrets = new ChatSecrets(new TransientSecrets());
    const kept = (text: string | undefined) => secrets.held.get(text?.match(/\$TMP_SECRET_[0-9A-F]{12}$/)?.[0] ?? "", secretScope(from("")));
    for (const value of ["postgres://app:S3cretPassw0rd@db.local:5432/main", `token: ${TOKEN}`, "Authorization: Bearer Zq9xW2vB7nM4kL8pQ1", 'password="two, words;"\nand a second line']) {
      const message = from(`/secret set database_url ${value}`);
      expect([value, secrets.take(message)]).toEqual([value, []]);
      expect(message.text).toMatch(/^\/secret set database_url \$TMP_SECRET_[0-9A-F]{12}$/);
      expect(kept(message.text)?.value).toBe(value);
      const reply = from("yes, that one", { quotedText: `/secret set database_url ${value}` });
      secrets.take(reply);
      expect(kept(reply.quotedText)?.value).toBe(value);
    }
    // One that is a known kind of key as a whole is called what it is.
    const key = from(`/secret set github ${TOKEN}`);
    secrets.take(key);
    expect(kept(key.text)).toMatchObject({ value: TOKEN, label: "a GitHub token" });
  });

  test("a key typed where the name goes is taken out as well, in the message and in a quote of it", () => {
    const secrets = new ChatSecrets(new TransientSecrets());
    for (const typed of [`/secret set ${TOKEN} github`, `/secret set GITHUB_TOKEN=${TOKEN} please`]) {
      const message = from(typed);
      const reply = from("yes, that one", { quotedText: typed });
      secrets.take(message);
      secrets.take(reply);
      for (const text of [message.text, reply.quotedText]) expect(text).toMatch(/^\/secret set (GITHUB_TOKEN=)?\$TMP_SECRET_[0-9A-F]{12} \$TMP_SECRET_[0-9A-F]{12}$/);
    }
  });

  test("so does one the command refuses: a word it does not know, and a name written on to the value", () => {
    const secrets = new ChatSecrets(new TransientSecrets());
    for (const [typed, kept] of [["/secret add wifi_kantor rumah123", "/secret add wifi_kantor "], ["/secret save wifi_kantor rumah 123", "/secret save wifi_kantor "], ["/secret set wifi_kantor=rumah123", "/secret set wifi_kantor="], ["/secret set url_kantor=a=b", "/secret set url_kantor="]] as const) {
      const message = from(typed);
      expect([typed, secrets.take(message)]).toEqual([typed, []]);
      expect([typed, message.text.replace(/\$TMP_SECRET_[0-9A-F]{12}$/, "")]).toEqual([typed, kept]);
    }
    const two = from("/secret set wifi_kantor=rumah 123");
    secrets.take(two);
    expect(two.text).toMatch(/^\/secret set wifi_kantor=\$TMP_SECRET_[0-9A-F]{12} \$TMP_SECRET_[0-9A-F]{12}$/);
    const colon = from("/secret set wifi_kantor:rumah 123");
    secrets.take(colon);
    expect(colon.text).not.toContain("rumah");
    const onto = from("/secret store:wifi_kantor rumah123");
    secrets.take(onto);
    expect(onto.text).toMatch(/^\/secret store:\S+ \$TMP_SECRET_[0-9A-F]{12}$/);
    // The command's other words name a secret and hold none.
    for (const [typed, kept] of [["/secret wifi_kantor rumah123", "/secret wifi_kantor "], ["/secret wifi_kantor:rumah123", "/secret wifi_kantor:"], ["/secret keep wifi_kantor rumah 123", "/secret keep wifi_kantor "], ["/secret create wifi_kantor rumah123", "/secret create wifi_kantor "], ["/secret set wifi_kantor:rumah123", "/secret set wifi_kantor:"], ["/secrets set wifi_kantor rumah123", "/secrets set wifi_kantor "], ["/secret simpan wifi_kantor rumah123", "/secret simpan "], ["/secret new-wifi rumah123", "/secret new-wifi "], ["/secret can.bus rumah123", "/secret can.bus "], ["/secret can/bus rumah123", "/secret can/bus "], ["/secret new@home rumah123", "/secret new@home "], ["/secret get:rumah123", "/secret get:"], ["/secret wifi_kantor: rumah123", "/secret wifi_kantor: "]]) {
      const message = from(typed!);
      expect([typed, secrets.take(message), message.text.replace(/\$TMP_SECRET_[0-9A-F]{12}$/, "")]).toEqual([typed, [], kept]);
    }
    for (const text of ["/secret undo", "/secret list", "/secret forget wifi_kantor", "/secret set wifi_kantor", "/secret remove wifi_kantor please", "/secret how do I keep one?", "/secret do you keep these?", "/secret which ones are here", "/secret apa itu wifi_kantor?", "/secret lihat wifi_kantor", "/secret: what is it", "/secret help: how do I keep one", "/secret what's this about", "/secret list, please"]) {
      const message = from(text);
      secrets.take(message);
      expect(message.text).toBe(text);
    }
  });

  test("so does one that opens with whom it is for, as a room has it, and one that is quoted", () => {
    const agents = [["nouva", "Nouva"], ["nero", "Nero | Infra Agent"]].map(([id, displayName]) => ({ config: { id, displayName } }) as LoadedAgent);
    const secrets = new ChatSecrets(new TransientSecrets(), Date.now, () => false, () => agents);
    for (const opening of ["@Nouva ", "@nouva, ", "nouva: ", "Nouva, ", "nouva ", "<@123456> ", "@NouvaHomeBot @Nero ", "Nero | Infra Agent: ", "<@123456> nouva, ", "@NouvaHomeBot Nero | Infra Agent: ", "@Nero | Infra Agent, ", "nouva: Nouva, ", " \n", "nouva, @NouvaHomeBot ", "nouva, nero, ", "@NouvaHomeBot nero, <@123456> "]) {
      const message = from(`${opening}/secret set wifi_kantor rumah123`, { chatType: "group" });
      expect([opening, secrets.take(message)]).toEqual([opening, []]);
      expect(message.text).toMatch(/\/secret set wifi_kantor \$TMP_SECRET_[0-9A-F]{12}$/);
      expect(message.text.startsWith(`${opening}/secret`)).toBe(true);
    }
    const reply = from("yes, that one", { quotedText: "@Nouva /secret set wifi_kantor rumah123" });
    expect(secrets.take(reply).map((secret) => secret.label)).toEqual(["a secret to keep"]);
    expect(reply.quotedText).toMatch(/^@Nouva \/secret set wifi_kantor \$TMP_SECRET_[0-9A-F]{12}$/);
    // Words about the command are words: no value is known in them.
    const about = from("nouvaan tahu cara pakai /secret set wifi_kantor rumah123?");
    expect([secrets.take(about), about.text]).toEqual([[], "nouvaan tahu cara pakai /secret set wifi_kantor rumah123?"]);
  });

  test("/secret undo: the message as written, as an edit of itself — its handle let go — and only while an edit is answered", () => {
    let now = 1_000_000;
    const secrets = new ChatSecrets(new TransientSecrets({ now: () => now }), () => now);
    const message = from(`deploy with ${TOKEN}`, { id: "m7", timestamp: now, raw: { original: true } });
    const [taken] = secrets.take(message);
    expect(message.raw).toBeNull();

    const [back, ...more] = secrets.putBack({ gatewayId: "telegram:nouva", chatId: "814", senderId: "u1" });
    expect(more).toEqual([]);
    expect(back).toMatchObject({ id: "m7:as-written", text: `deploy with ${TOKEN}`, edit: { of: "m7", sentAt: 1_000_000 }, asWritten: true, raw: null });
    expect(back?.secrets).toBeUndefined();
    expect(secrets.held.get(taken!.handle, secretScope(message))).toBeUndefined();
    // Once: there is nothing left to put back.
    expect(secrets.putBack({ gatewayId: "telegram:nouva", chatId: "814", senderId: "u1" })).toEqual([]);

    // Past the window an edit is answered in, there is no putting one back.
    secrets.take(from(`again ${TOKEN}`, { id: "m8", timestamp: now }));
    now += EDIT_WINDOW_MS;
    expect(secrets.putBack({ gatewayId: "telegram:nouva", chatId: "814", senderId: "u1" })).toEqual([]);
  });

  test("a credential said twice in one message is one, called what it was first, and one the message came with is not added", () => {
    const secrets = new ChatSecrets(new TransientSecrets());
    const key = "Zq9xW2vB7nM4kL8p";
    const message = from(`X-Api-Key: ${key}\npassword: ${key}`);
    const taken = secrets.take(message);
    expect(taken.map((secret) => secret.label)).toEqual(["an API key in a header"]);
    expect(message.text).toBe(`X-Api-Key: ${taken[0]!.handle}\npassword: ${taken[0]!.handle}`);
    const again = from(`password: ${key}`, { secrets: taken });
    secrets.take(again);
    expect(again.secrets).toEqual(taken);
  });

  test("only the person who sent it can put it back, and by handle", () => {
    const secrets = new ChatSecrets(new TransientSecrets());
    const first = secrets.take(from(`one ${TOKEN}`, { id: "a" }))[0]!;
    secrets.take(from(`two ${TOKEN.replace("ghp_Z", "ghp_Y")}`, { id: "b" }));
    expect(secrets.putBack({ gatewayId: "telegram:nouva", chatId: "814", senderId: "someone-else" })).toEqual([]);
    expect(secrets.putBack({ gatewayId: "telegram:nouva", chatId: "814", senderId: "u1" }, first.handle).map((back) => back.id)).toEqual(["a:as-written"]);
  });

  test("in a room several of our bots share, every bot's copy is put back, each as its own connection has it", () => {
    // A Telegram basic group: one message, a copy to each bot under its own number. The first takes the credential and
    // says so; the others are the same message. Put back, each bot gets its own again, as an edit reaches every bot.
    const secrets = new ChatSecrets(new TransientSecrets());
    const copy = (bot: string, id: string) => from(`deploy with ${TOKEN}`, { gateway: "telegram", gatewayId: `telegram:${bot}`, chatType: "group", chatId: "-500", id, timestamp: 77, idsPerConnection: true });
    // Nouva's copy came with a handle on it already, from a message before: put back, it carries none.
    expect(secrets.take({ ...copy("nouva", "14"), secrets: [{ handle: "$TMP_SECRET_0123456789AB", label: "a token from before" }] })).toHaveLength(1);
    expect(secrets.take(copy("nox", "9"))).toEqual([]);
    expect(secrets.take(copy("nero", "31"))).toEqual([]);
    // The same copy handed over twice is kept once.
    expect(secrets.take(copy("nox", "9"))).toEqual([]);

    // Asked on any bot's connection: a room's messages are the room's.
    const undo = { gateway: "telegram" as const, gatewayId: "telegram:nero", chatType: "group" as const, chatId: "-500", senderId: "u1" };
    const back = secrets.putBack(undo);
    expect(back.map((one) => [one.gatewayId, one.id, one.edit?.of])).toEqual([
      ["telegram:nouva", "14:as-written", "14"],
      ["telegram:nox", "9:as-written", "9"],
      ["telegram:nero", "31:as-written", "31"],
    ]);
    expect(back.every((one) => one.asWritten === true && one.text === `deploy with ${TOKEN}` && one.secrets === undefined)).toBe(true);
    expect(secrets.putBack(undo)).toEqual([]);
  });
});
