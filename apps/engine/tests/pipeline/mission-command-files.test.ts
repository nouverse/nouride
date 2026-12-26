/**
 * `/mission tell`, `answer` and `continue` with files, as a person sends them in a chat: a photo whose caption is the
 * command, and a command sent as the reply to a message that had one. What they point at goes with their words.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Attachment, Gateway, MessageEnvelope } from "@nouride/shared";
import { shortId } from "@/modules/missions/page.ts";
import { envelope } from "../helpers.ts";
import { missionBench } from "../missions/turn-bench.ts";
import { eventually } from "../wait.ts";

const FILES: Record<string, Uint8Array> = {
  "photo-1": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
  "photo-2": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2]),
  "sheet-1": new TextEncoder().encode("a,1\n"),
};
const photo = (url: string, filename = "screen.png"): Attachment => ({ type: "image", mimeType: "image/png", filename, url });

const benches: Awaited<ReturnType<typeof missionBench>>[] = [];
afterEach(async () => {
  for (const bench of benches.splice(0)) await bench.dispose();
});

/** A mission that asked and waits, the chat it was started from, and what that chat answers a command with. */
async function waiting() {
  const ask = { toolCalls: [{ id: "a1", name: "mission", args: { action: "ask", question: "Which layout?" } }] };
  const d = await missionBench({ turns: [ask, ask] });
  benches.push(d);
  const fetched: string[] = [];
  (d.chat as Gateway).fetchAttachment = async (attachment) => (fetched.push(attachment.url!), FILES[attachment.url!] ?? null);
  const id = d.start();
  await eventually(() => d.missions().get(id)?.waitKind === "input", 6_000, "the mission waiting for its answer");
  const send = async (over: Partial<MessageEnvelope>) => {
    const before = d.chat.sent.length;
    d.chat.receive(envelope({ gatewayId: d.chat.id, chatId: "chat-1", chatType: "dm", senderId: "u1", senderName: "Gading", timestamp: Date.now(), ...over }));
    await eventually(() => d.chat.sent.length > before, 6_000, "the command's answer");
    return d.chat.sent.at(-1)!.text;
  };
  return { ...d, id, short: shortId(id), send, fetched };
}

describe("a command with files", () => {
  test("a photo whose caption is /mission tell: the photo is on the note, and the answer says it went along", async () => {
    const d = await waiting();
    const said = await d.send({ id: "10", text: `/mission tell ${d.short} the button as in this one`, attachments: [photo("photo-1")] });
    expect(said).toContain("Kept for its next turn. It is waiting for your answer");
    expect(said).toEndWith("With it: screen.png.");
    const [note] = d.missions().get(d.id)!.told;
    expect(note).toMatchObject({ text: "the button as in this one", by: "Gading", files: [{ name: "screen.png", kind: "picture" }] });
    expect([...readFileSync(note!.files![0]!.path)]).toEqual([...FILES["photo-1"]!]);
  });

  test("a photo sent with no words, and /mission tell typed right after it: the photo is on the note", async () => {
    const d = await waiting();
    d.chat.receive(envelope({ id: "11", gatewayId: d.chat.id, chatId: "chat-1", chatType: "dm", senderId: "u1", senderName: "Gading", timestamp: Date.now(), text: "", attachments: [photo("photo-1")] }));
    expect(await d.send({ id: "12", text: `/mission tell ${d.short} the button as in this one` })).toEndWith("With it: screen.png.");
    expect(d.missions().get(d.id)!.told).toEqual([expect.objectContaining({ text: "the button as in this one", files: [expect.objectContaining({ name: "screen.png", kind: "picture" })] })]);
  });

  test("a command that replies to a message takes that message's files, and its own", async () => {
    const d = await waiting();
    // The message replied to, sent before it: its turn is an ordinary one of the chat's.
    await d.send({ id: "20", text: "the totals of July", attachments: [{ type: "file", mimeType: "text/csv", filename: "totals.csv", url: "sheet-1" }] });
    await d.send({ id: "21", text: `/mission answer ${d.short} these, in this layout`, attachments: [photo("photo-2")], replyTo: "20" });
    const answer = d.missions().get(d.id)!.answers[0]!;
    expect(answer).toMatchObject({ answer: "these, in this layout", by: "Gading" });
    expect(answer.files!.map((file) => [file.name, file.kind, [...readFileSync(file.path)]])).toEqual([
      ["screen.png", "picture", [...FILES["photo-2"]!]],
      ["totals.csv", "file", [...FILES["sheet-1"]!]],
    ]);
  });

  test("a draft told to go on with a photo starts with both", async () => {
    const d = await waiting();
    const draft = d.missions().start({ agentId: "nouva", goal: "redraw the gallery", title: "Redraw the gallery", proposed: true, byAgent: "nouva", startedBy: "u1", gatewayId: "telegram:main", chatId: "chat-1" });
    if ("refused" in draft) throw new Error(draft.refused);
    const said = await d.send({ id: "25", text: `/mission continue ${shortId(draft.mission.id)} in this layout`, attachments: [photo("photo-2")] });
    expect(said).toContain("With it: screen.png.");
    const started = d.missions().get(draft.mission.id)!;
    expect(started.startedAt).not.toBeNull();
    expect(started.told).toEqual([expect.objectContaining({ text: "in this layout", files: [expect.objectContaining({ name: "screen.png", kind: "picture" })] })]);
  });

  test("one that cannot be read: nothing is said to the mission, and the person is told which", async () => {
    const d = await waiting();
    expect(await d.send({ id: "30", text: `/mission tell ${d.short} as here`, attachments: [photo("photo-1"), photo("gone", "old.png")] })).toStartWith("Nothing was sent: old.png could not be read: ");
    expect(d.missions().get(d.id)!.told).toEqual([]);
  });

  test("a command that says nothing to a mission opens no file", async () => {
    const d = await waiting();
    await d.send({ id: "40", text: `/mission show ${d.short}`, attachments: [photo("photo-1")] });
    expect(d.fetched).toEqual([]);
  });
});
