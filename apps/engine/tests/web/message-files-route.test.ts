/**
 * The files people send in a room, as the page is handed them (`web/control/said-files.ts`): each under the message it
 * came with, whoever answered it or nobody, with an address that opens it. And how long a file is kept that no agent
 * was asked to read: its upload is the only copy there is, and goes with the conversation, not a day after the send.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { listDir, removePath, writeFileAtomic } from "@nouride/runtime";
import type { Gateway } from "@nouride/shared";
import type { Transcript } from "@nouride/wire";
import { envelope, FakeGateway } from "../helpers.ts";
import { dashboardChats, PIXEL } from "./dashboard-chat.ts";

const DAY = 24 * 60 * 60_000;
const dashboard = dashboardChats();

/** A picture told from another by its length. */
const picture = (more: number) => new Uint8Array([...PIXEL, ...Array.from({ length: more }, () => 0)]);
const shown = (read: Transcript) => read.messages!.map((message) => (message.attachments ?? []).map((file) => `${file.name} ${file.bytes ?? "-"} ${file.url ? "opens" : "by name"}`));
const urlOf = (read: Transcript, message: number, file = 0) => read.messages![message]!.attachments![file]!.url!;

/** A room of two where a message without a tag is for nobody. */
async function room(options?: Parameters<typeof dashboard>[0]) {
  const h = await dashboard(options);
  h.room("r1", ["nouva", "nero"]);
  h.bench.pipeline.setRoomMention("web", "r1", { requireMention: true }, "mira");
  return h;
}

describe("a file sent in a room", () => {
  test("stands under its message with an address that opens it, answered or not", async () => {
    const h = await room();
    await h.say({ chatId: "r1", text: "@nero which boat is this?", attachments: [await h.upload("harbour.png", picture(1))] });
    await h.say({ chatId: "r1", attachments: [await h.upload("map.png", picture(2)), await h.upload("tides.png", picture(3))] });
    expect(h.turns("r1")).toHaveLength(1);

    const read = await h.transcript("/rooms/r1/turns");
    const size = PIXEL.length;
    expect(shown(read)).toEqual([[`harbour.png ${size + 1} opens`], [`map.png ${size + 2} opens`, `tides.png ${size + 3} opens`]]);
    for (const [message, file, length] of [[0, 0, 1], [1, 0, 2], [1, 1, 3]] as const) {
      const answer = await h.get(urlOf(read, message, file));
      expect([answer.status, answer.headers.get("content-type"), new Uint8Array(await answer.arrayBuffer())]).toEqual([200, "image/png", picture(length)]);
    }
    const { headers } = await h.get(urlOf(read, 1, 0));
    expect(headers.get("content-disposition")).toBe('inline; filename="map.png"');
    // Kept as a turn's file is: a week, for the session that read it.
    expect([headers.get("cache-control"), headers.get("vary")]).toEqual(["private, max-age=604800, immutable", "cookie"]);
  });

  test("two messages answered as one keep each its own", async () => {
    const h = await room({ answers: [{ text: "Both are ferries." }] });
    const [one, two] = [await h.upload("a.png", picture(1)), await h.upload("b.png", picture(2))];
    await h.send({ chatId: "r1", text: "@nero this one", attachments: [one] });
    await h.send({ chatId: "r1", text: "@nero and this one", attachments: [two] });
    await h.bench.pipeline.idle();
    // One turn read both, under the one id: by the turn, the second message had none.
    expect(h.turns("r1").map((turn) => turn.attachments?.length)).toEqual([2]);
    const read = await h.transcript("/rooms/r1/turns");
    expect(shown(read)).toEqual([[`a.png ${PIXEL.length + 1} opens`], [`b.png ${PIXEL.length + 2} opens`]]);
  });

  test("is another account's to open only where they may open the room, and is gone with its bytes", async () => {
    const h = await room();
    await h.say({ chatId: "r1", attachments: [await h.upload("map.png")] });
    const read = await h.transcript("/rooms/r1/turns");
    const url = urlOf(read, 0);
    h.as("sari");
    expect((await h.get(url)).status).toBe(404);
    // An admin opens every room.
    h.as("rudi");
    expect((await h.get(url)).status).toBe(200);
    for (const wrong of [url.replace(/0$/, "1"), url.replace(/0$/, "x"), url.replace("r1", "r2"), url.replace(/messages\/[^/]+/, "messages/none")]) expect([wrong, (await h.get(wrong)).status]).toEqual([wrong, 404]);

    for (const file of listDir(h.uploads.dir)) removePath(join(h.uploads.dir, file.name));
    expect((await h.get(url)).status).toBe(404);
    expect(shown(await h.transcript("/rooms/r1/turns"))).toEqual([["map.png - by name"]]);
  });

  test("a path that is no upload is not handed over, whoever wrote it into the message", async () => {
    const h = await room();
    const outside = join(h.bench.dataDir, "secrets.txt");
    await writeFileAtomic(outside, new TextEncoder().encode("not a chat's file"));
    // As `nouride chat` sends one: a path on this machine, which that command may name and a page may not read back.
    h.local.dispatch({ chatId: "r1", chatType: "group", senderId: "u1", senderName: "Mira", text: "look", attachments: [{ type: "file", url: outside, mimeType: "text/plain", filename: "secrets.txt" }] });
    await h.bench.pipeline.idle();
    expect(shown(await h.transcript("/rooms/r1/turns"))).toEqual([["secrets.txt - by name"]]);
  });
});

describe("how long it is kept", () => {
  test("one no agent read stays past the day a spare copy has, and goes once its message has", async () => {
    const h = await room();
    await h.say({ chatId: "r1", text: "@nero which boat is this?", attachments: [await h.upload("read.png")] });
    await h.say({ chatId: "r1", attachments: [await h.upload("unread.png")] });
    const left = () => listDir(h.uploads.dir).map((file) => file.name.replace(/^up_[^-]+-/, ""));
    expect(left().sort()).toEqual(["read.png", "unread.png"]);
    // Read, its agent has a copy of its own, and what is left of the upload is a spare.
    h.uploads.sweep(undefined, Date.now() + 2 * DAY);
    expect(left()).toEqual(["unread.png"]);
    h.uploads.sweep(undefined, Date.now() + 40 * DAY);
    expect(left()).toEqual(["unread.png"]);
    expect(shown(await h.transcript("/rooms/r1/turns"))).toEqual([[`read.png ${PIXEL.length} opens`], [`unread.png ${PIXEL.length} opens`]]);

    // The list of files goes with the messages, by the days a conversation is kept.
    h.bench.db.prepare("UPDATE chat_attachments SET at = ?").run(Date.now() - 31 * DAY);
    h.attachmentIndex.sweep(30, []);
    h.uploads.sweep(undefined, Date.now() + 40 * DAY);
    expect(left()).toEqual([]);
  });
});

describe("in a group on a chat app", () => {
  const telegram = () => Object.assign(new FakeGateway(), { fetchAttachment: async () => picture(5) }) as FakeGateway & Gateway;
  const photo = (id: string, name: string, more: Record<string, unknown> = {}) =>
    envelope({ id, timestamp: Date.now(), chatId: "-100", chatType: "group", senderId: "814", senderName: "Mira", text: "", attachments: [{ type: "image", mimeType: "image/jpeg", filename: name, url: `file-id-${name}` }], ...more });

  test("one an agent was shown opens; one nobody was asked about is named, since its bytes are the app's", async () => {
    const bot = telegram();
    const h = await dashboard({ gateways: [bot] });
    bot.receive(photo("1", "read.jpg", { text: "@nouva which boat is this?" }));
    await h.bench.pipeline.idle();
    bot.receive(photo("2", "unread.jpg"));
    await h.bench.pipeline.idle();
    h.as("rudi");
    const [session] = h.turns("-100", "telegram:main");
    const read = await h.transcript(`/sessions/${encodeURIComponent(session!.sessionId)}/turns`);
    expect(shown(read)).toEqual([[`read.jpg ${PIXEL.length + 5} opens`], ["unread.jpg - by name"]]);
    expect((await h.get(urlOf(read, 0))).headers.get("content-type")).toBe("image/jpeg");
  });

  test("also where the app numbers a message for each bot apart", async () => {
    const bot = telegram();
    const h = await dashboard({ gateways: [bot] });
    bot.receive(photo("7", "read.jpg", { text: "@nouva which boat is this?", idsPerConnection: true }));
    await h.bench.pipeline.idle();
    h.as("rudi");
    const [session] = h.turns("-100", "telegram:main");
    expect(shown(await h.transcript(`/sessions/${encodeURIComponent(session!.sessionId)}/turns`))).toEqual([[`read.jpg ${PIXEL.length + 5} opens`]]);
  });
});
