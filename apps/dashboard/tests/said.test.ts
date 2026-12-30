/**
 * What each message of a conversation is, for what can be done with it (`commons/lib/said.ts`): its words as they are
 * drawn, whose they are, and the id the daemon finds it by.
 */

import { describe, expect, test } from "bun:test";
import type { ChatTurn } from "@nouride/wire";
import { answeredAs, answerIn, askedIn, callOf, preview, saidInRoom, saidInTurn, whoSaid } from "@/commons/lib/said";
import { answered, exchange, line, nameOf, NOW } from "./room-pages.ts";

const file = (name: string, direction: "in" | "out") => ({ name, direction, kind: "document", mimeType: "application/pdf" });

describe("what a turn answered", () => {
  const of = (more: Partial<ChatTurn>) => {
    const said = answerIn(answered("t1", "nix", "", more));
    return said && [said.text, said.files.join()];
  };

  test("is its question, its words without its thinking, the files it sent, or why there is no answer", () => {
    expect(of({ reply: "<think>hm</think>\nThursday." })).toEqual(["Thursday.", ""]);
    expect(of({ reply: "I asked.", question: { text: "Which day?", choices: ["Wednesday", "Thursday"] } })).toEqual(["Which day?", ""]);
    expect(of({ attachments: [file("asked.pdf", "in"), file("plan.pdf", "out")] })).toEqual(["", "plan.pdf"]);
    expect(of({ status: "failed", error: "the provider is away" })).toEqual(["the provider is away", ""]);
    // It sent something before it failed: that is what it answered.
    expect(of({ status: "failed", error: "the provider is away", attachments: [file("plan.pdf", "out")] })).toEqual(["", "plan.pdf"]);
  });

  test("is nothing where it was stopped before a word", () => {
    expect(of({ status: "cancelled" })).toBeNull();
    expect(of({ status: "interrupted", reply: "  \n" })).toBeNull();
  });
});

describe("what a turn was asked", () => {
  test("is the person's message by its own id, with its files; nothing where the daemon began the turn", () => {
    expect(askedIn(exchange("t1", "is it green?", "", { attachments: [file("log.txt", "in"), file("plan.pdf", "out")] }))).toEqual({ id: "asked-t1", from: "person", name: "Mira", text: "is it green?", files: ["log.txt"] });
    expect(askedIn(exchange("t1", "[system] go on", "", { system: true }))).toBeNull();
  });

  test("what was added while it worked is a message of its own, drawn with it where its question is", () => {
    const turn = exchange("t1", "is it green?", "It is.", { steps: [{ seq: 1, at: NOW, ms: 0, kind: "steer", text: "the short ones", messageId: "added" }, { seq: 2, at: NOW, ms: 0, kind: "tool", text: "exec df" }] });
    const ids = (at: { asks: boolean; over: boolean }) => saidInTurn(turn, at).map(({ id }) => id);
    expect(ids({ asks: true, over: true })).toEqual(["asked-t1", "added", "t1"]);
    expect(ids({ asks: true, over: false })).toEqual(["asked-t1", "added"]);
    expect(ids({ asks: false, over: true })).toEqual(["t1"]);
  });
});

test("a message is called by its words, or its files' names, and by who said it", () => {
  const files = saidInRoom(line("m1", " ", { attachments: [{ name: "a.png", kind: "image", mimeType: "image/png" }, { name: "b.png", kind: "image", mimeType: "image/png" }] }));
  expect([callOf(files), callOf(saidInRoom(line("m2", "Good.")))]).toEqual(["a.png, b.png", "Good."]);
  const { senderName: _, ...unnamed } = line("m3", "Good.");
  expect([whoSaid(files, nameOf), whoSaid(saidInRoom(unnamed), nameOf), whoSaid(answerIn(answered("t1", "nix", "Yes."))!, nameOf)]).toEqual(["Mira", "Someone", "Nix"]);
});

test("on one line, its words are read without the marks of their Markdown", () => {
  const started = performance.now();
  expect(preview(`${"-".repeat(20_000)} x`).startsWith("---")).toBe(true);
  expect(performance.now() - started).toBeLessThan(500);
  expect(preview("Shall I delete `src/**/*.test.ts` and *all* of 5*3?")).toBe("Shall I delete src/**/*.test.ts and all of 5*3?");
  expect(preview("## Result\n\n1. **Permit** [form](https://example.com)\n\n| A | B |\n| --- | --- |\n| 3 | `x_y` |\n\n> done - yes")).toBe("Result 1. Permit form A B 3 x_y done - yes");
});

test("as what another message answers, it is held by its id, who said it and the start of its words; one with no id cannot be", () => {
  const long = answeredAs(answerIn(answered("t1", "nix", "x".repeat(4_000)))!)!;
  expect({ ...long, text: long.text.length }).toEqual({ id: "t1", agentId: "nix", text: 300 });
  expect(answeredAs(saidInRoom(line("m1", "", { attachments: [{ name: "a.png", kind: "image", mimeType: "image/png" }] })))).toEqual({ id: "m1", name: "Mira", text: "a.png" });
  const { messageId: _, ...old } = exchange("t1", "is it green?", "");
  expect(answeredAs(askedIn(old)!)).toBeNull();
});

test("a message on one line keeps a command's pipe; only a table's rows lose their bars", () => {
  expect(preview("Run `ps aux | grep x`, or:\nps aux | grep x\n  | wc -l")).toBe("Run ps aux | grep x, or: ps aux | grep x | wc -l");
  expect(preview("A | B\n--- | ---\n1 | 2\n\n> | C |\n> | 3 |\n\nthen a || b")).toBe("A B 1 2 C 3 then a || b");
  // Its rule however it is written: Windows line ends, fewer dashes.
  expect(preview("A | B\r\n--- | ---\r\n1 | 2\r\n\r\nover\r\n\r\n---\r\nunder")).toBe("A B 1 2 over under");
  expect(preview("A | B\n-|:-:\n1 | 2\n\nyours,\n--\nMira")).toBe("A B 1 2 yours, -- Mira");
});
