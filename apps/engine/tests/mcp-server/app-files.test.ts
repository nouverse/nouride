/**
 * Files between an app and an agent, through `/mcp` as an app calls it: what goes with a message, what comes with an
 * answer, who may open it, and every file that is refused before anything is sent.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { privateWorkspace } from "@nouride/persona";
import { APP_GATEWAY_ID } from "@nouride/shared";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { checkUrl } from "@/modules/tools/url-safety.ts";
import { eventually } from "../helpers.ts";
import { type AppBench, appBench, heldModel, turnsOf } from "./app-bench.ts";

const open: AppBench[] = [];
afterEach(async () => {
  for (const one of open.splice(0)) await one.close();
});

const MB = 1024 * 1024;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0xff, 0xfe, 1, 2]);
/** No text and no picture: bytes a program made. */
const ZIP = new Uint8Array([0x50, 0x4b, 3, 4, 0, 0xff, 0xfe, 0, 9]);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

type Options = NonNullable<Parameters<typeof appBench>[0]>;

/** The web as a test has it: what each address answers, and every address asked for. One of this house is judged as ever. */
function web(pages: Record<string, () => Response | Promise<Response>>) {
  const asked: string[] = [];
  const fetching: Options["fetching"] = {
    checkUrlImpl: async (raw, policy) => (new URL(raw).hostname === "192.168.0.9" ? await checkUrl(raw, policy) : { allowed: true }),
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      asked.push(String(url));
      const page = pages[String(url)];
      if (!page) throw new TypeError("no route to host");
      const { promise, reject } = Promise.withResolvers<never>();
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      return await Promise.race([page(), promise]);
    }) as typeof globalThis.fetch,
  };
  return { asked, fetching };
}

/** A bench whose agents hold `send` and keep files, with some of nova's own to send. */
async function start(given: Options & { own?: Record<string, string | Uint8Array> } = {}): Promise<AppBench & { index: ChatAttachmentIndex }> {
  const { own = {}, ...options } = given;
  let index!: ChatAttachmentIndex;
  const made = await appBench({
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send", "look", "probe"]\n',
    deps: ({ db, dataDir }) => ({ attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 2 * MB }), attachmentIndex: (index = new ChatAttachmentIndex(db)) }),
    tools: ({ bench }) => [["send", createSendTool({ send: (ctx, file) => bench.pipeline.sendAttachment(ctx, file), sendTogether: (ctx, files) => bench.pipeline.sendAttachment(ctx, files), maxBytes: 8 * MB })]],
    ...options,
    configure: async (config, db) => {
      config.attachments.maxSizeMb = 1;
      config.dashboard.publicUrl = "https://nouride.example";
      await options.configure?.(config, db);
    },
  });
  open.push(made);
  const folder = privateWorkspace(made.bench.config.daemon.workspaceDir, "nova");
  for (const [name, content] of Object.entries(own)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  }
  return Object.assign(made, { index });
}

const send = (args: object, id = "s1") => ({ toolCalls: [{ id, name: "send", args }] });
const bytesOf = async (response: Response) => new Uint8Array(await response.arrayBuffer());
/** The files a conversation's turns hold, oldest turn first. */
const filesIn = (b: AppBench, conversation: string) => turnsOf(b, conversation).flatMap((turn) => turn.attachments ?? []);

describe("files an app gives with a message", () => {
  test("words, bytes and one that lies on the web reach the agent under their names, as what they are", async () => {
    const { asked, fetching } = web({ "https://files.example/a/chart.png": () => new Response(PNG, { headers: { "content-type": "application/octet-stream" } }) });
    const b = await start({ turns: [{ text: "Read all three." }], fetching });
    const files = [
      { name: "catatan harian.md", text: "  # Senin\nBeli susu\n" },
      { name: "backup.zip", data: base64(ZIP) },
      { url: "https://files.example/a/chart.png" },
    ];
    const { data, isError } = await b.call(b.connect().value, "agent_ask", { agent: "nova", message: "Look at these", files });
    expect([isError, data.reply]).toEqual([false, "Read all three."]);
    const came = filesIn(b, data.conversation);
    expect(came.map(({ name, kind, mimeType, direction }) => [name, kind, mimeType, direction])).toEqual([
      ["catatan harian.md", "file", "text/markdown", "in"],
      ["backup.zip", "file", "application/zip", "in"],
      ["chart.png", "image", "image/png", "in"],
    ]);
    // The agent's own copies, whole: the words with the space around them.
    expect(came.filter(({ path }) => !path!.startsWith(join(b.bench.dataDir, "attachments")))).toEqual([]);
    expect(came.map(({ path }) => new Uint8Array(readFileSync(path!)))).toEqual([new TextEncoder().encode("  # Senin\nBeli susu\n"), ZIP, PNG]);
    expect(asked).toEqual(["https://files.example/a/chart.png"]);
    const prompt = JSON.stringify(b.bench.requests[0]);
    expect(prompt).toContain("backup.zip");
    // What an app gives is not an answer's: only what the agent sends is.
    expect(data.files).toBeUndefined();
  });

  test("a sound is a recording somebody made, never its owner speaking", async () => {
    const b = await start({ turns: [{ text: "Heard." }] });
    const { data } = await b.call(b.connect().value, "agent_ask", { agent: "nova", message: "What is said here?", files: [{ name: "memo.ogg", data: base64(ZIP) }] });
    expect(filesIn(b, data.conversation).map((file) => [file.name, file.kind])).toEqual([["memo.ogg", "audio"]]);
  });

  test("one named by nothing but its address takes its name and its type from what is there", async () => {
    const { fetching } = web({ "https://files.example/v2/9f3c": () => new Response("%PDF-1.7 a report", { headers: { "content-type": "application/pdf; charset=binary" } }) });
    const b = await start({ turns: [{ text: "One." }, { text: "Two." }], fetching });
    const { value } = b.connect();
    const at = async (file: object) => filesIn(b, (await b.call(value, "agent_ask", { agent: "nova", message: "Read", files: [file] })).data.conversation).map(({ name, mimeType }) => [name, mimeType]);
    expect(await at({ url: "https://files.example/v2/9f3c" })).toEqual([["9f3c.pdf", "application/pdf"]]);
    // A name the app gives wins, and says what it is where it has an ending.
    expect(await at({ url: "https://files.example/v2/9f3c", name: "prices.pdf" })).toEqual([["prices.pdf", "application/pdf"]]);
  });

  test("may go with no word said, as a picture may in a chat; a message of neither is refused", async () => {
    const b = await start({ turns: [{ text: "A cat." }] });
    const { value } = b.connect();
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: " ", files: [{ name: "cat.png", data: base64(PNG) }] });
    expect(data).toMatchObject({ state: "done", reply: "A cat." });
    expect(filesIn(b, data.conversation).map((file) => file.name)).toEqual(["cat.png"]);
    expect(await b.call(value, "conversation_send", { conversation: data.conversation, message: " ", files: [] })).toMatchObject({ isError: true, text: "`message` is what to say to the agent." });
  });

  test("a message with files is read once the agent is done with what it is at", async () => {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    let requests = 0;
    const b = await start({
      turns: [{ text: "First." }, { text: "Second, with the list." }],
      fetch: (scripted) => (async (...request: Parameters<typeof globalThis.fetch>) => (requests++ === 0 && (await held), await scripted(...request))) as typeof globalThis.fetch,
    });
    const { value } = b.connect();
    const { conversation } = (await b.call(value, "agent_ask", { agent: "nova", message: "Begin", wait: 0 })).data;
    await eventually(() => requests === 1);
    const sent = b.call(value, "conversation_send", { conversation, message: "Use this list", files: [{ name: "list.txt", text: "eggs" }], wait: 20 });
    await eventually(() => b.bench.inbox.openIn(APP_GATEWAY_ID, conversation));
    letGo();
    expect((await sent).data.reply).toBe("Second, with the list.");
    expect(turnsOf(b, conversation).map((turn) => (turn.attachments ?? []).map((file) => file.name))).toEqual([[], ["list.txt"]]);
  });

  test("a message with files is whole when it comes: the next one is not folded into it", async () => {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const b = await start({ turns: [{ text: "Seen." }, { text: "Fine." }], fetch: (scripted) => (async (...request: Parameters<typeof globalThis.fetch>) => (await held, await scripted(...request))) as typeof globalThis.fetch });
    const { value } = b.connect();
    const { conversation } = (await b.call(value, "agent_ask", { agent: "nova", message: "Look at this", files: [{ name: "list.txt", text: "eggs" }], wait: 0 })).data;
    await b.call(value, "conversation_send", { conversation, message: "Only the first line", wait: 0 });
    letGo();
    await b.call(value, "conversation_read", { conversation, wait: 20 });
    expect(turnsOf(b, conversation)[0]!.prompt).toBe("Look at this");
  });

  test("are held in no call that waits for its answer: as many as wait would each keep theirs in memory", async () => {
    const { fetch, letGo } = heldModel();
    const b = await start({ fetch, turns: [{ text: "Read." }] });
    // Each request as the daemon has it once it was read, for as long as it is answered.
    const read = spyOn(JSON, "parse");
    const calls = () => read.mock.results.map(({ value }) => value as { method?: string; params?: { arguments: unknown } }).filter((one) => one?.method === "tools/call");
    try {
      const files = [{ name: "words.txt", text: "maple" }, { name: "bytes.bin", data: base64(ZIP) }];
      const waiting = b.call(b.connect().value, "agent_ask", { agent: "nova", message: "Read them.", files });
      await eventually(() => b.bench.turns.runningSessions().size === 1);
      expect(calls().map(({ params }) => params!.arguments)).toEqual([{ agent: "nova", message: "Read them.", files: [{ name: "words.txt" }, { name: "bytes.bin" }] }]);
      letGo();
      expect((await waiting).data).toMatchObject({ state: "done", reply: "Read." });
    } finally {
      read.mockRestore();
    }
  });

  test("an app has no side questions: what comes with a message that begins as one is the conversation's", async () => {
    const b = await start({ turns: [{ text: "A list." }] });
    const { data } = await b.call(b.connect().value, "agent_ask", { agent: "nova", message: "/btw what is this?", files: [{ name: "list.txt", text: "eggs" }] });
    expect(b.index.recent({ gateway: "web", gatewayId: APP_GATEWAY_ID, chatId: data.conversation, chatType: "dm" }, 10).map((file) => file.name)).toEqual(["list.txt"]);
  });
});

describe("a file that cannot be had", () => {
  const LARGE = "x".repeat(MB + 1);
  const REFUSED: [string, unknown, string][] = [
    ["no list", { name: "a.txt", text: "a" }, "`files` is a list of files."],
    ["too many", Array.from({ length: 11 }, () => ({ name: "a.txt", text: "a" })), "That is 11 files, and one message takes 10 at most. Send the rest with another."],
    ["nothing in it", [{ name: "a.txt", text: "", data: "" }], '"a.txt" is empty: give its `text`, its `data` or its `url`.'],
    ["not a file at all", ["a.txt"], "File 1 is empty: give its `text`, its `data` or its `url`."],
    ["two of them", [{ name: "a.txt", text: "a", url: "https://files.example/a" }], '"a.txt" has `text` and `url`: give one of them.'],
    ["no name", [{ name: "a.txt", text: "a" }, { text: "b" }], "File 2 has no `name`."],
    ["words for bytes", [{ name: "a.png", data: "a picture of a cat!" }], 'The `data` of "a.png" is not base64. Give text as `text`.'],
    ["bytes cut off", [{ name: "a.png", data: "iVBORw0KGg" + "AAA" }], 'The `data` of "a.png" is not base64. Give text as `text`.'],
    ["only what stands before the bytes", [{ name: "a.png", data: "data:image/png;base64," }], '"a.png" is empty.'],
    ["too large", [{ name: "a.txt", text: LARGE }], '"a.txt" is 1.0MB, over the 1.0MB one file may be here.'],
    ["too large, in base64", [{ name: "a.bin", data: base64(new Uint8Array(MB + 1)) }], '"a.bin" is 1.0MB, over the 1.0MB one file may be here.'],
    ["at home", [{ url: "http://192.168.0.9/a.txt" }], "Nothing was sent, since File 1 could not be had. Refused: 192.168.0.9 is private: set [security.web] allow_private_urls to permit it"],
    ["not there", [{ name: "a.txt", text: "a" }, { name: "b.txt", url: "https://files.example/gone" }], 'Nothing was sent, since "b.txt" could not be had. The server answered HTTP 404 for that URL.'],
    ["nobody answers", [{ url: "https://nowhere.example/a.txt" }], "Nothing was sent, since File 1 could not be had. Nothing answered at that address."],
    ["slow", [{ name: "b.zip", url: "https://files.example/slow" }], "Nothing was sent, since \"b.zip\" could not be had. It took too long."],
    ["too large, over there", [{ url: "https://files.example/large" }], "Nothing was sent, since File 1 could not be had. That file is over the 1.0MB limit for this install."],
    ["a page in a picture's place", [{ url: "https://files.example/cat.png" }], "Nothing was sent, since File 1 could not be had. What is there is a web page and not a picture."],
  ];
  const pages = () =>
    web({
      "https://files.example/gone": () => new Response("no", { status: 404 }),
      // One file has a time of its own, over before that of all of them.
      "https://files.example/slow": () => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")),
      "https://files.example/large": () => new Response(new ReadableStream({ start: (to) => (to.enqueue(new Uint8Array(MB)), to.enqueue(new Uint8Array(1)), to.close()) })),
      "https://files.example/cat.png": () => new Response("<!doctype html><html><title>Just a moment</title></html>", { headers: { "content-type": "image/png" } }),
    });

  test("is said, whatever is wrong with it, and the message is not sent without it", async () => {
    const { fetching } = pages();
    const b = await start({ fetching });
    const { value } = b.connect();
    const said: string[] = [];
    // A connection's messages are counted, refused ones too: as many as these take.
    b.bench.config.security.rateLimit.messagesPerMinute = 100;
    for (const [, files] of REFUSED) {
      const answer = await b.call(value, "agent_ask", { agent: "nova", message: "Look", files });
      expect(answer.isError).toBe(true);
      said.push(answer.text);
    }
    expect(said).toEqual(REFUSED.map(([, , words]) => words));
    expect(b.bench.requests).toEqual([]);
    expect((await b.call(value, "conversations_list")).data.conversations).toEqual([]);
  });

  test("nothing is fetched for a message nobody would read", async () => {
    const { asked, fetching } = web({ "https://files.example/a.txt": () => new Response("a") });
    const b = await start({ fetching });
    b.bench.registry.pause("nova");
    const answer = await b.call(b.connect().value, "agent_ask", { agent: "nova", message: "Look", files: [{ url: "https://files.example/a.txt" }] });
    expect(answer.isError).toBe(true);
    expect(asked).toEqual([]);
  });

  test("one of this house is fetched only where the install lets its agents open such an address", async () => {
    const { fetching } = web({ "http://192.168.0.9/a.txt": () => new Response("at home") });
    const b = await start({ turns: [{ text: "Read." }], fetching, configure: (config) => void (config.security.web.allowPrivateUrls = true) });
    const { data } = await b.call(b.connect().value, "agent_ask", { agent: "nova", message: "Look", files: [{ url: "http://192.168.0.9/a.txt" }] });
    expect(filesIn(b, data.conversation).map((file) => file.name)).toEqual(["a.txt"]);
  });

  test("one that never comes is given up on", async () => {
    const { fetching } = web({ "https://files.example/slow.txt": () => new Promise<Response>(() => {}) });
    const b = await start({ fetching: { ...fetching, withinMs: 50 } });
    const answer = await b.call(b.connect().value, "agent_ask", { agent: "nova", message: "Look", files: [{ url: "https://files.example/slow.txt" }] });
    expect(answer.text).toBe("Nothing was sent, since File 1 could not be had. It took too long.");
  });

  test("an app that lets go while one is fetched sends nothing", async () => {
    let arrived = () => {};
    const here = new Promise<void>((resolve) => (arrived = resolve));
    const { fetching } = web({ "https://files.example/slow.txt": () => (arrived(), new Promise<Response>(() => {})) });
    const b = await start({ fetching });
    const { value } = b.connect();
    const gone = new AbortController();
    const call = b.call(value, "agent_ask", { agent: "nova", message: "Look", files: [{ url: "https://files.example/slow.txt" }] }, { signal: gone.signal }).catch(() => "gone");
    await here;
    gone.abort();
    expect(await call).toBe("gone");
    await eventually(() => (b.audit.flush(), b.audit.recent(20).some((row) => row.action === "mcp_call" && (row.details as { refused?: boolean }).refused === true)));
    expect((await b.call(value, "conversations_list")).data.conversations).toEqual([]);
    expect(b.bench.requests).toEqual([]);
  });
});

describe("files an agent sends", () => {
  test("are in its answer, each with a link that opens it to be saved, with no key", async () => {
    const b = await start({ turns: [send({ paths: ["report.pdf", "chart.png"], text: "October, and its chart" }), { text: "Both are yours." }], own: { "report.pdf": "%PDF-1.7 the report", "chart.png": PNG } });
    const zed = b.connect();
    const { data } = await b.call(zed.value, "agent_ask", { agent: "nova", message: "Send me the report" });
    const [turn] = turnsOf(b, data.conversation);
    expect(data.files).toEqual([
      { file: `${turn!.id}.0`, name: "report.pdf", type: "application/pdf", said: "October, and its chart", bytes: 19, link: expect.stringMatching(new RegExp(`^${b.url.replaceAll(".", "\\.")}\\?file=[A-Za-z0-9._-]+$`)) },
      { file: `${turn!.id}.1`, name: "chart.png", type: "image/png", bytes: PNG.length, link: expect.any(String) },
    ]);
    // Where it lies on this machine is nobody's to know.
    expect(JSON.stringify(data)).not.toContain(b.bench.dataDir);

    const report = await fetch(data.files![0]!.link!);
    expect([report.status, report.headers.get("content-type"), report.headers.get("content-disposition"), report.headers.get("cache-control")]).toEqual([200, "application/pdf", 'attachment; filename="report.pdf"', "no-store"]);
    expect(await report.text()).toBe("%PDF-1.7 the report");
    expect(await bytesOf(await fetch(data.files![1]!.link!))).toEqual(PNG);
    // In parts too, as a player or a broken download asks.
    const part = await fetch(data.files![0]!.link!, { headers: { range: "bytes=0-3" } });
    expect([part.status, await part.text()]).toEqual([206, "%PDF"]);

    b.audit.flush();
    const opened = b.audit.recent(50).filter((row) => row.action === "mcp_file");
    expect(opened).toHaveLength(3);
    expect(opened[0]).toMatchObject({ actor: "mcp:zed", gatewayId: APP_GATEWAY_ID, chatId: data.conversation, details: { connection: zed.id, person: "mira" } });
    expect(JSON.stringify(opened)).not.toContain("report.pdf");
  });

  test("one of them is handed over itself: a picture to see, words to read, anything else as it is", async () => {
    const b = await start({
      turns: [send({ paths: ["chart.png", "notes.md", "backup.zip"] }), { text: "Here." }],
      own: { "chart.png": PNG, "notes.md": "# Notes\nThe door code is hunter2hunter2.\n", "backup.zip": ZIP },
      knownSecrets: { DOOR_CODE: "hunter2hunter2" },
    });
    const { value } = b.connect();
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "Send them" });
    const read = async (at: number) => await b.call(value, "conversation_read", { conversation: data.conversation, file: data.files![at]!.file });

    const picture = await read(0);
    expect(picture.data).toEqual({ conversation: data.conversation, file: data.files![0]!.file, name: "chart.png", type: "image/png", bytes: PNG.length, link: expect.stringContaining("?file=") } as never);
    expect(picture.parts).toEqual([{ type: "image", data: base64(PNG), mimeType: "image/png" }]);
    // Words are masked of what the daemon knows, as every word an app reads is.
    expect((await read(1)).parts).toEqual([{ type: "text", text: "# Notes\nThe door code is [REDACTED:DOOR_CODE].\n" }]);
    const packed = await read(2);
    expect(packed.parts).toEqual([{ type: "resource", resource: { uri: packed.data.link, mimeType: "application/zip", blob: base64(ZIP) } }]);
    // Each opened as itself: how the conversation stands is another read.
    expect(packed.data.state).toBeUndefined();
  });

  test("a large one is left to its link, and of long words the beginning is given", async () => {
    // Two bytes a letter, and an odd one between: what is read of it ends in the middle of one.
    const words = `${"é".repeat(99_999)}\n${"é".repeat(1_600_000)}`;
    const b = await start({
      turns: [send({ paths: ["film.bin", "log.txt"] }), { text: "Here." }],
      own: { "film.bin": new Uint8Array(3 * MB + 1).fill(0xff), "log.txt": words },
      deps: ({ dataDir }) => ({ attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 8 * MB }) }),
    });
    const { value } = b.connect();
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "Send them" });
    const read = async (at: number) => await b.call(value, "conversation_read", { conversation: data.conversation, file: data.files![at]!.file });
    const film = await read(0);
    expect(film.parts).toEqual([]);
    expect(film.data.note).toBe("It is too large to be handed over here. Its link opens it.");
    expect((await bytesOf(await fetch(film.data.link))).length).toBe(3 * MB + 1);
    const log = await read(1);
    expect(log.data.note).toBe("This is its beginning. All of it is behind its link.");
    expect(log.parts).toEqual([{ type: "text", text: `${"é".repeat(99_999)}…` }]);
  });

  test("an answer's own files, and with a cursor those of every answer since", async () => {
    const b = await start({ turns: [send({ path: "one.txt" }), { text: "One." }, send({ path: "two.txt" }, "s2"), { text: "Two." }, { text: "None." }], own: { "one.txt": "1", "two.txt": "2" } });
    const { value } = b.connect();
    const first = (await b.call(value, "agent_ask", { agent: "nova", message: "One" })).data;
    const { conversation } = first;
    const names = ({ files = [] }: { files?: { name: string }[] }) => files.map((file) => file.name);
    const second = (await b.call(value, "conversation_send", { conversation, message: "Two" })).data;
    expect([names(first), names(second)]).toEqual([["one.txt"], ["two.txt"]]);
    const read = async (args: object = {}) => names((await b.call(value, "conversation_read", { conversation, ...args })).data);
    expect(await read()).toEqual(["two.txt"]);
    expect(await read({ since: first.cursor })).toEqual(["one.txt", "two.txt"]);
    expect(await read({ since: first.cursor, events: true })).toEqual(["one.txt", "two.txt"]);
    // An answer with none has none: the one before is no part of it.
    const third = (await b.call(value, "conversation_send", { conversation, message: "And?" })).data;
    expect([third.reply, third.files]).toEqual(["None.", undefined]);
  });

  test("while a message waits for its turn, the answer before it is not given for it", async () => {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    let requests = 0;
    const b = await start({
      turns: [send({ path: "one.txt" }), { text: "One." }, send({ path: "two.txt" }, "s2"), { text: "Two." }],
      own: { "one.txt": "1", "two.txt": "2" },
      fetch: (scripted) => (async (...request: Parameters<typeof globalThis.fetch>) => (requests++ >= 2 && (await held), await scripted(...request))) as typeof globalThis.fetch,
    });
    const { value } = b.connect();
    const { conversation } = (await b.call(value, "agent_ask", { agent: "nova", message: "One" })).data;
    const waiting = (await b.call(value, "conversation_send", { conversation, message: "Two", wait: 0 })).data;
    expect([waiting.state, waiting.files]).toEqual(["working", undefined]);
    letGo();
    expect((await b.call(value, "conversation_read", { conversation, wait: 20 })).data.files!.map((file) => file.name)).toEqual(["two.txt"]);
  });

  test("a page of the agent's own work comes with where the dashboard shows it, for somebody with an account there", async () => {
    const turns = [send({ path: "artifacts/menu/index.html" }), { text: "The menu." }];
    const b = await start({ turns: [...turns, ...turns], own: { "artifacts/menu/index.html": "<h1>Menu</h1>" } });
    const ask = async (person: string) => (await b.call(b.connect({ person }).value, "agent_ask", { agent: "nova", message: "The menu" })).data.files!.map((file) => [file.name, file.page]);
    expect(await ask("mira")).toEqual([["index.html", "https://nouride.example/dashboard/artifacts/nova/artifacts/menu/index.html"]]);
    expect(await ask("rio")).toEqual([["index.html", undefined]]);
  });

  test("one that is kept no more is still named, and opens nowhere", async () => {
    const b = await start({ turns: [send({ path: "one.txt" }), { text: "One." }], own: { "one.txt": "1" } });
    const { value } = b.connect();
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "One" });
    const { file, link } = data.files![0]!;
    rmSync(filesIn(b, data.conversation)[0]!.path!);
    expect((await b.call(value, "conversation_read", { conversation: data.conversation })).data.files).toEqual([{ file, name: "one.txt", type: "text/plain", gone: true }]);
    expect((await b.call(value, "conversation_read", { conversation: data.conversation, file })).isError).toBe(true);
    expect((await fetch(link!)).status).toBe(404);
  });
});

describe("who may open one", () => {
  const NO_FILE = "There is no such file in this conversation. Its answers name the ones the agent sent, in `files`.";
  /** One conversation with a file each way. */
  async function answered(options: Options = {}) {
    const b = await start({ turns: [send({ path: "one.txt" }), { text: "One." }, { text: "Two." }], own: { "one.txt": "the words" }, ...options });
    const zed = b.connect();
    const { data } = await b.call(zed.value, "agent_ask", { agent: "nova", message: "Send it", files: [{ name: "in.txt", text: "from the app" }] });
    return { b, zed, conversation: data.conversation, file: data.files![0]!.file, link: data.files![0]!.link! };
  }

  test("by its id: only in the conversation it was sent in, only what the agent sent, only this app", async () => {
    const { b, zed, conversation, file } = await answered();
    const read = async (key: string, args: object) => (await b.call(key, "conversation_read", { conversation, ...args })).text;
    expect(JSON.parse(await read(zed.value, { file })).name).toBe("one.txt");
    const [turn] = turnsOf(b, conversation);
    // The app's own file came in with the question; past the last there is none; and what is no id names nothing.
    for (const other of [`${turn!.id}.0`, `${turn!.id}.9`, "turn_00000000000000000000.1", "one.txt", `${file}/../0`]) expect(await read(zed.value, { file: other })).toBe(NO_FILE);
    const beside = (await b.call(zed.value, "agent_ask", { agent: "nova", message: "Hi" })).data.conversation;
    expect(await read(zed.value, { conversation: beside, file })).toBe(NO_FILE);
    expect(await read(b.connect({ label: "orca" }).value, { file })).toStartWith("There is no such conversation.");
  });

  test("by its link: changed in any place, it opens nothing", async () => {
    const { b, zed, link } = await answered();
    const [address, ticket] = link.split("?file=") as [string, string];
    const [connection, turn, at, until, mac] = ticket.split(".") as [string, string, string, string, string];
    const other = b.connect({ label: "orca" });
    const flip = (text: string) => `${text.slice(0, -1)}${text.endsWith("a") ? "b" : "a"}`;
    const later = (parseInt(until, 36) + 60 * 60_000).toString(36);
    const changed = [[other.id, turn, at, until, mac], [connection, flip(turn), at, until, mac], [connection, turn, "0", until, mac], [connection, turn, at, later, mac], [connection, turn, at, until, flip(mac)], [connection, turn, at, until]];
    for (const parts of changed) expect((await fetch(`${address}?file=${parts.join(".")}`)).status).toBe(404);
    for (const ticketless of ["", "x", zed.id]) expect((await fetch(`${address}?file=${ticketless}`)).status).toBe(404);
    expect((await fetch(link)).status).toBe(200);
    // Told to a person, whose address is not one that was given: in words, with nothing kept of them.
    const over = await fetch(`${address}?file=x`);
    expect([await over.text(), over.headers.get("cache-control")]).toEqual(["This link does not open anything any more. Ask the app for the file again.", "no-store"]);
    // A link reads a file, and is no key to anything else here.
    expect((await fetch(link, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await fetch(link, { method: "DELETE" })).status).toBe(405);
  });

  test("by its link: it opens until the hour is out, and not at it", async () => {
    // The daemon's own clock, held still: its links take the time from it as it stands when the daemon starts.
    const [real, hour] = [Date.now(), 60 * 60_000];
    let skew = 0;
    const clock = spyOn(Date, "now").mockImplementation(() => real + skew);
    try {
      const { link } = await answered();
      const [address, ticket] = link.split("?file=") as [string, string];
      skew = hour - 1;
      expect((await fetch(link)).status).toBe(200);
      skew = hour;
      const over = await fetch(link);
      expect([over.status, await over.text()]).toEqual([404, "This link does not open anything any more. Ask the app for the file again."]);
      skew = hour + 24 * hour;
      expect((await fetch(`${address}?file=${ticket}`)).status).toBe(404);
    } finally {
      clock.mockRestore();
    }
  });

  test.each<[string, (b: AppBench, id: string) => void]>([
    ["taken back", (b, id) => void b.tokens.revoke(id, Date.now())],
    ["past its time", (b, id) => void b.tokens.change(id, { lastsDays: 1 }, Date.now() - 2 * 24 * 60 * 60_000)],
    ["another person's now", (b, id) => void b.tokens.change(id, { person: "rio" }, Date.now())],
    ["without that agent", (b, id) => void b.tokens.change(id, { agents: ["kelana"] }, Date.now())],
    ["not to ask agents any more", (b, id) => void b.tokens.change(id, { scopes: ["memory"] }, Date.now())],
    ["by an account let in no more", (b) => void b.accounts.set("usr_mira", { role: "operator", out: true })],
    ["by an account that is gone", (b) => b.accounts.clear()],
    ["of a server that is off", (b) => void (b.bench.config.mcpServer.enabled = false)],
  ])("by its link: a connection %s opens nothing at the next press", async (_, change) => {
    const { b, zed, link } = await answered();
    expect((await fetch(link)).status).toBe(200);
    change(b, zed.id);
    expect((await fetch(link)).status).toBe(404);
  });

  test("an app that may only read still opens what it was sent", async () => {
    const { b, zed, conversation, file, link } = await answered();
    b.accounts.set("usr_mira", { role: "viewer" });
    expect((await b.call(zed.value, "conversation_read", { conversation, file })).isError).toBe(false);
    expect((await fetch(link)).status).toBe(200);
  });

  test("its link begins with the address the app came by", async () => {
    const { b, zed, conversation } = await answered();
    const headers = { "content-type": "application/json", authorization: `Bearer ${zed.value}`, "x-forwarded-host": "home.example.com", "x-forwarded-proto": "https" };
    const { data } = await b.call(zed.value, "conversation_read", { conversation }, { headers });
    expect(data.files![0]!.link).toStartWith("https://home.example.com/mcp?file=");
  });
});
