/**
 * The engine's commands, carried out against a stand-in for the connection — `src/handler.ts`.
 *
 * Only the shutdown path was ever reached before, through the engine's in-process lifecycle test. Every command is
 * driven here through `handleLine`, the way the host feeds it, with the events read back off `io`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BridgeExit, type BridgeIo } from "../src/io.ts";
import { Handler, withTimeout, type Link, type Sock } from "../src/handler.ts";
import { BRIDGE_PROTOCOL_VERSION, type BridgeEvent } from "../src/protocol.ts";
import { speaker, type Speaker } from "../src/say.ts";
import { eventually } from "./wait.ts";
import { idToSend, sentHere } from "../src/sent-here.ts";

const CHAT = "100000000000001@lid";

let events: BridgeEvent[];
let exits: number[];
/** The handler's own voice in a test: its events and its exits, read back here. */
let say: Speaker;
let dir: string;

beforeEach(() => {
  events = [];
  exits = [];
  const io: BridgeIo = { write: (line) => events.push(JSON.parse(line) as BridgeEvent), exit: (code) => exits.push(code) };
  say = speaker(io, "");
  dir = mkdtempSync(join(tmpdir(), "wa-handler-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A connection that records what was asked of it. */
function fakeLink(options: { linked?: boolean; socket?: boolean; fail?: Error; fetch?: (ref: string) => Promise<string> } = {}) {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const record = (op: string) => async (...args: unknown[]) => {
    calls.push({ op, args });
    if (options.fail) throw options.fail;
    return { key: { id: `sent-${calls.length}` } };
  };
  const sock = {
    sendMessage: record("sendMessage"),
    sendPresenceUpdate: record("sendPresenceUpdate"),
    readMessages: record("readMessages"),
  } as unknown as Sock;
  const link: Link = {
    currentSocket: () => (options.socket === false ? null : sock),
    isLinked: () => options.linked ?? true,
    start: async (sessionDir, key) => void calls.push({ op: "start", args: [sessionDir, key] }),
    stop: () => void calls.push({ op: "stop", args: [] }),
    logout: async () => void calls.push({ op: "logout", args: [] }),
    phoneForLid: () => "628111111111@s.whatsapp.net",
    fetchMedia: async (ref) => (calls.push({ op: "fetchMedia", args: [ref] }), options.fetch ? await options.fetch(ref) : `/tmp/wa-media/${ref}.jpg`),
    quoted: () => undefined,
    idToSend: () => idToSend(),
  };
  return { link, calls };
}

const hello = (sessionDir = dir) => JSON.stringify({ type: "hello", version: BRIDGE_PROTOCOL_VERSION, sessionDir });

async function helloed(options?: Parameters<typeof fakeLink>[0]) {
  const fake = fakeLink(options);
  const handler = new Handler(fake.link, { sessionDir: "", sessionKey: "k".repeat(64) }, say);
  await handler.handleLine(hello());
  return { ...fake, handler };
}

describe("hello", () => {
  test("starts the connection with the engine's directory and the key the bridge was opened with", async () => {
    const { link, calls } = fakeLink();
    const handler = new Handler(link, { sessionDir: "/from/its-host", sessionKey: "secret-key" }, say);
    await handler.handleLine(hello("/from/engine"));
    expect(calls).toEqual([{ op: "start", args: ["/from/engine", "secret-key"] }]);
  });

  test("the directory it was opened with when the engine sends none", async () => {
    const { link, calls } = fakeLink();
    await new Handler(link, { sessionDir: "/from/its-host", sessionKey: "k" }, say).handleLine(hello(""));
    expect(calls[0]?.args[0]).toBe("/from/its-host");
  });

  test("another protocol version is refused and the bridge stops", async () => {
    const { link, calls } = fakeLink();
    const line = JSON.stringify({ type: "hello", version: BRIDGE_PROTOCOL_VERSION + 1, sessionDir: dir });
    await expect(new Handler(link, { sessionDir: "", sessionKey: "k" }, say).handleLine(line)).rejects.toBeInstanceOf(BridgeExit);
    expect(events[0]).toMatchObject({ type: "error", message: expect.stringContaining("protocol version mismatch") });
    expect(exits).toEqual([1]);
    expect(calls).toEqual([]);
  });

  test("no key: refused rather than writing an unencrypted session", async () => {
    const { link, calls } = fakeLink();
    await expect(new Handler(link, { sessionDir: "", sessionKey: "" }, say).handleLine(hello())).rejects.toBeInstanceOf(BridgeExit);
    expect(events[0]).toMatchObject({ type: "error", message: expect.stringContaining("refusing to write an unencrypted session") });
    expect(calls).toEqual([]);
  });

  test("a start that throws is said as disconnected, and the bridge carries on", async () => {
    const { link } = fakeLink();
    link.start = async () => {
      throw new Error("no network");
    };
    await new Handler(link, { sessionDir: "", sessionKey: "k" }, say).handleLine(hello());
    expect(events).toEqual([{ type: "status", status: "disconnected", reason: "Error: no network" }]);
    expect(exits).toEqual([]);
  });
});

describe("before a hello, and before the link", () => {
  test("a command before hello is refused", async () => {
    const { link, calls } = fakeLink();
    await new Handler(link, { sessionDir: "", sessionKey: "k" }, say).handleLine(JSON.stringify({ type: "typing", chatId: CHAT }));
    expect(events).toEqual([{ type: "error", message: "no hello received" }]);
    expect(calls).toEqual([]);
  });

  test("a socket that has not signed in says so, with the command's id", async () => {
    const { handler } = await helloed({ linked: false });
    await handler.handleLine(JSON.stringify({ type: "send", id: "c1", chatId: CHAT, text: "hi" }));
    expect(events).toEqual([{ type: "error", id: "c1", message: "not linked yet: this number has not finished signing in to WhatsApp" }]);
  });

  test("no socket at all is a different message", async () => {
    const { handler } = await helloed({ socket: false });
    await handler.handleLine(JSON.stringify({ type: "send", id: "c2", chatId: CHAT, text: "hi" }));
    expect(events.at(-1)).toEqual({ type: "error", id: "c2", message: "not connected to WhatsApp" });
  });

  test("a line that is not JSON is answered, not thrown", async () => {
    const { handler } = await helloed();
    await handler.handleLine("{not json");
    expect(events.at(-1)).toMatchObject({ type: "error", message: expect.stringContaining("malformed command") });
    await handler.handleLine("   ");
    expect(events).toHaveLength(1);
  });
});

describe("send", () => {
  test("to the address it arrived on, mentions resolved and cleaned, then the typing bubble cleared and acked", async () => {
    const { handler, calls } = await helloed();
    await handler.handleLine(JSON.stringify({ type: "send", id: "c1", chatId: CHAT, text: "cc @628123456789 ya" }));
    const sends = calls.filter((c) => c.op === "sendMessage");
    expect(sends).toEqual([
      { op: "sendMessage", args: [CHAT, { text: "cc @628123456789 ya", mentions: ["628123456789@s.whatsapp.net"] }, { messageId: expect.any(String) }] },
    ]);
    expect(calls.find((c) => c.op === "sendPresenceUpdate")?.args).toEqual(["paused", CHAT]);
    expect(events).toEqual([{ type: "ack", id: "c1" }]);
  });

  test("a long text goes as the one message it was given: the engine has cut it already", async () => {
    const { handler, calls } = await helloed();
    const text = `${"a".repeat(4000)}\n\n${"b".repeat(200)}`;
    await handler.handleLine(JSON.stringify({ type: "send", id: "long", chatId: CHAT, text }));
    expect(calls.filter((c) => c.op === "sendMessage").map((c) => (c.args[1] as { text: string }).text)).toEqual([text]);
    expect(events).toEqual([{ type: "ack", id: "long" }]);
  });

  test("a send that fails is an error for that command, not an ack", async () => {
    const { handler } = await helloed({ fail: new Error("socket closed") });
    await handler.handleLine(JSON.stringify({ type: "send", id: "c9", chatId: CHAT, text: "hi" }));
    expect(events).toEqual([{ type: "error", id: "c9", message: "Error: socket closed" }]);
  });
});

describe("send_media", () => {
  const file = (name: string) => {
    const path = join(dir, name);
    writeFileSync(path, "bytes");
    return path;
  };
  const sentPayload = async (command: Record<string, unknown>) => {
    const { handler, calls } = await helloed();
    await handler.handleLine(JSON.stringify({ type: "send_media", id: "m1", chatId: CHAT, ...command }));
    expect(events).toEqual([{ type: "ack", id: "m1" }]);
    return calls.find((c) => c.op === "sendMessage")!.args[1] as Record<string, unknown>;
  };

  test("an image with its caption", async () => {
    const payload = await sentPayload({ path: file("a.png"), mimeType: "image/png", caption: "look" });
    expect(Object.keys(payload).sort()).toEqual(["caption", "image"]);
    expect(payload.caption).toBe("look");
  });

  test("a voice note is push-to-talk, and the same audio without `voice` is not", async () => {
    expect(await sentPayload({ path: file("v.ogg"), mimeType: "audio/ogg", voice: true })).toMatchObject({ mimetype: "audio/ogg", ptt: true });
    events.length = 0;
    expect(await sentPayload({ path: file("v.ogg"), mimeType: "audio/ogg" })).not.toHaveProperty("ptt");
  });

  test("a document is called what the command says, and by its file's name where it says none", async () => {
    expect(await sentPayload({ path: file("wa_out_1"), fileName: "report.pdf", mimeType: "application/pdf" })).toMatchObject({ fileName: "report.pdf" });
    events.length = 0;
    expect(await sentPayload({ path: file("notes.txt"), mimeType: "text/plain" })).toMatchObject({ fileName: "notes.txt" });
  });

  test("a file longer than any that is read at once goes out whole", async () => {
    const path = file("film.mp4");
    truncateSync(path, 17 * 1024 * 1024);
    expect(((await sentPayload({ path, mimeType: "video/mp4" })).video as Buffer).length).toBe(17 * 1024 * 1024);
  });

  test("anything else is a document named after its file", async () => {
    const payload = await sentPayload({ path: file("report.pdf"), mimeType: "application/pdf", caption: "@628123456789 here" });
    expect(payload).toMatchObject({ mimetype: "application/pdf", fileName: "report.pdf", mentions: ["628123456789@s.whatsapp.net"] });
  });
});

describe("the daemon's own sends", () => {
  test("each message sent goes with an id chosen here and written down first, so another of its numbers knows it", async () => {
    const { handler, calls } = await helloed();
    await handler.handleLine(JSON.stringify({ type: "send", id: "c9", chatId: CHAT, text: "on its way" }));
    const options = calls.find((call) => call.op === "sendMessage")!.args[2] as { messageId?: string };
    expect(typeof options?.messageId).toBe("string");
    expect(sentHere(options.messageId)).toBe(true);
    expect(sentHere("an id nobody here chose")).toBe(false);
  });
});

describe("fetch_media", () => {
  test("a held file is asked of the connection by its ref, and its path is the answer to that command", async () => {
    const { handler, calls } = await helloed();
    events.length = 0;
    await handler.handleLine(JSON.stringify({ type: "fetch_media", id: "c7", ref: "M9-abc" }));
    expect(calls.at(-1)).toEqual({ op: "fetchMedia", args: ["M9-abc"] });
    await eventually(() => events.length > 0, 2_000, "the answer");
    expect(events).toEqual([{ type: "media", id: "c7", path: "/tmp/wa-media/M9-abc.jpg" }]);
  });

  test("a download does not hold the commands behind it: a reply asked after it goes out while it runs", async () => {
    let finish: (path: string) => void = () => {};
    const { handler, calls } = await helloed({ fetch: () => new Promise<string>((resolve) => (finish = resolve)) });
    events.length = 0;
    // As the daemon's host takes lines: each awaited before the next is begun.
    await handler.handleLine(JSON.stringify({ type: "fetch_media", id: "c1", ref: "BIG-video" }));
    await handler.handleLine(JSON.stringify({ type: "send", id: "c2", chatId: CHAT, text: "on it" }));
    expect(calls.map((call) => call.op).slice(0, 3)).toEqual(["start", "fetchMedia", "sendMessage"]);
    expect(events.map((event) => event.type)).toEqual(["ack"]);
    finish("/tmp/wa-media/BIG-video.mp4");
    await eventually(() => events.length === 2, 2_000, "the download's answer");
    expect(events[1]).toEqual({ type: "media", id: "c1", path: "/tmp/wa-media/BIG-video.mp4" });
  });

  test("fetched while the number is not linked this moment: the file is WhatsApp's to serve", async () => {
    const { handler } = await helloed({ linked: false });
    events.length = 0;
    await handler.handleLine(JSON.stringify({ type: "fetch_media", id: "c3", ref: "M2-x" }));
    await eventually(() => events.length > 0, 2_000, "the answer");
    expect(events).toEqual([{ type: "media", id: "c3", path: "/tmp/wa-media/M2-x.jpg" }]);
  });

  test("a download that fails is answered by its id, with why", async () => {
    const { handler } = await helloed({ fetch: async () => { throw new Error("that file is no longer held: ask the sender to send it again"); } });
    events.length = 0;
    await handler.handleLine(JSON.stringify({ type: "fetch_media", id: "c4", ref: "gone" }));
    await eventually(() => events.length > 0, 2_000, "the answer");
    expect(events).toEqual([{ type: "error", id: "c4", message: "that file is no longer held: ask the sender to send it again" }]);
  });
});

describe("read, typing, logout, shutdown", () => {
  test("read marks the one message, by its chat and id where the bridge no longer knows it", async () => {
    const { handler, calls } = await helloed();
    await handler.handleLine(JSON.stringify({ type: "read", chatId: CHAT, messageId: "M1" }));
    expect(calls.at(-1)).toEqual({ op: "readMessages", args: [[{ remoteJid: CHAT, id: "M1", fromMe: false }]] });
  });

  test("typing is composing, to the chat", async () => {
    const { handler, calls } = await helloed();
    await handler.handleLine(JSON.stringify({ type: "typing", chatId: CHAT }));
    expect(calls.at(-1)).toEqual({ op: "sendPresenceUpdate", args: ["composing", CHAT] });
  });

  test("logout unlinks and says the session is gone", async () => {
    const { handler, calls } = await helloed();
    await handler.handleLine(JSON.stringify({ type: "logout" }));
    expect(calls.at(-1)?.op).toBe("logout");
    expect(events).toEqual([{ type: "session_expired" }]);
  });

  test("shutdown drops the connection and ends the bridge", async () => {
    const { handler, calls } = await helloed();
    await expect(handler.handleLine(JSON.stringify({ type: "shutdown" }))).rejects.toBeInstanceOf(BridgeExit);
    expect(calls.at(-1)?.op).toBe("stop");
    expect(exits).toEqual([0]);
  });
});

describe("a send's time", () => {
  test("is what the command says: a send that never settles fails when it is up", async () => {
    const { link } = fakeLink();
    link.currentSocket = () => ({ sendMessage: () => new Promise(() => {}) }) as unknown as Sock;
    const handler = new Handler(link, { sessionDir: "", sessionKey: "k".repeat(64) }, say);
    await handler.handleLine(hello());
    const path = join(dir, "a.pdf");
    writeFileSync(path, "bytes");
    await handler.handleLine(JSON.stringify({ type: "send", id: "t1", chatId: CHAT, text: "hi", timeoutMs: 20 }));
    await handler.handleLine(JSON.stringify({ type: "send_media", id: "t2", chatId: CHAT, path, mimeType: "application/pdf", timeoutMs: 30 }));
    expect(events).toEqual([
      { type: "error", id: "t1", message: "SendTimedOut: sendMessage timed out after 0.02s" },
      { type: "error", id: "t2", message: "SendTimedOut: sendMedia timed out after 0.03s", underWay: true },
    ]);
  });
});

describe("withTimeout", () => {
  test("a send that never settles fails, naming what timed out", async () => {
    await expect(withTimeout(new Promise(() => {}), "sendMessage", 20)).rejects.toThrow("sendMessage timed out after 0.02s");
  });

  test("one that settles is its own answer", async () => {
    expect(await withTimeout(Promise.resolve("ok"), "sendMessage", 1_000)).toBe("ok");
  });
});
