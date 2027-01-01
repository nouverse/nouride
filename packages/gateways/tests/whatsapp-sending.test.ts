/** What the WhatsApp gateway writes to its bridge for a message going out, and what it leaves behind, on a fake channel. */

import { afterEach, describe, expect, jest, test } from "bun:test";
import { existsSync } from "node:fs";
import type { BridgeCommand, BridgeEvent, OutboundMessage } from "@nouride/shared";
import { BRIDGE_PROTOCOL_VERSION } from "@nouride/shared";
import { WhatsAppGateway, type BridgeChannel } from "../src/channels/whatsapp/gateway.ts";
import { eventually } from "./wait.ts";

const CHAT = "628111@s.whatsapp.net";
type Command<T extends BridgeCommand["type"]> = Extract<BridgeCommand, { type: T }>;

const built: WhatsAppGateway[] = [];
afterEach(async () => {
  for (const gateway of built.splice(0)) await gateway.stop();
});

/** A linked gateway whose bridge is this: each command goes to `answer`, and what that returns comes back. */
async function linked(answer: (command: BridgeCommand) => BridgeEvent | undefined | Promise<BridgeEvent | undefined>, before: (gateway: WhatsAppGateway) => Promise<unknown> = async () => {}) {
  const written: BridgeCommand[] = [];
  const lines: string[] = [];
  let wake = () => {};
  let done = false;
  const push = (event: BridgeEvent) => {
    lines.push(JSON.stringify(event));
    wake();
  };
  const channel: BridgeChannel = {
    writeLine: (line) => {
      const command = JSON.parse(line) as BridgeCommand;
      written.push(command);
      void Promise.resolve(answer(command)).then((event) => event && push(event));
    },
    async *lines() {
      while (!done) {
        const next = lines.shift();
        if (next !== undefined) yield next;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    },
    close: () => {
      done = true;
      wake();
    },
    closed: new Promise(() => {}),
  };
  const gateway = new WhatsAppGateway({ id: "whatsapp:main", platform: "whatsapp", sessionDir: "/tmp/wa-session", encryptionKey: "a".repeat(64), openChannel: () => channel });
  built.push(gateway);
  await before(gateway);
  await gateway.start();
  push({ type: "ready", version: BRIDGE_PROTOCOL_VERSION, jid: "628999@s.whatsapp.net" });
  await eventually(() => gateway.status === "connected");
  const sent = <T extends "send" | "send_media">(type: T) => written.filter((command): command is Command<T> => command.type === type);
  return { gateway, written, sent, push };
}

const message = (parts: Partial<OutboundMessage>): OutboundMessage => ({ gatewayId: "whatsapp:main", chatId: CHAT, text: "", ...parts });

describe("a file sent from bytes", () => {
  const document = message({ attachments: [{ type: "file", mimeType: "application/pdf", filename: "report.pdf", buffer: new TextEncoder().encode("bytes") }] });

  /** One document sent, the bridge saying `outcome`: the command it was given, and whether its copy was there then and after. */
  async function sendOne(outcome: "ack" | "error") {
    let whileSent = false;
    const { gateway, sent } = await linked((command) => {
      if (command.type !== "send_media") return undefined;
      whileSent = existsSync(command.path);
      return outcome === "ack" ? { type: "ack", id: command.id } : { type: "error", id: command.id, message: "upload failed" };
    });
    await gateway.send(document).catch(() => {});
    const { path, fileName } = sent("send_media")[0]!;
    return { fileName, whileSent, after: existsSync(path) };
  }

  test("goes under its own name, and its copy is gone once WhatsApp has it", async () => {
    expect(await sendOne("ack")).toEqual({ fileName: "report.pdf", whileSent: true, after: false });
  });

  test("leaves no copy behind when the send fails", async () => {
    expect(await sendOne("error")).toMatchObject({ whileSent: true, after: false });
  });
});

describe("the words sent with an audio file", () => {
  const audio = message({ attachments: [{ type: "audio", mimeType: "audio/mpeg", filename: "note.mp3", caption: "Tuesday at nine", buffer: new TextEncoder().encode("bytes") }] });

  test("go as a message of their own, ahead of the audio", async () => {
    const { gateway, written } = await linked((command) => ("id" in command ? { type: "ack", id: command.id } : undefined));
    await gateway.send(audio);
    const sent = written.filter((command) => command.type === "send" || command.type === "send_media");
    expect(sent.map((command) => [command.type, command.type === "send" ? command.text : command.caption])).toEqual([["send", "Tuesday at nine"], ["send_media", undefined]]);
  });

  test("are not said twice when the audio fails after them and is sent again", async () => {
    let refused = 0;
    const { gateway, sent } = await linked((command) => {
      if (!("id" in command)) return undefined;
      if (command.type === "send_media" && refused++ === 0) return { type: "error", id: command.id, message: "upload failed" };
      return { type: "ack", id: command.id };
    });
    await gateway.send(audio);
    await eventually(() => sent("send_media").length === 2);
    expect(sent("send")).toHaveLength(1);
  });

  test("a picture keeps its words as its caption", async () => {
    const { gateway, sent } = await linked((command) => ("id" in command ? { type: "ack", id: command.id } : undefined));
    await gateway.send(message({ attachments: [{ type: "image", mimeType: "image/png", caption: "look", buffer: new TextEncoder().encode("bytes") }] }));
    expect([sent("send").length, sent("send_media")[0]!.caption]).toEqual([0, "look"]);
  });
});

describe("a file whose time ran out while it was on its way", () => {
  const video = { type: "video" as const, mimeType: "video/mp4", buffer: new TextEncoder().encode("bytes") };
  const stillUploading = (command: BridgeCommand): BridgeEvent | undefined => {
    if (!("id" in command)) return undefined;
    return command.type === "send_media" ? { type: "error", id: command.id, message: "Error: sendMedia timed out after 60s", underWay: true } : { type: "ack", id: command.id };
  };

  test("is sent once, and the sender is told it may still arrive", async () => {
    const { gateway, sent } = await linked(stillUploading);
    await expect(gateway.send(message({ attachments: [video] }))).rejects.toThrow("It may still arrive, so it was not sent again");
    // A message after it goes at once, with nothing held ahead of it.
    await gateway.send(message({ text: "next" }));
    expect([sent("send_media").length, sent("send").length]).toEqual([1, 1]);
  });

  test("is not held either when the words before it went out", async () => {
    const { gateway, sent } = await linked(stillUploading);
    const left: unknown[] = [];
    const ids = await gateway.send(message({ text: "here it is", attachments: [video], onPartial: (rest, _why, underWay) => left.push([rest.attachments?.length, underWay]) }));
    await gateway.send(message({ text: "next" }));
    expect([ids.length, left, sent("send_media").length, sent("send").length]).toEqual([1, [[1, true]], 1, 2]);
  });

  test("does not take the files behind it along when the reply was held", async () => {
    let first = true;
    const answer = (command: BridgeCommand): BridgeEvent | undefined => {
      if (command.type !== "send_media" || !first) return "id" in command ? { type: "ack", id: command.id } : undefined;
      first = false;
      return stillUploading(command);
    };
    const two = message({ attachments: [video, { type: "file", mimeType: "application/pdf", filename: "second.pdf", buffer: new TextEncoder().encode("bytes") }] });
    // Answered while the number was not connected yet: held, and sent once it is.
    const { sent } = await linked(answer, (gateway) => gateway.send(two));
    await eventually(() => sent("send_media").length === 2);
    expect(sent("send_media").map((command) => command.fileName)).toEqual([undefined, "second.pdf"]);
  });

  test("is given a second more for each megabyte begun", async () => {
    const { gateway, sent } = await linked((command) => ("id" in command ? { type: "ack", id: command.id } : undefined));
    for (const bytes of [5, 2_500_000]) await gateway.send(message({ attachments: [{ ...video, buffer: new Uint8Array(bytes) }] }));
    const [small, large] = sent("send_media").map((command) => command.timeoutMs);
    expect(large! - small!).toBe(2_000);
  });
});

describe("an upload that takes long", () => {
  afterEach(() => void jest.useRealTimers());

  test("is still waited for when the bridge's own time for it is up, and goes once", async () => {
    const { gateway, sent } = await linked(() => undefined);
    jest.useFakeTimers();
    let said: unknown = "waiting";
    const sending = gateway.send(message({ attachments: [{ type: "video", mimeType: "video/mp4", buffer: new TextEncoder().encode("bytes") }] })).then(
      (ids) => (said = ids),
      (err) => (said = err),
    );
    const turns = async () => {
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    };
    await turns();
    const [command] = sent("send_media");
    jest.advanceTimersByTime(command!.timeoutMs);
    await turns();
    expect([said, sent("send_media").length]).toEqual(["waiting", 1]);
    jest.advanceTimersByTime(command!.timeoutMs);
    await turns();
    // And not for ever: a bridge that never answers is given up.
    expect(said).not.toBe("waiting");
    await sending;
  });

  test("is not given up by the daemon before a large file's own time is up", async () => {
    const { gateway, sent } = await linked(() => undefined);
    jest.useFakeTimers();
    let said: unknown = "waiting";
    const sending = gateway.send(message({ attachments: [{ type: "video", mimeType: "video/mp4", buffer: new Uint8Array(30_000_000) }] })).then((ids) => (said = ids));
    const turns = async () => {
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    };
    await turns();
    jest.advanceTimersByTime(sent("send_media")[0]!.timeoutMs);
    await turns();
    expect(said).toBe("waiting");
    jest.advanceTimersByTime(20_000);
    await turns();
    await sending;
  });

  test("holds back what is sent to other chats, and each still goes once", async () => {
    // As the real bridge does it: one command at a time, each upload most of the time a send is given.
    let line: Promise<unknown> = Promise.resolve();
    const { gateway, written } = await linked((command) => {
      if (!("id" in command)) return undefined;
      const done = line.then(() => new Promise<BridgeEvent>((resolve) => setTimeout(() => resolve({ type: "ack", id: command.id }), command.type === "send_media" ? 50_000 : 100)));
      line = done;
      return done;
    });
    jest.useFakeTimers();
    const video = { attachments: [{ type: "video" as const, mimeType: "video/mp4", buffer: new TextEncoder().encode("bytes") }] };
    const sends = ["a", "b", "c"].map((chat) => gateway.send(message({ chatId: `${chat}@s.whatsapp.net`, ...(chat === "c" ? { text: "hello" } : video) })));
    for (let second = 0; second < 300; second++) {
      jest.advanceTimersByTime(1_000);
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    }
    const went = written.flatMap((command) => (command.type === "send" || command.type === "send_media" ? [command.chatId.slice(0, 1)] : []));
    expect(went).toEqual(["a", "b", "c"]);
    expect((await Promise.all(sends)).map((ids) => ids.length)).toEqual([1, 1, 1]);
  });

  test("lets the next one fail at once when the bridge goes away under it, and both are sent after", async () => {
    let away = true;
    const { gateway, sent, push } = await linked((command) => ("id" in command && !away ? { type: "ack", id: command.id } : undefined));
    const sends = ["first", "second"].map((text) => gateway.send(message({ text })));
    await eventually(() => sent("send").length === 1);
    push({ type: "status", status: "disconnected", reason: "stream errored" });
    push({ type: "error", id: sent("send")[0]!.id, message: "not linked" });
    // Held, both: the second did not wait for a link of its own.
    expect(await Promise.all(sends)).toEqual([[], []]);
    expect(sent("send")).toHaveLength(1);
    away = false;
    push({ type: "ready", version: BRIDGE_PROTOCOL_VERSION, jid: "628999@s.whatsapp.net" });
    await eventually(() => sent("send").length === 3);
    expect(sent("send").map((command) => command.text)).toEqual(["first", "first", "second"]);
  });
});

describe("a long reply", () => {
  const code = Array.from({ length: 300 }, (_, line) => `const value${line} = ${line};`).join("\n");
  const long = message({ text: `Here it is:\n\n\`\`\`ts\n${code}\n\`\`\`\n\nThat is all.` });

  test("is cut into parts that each close the code block they open", async () => {
    const { gateway, sent } = await linked((command) => ("id" in command ? { type: "ack", id: command.id } : undefined));
    await gateway.send(long);
    const parts = sent("send").map((command) => command.text);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(4096);
      expect((part.match(/^```/gm)?.length ?? 0) % 2).toBe(0);
    }
  });

  test("sends a part that failed again, and none of those before it", async () => {
    let asked = 0;
    const { gateway, sent } = await linked((command) => {
      if (!("id" in command)) return undefined;
      return ++asked === 2 ? { type: "error", id: command.id, message: "socket closed" } : { type: "ack", id: command.id };
    });
    await gateway.send(long);
    await eventually(() => sent("send").at(-1)?.text.includes("That is all.") === true);
    const parts = sent("send").map((command) => command.text);
    expect(parts.filter((part) => part.startsWith("Here it is:"))).toHaveLength(1);
    expect(parts.filter((part) => part.includes("const value299 "))).toHaveLength(1);
  });
});

describe("a connection restarted while its bridge is still being opened", () => {
  /** A bridge that hears its commands and says it is linked at once. */
  function bridge() {
    const heard: BridgeCommand[] = [];
    let closed = false;
    let wake = () => {};
    const channel: BridgeChannel = {
      writeLine: (line) => void heard.push(JSON.parse(line) as BridgeCommand),
      async *lines() {
        yield JSON.stringify({ type: "ready", version: BRIDGE_PROTOCOL_VERSION, jid: "628999@s.whatsapp.net" } satisfies BridgeEvent);
        while (!closed) await new Promise<void>((resolve) => (wake = resolve));
      },
      close: () => {
        closed = true;
        wake();
      },
      closed: new Promise(() => {}),
    };
    return { channel, heard, isClosed: () => closed };
  }

  test("keeps the bridge opened last, and closes the one that came late without a word to WhatsApp", async () => {
    const [late, second] = [bridge(), bridge()];
    let open = (_: BridgeChannel) => {};
    const opens = [new Promise<BridgeChannel>((resolve) => (open = resolve)), Promise.resolve(second.channel)];
    const gateway = new WhatsAppGateway({ id: "whatsapp:main", platform: "whatsapp", sessionDir: "/tmp/wa-session", encryptionKey: "a".repeat(64), openChannel: () => opens.shift()! });
    built.push(gateway);
    const started = gateway.start();
    await eventually(() => opens.length === 1);
    await gateway.stop();
    await gateway.start();
    await eventually(() => gateway.status === "connected");
    open(late.channel);
    await started;
    expect([late.isClosed(), late.heard]).toEqual([true, []]);
    void gateway.setTyping(CHAT);
    expect(second.heard.map((command) => command.type)).toEqual(["hello", "typing"]);
    expect([second.isClosed(), gateway.status]).toEqual([false, "connected"]);
  });
});
