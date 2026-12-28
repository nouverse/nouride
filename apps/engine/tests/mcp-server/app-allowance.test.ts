/**
 * How much a connected app may send with one request, in a minute and at once, through `/mcp` as an app reaches it: a
 * request that would keep the daemon from everything else is refused before anything in it is done, and says how to send it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { addLogSink } from "@nouride/shared";
import { Allowance } from "@/modules/web/mcp/allowance.ts";
import { longestRequest, readRequest } from "@/modules/web/mcp/rpc.ts";
import { type AppBench, appBench } from "./app-bench.ts";
import { listens } from "./app-listener.ts";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const PING = { jsonrpc: "2.0", id: 1, method: "ping" };
const START = Date.parse("2026-12-28T09:00:00Z");

/** A daemon where one file may be a megabyte, with a clock of the test's own. */
async function start(turns: NonNullable<Parameters<typeof appBench>[0]>["turns"] = []): Promise<AppBench & { later: (ms: number) => void }> {
  let now = START;
  const b = await appBench({ turns, now: () => now, configure: (config) => void (config.attachments.maxSizeMb = 1) });
  cleanup.push(() => b.close());
  return { ...b, later: (ms) => void (now += ms) };
}

const post = (b: AppBench, value: string, body: string | ReadableStream<Uint8Array>): Promise<Response> =>
  fetch(b.url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${value}` }, body });
const why = async (response: Response) => [response.status, ((await response.json()) as { error: { message: string } }).error.message];
const calls = (b: AppBench) => (b.audit.flush(), b.audit.recent(500).filter(({ action }) => action === "mcp_call").length);
/** How many bytes each file has that came in with a message. */
const filesTaken = (b: AppBench) =>
  readdirSync(join(b.bench.dataDir, "uploads"), { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => statSync(join(one.parentPath, one.name)).size)
    .sort((a, z) => a - z);
const asks = (more: object) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "agent_ask", arguments: { agent: "nova", message: "Read it", wait: 0, ...more } } });

/** One request of a connection's that has come so far and no further, until it ends or its sender goes away. */
function begun(b: AppBench, value: string, headers: Record<string, string> = {}) {
  const { readable, writable } = new TransformStream<Uint8Array>();
  const writer = writable.getWriter();
  // Let go of in the middle, it takes no more.
  writer.closed.catch(() => {});
  const answer = b.door.request("/mcp", { method: "POST", headers: { authorization: `Bearer ${value}`, ...headers }, body: readable, duplex: "half" } as RequestInit);
  return {
    answer,
    sends: async (bytes: number) => void (await Promise.race([answer, writer.write(new Uint8Array(bytes).fill(0x20)).catch(() => {})])),
    ends: async () => (await writer.close(), (await answer).status),
    leaves: async () => (await writer.abort(new DOMException("The connection was closed.", "AbortError")), (await answer).status),
  };
}

/** What `readRequest` makes of a body that comes in these pieces, for an install where one may be `longest` bytes. */
async function reading(pieces: readonly string[], longest = 1024 * 1024): Promise<{ status: number; messages?: number; why?: string; read: number }> {
  let read = 0;
  const app = new Hono().post("/", async (c) => {
    const asked = await readRequest(c, longest);
    return asked instanceof Response ? asked : c.json({ messages: asked.messages.length });
  });
  const left = [...pieces];
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const piece = left.shift();
        if (piece === undefined) return controller.close();
        read += 1;
        controller.enqueue(new TextEncoder().encode(piece));
      },
    },
    { highWaterMark: 0 },
  );
  const response = await app.request("/", { method: "POST", body, duplex: "half" } as RequestInit);
  const said = (await response.json()) as { messages?: number; error?: { message: string } };
  return { status: response.status, ...(said.messages === undefined ? {} : { messages: said.messages }), ...(said.error ? { why: said.error.message } : {}), read };
}

describe("one request", () => {
  test("holds fifty messages, and one with more does none of them", async () => {
    const b = await start();
    const { value } = b.connect();
    const lists = (many: number) => JSON.stringify(Array.from({ length: many }, (_, id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "conversations_list", arguments: {} } })));

    const refused = await post(b, value, lists(51));
    expect(await why(refused)).toEqual([400, "A request holds 50 messages at most, and this one has 51. Send them in several."]);
    expect(calls(b)).toBe(0);

    const answered = (await (await post(b, value, lists(50))).json()) as { id: number; result: object }[];
    expect(answered.map(({ id, result }) => [id, "content" in result])).toEqual(Array.from({ length: 50 }, (_, id) => [id, true]));
    expect(calls(b)).toBe(50);
  });

  test("is as long as a file may be here in base64, and one that is longer is not read, whatever it says of itself", async () => {
    // A megabyte of a file is a third more in base64; the rest is for what goes around it.
    expect([longestRequest(1), longestRequest(50)]).toEqual([3 * 1024 * 1024, 68 * 1024 * 1024]);
    const b = await start([{ text: "Read." }]);
    const { value } = b.connect();
    const words = "A request holds 3.0MB at most, files in base64 included. Send this in parts.";
    const long = asks({ files: [{ name: "a.bin", data: "QUJD".repeat(800_000) }] });
    expect(long.length).toBeGreaterThan(3 * 1024 * 1024);

    expect(await why(await post(b, value, long))).toEqual([413, words]);
    // In pieces, with no length said before.
    const pieces = new Blob([long]).stream();
    expect(await why(await post(b, value, pieces))).toEqual([413, words]);
    expect(calls(b)).toBe(0);

    const whole = await b.call(value, "agent_ask", { agent: "nova", message: "Read it", files: [{ name: "a.bin", data: "QUJD".repeat(300_000) }], wait: 5 });
    expect(whole.data).toMatchObject({ state: "done", reply: "Read." });
    expect(filesTaken(b)).toEqual([900_000]);
  });

  test("is let go of where it is over, with the rest of it never read", async () => {
    const piece = `"${"x".repeat(1_000)}",`;
    const long = await reading(["[", ...Array.from({ length: 100 }, () => piece)], 10_000);
    expect(long).toMatchObject({ status: 413, why: "A request holds 10KB at most, files in base64 included. Send this in parts." });
    expect(long.read).toBeLessThan(15);
    const full = await reading(["[", ...Array.from({ length: 100 }, () => "{},".repeat(10_000))], 50 * 1024 * 1024);
    expect(full).toMatchObject({ status: 413, why: "A request holds 100000 values at most. Send this in parts." });
    expect(full.read).toBeLessThan(10);
  });

  test("holds so many names and values, however short it is: they take far longer to read than words do", async () => {
    const b = await start();
    const { value } = b.connect();
    const words = "A request holds 100000 values at most. Send this in parts.";
    const within = (values: string) => JSON.stringify({ ...PING, params: { x: 0 } }).replace('"x":0', `"x":${values}`);
    for (const one of ["{}", "[]", "1", '""']) expect(await why(await post(b, value, within(`[${Array(100_001).fill(one).join(",")}]`)))).toEqual([413, words]);
    expect(await why(await post(b, value, within(`{${Array.from({ length: 100_001 }, (_, i) => `"${i}":1`).join(",")}}`)))).toEqual([413, words]);
    // Near it, it is only a strange request.
    expect((await post(b, value, within(`[${Array(99_000).fill("1").join(",")}]`))).status).toBe(200);
  });

  test("goes sixty-four levels deep: one that goes deeper takes long to write out again, and is let go of unread", async () => {
    const no = { status: 400, why: "In a request, at most 64 lists and objects stand in each other." };
    // Two of them are the request itself and its `params`.
    const within = (value: string) => JSON.stringify({ ...PING, params: { x: 0 } }).replace('"x":0', `"x":${value}`);
    const lists = (deep: number) => "[".repeat(deep) + "]".repeat(deep);
    const objects = (deep: number) => `${'{"a":'.repeat(deep)}1${"}".repeat(deep)}`;
    for (const nested of [lists, objects, (deep: number) => `[${objects(deep - 1)}]`]) {
      expect(await reading([within(nested(62))])).toMatchObject({ status: 200, messages: 1 });
      expect(await reading([within(nested(63))])).toMatchObject(no);
    }
    const cut = within(lists(63));
    expect(await reading([cut.slice(0, 80), cut.slice(80)])).toMatchObject(no);
    // Side by side is not in each other, and what stands in words is neither.
    expect(await reading([within(`[${Array(1_000).fill(lists(60)).join(",")}]`)])).toMatchObject({ status: 200, messages: 1 });
    expect(await reading([within(JSON.stringify(lists(1_000)))])).toMatchObject({ status: 200, messages: 1 });

    const deep = await reading([within('"').slice(0, -2), "x".repeat(600_000), '","y":', ...Array.from({ length: 90 }, () => "[".repeat(1_000))], 4 * 1024 * 1024);
    expect(deep).toMatchObject(no);
    expect(deep.read).toBeLessThan(8);
  });

  test("what stands in words is no part of that: a table sent as text goes through whole", async () => {
    const quoted = JSON.stringify({ ...PING, params: { text: '{"a": [1, 2, 3]}, \\" '.repeat(50_000) } });
    expect(quoted.split(",").length).toBeGreaterThan(150_000);
    expect(await reading([quoted], 4 * 1024 * 1024)).toMatchObject({ status: 200, messages: 1 });
    // Wherever a piece of it happens to end: after the backslash of a quote that is one of the words'.
    const cut = quoted.indexOf('\\"') + 1;
    expect(await reading([quoted.slice(0, cut), quoted.slice(cut)], 4 * 1024 * 1024)).toMatchObject({ status: 200, messages: 1 });
    // And what comes after the words is counted again.
    const after = `{"jsonrpc":"2.0","id":1,"method":"ping","params":{"text":"a \\\\","x":[${"{},".repeat(100_001)}{}]}}`;
    expect(await reading([after], 4 * 1024 * 1024)).toMatchObject({ status: 413, why: "A request holds 100000 values at most. Send this in parts." });
  });

  test("beside its files, holds half a million characters", async () => {
    const b = await start([{ text: "Read." }]);
    const { value } = b.connect();
    const refused = [413, "Beside its files, a request holds 500000 characters at most. Send this in parts."];
    const long = "x".repeat(600_000);
    // Wherever it stands, a file's own name among it, and with all the messages of one together.
    expect(await why(await post(b, value, asks({ conversation: long })))).toEqual(refused);
    expect(await why(await post(b, value, asks({ files: [{ name: long, text: "a" }] })))).toEqual(refused);
    expect(await why(await post(b, value, asks({ files: [long] })))).toEqual(refused);
    expect(await why(await post(b, value, JSON.stringify({ ...PING, method: long })))).toEqual(refused);
    expect(await why(await post(b, value, JSON.stringify([1, 2].map((id) => ({ ...PING, id, params: { x: long.slice(0, 300_000) } })))))).toEqual(refused);
    expect(calls(b)).toBe(0);

    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "Read them", files: [{ name: "a.txt", text: long }, { name: "b.bin", data: "QUJD".repeat(150_000) }], wait: 5 });
    expect(data).toMatchObject({ state: "done", reply: "Read." });
    expect(filesTaken(b)).toEqual([450_000, 600_000]);
  });

  test("whose sender goes away in the middle is no request, at the addresses of the sign-in as well", async () => {
    const b = await start();
    const { value } = b.connect();
    const cutOff = (address: string, half: string) => {
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode(half));
          controller.error(new DOMException("The connection was closed.", "AbortError"));
        },
      });
      return b.door.request(address, { method: "POST", headers: { authorization: `Bearer ${value}` }, body, duplex: "half" } as RequestInit);
    };
    // Whole as far as it came, and still nothing is done on it.
    expect(await why(await cutOff("/mcp", JSON.stringify({ ...PING, method: "tools/call", params: { name: "conversations_list" } })))).toEqual([400, "parse error"]);
    expect(calls(b)).toBe(0);
    for (const address of ["/oauth/register", "/oauth/token"]) expect((await cutOff(address, JSON.stringify({ redirect_uris: ["https://app.example/cb"] }))).status).toBeOneOf([400, 401]);
  });

  test("keeps its connection only once it is there whole: one that stops halfway is let go of as any idle one is", async () => {
    const b = await start();
    const { value } = b.connect();
    const kept: number[] = [];
    const { readable, writable } = new TransformStream<Uint8Array>();
    const writer = writable.getWriter();
    const answer = b.door.request("/mcp", { method: "POST", headers: { authorization: `Bearer ${value}` }, body: readable, duplex: "half" } as RequestInit, { keepOpen: (seconds: number) => void kept.push(seconds) });
    const text = new TextEncoder().encode(JSON.stringify(PING));
    await writer.write(text.slice(0, 10));
    expect(kept).toEqual([]);
    await writer.write(text.slice(10));
    await writer.close();
    expect((await answer).status).toBe(200);
    expect(kept).toEqual([0]);
  });
});

describe("a minute", () => {
  const TOO_MUCH = (seconds: number) => `This app sent too much in a minute. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;

  test("takes six hundred messages of a connection, however they are sent, and no other's with them", async () => {
    const b = await start();
    const [mine, other] = [b.connect(), b.connect({ label: "other" })];
    const fifty = JSON.stringify(Array(50).fill(PING));
    for (let sent = 0; sent < 11; sent++) expect((await post(b, mine.value, fifty)).status).toBe(200);
    for (let sent = 0; sent < 20; sent++) expect((await post(b, mine.value, JSON.stringify(PING))).status).toBe(200);

    // Thirty are left: not enough for fifty, and none of the fifty is answered.
    const refused = await post(b, mine.value, fifty);
    expect(refused.headers.get("retry-after")).toBe("2");
    expect(await why(refused)).toEqual([429, TOO_MUCH(2)]);
    for (let sent = 0; sent < 29; sent++) expect((await post(b, mine.value, JSON.stringify(PING))).status).toBe(200);
    expect(await why(await post(b, mine.value, JSON.stringify(PING)))).toEqual([429, TOO_MUCH(1)]);
    // A stream is asked for with one more, and so is a request that comes to nothing.
    expect((await listens(b, mine.value)).status).toBe(429);
    expect((await post(b, mine.value, "nonsense")).status).toBe(429);
    expect((await post(b, other.value, fifty)).status).toBe(200);

    b.later(1_000);
    for (let sent = 0; sent < 10; sent++) expect((await post(b, mine.value, "nonsense")).status).toBe(400);
    expect((await post(b, mine.value, "nonsense")).status).toBe(429);
    b.later(60_000);
    expect((await post(b, mine.value, fifty)).status).toBe(200);
  });

  test("is used up sooner by what is long, since that takes longer to read: words above all, files a little", async () => {
    const b = await start();
    const [words, files] = [b.connect(), b.connect({ label: "files" })];
    const sent = async (value: string, body: string) => {
      let taken = 0;
      while ((await post(b, value, body)).status === 200) taken += 1;
      return taken;
    };
    // One, and one more for each ten thousand characters.
    expect(await sent(words.value, JSON.stringify({ ...PING, params: { x: "x".repeat(400_000) } }))).toBe(14);
    // One, and one more for each million: these are three.
    const file = JSON.stringify({ ...PING, params: { arguments: { files: [{ name: "a.bin", data: "QUJD".repeat(600_000) }] } } });
    expect(await sent(files.value, file)).toBe(200);
  });

  /** What is left of a new connection's minute after one request that came with its length said, or without. */
  async function leftAfter(b: AppBench, body: string | ReadableStream<Uint8Array>): Promise<[number, number]> {
    const { value } = b.connect();
    const { status } = await post(b, value, body);
    const fifty = JSON.stringify(Array(50).fill(PING));
    for (let sent = 0; sent < 11; sent++) expect((await post(b, value, fifty)).status).toBe(200);
    let left = 550;
    while ((await post(b, value, JSON.stringify(PING))).status === 200) left += 1;
    return [status, left];
  }

  test("is used up by what is refused as well: that was read too", async () => {
    const b = await start();
    const [long, many] = ["x".repeat(2_900_000), `[${Array(99_000).fill("1").join(",")}]`];
    expect(await leftAfter(b, "nonsense")).toEqual([400, 599]);
    // A million more bytes are one more, and so are two thousand names and values.
    expect(await leftAfter(b, long)).toEqual([400, 597]);
    expect(await leftAfter(b, new Blob([long]).stream())).toEqual([400, 597]);
    expect(await leftAfter(b, asks({ message: long }))).toEqual([413, 597]);
    expect(await leftAfter(b, many)).toEqual([400, 550]);
    // Nothing of it is read where it says that it is too long.
    expect(await leftAfter(b, long + long)).toEqual([413, 599]);
  });

  test("with too little of it left for a request, none of that is read, or no more than there is left for", async () => {
    const b = await start();
    const { value } = b.connect();
    const fifty = JSON.stringify(Array(50).fill(PING));
    for (let sent = 0; sent < 11; sent++) await post(b, value, fifty);
    for (let sent = 0; sent < 47; sent++) await post(b, value, JSON.stringify(PING));

    // Three are left, and it says that it takes four. The one it was in any case is gone.
    const says = begun(b, value, { "content-length": "3100000" });
    expect(await why(await says.answer)).toEqual([429, TOO_MUCH(1)]);
    // Two are left: one for its being there, and one for its first million bytes.
    const comes = begun(b, value);
    for (let sent = 0; sent < 19; sent++) await comes.sends(100_000);
    expect((await listens(b, value)).status).toBe(429);
    await comes.sends(100_000);
    expect(await why(await comes.answer)).toEqual([429, TOO_MUCH(1)]);
  });

  test("what a request was refused for is not taken, and is owed still", () => {
    const allowance = new Allowance(() => START);
    const owes = allowance.begun("mine");
    expect([owes(599), owes(700), owes(600), allowance.begun("mine")(1)]).toEqual([null, 10, null, 1]);
  });

  test("a log that says so has one line of it, and names the connection", async () => {
    const b = await start();
    const { id, value } = b.connect();
    const lines: unknown[] = [];
    let open = true;
    cleanup.push(() => (open = false));
    addLogSink((entry) => void (open && entry.component === "web.mcp" && entry.level === "warn" && lines.push([entry.message, entry.data])));
    const fifty = JSON.stringify(Array(50).fill(PING));
    for (let sent = 0; sent < 20; sent++) await post(b, value, fifty);
    expect(lines).toEqual([["a connected app sends more than a minute takes", { token_id: id, label: "zed" }]]);
  });
});

describe("at once", () => {
  const BUSY = [429, "Nouride is reading as much as it can at once. Try again in a few seconds."];

  test("as much of a connection's is read as one request may hold, and twice that of all: a call like any other always has room", async () => {
    // A request holds three megabytes here.
    const b = await start();
    const [mine, other, third] = [b.connect(), b.connect({ label: "other" }), b.connect({ label: "third" })];
    const calls = async () => Promise.all([mine, other, third].map(async ({ value }) => (await post(b, value, JSON.stringify(PING))).status));
    const first = begun(b, mine.value);
    await first.sends(2_500_000);
    const second = begun(b, mine.value);
    await second.sends(1_000_000);
    await second.sends(1);
    const refused = await second.answer;
    expect(refused.headers.get("retry-after")).toBe("5");
    expect(await why(refused)).toEqual(BUSY);
    expect(await calls()).toEqual([200, 200, 200]);

    const beside = begun(b, other.value);
    await beside.sends(2_500_000);
    const over = begun(b, third.value);
    await over.sends(1_500_000);
    expect(await why(await over.answer)).toEqual(BUSY);
    expect(await calls()).toEqual([200, 200, 200]);

    // Read whole or left by its sender, it is held no more.
    expect(await first.ends()).toBe(400);
    const again = begun(b, mine.value);
    await again.sends(2_500_000);
    expect(await beside.leaves()).toBe(400);
    const now = begun(b, third.value);
    await now.sends(2_500_000);
    expect([await again.ends(), await now.ends()]).toEqual([400, 400]);
  });

  test("small ones have twice the room, and no more than that", async () => {
    const b = await start();
    const { value } = b.connect();
    const small = Array.from({ length: 6 }, () => begun(b, value));
    for (const one of small) await one.sends(1_000_000);
    const over = begun(b, value);
    await over.sends(400_000);
    expect(await why(await over.answer)).toEqual(BUSY);
    expect(await Promise.all(small.map((one) => one.ends()))).toEqual(Array(6).fill(400));
    expect((await post(b, value, JSON.stringify(PING))).status).toBe(200);
  });

  test("one that says how long it is has its room from the start, or is refused with nothing of it read", async () => {
    const b = await start();
    const { value } = b.connect();
    const first = begun(b, value, { "content-length": "2500000" });
    await first.sends(10);
    expect(await why(await begun(b, value, { "content-length": "1500000" }).answer)).toEqual(BUSY);
    expect(await first.leaves()).toBe(400);
    const second = begun(b, value, { "content-length": "1500000" });
    await second.sends(10);
    expect(await second.ends()).toBe(400);
  });
});
