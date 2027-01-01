/**
 * The media batcher's window closing onto a queue that throws (`pipeline/batcher.ts`).
 *
 * The push runs on the window's timer, and a throw out of a timer is an uncaught exception — the daemon shuts down on
 * one (`boot/shutdown.ts`), every conversation for one burst of photos. Bun fails the running test on one.
 */

import { afterEach, beforeEach, describe, expect, jest, setSystemTime, test } from "bun:test";
import { addLogSink, type LogEntry, type MessageEnvelope } from "@nouride/shared";
import { HookRegistry, type HookDeps } from "@/modules/hooks/registry.ts";
import { Batcher } from "@/modules/pipeline/batcher.ts";
import { BATCH_WINDOW_MS } from "@/modules/pipeline/deps.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

const errors: LogEntry[] = [];
addLogSink((entry) => void (entry.component === "pipeline.batcher" && entry.level === "error" && errors.push(entry)));

beforeEach(() => {
  errors.length = 0;
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

const commands = new HookRegistry({} as HookDeps);

const photo = (id: string, text: string): MessageEnvelope =>
  envelope({ id, text, attachments: [{ type: "image", mimeType: "image/jpeg", url: `file:///tmp/${id}.jpg` }] });

describe("a burst whose push throws", () => {
  test("is logged with the burst, and the next burst still reaches the queue", () => {
    const pushed: string[] = [];
    let refusals = 1;
    const batcher = new Batcher((held) => {
      if (refusals > 0) {
        refusals -= 1;
        throw new Error("the queue is draining");
      }
      pushed.push(held.text);
    }, commands);

    batcher.accept(photo("p1", "first"));
    batcher.accept(photo("p2", "and another"));
    jest.advanceTimersByTime(BATCH_WINDOW_MS);
    batcher.accept(photo("p3", "second"));
    jest.advanceTimersByTime(BATCH_WINDOW_MS);

    expect(pushed).toEqual(["second"]);
    expect(errors.map((line) => [line.message, line.data?.batch, line.data?.error])).toEqual([
      ["could not hand a held burst of media to the queue", "telegram:main:chat-1:user-1", "Error: the queue is draining"],
    ]);
  });

  test("an edit is never folded into a burst: what was held goes first, then the edit, on its own (G11)", () => {
    const pushed: MessageEnvelope[] = [];
    const batcher = new Batcher((held) => pushed.push(held), commands);
    batcher.accept(photo("p1", "look"));
    // Found while held, for an edit of it.
    expect(batcher.find((held) => held.id === "p1")?.text).toBe("look");
    batcher.accept(envelope({ id: "m0:edited:1", text: "an edit of an earlier message", edit: { of: "m0" } }));
    expect(pushed.map((held) => [held.id, held.text])).toEqual([
      ["p1", "look"],
      ["m0:edited:1", "an edit of an earlier message"],
    ]);
    expect(pushed[1]?.edit?.of).toBe("m0");
    // Nothing is left held to be pushed again.
    jest.advanceTimersByTime(BATCH_WINDOW_MS);
    expect(pushed).toHaveLength(2);
    expect(batcher.find(() => true)).toBeUndefined();
  });

  test("of one chat, what is held is handed on now, and another's waits for the rest of its burst", () => {
    const pushed: string[] = [];
    const batcher = new Batcher((held) => pushed.push(held.id), commands);
    batcher.accept(photo("p1", "look"));
    batcher.accept({ ...photo("p2", ""), chatId: "chat-2" });
    batcher.accept({ ...photo("p3", ""), gatewayId: "telegram:other" });
    batcher.flush({ gatewayId: "telegram:main", chatId: "chat-1" });
    expect(pushed).toEqual(["p1"]);
    batcher.flush();
    expect(pushed).toEqual(["p1", "p2", "p3"]);
  });

  test("a burst still held is not pushed twice, and one merged is pushed once", () => {
    const pushed: MessageEnvelope[] = [];
    const batcher = new Batcher((held) => pushed.push(held), commands);
    batcher.accept(photo("p1", "one"));
    jest.advanceTimersByTime(BATCH_WINDOW_MS - 1);
    batcher.accept(photo("p2", "two"));
    jest.advanceTimersByTime(BATCH_WINDOW_MS);
    jest.advanceTimersByTime(BATCH_WINDOW_MS);
    expect(pushed).toHaveLength(1);
    expect(pushed[0]?.attachments).toHaveLength(2);
  });
});

describe("a command typed right after a picture", () => {
  /** What reaches the queue: each message's id, its words and how many files it has. */
  const reached = (...messages: MessageEnvelope[]) => {
    const pushed: MessageEnvelope[] = [];
    const batcher = new Batcher((held) => pushed.push(held), commands);
    for (const message of messages) batcher.accept(message);
    jest.advanceTimersByTime(BATCH_WINDOW_MS);
    return pushed.map((held) => [held.id, held.text, held.attachments?.length ?? 0]);
  };
  const typed = (id: string, text: string) => envelope({ id, text });

  test("is a message of its own, and the picture goes before it, with words or without", () => {
    for (const caption of ["", "look"]) expect(reached(photo("p1", caption), typed("c1", "/stop"))).toEqual([["p1", caption, 1], ["c1", "/stop", 0]]);
    // The pictures of one album are one message still, and so is what is said after the command.
    expect(reached(photo("p1", "look"), photo("p2", ""), typed("c1", "/new"), typed("m1", "hello"))).toEqual([["p2", "look", 2], ["c1", "/new", 0], ["m1", "hello", 0]]);
  });

  test("so is one written after the name or the tag of whom it is for", () => {
    for (const command of ["@nova /new", "nova: /new", "/new@nova_bot", "<@42> /new", "@Lead @Nox, /status"]) expect(reached(photo("p1", ""), typed("c1", command))).toEqual([["p1", "", 1], ["c1", command, 0]]);
  });

  test("what an app sends is never one, nor one of a burst: each of its messages goes on at once, as it came", () => {
    const app = (message: MessageEnvelope): MessageEnvelope => ({ ...message, gatewayId: "web:app" });
    const [picture, words] = [app(photo("p1", "look")), app(typed("m1", "/new"))];
    const pushed: MessageEnvelope[] = [];
    const batcher = new Batcher((held) => pushed.push(held), commands);
    batcher.accept(picture);
    batcher.accept(words);
    expect(pushed).toEqual([picture, words]);
    // Of what a restart left waiting, such words are the picture's, as any others are.
    expect(batcher.joins(picture, words)).toBe(true);
  });

  test("words that only begin like one are the picture's", () => {
    for (const words of ["/tmp is full", "@nova is /new the one?", "https://nouride.com/new"]) expect(reached(photo("p1", "look"), typed("m1", words))).toEqual([["m1", `look\n\n${words}`, 1]]);
  });

  test("one that reads files takes a picture that came with no words, and leaves one with words to its agent", () => {
    for (const command of ["/btw what is this?", "@nova /btw what is this?", "/mission tell 12 as in this one", "/goal a page like this one"]) {
      expect(reached(photo("p1", ""), typed("c1", command))).toEqual([["c1", command, 1]]);
      expect(reached(photo("p1", "look"), typed("c1", command))).toEqual([["p1", "look", 1], ["c1", command, 0]]);
    }
    // The other uses of `/mission` read none.
    for (const command of ["/mission", "/mission stop 12", "/mission show 12"]) expect(reached(photo("p1", ""), typed("c1", command))).toEqual([["p1", "", 1], ["c1", command, 0]]);
  });

  test("one written under a picture is that picture's, wherever it stands in the album, and what is said after it is too", () => {
    for (const album of [[photo("p1", "/btw which is it?"), photo("p2", "")], [photo("p1", ""), photo("p2", "/btw which is it?")]]) expect(reached(...album)).toEqual([["p2", "/btw which is it?", 2]]);
    expect(reached(photo("p1", "/btw which is it?"), typed("m1", "the left one?"))).toEqual([["m1", "/btw which is it?\n\nthe left one?", 1]]);
    // After a picture that came with words, it and the rest of its album are a message of their own.
    expect(reached(photo("p1", "look"), photo("p2", "/btw which is it?"), photo("p3", ""))).toEqual([["p1", "look", 1], ["p3", "/btw which is it?", 2]]);
  });

  test("in a chat it is run, and the agent is asked about the picture alone", async () => {
    jest.useRealTimers();
    const bench = await pipelineBench({ turns: [{ text: "a cat" }] });
    try {
      bench.pipeline.setTools(new Map());
      bench.pipeline.attach();
      bench.gateway.receive(envelope({ id: "p1", text: "what is this?", timestamp: Date.now(), attachments: [{ type: "image", mimeType: "image/jpeg", url: "file:///tmp/none.jpg" }] }));
      bench.gateway.receive(envelope({ id: "c1", text: "/help", timestamp: Date.now() }));
      await bench.pipeline.idle();
      expect(bench.requests).toHaveLength(1);
      expect(JSON.stringify(bench.requests[0])).toContain("what is this?");
      expect(JSON.stringify(bench.requests[0]?.messages.at(-1))).not.toContain("/help");
      expect(bench.gateway.sent.map((said) => said.text).join("\n")).toContain("/new");
    } finally {
      bench.dispose();
    }
  });
});

test("what became part of a later message is said once that one is taken, in its own chat, for some minutes", async () => {
  jest.useRealTimers();
  const bench = await pipelineBench({ turns: [{ text: "two cats" }] });
  try {
    bench.pipeline.setTools(new Map());
    bench.pipeline.attach();
    for (const one of [photo("p1", ""), photo("p2", ""), photo("p3", "what are these?")]) bench.gateway.receive({ ...one, timestamp: Date.now() });
    const folded = (chatId = "chat-1") => bench.pipeline.messagesFolded("telegram:main", chatId);
    // Still held: each waits, and is part of nothing yet.
    expect(folded()).toEqual({});
    await bench.pipeline.idle();
    expect(folded()).toEqual({ p1: "p3", p2: "p3" });
    expect(folded("chat-2")).toEqual({});
    setSystemTime(new Date(Date.now() + 6 * 60_000));
    expect(folded()).toEqual({});
  } finally {
    setSystemTime();
    bench.dispose();
  }
});
