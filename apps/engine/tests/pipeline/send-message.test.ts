/**
 * A message sent into another chat is part of that chat's conversation (0.7.23).
 *
 * The live case, end to end through a real pipeline: asked in a Telegram one-to-one to post into a WhatsApp group, the
 * agent calls `send`; the WhatsApp connection posts it; and when somebody in the group then asks about it, the
 * turn there has it in its history — the agent's own words, after a line saying where they came from. Before, it went
 * out through a scheduled job and the group's conversation never knew it had been said.
 *
 * The same for a scheduled job's output delivered into a chat: in the agent's conversation there once it landed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateWorkspace } from "@nouride/persona";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { eventually } from "../wait.ts";
import { messageText, type GatewayInstanceConfig, type ToolContext } from "@nouride/shared";
import { UnderWayError } from "@nouride/gateways";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { AppGateway } from "@/modules/gateways/app.ts";
import { MissionGateway } from "@/modules/missions/gateway.ts";
import { recordSaid } from "@/modules/pipeline/send-message.ts";
import type { TurnContext } from "@/modules/pipeline/turn-context.ts";
import { filesToSend } from "@/modules/tools/builtins/attach.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { envelope, FakeGateway, sendTo } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

let bench: Bench | undefined;
afterEach(() => bench?.dispose());

const GROUP = { agentId: "nouva", gatewayId: "whatsapp:main", chatId: "1203@g.us" };
/** The first bytes of a PNG: a picture by its bytes, as the reader checks one. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

async function setUp(turns: Parameters<typeof pipelineBench>[0] extends infer O ? (O extends { turns?: infer T } ? T : never) : never) {
  const telegram = new FakeGateway("telegram:main", "telegram");
  const whatsapp = new FakeGateway("whatsapp:main", "whatsapp");
  bench = await pipelineBench({
    turns,
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send"]\n',
    config: { agents: { groups_require_mention: false } },
    gateways: [telegram, whatsapp],
    deps: ({ db }) => ({ roomMessages: new RoomMessageStore(db) }),
  });
  bench.pipeline.setTools(new Map([["send", sendTo({ ...bench.pipeline.messageSender(), readFiles: (paths, ctx) => filesToSend(paths, ctx, { maxBytes: 1024 * 1024 }) })]]));
  bench.pipeline.attach();
  return { telegram, whatsapp, bench };
}

const inGroup = (text: string) =>
  envelope({ id: `wa-${Math.random()}`, timestamp: Date.now(), gateway: "whatsapp", gatewayId: "whatsapp:main", chatId: "1203@g.us", chatType: "group", senderId: "62811@s.whatsapp.net", senderName: "Mira", text, mentions: ["nouva"] });

describe("send, end to end", () => {
  test("posts through the target's connection, and the next turn in that chat has it in its history", async () => {
    const { telegram, whatsapp, bench } = await setUp([
      { text: "Halo semua!" },
      { toolCalls: [{ id: "s1", name: "send", args: { to: "whatsapp:main:1203@g.us", text: "Rapat keluarga jam 7 malam." } }] },
      { text: "Sudah kukirim ke grup." },
      { text: "Jam 7 malam, Mira." },
    ]);
    // Nouva has talked in the group before: it is a chat she knows.
    whatsapp.receive(inGroup("halo nouva"));
    await bench.pipeline.idle();
    expect(whatsapp.sent.map((sent) => sent.text)).toEqual(["Halo semua!"]);

    telegram.receive(envelope({ timestamp: Date.now(), senderId: "814", senderName: "Gading", chatId: "814", text: "kirim ke grup wa: rapat jam 7" }));
    await bench.pipeline.idle();

    expect(whatsapp.sent.slice(1).map((sent) => ({ chatId: sent.chatId, text: sent.text }))).toEqual([{ chatId: "1203@g.us", text: "Rapat keluarga jam 7 malam." }]);
    expect(telegram.sent.at(-1)?.text).toBe("Sudah kukirim ke grup.");
    // Asked about by where it goes, in words: the group, as the room's log knows it.
    expect(JSON.stringify(bench.requests.at(-1))).toContain('Delivered to the whatsapp group (Mira): the platform took it');

    whatsapp.receive(inGroup("jam berapa tadi?"));
    await bench.pipeline.idle();

    const asked = (bench.requests.at(-1)?.messages ?? []) as { role: string; content: unknown }[];
    const said = asked.map((message) => `${message.role}: ${typeof message.content === "string" ? message.content : JSON.stringify(message.content)}`);
    const sentAt = said.indexOf("assistant: Rapat keluarga jam 7 malam.");
    expect(sentAt).toBeGreaterThan(0);
    expect(said[sentAt - 1]).toStartWith("user: [system] You sent the message below into this chat with send, from your telegram one-to-one");
    // Before the question it is about, and after what was said there before.
    expect(said.findIndex((line) => line.includes("Halo semua!"))).toBeLessThan(sentAt);
    expect(said.findIndex((line) => line.includes("jam berapa tadi?"))).toBeGreaterThan(sentAt);
    expect(whatsapp.sent.at(-1)?.text).toBe("Jam 7 malam, Mira.");
  });

  // The agent was told it had not been sent, told the person so or sent it again, and the first arrived as well: twice in
  // the group, and in its conversation there not once.
  test("words held by a connection that is down are said to be waiting, and are that chat's once they land", async () => {
    const { telegram, whatsapp, bench } = await setUp([{ text: "Halo semua!" }, { toolCalls: [{ id: "s1", name: "send", args: { to: "whatsapp:main:1203@g.us", text: "Rapat jam 7 malam." } }] }, { text: "Masih menunggu koneksi." }]);
    whatsapp.receive(inGroup("halo nouva"));
    await bench.pipeline.idle();
    const back = whatsapp.away();
    telegram.receive(envelope({ timestamp: Date.now(), senderId: "814", senderName: "Gading", chatId: "814", text: "kirim ke grup wa: rapat jam 7" }));
    await bench.pipeline.idle();
    expect(JSON.stringify(bench.requests.at(-1))).toContain("Not confirmed in the whatsapp group (Mira). The connection to whatsapp is down just now: the message goes out when it is back. Do not send it again before asking whether it arrived.");
    const history = () => bench.sessions.load(GROUP).messages.map((message) => `${message.role}: ${messageText(message.content)}`);
    expect(history()).toHaveLength(2);

    await back();
    expect(whatsapp.sent.at(-1)?.text).toBe("Rapat jam 7 malam.");
    expect(history().slice(2)).toEqual([expect.stringContaining("You sent the message below into this chat with send"), "assistant: Rapat jam 7 malam."]);
  });

  test("every chat an agent can send into, and what it is — a group by its people, a one-to-one by who is there (0.8.0)", async () => {
    const { telegram, whatsapp, bench } = await setUp([{ text: "Halo semua!" }, { text: "Halo Gading." }]);
    whatsapp.receive(inGroup("halo nouva"));
    await bench.pipeline.idle();
    telegram.receive(envelope({ timestamp: Date.now(), senderId: "814", senderName: "Gading", chatId: "814", text: "halo" }));
    await bench.pipeline.idle();

    const chats = bench.pipeline.reachableChats().map((chat) => ({ address: `${chat.gatewayId}:${chat.chatId}`, kind: chat.kind, people: chat.people.map((one) => one.name) }));
    // Most recently active first: the one-to-one spoke last.
    expect(chats).toEqual([
      { address: "telegram:main:814", kind: "dm", people: ["814"] },
      { address: "whatsapp:main:1203@g.us", kind: "group", people: ["Mira"] },
    ]);
  });

  test("a scheduled job's output delivered into a chat is in the agent's conversation there", async () => {
    const { whatsapp, bench } = await setUp([{ text: "unused" }]);
    bench.sessions.save(GROUP, [{ role: "user", content: "halo", timestamp: 1 }, { role: "assistant", content: "Halo semua!" }], 10);
    const sent = await bench.pipeline.cronExecutors().deliver({ gatewayId: GROUP.gatewayId, chatId: GROUP.chatId }, "Laporan harian: semua aman.", { agentId: "nouva", job: "laporan" });

    expect(sent).toEqual({ ok: true });
    expect(whatsapp.sent.at(-1)?.text).toBe("Laporan harian: semua aman.");
    const history = bench.sessions.load(GROUP).messages.map((message) => `${message.role}: ${messageText(message.content)}`);
    expect(history.slice(-2)).toEqual([
      'user: [system] Your scheduled job "laporan" posted the message below in this chat. It is part of this conversation now: anyone here may answer it.',
      "assistant: Laporan harian: semua aman.",
    ]);
  });

  test("a failure notice is the daemon's, and stays out of the conversation", async () => {
    const { bench } = await setUp([{ text: "unused" }]);
    bench.sessions.save(GROUP, [{ role: "user", content: "halo", timestamp: 1 }, { role: "assistant", content: "Halo semua!" }], 10);
    await bench.pipeline.cronExecutors().deliver({ gatewayId: GROUP.gatewayId, chatId: GROUP.chatId }, "Scheduled job **laporan** failed.");
    expect(bench.sessions.load(GROUP).messages).toHaveLength(2);
  });

  test("an agent at work in that chat: written after its turn saved, not under it", async () => {
    const { bench } = await setUp([{ text: "unused" }]);
    let free!: () => void;
    const freed = new Promise<void>((resolve) => (free = resolve));
    let busy = true;
    // The two things `recordSaid` asks of the turns: is this agent at work there, and when it is not.
    const turns = {
      deps: { sessions: bench.sessions, config: bench.config },
      atomically: <T>(work: () => T) => work(),
      isBusy: () => busy,
      waitUntilFree: () => freed,
    } as unknown as TurnContext;

    recordSaid(turns, { ...GROUP, text: "Laporan harian.", note: "a note" });
    // The running turn ends, saving the history it loaded before the message was sent…
    bench.sessions.save(GROUP, [{ role: "user", content: "halo", timestamp: 1 }, { role: "assistant", content: "Halo semua!" }], 10);
    busy = false;
    free();
    await freed;
    await Promise.resolve();

    // …and the message is after it, not lost under it.
    expect(bench.sessions.load(GROUP).messages.map((message) => messageText(message.content))).toEqual(["halo", "Halo semua!", "[system] a note", "Laporan harian."]);
  });

  test("what it can reach: its conversations and its own connection's people — never another agent's bot, a cron run, a mission's own conversation or an app's", async () => {
    const connection = (id: string, platform: "telegram" | "whatsapp", agent: string) =>
      ({ id, platform, name: id.split(":")[1], enabled: true, tokenSecret: "unused", agent }) as unknown as GatewayInstanceConfig;
    bench = await pipelineBench({
      agents: ["nouva", "nox"],
      gateways: [new FakeGateway("telegram:main", "telegram"), new FakeGateway("telegram:nox", "telegram"), new FakeGateway("whatsapp:nouva", "whatsapp"), new MissionGateway(), new AppGateway()],
      configure: (config) => {
        config.gateways.push(connection("telegram:nox", "telegram", "nox"), connection("whatsapp:nouva", "whatsapp", "nouva"));
        config.people.push({ key: "mira", name: "Mira", ids: ["whatsapp:62811@s.whatsapp.net", "telegram:555"] });
      },
    });
    const talked = (agentId: string, gatewayId: string, chatId: string) =>
      bench!.sessions.save({ agentId, gatewayId, chatId }, [{ role: "user", content: "halo", timestamp: 1 }, { role: "assistant", content: "hai" }], 10);
    talked("nouva", "telegram:main", "814");
    talked("nouva", "telegram:nox", "999"); // through Nox's own bot: not Nouva's to use
    talked("nouva", "telegram:main", "cron:job-1"); // a scheduled run's conversation, an address on no platform
    talked("nox", "telegram:main", "777"); // somebody else's conversation
    talked("nouva", "web:mission", "msn_0123456789abcdef0123"); // a mission's work log: nobody reads a message sent there
    talked("nouva", "web:app", "mcp-0123456789ab-0123456789ab"); // an app's conversation: the app reads its answers, no message

    const ctx = { agentId: "nouva", gatewayId: "telegram:main", chatId: "814", gateway: "telegram", senderId: "814", chatType: "dm" } as ToolContext;
    const targets = bench.pipeline.messageSender().targets(ctx);

    expect(targets.chats.map((chat) => `${chat.gatewayId}:${chat.chatId}`)).toEqual(["telegram:main:814", "whatsapp:nouva:62811@s.whatsapp.net"]);
    expect(targets.chats[1]?.people).toEqual([{ key: "mira", name: "Mira" }]);
    expect(targets.othersGateways).toEqual(["telegram:nox"]);
  });
});

/**
 * A file goes where a message goes: through a real pipeline, from a Telegram one-to-one into the WhatsApp group. The
 * platform is handed the bytes under the words as their caption; the group keeps a copy among its own files; and the
 * line in front of the words in the group's conversation names the file, so the turn there knows what was sent.
 */
describe("send with a file, end to end", () => {
  const PDF = "%PDF-1.4 laporan bulanan";
  const send = (args: Record<string, unknown>) => ({ toolCalls: [{ id: "s1", name: "send", args: { to: "whatsapp:main:1203@g.us", ...args } }] });

  async function setUpWithFiles(turns: Parameters<typeof setUp>[0], more: FakeGateway[] = []) {
    const telegram = new FakeGateway("telegram:main", "telegram");
    const whatsapp = new FakeGateway("whatsapp:main", "whatsapp");
    const dashboard = new FakeGateway("web:dashboard", "web");
    let index: ChatAttachmentIndex | undefined;
    let store: AttachmentStore | undefined;
    bench = await pipelineBench({
      turns,
      agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send"]\n',
      config: { agents: { groups_require_mention: false } },
      gateways: [telegram, whatsapp, dashboard, ...more],
      deps: ({ db, dataDir }) => ({
        roomMessages: new RoomMessageStore(db),
        attachments: (store = new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 1_000_000 })),
        attachmentIndex: (index = new ChatAttachmentIndex(db)),
      }),
    });
    const made = bench;
    made.pipeline.setTools(new Map([["send", sendTo({ ...made.pipeline.messageSender(), readFiles: (paths, ctx) => filesToSend(paths, ctx, { maxBytes: 1_000_000 }) })]]));
    made.pipeline.attach();
    const own = privateWorkspace(made.config.daemon.workspaceDir, "nouva");
    mkdirSync(join(own, "laporan"), { recursive: true });
    writeFileSync(join(own, "laporan/laporan.pdf"), PDF);
    writeFileSync(join(own, "laporan/satu.png"), PNG);
    writeFileSync(join(own, "laporan/dua.png"), PNG);
    // Nouva has talked in the group before: it is a chat she knows.
    whatsapp.receive(inGroup("halo nouva"));
    await made.pipeline.idle();
    const ask = async (text: string) => {
      telegram.receive(envelope({ id: `tg-${Math.random()}`, timestamp: Date.now(), senderId: "814", senderName: "Gading", chatId: "814", text }));
      await made.pipeline.idle();
    };
    /** The group's own files, as `attachment_read` lists them there. */
    const inGroupFiles = () => index!.recent({ gateway: "whatsapp", gatewayId: "whatsapp:main", chatId: "1203@g.us", chatType: "group" }, 10);
    return { telegram, whatsapp, dashboard, made, ask, inGroupFiles, index: index!, store: store! };
  }

  test("the file arrives under the words as its caption, in one message; the group keeps a copy and its conversation names it", async () => {
    const { telegram, whatsapp, made, ask, inGroupFiles, index, store } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: "Ini laporannya.", path: "laporan/laporan.pdf" }), { text: "Sudah kukirim." }, { text: "Laporan bulanan, Mira." }]);
    await ask("kirim laporan ke grup wa");

    // One message there: the file, with the words on it. Never a path of this machine.
    const arrived = whatsapp.sent.slice(1);
    expect(arrived.map((sent) => ({ chatId: sent.chatId, text: sent.text, files: sent.attachments?.map((file) => `${file.filename}|${file.caption}|${new TextDecoder().decode(file.buffer)}`) }))).toEqual([
      { chatId: "1203@g.us", text: "", files: [`laporan.pdf|Ini laporannya.|${PDF}`] },
    ]);
    expect(JSON.stringify(arrived.map((sent) => sent.attachments?.map(({ buffer: _bytes, ...file }) => file)))).not.toContain("readFrom");
    expect(telegram.sent.at(-1)?.text).toBe("Sudah kukirim.");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Delivered to the whatsapp group (Mira), with `laporan.pdf`: the platform took it");

    // Kept with the group's files, and listed there as Nouva's.
    await eventually(() => inGroupFiles().length === 1, 4_000, "the copy kept in the group");
    const [kept] = inGroupFiles();
    expect(kept).toMatchObject({ name: "laporan.pdf", fromAgent: "nouva", gatewayId: "whatsapp:main", chatId: "1203@g.us" });
    // Under the group's own folder of files, where its inbound files lie and its turns may read: not the asking chat's.
    expect(kept!.localPath).toStartWith(`${store.rootFor(GROUP)}/`);
    expect(store.rootFor(GROUP)).not.toBe(store.rootFor({ agentId: "nouva", gatewayId: "telegram:main", chatId: "814" }));
    expect(readFileSync(kept!.localPath!, "utf8")).toBe(PDF);
    // Not a file of the chat it was asked in: nothing was sent there.
    expect(index.recent({ gateway: "telegram", gatewayId: "telegram:main", chatId: "814", chatType: "dm" }, 10)).toEqual([]);
    expect(made.turns.forChat("telegram:main", "814").flatMap((turn) => turn.attachments ?? [])).toEqual([]);

    whatsapp.receive(inGroup("itu file apa?"));
    await made.pipeline.idle();
    const asked = (made.requests.at(-1)?.messages ?? []) as { role: string; content: unknown }[];
    const said = asked.map((message) => `${message.role}: ${typeof message.content === "string" ? message.content : JSON.stringify(message.content)}`);
    const sentAt = said.indexOf("assistant: Ini laporannya.");
    expect(sentAt).toBeGreaterThan(0);
    expect(said[sentAt - 1]).toBe(
      `user: [system] You sent the message below into this chat with send, from your telegram one-to-one, with the file \`laporan.pdf\` (ref \`${kept!.ref}\`). It is part of this conversation now: anyone here may answer it. \`attachment_read\` opens a file by its ref.`,
    );
    expect(whatsapp.sent.at(-1)?.text).toBe("Laporan bulanan, Mira.");
  });

  test("into a chat of the dashboard it is kept as the agent's turn there, which is what that chat draws; a chat app's chat gets none", async () => {
    const WEB = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" };
    const { dashboard, made, ask, store } = await setUpWithFiles([
      { text: "Halo semua!" },
      { text: "Halo di dashboard." },
      send({ to: "web:dashboard:web-1", text: "Ini laporannya.", path: "laporan/laporan.pdf" }),
      { text: "Sudah." },
      send({ text: "Ke grup juga.", path: "laporan/laporan.pdf" }),
      { text: "Sudah juga." },
    ]);
    // Nouva has a conversation in the dashboard: a chat she knows.
    dashboard.receive(envelope({ id: "web-m1", timestamp: Date.now(), gateway: "web", gatewayId: "web:dashboard", chatId: "web-1", chatType: "dm", senderId: "gading", senderName: "Gading", text: "halo" }));
    await made.pipeline.idle();
    await ask("kirim laporan ke chat dashboard");
    expect(JSON.stringify(made.requests.at(-1))).toContain("with `laporan.pdf`: the platform took it");

    await eventually(() => made.turns.forChat("web:dashboard", "web-1").length === 2, 4_000, "the turn kept in the dashboard's chat");
    const [asked, kept] = made.turns.forChat("web:dashboard", "web-1");
    expect(asked).toMatchObject({ prompt: "halo", reply: "Halo di dashboard." });
    expect(kept).toMatchObject({ agentId: "nouva", sessionId: "ses_nouva:web:dashboard:web-1", status: "done", reply: "Ini laporannya.", cause: { via: "sent message" } });
    expect(kept!.prompt).toStartWith("[system] You sent the message below into this chat with send, from your telegram one-to-one, with the file `laporan.pdf` (ref `");
    // Its file is the turn's, read from the copy that chat keeps.
    expect(kept!.attachments).toHaveLength(1);
    expect(kept!.attachments![0]).toMatchObject({ name: "laporan.pdf", mimeType: "application/pdf", direction: "out" });
    expect(kept!.attachments![0]!.path).toStartWith(`${store.rootFor(WEB)}/`);
    expect(readFileSync(kept!.attachments![0]!.path!, "utf8")).toBe(PDF);
    // No turn of a model: memory's cut reads the person's exchange there and not this one, whose words the archive has.
    expect(made.turns.exchangesBetween("web:dashboard", "web-1", 0, Date.now() + 1_000).map((exchange) => exchange.reply)).toEqual(["Halo di dashboard."]);

    // A chat app shows what arrives in it: its chat gets the message, and no turn nobody ran.
    await ask("ke grup wa juga");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Delivered to the whatsapp group (Mira), with `laporan.pdf`");
    expect(made.turns.forChat("whatsapp:main", "1203@g.us").map((turn) => turn.reply)).toEqual(["Halo semua!"]);
  });

  test("several are one set, in order, the words on the first", async () => {
    const { whatsapp, ask, inGroupFiles } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: "Fotonya.", paths: ["laporan/satu.png", "laporan/dua.png"] }), { text: "Sudah." }, { text: "ok" }]);
    await ask("kirim fotonya ke grup wa");
    const arrived = whatsapp.sent.slice(1);
    expect(arrived.map((sent) => ({ text: sent.text, together: sent.together, files: sent.attachments?.map((file) => `${file.filename}|${file.caption ?? ""}`) }))).toEqual([{ text: "", together: true, files: ["satu.png|Fotonya.", "dua.png|"] }]);
    await eventually(() => inGroupFiles().length === 2, 4_000, "both copies kept in the group");
    whatsapp.receive(inGroup("foto apa?"));
    await bench!.pipeline.idle();
    expect(JSON.stringify(bench!.requests.at(-1))).toContain("with 2 files: `satu.png` (ref `");
  });

  test("words too long for a caption go first as a message of their own, whole, and the file after them", async () => {
    const long = "Laporan. ".repeat(140).trim();
    const { whatsapp, ask } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: long, path: "laporan/laporan.pdf" }), { text: "Sudah." }]);
    await ask("kirim laporan ke grup wa");
    expect(whatsapp.sent.slice(1).map((sent) => ({ text: sent.text, files: sent.attachments?.map((file) => `${file.filename}|${file.caption ?? ""}`) }))).toEqual([
      { text: long, files: undefined },
      { text: "", files: ["laporan.pdf|"] },
    ]);
  });

  test("a file the platform refused: nothing is said to have arrived, and the group's conversation is left as it was", async () => {
    const { whatsapp, made, ask, inGroupFiles } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: "Ini laporannya.", path: "laporan/laporan.pdf" }), { text: "Gagal." }]);
    const before = made.sessions.load(GROUP).messages.length;
    whatsapp.failSend = new Error("file too large for this chat");
    await ask("kirim laporan ke grup wa");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Not sent to the whatsapp group (Mira): whatsapp refused the file: file too large for this chat");
    expect(made.sessions.load(GROUP).messages.length).toBe(before);
    expect(inGroupFiles()).toEqual([]);
  });

  /** The first of a set lands and the platform refuses what follows, as `BaseGateway.send` tells it. */
  function takesOne(gateway: FakeGateway) {
    const really = gateway.send.bind(gateway);
    gateway.send = async (msg) => {
      const ids = await really(msg);
      if ((msg.attachments?.length ?? 0) > 1) msg.onPartial?.({ ...msg, attachments: msg.attachments!.slice(1) }, "too big");
      return ids;
    };
  }

  test("a set of which only the first arrived: said so, and only that one is kept and named there", async () => {
    const { whatsapp, made, ask, inGroupFiles } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: "Fotonya.", paths: ["laporan/satu.png", "laporan/dua.png"] }), { text: "Sebagian." }]);
    takesOne(whatsapp);
    await ask("kirim dua foto ke grup wa");
    expect(JSON.stringify(made.requests.at(-1))).toContain("in part. Only `satu.png` arrived. The platform refused the rest (`dua.png`): too big.");
    expect(inGroupFiles().map((file) => file.name)).toEqual(["satu.png"]);
  });

  /** A file whose time ran out on its way, as the WhatsApp adapter says it. */
  const stillUploading = () => new UnderWayError("whatsapp:main", "the file was still being uploaded. It may still arrive, so it was not sent again");

  test("a file still on its way is said to be that, and goes through no second connection", async () => {
    const own = new FakeGateway("whatsapp:nouva", "whatsapp");
    const { whatsapp, made, ask } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: "Ini laporannya.", path: "laporan/laporan.pdf" }), { text: "Belum pasti." }], [own]);
    made.config.gateways.push(...([{ id: "whatsapp:main", platform: "whatsapp", enabled: true }, { id: "whatsapp:nouva", platform: "whatsapp", agent: "nouva", enabled: true }] as GatewayInstanceConfig[]));
    own.failSend = stillUploading();
    await ask("kirim laporan ke grup wa");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Not confirmed in the whatsapp group (Mira). `laporan.pdf`: the file was still being uploaded. It may still arrive, so it was not sent again. Do not send it again before asking whether it arrived.");
    expect(whatsapp.sent).toHaveLength(1);
  });

  test("a set whose second file is still on its way: the first is there, and the second is not called refused", async () => {
    const { whatsapp, made, ask } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: "Fotonya.", paths: ["laporan/satu.png", "laporan/dua.png"] }), { text: "Sebagian." }]);
    const really = whatsapp.send.bind(whatsapp);
    whatsapp.send = async (msg) => {
      const ids = await really(msg);
      if ((msg.attachments?.length ?? 0) > 1) msg.onPartial?.({ ...msg, attachments: msg.attachments!.slice(1) }, stillUploading().reason, true);
      return ids;
    };
    await ask("kirim dua foto ke grup wa");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Only `satu.png` arrived. `dua.png`: the file was still being uploaded.");
  });

  test("held by a connection that is down: the words and the file are waiting, and are the group's once they land", async () => {
    const { whatsapp, made, ask, inGroupFiles } = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: "Ini laporannya.", path: "laporan/laporan.pdf" }), { text: "Menunggu." }]);
    const back = whatsapp.away();
    await ask("kirim laporan ke grup wa");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Not confirmed in the whatsapp group (Mira). The connection to whatsapp is down just now: the message, with what it carries, goes out when it is back.");
    expect([made.sessions.load(GROUP).messages.length, inGroupFiles()]).toEqual([2, []]);

    await back();
    await eventually(() => made.sessions.load(GROUP).messages.length === 4, 4_000, "the words in the group's conversation");
    expect(inGroupFiles().map((file) => file.name)).toEqual(["laporan.pdf"]);
    expect(messageText(made.sessions.load(GROUP).messages[2]!.content)).toContain("with the file `laporan.pdf` (ref `");
  });

  test("words too long for a caption, held: its file is not sent; the words there and the file held: the words are said once", async () => {
    const long = "Ringkasan bulan ini. ".repeat(80).trim();
    const first = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: long, path: "laporan/laporan.pdf" }), { text: "Menunggu." }]);
    const landed = first.whatsapp.away();
    await first.ask("kirim laporan ke grup wa");
    expect(JSON.stringify(first.made.requests.at(-1))).toContain("the message goes out when it is back. Do not send it again before asking whether it arrived. Not sent at all: `laporan.pdf`.");
    await landed();
    expect(first.made.sessions.load(GROUP).messages.slice(2).map((message) => message.role)).toEqual(["user", "assistant"]);
    first.made.dispose();

    const second = await setUpWithFiles([{ text: "Halo semua!" }, send({ text: long, path: "laporan/laporan.pdf" }), { text: "Menunggu." }]);
    const really = second.whatsapp.send.bind(second.whatsapp);
    let back: (() => Promise<void>) | undefined;
    second.whatsapp.send = async (msg) => {
      const ids = await really(msg);
      back ??= second.whatsapp.away();
      return ids;
    };
    await second.ask("kirim laporan ke grup wa");
    expect(JSON.stringify(second.made.requests.at(-1))).toContain("The message arrived in the whatsapp group (Mira) and is in your conversation there. Not confirmed in the whatsapp group (Mira). The connection to whatsapp is down just now: what it carries goes out");
    await back!();
    await eventually(() => second.inGroupFiles().length === 1, 4_000, "the copy kept in the group");
    expect(second.made.sessions.load(GROUP).messages.slice(2).map((message) => message.role)).toEqual(["user", "assistant"]);
  });

  test("the same into this chat: only the file that arrived is kept with the chat's files", async () => {
    const { telegram, made, ask, index } = await setUpWithFiles([{ text: "Halo semua!" }, { toolCalls: [{ id: "h1", name: "send", args: { paths: ["laporan/satu.png", "laporan/dua.png"] } }] }, { text: "Sebagian." }]);
    const port = (ctx: ToolContext, files: Parameters<typeof made.pipeline.sendAttachment>[1]) => made.pipeline.sendAttachment(ctx, files);
    made.pipeline.setTools(new Map([["send", createSendTool({ send: port, sendTogether: port, maxBytes: 1_000_000 })]]));
    takesOne(telegram);
    await ask("kirim dua foto ke sini");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Only `satu.png` arrived.");
    expect(index.recent({ gateway: "telegram", gatewayId: "telegram:main", chatId: "814", chatType: "dm" }, 10).map((file) => file.name)).toEqual(["satu.png"]);
  });
});

describe("a line said for an agent outside any turn (0.8.23)", () => {
  // An admin approved a document the agent kept waiting: found at once, and the agent still said in that chat that it
  // waited (0.8.20's full check). The line goes out through the agent's connection, and into its conversation there.
  test("goes out through the agent's connection and is in its conversation there; with no connection, nothing", async () => {
    const { telegram, bench } = await setUp([]);
    const chat = { agentId: "nouva", gatewayId: "telegram:main", chatId: "814", chatType: "dm" as const };
    expect(await bench.pipeline.sayInChat(chat, 'An admin added "Wifi" to House, so your agents can find it now.', "An admin answered about the document.")).toBe(true);
    expect(telegram.sent.map((sent) => ({ chatId: sent.chatId, text: sent.text }))).toEqual([{ chatId: "814", text: 'An admin added "Wifi" to House, so your agents can find it now.' }]);
    const history = bench.sessions.load({ agentId: "nouva", gatewayId: "telegram:main", chatId: "814" }).messages.map((message) => `${message.role}: ${messageText(message.content)}`);
    expect(history).toEqual(["user: [system] An admin answered about the document.", 'assistant: An admin added "Wifi" to House, so your agents can find it now.']);
    expect(await bench.pipeline.sayInChat({ ...chat, gatewayId: "discord:gone" }, "nowhere", "note")).toBe(false);
  });

  test("held by a connection that is down, it is in the conversation once it lands, and once", async () => {
    const { telegram, bench } = await setUp([]);
    const back = telegram.away();
    expect(await bench.pipeline.sayInChat({ agentId: "nouva", gatewayId: "telegram:main", chatId: "814", chatType: "dm" }, "An admin added it.", "An admin answered.")).toBe(true);
    const history = () => bench.sessions.load({ agentId: "nouva", gatewayId: "telegram:main", chatId: "814" }).messages.map((message) => messageText(message.content));
    expect(history()).toEqual([]);
    await back();
    expect(history()).toEqual(["[system] An admin answered.", "An admin added it."]);
  });
});

describe("a line from the daemon into the chat a call came from (0.8.8)", () => {
  test("lands in that chat through the agent's connection; one it has no connection for is said to have not", async () => {
    // What `agent_configure` tells the person when an agent moves its coding CLI to another model.
    const { telegram, whatsapp, bench } = await setUp([]);
    const ctx = { agentId: "nouva", gateway: "telegram", gatewayId: "telegram:main", chatId: "814", chatType: "dm", callId: "c1" } as ToolContext;
    const tell = bench.pipeline.chatNotice();
    expect(await tell(ctx, 'Nouva changed its Claude Code model from sonnet to opus, on the account "work".')).toBe(true);
    expect(telegram.sent.map((sent) => ({ chatId: sent.chatId, text: sent.text }))).toEqual([{ chatId: "814", text: 'Nouva changed its Claude Code model from sonnet to opus, on the account "work".' }]);
    expect(whatsapp.sent).toEqual([]);
    expect(await tell({ ...ctx, gatewayId: "discord:gone" }, "nowhere")).toBe(false);
  });
});
