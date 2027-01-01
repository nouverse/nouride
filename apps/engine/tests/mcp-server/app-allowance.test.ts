/**
 * How much a connected app may send with one request, in a minute and at once, through `/mcp` as an app reaches it: a
 * request that would keep the daemon from everything else is refused before anything in it is done, and says how to send it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { Hono } from "hono";
import { LONGEST_REQUEST } from "@nouride/runtime";
import { addLogSink } from "@nouride/shared";
import { Allowance, costOf, LONGEST_WORDS } from "@/modules/web/mcp/allowance.ts";
import { longestRequest, readRequest } from "@/modules/web/mcp/rpc.ts";
import { eventually } from "../helpers.ts";
import { type AppBench, appBench } from "./app-bench.ts";
import { listens } from "./app-listener.ts";
import { unfinished } from "./unfinished.ts";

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
const callsMade = (b: AppBench) => (b.audit.flush(), b.audit.recent(500).filter(({ action }) => action === "mcp_call").length);
/** How many bytes each file has that came in with a message. */
const filesTaken = (b: AppBench) =>
  readdirSync(join(b.bench.dataDir, "uploads"), { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => statSync(join(one.parentPath, one.name)).size)
    .sort((a, z) => a - z);
const asks = (more: object) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "agent_ask", arguments: { agent: "nova", message: "Read it", wait: 0, ...more } } });

/** One request of a connection's that is still coming. `says`: how long it is by its own word. */
const begun = (b: AppBench, value: string, says?: number) => unfinished(b.door, "/mcp", { authorization: `Bearer ${value}`, ...(says === undefined ? {} : { "content-length": String(says) }) });

/** The warnings of this address from here on, each with what it names. */
function warnings(): unknown[] {
  const lines: unknown[] = [];
  let open = true;
  cleanup.push(() => (open = false));
  addLogSink((entry) => void (open && entry.component === "web.mcp" && entry.level === "warn" && lines.push([entry.message, entry.data])));
  return lines;
}

/** What `readRequest` makes of a body that comes in these pieces, for an install where one may be `longest` bytes. `left`: its sender was told to stop. */
async function reading(pieces: readonly string[], longest = 1024 * 1024): Promise<{ status: number; messages?: number; why?: string; read: number; left: boolean }> {
  let [read, stopped] = [0, false];
  const app = new Hono().post("/", async (c) => {
    const asked = await readRequest(c, { bytes: longest, instead: "Send less." });
    return asked instanceof Response ? asked : c.json({ messages: asked.messages.length });
  });
  const toCome = [...pieces];
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const piece = toCome.shift();
        if (piece === undefined) return controller.close();
        read += 1;
        controller.enqueue(new TextEncoder().encode(piece));
      },
      cancel: () => void (stopped = true),
    },
    { highWaterMark: 0 },
  );
  const response = await app.request("/", { method: "POST", body, duplex: "half" } as RequestInit);
  const said = (await response.json()) as { messages?: number; error?: { message: string } };
  return { status: response.status, ...(said.messages === undefined ? {} : { messages: said.messages }), ...(said.error ? { why: said.error.message } : {}), read, left: stopped };
}

describe("one request", () => {
  test("holds fifty messages, and one with more does none of them", async () => {
    const b = await start();
    const { value } = b.connect();
    const lists = (many: number) => JSON.stringify(Array.from({ length: many }, (_, id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "conversations_list", arguments: {} } })));

    const refused = await post(b, value, lists(51));
    expect(await why(refused)).toEqual([400, "A request holds 50 messages at most, and this one has 51. Send them in several."]);
    expect(callsMade(b)).toBe(0);

    const answered = (await (await post(b, value, lists(50))).json()) as { id: number; result: object }[];
    expect(answered.map(({ id, result }) => [id, "content" in result])).toEqual(Array.from({ length: 50 }, (_, id) => [id, true]));
    expect(callsMade(b)).toBe(50);
  });

  test("is as long as a file may be here in base64, and one that is longer is not read, whatever it says of itself", async () => {
    // A megabyte of a file is a third more in base64; the rest is for what goes around it. The server takes no more than so much.
    expect([1, 50, 95, 450].map((mb) => longestRequest(mb).bytes)).toEqual([3 * 1024 * 1024, 68 * 1024 * 1024, 128 * 1024 * 1024, LONGEST_REQUEST]);
    const b = await start([{ text: "Read." }]);
    const { value } = b.connect();
    const words = "A request holds 3.0MB at most, files in base64 included. Send this in parts, or a file by its address (`url`).";
    const long = asks({ files: [{ name: "a.bin", data: "QUJD".repeat(800_000) }] });
    expect(long.length).toBeGreaterThan(3 * 1024 * 1024);

    expect(await why(await post(b, value, long))).toEqual([413, words]);
    // In pieces, with no length said before.
    const pieces = new Blob([long]).stream();
    expect(await why(await post(b, value, pieces))).toEqual([413, words]);
    expect(callsMade(b)).toBe(0);

    const whole = await b.call(value, "agent_ask", { agent: "nova", message: "Read it", files: [{ name: "a.bin", data: "QUJD".repeat(300_000) }], wait: 5 });
    expect(whole.data).toMatchObject({ state: "done", reply: "Read." });
    expect(filesTaken(b)).toEqual([900_000]);
  });

  test("is let go of where it is over, with the rest of it never read", async () => {
    const piece = `"${"x".repeat(1_000)}",`;
    const long = await reading(["[", ...Array.from({ length: 100 }, () => piece)], 10_000);
    expect(long).toMatchObject({ left: true, status: 413, why: "A request holds 10KB at most, files in base64 included. Send less." });
    expect(long.read).toBeLessThan(15);
    const full = await reading(["[", ...Array.from({ length: 100 }, () => "{},".repeat(10_000))], 50 * 1024 * 1024);
    expect(full).toMatchObject({ left: true, status: 413, why: "A request holds 100000 values at most. Send this in parts." });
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
    expect(callsMade(b)).toBe(0);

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
    expect(callsMade(b)).toBe(0);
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

  /** What is left of a connection's minute, of which it has used little yet. It is used up by this. */
  async function left(b: AppBench, value: string): Promise<number> {
    const fifty = JSON.stringify(Array(50).fill(PING));
    for (let sent = 0; sent < 11; sent++) expect((await post(b, value, fifty)).status).toBe(200);
    let left = 550;
    while ((await post(b, value, JSON.stringify(PING))).status === 200) left += 1;
    return left;
  }

  /** The same of a new connection's after one request that came with its length said, or without. */
  async function leftAfter(b: AppBench, body: string | ReadableStream<Uint8Array>): Promise<[number, number]> {
    const { value } = b.connect();
    const { status } = await post(b, value, body);
    return [status, await left(b, value)];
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

  test("is not used up by what a request only says it is: that is taken as it comes, and one that finds no room costs one", async () => {
    const b = await start();
    const { value } = b.connect();
    const first = begun(b, value, 3_100_000);
    await first.sends(1_500_000);
    for (let tried = 0; tried < 5; tried++) expect((await begun(b, value, 3_100_000).answer).status).toBe(429);
    // Two for the first, of which half came, and one for each that was turned away.
    expect(await first.leaves()).toBe(400);
    expect(await left(b, value)).toBe(593);
  });

  test("is enough for the longest request there may be, with as much in it as one may hold", () => {
    const all = costOf({ bytes: longestRequest(10_000).bytes, parts: 100_000 }, 50, LONGEST_WORDS);
    expect(all).toBe(284);
    expect(new Allowance(() => START).begun("mine")(all)).toBeNull();
  });

  test("with too little of it left for a request, none of that is read, or no more than there is left for", async () => {
    const b = await start();
    const { value } = b.connect();
    const fifty = JSON.stringify(Array(50).fill(PING));
    for (let sent = 0; sent < 11; sent++) await post(b, value, fifty);
    for (let sent = 0; sent < 47; sent++) await post(b, value, JSON.stringify(PING));

    // Three are left, and it says that it takes four. The one it was in any case is gone.
    const says = begun(b, value, 3_100_000);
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
    // What it will owe by its own word is asked for and not taken.
    const [two, three] = [allowance.begun("other"), allowance.begun("other")];
    expect([two(1, 601), two(1, 600), three(1, 599), three(1, 600), three(599), two(1)]).toEqual([1, null, null, 1, null, null]);
  });

  test("a log that says so has one line of it, and names the connection", async () => {
    const b = await start();
    const { id, value } = b.connect();
    const lines = warnings();
    const fifty = JSON.stringify(Array(50).fill(PING));
    for (let sent = 0; sent < 20; sent++) await post(b, value, fifty);
    expect(lines).toEqual([["a connected app sends more than a minute takes", { token_id: id, label: "zed" }]]);
  });
});

describe("at once", () => {
  const BUSY = [429, "Nouride is reading as much as it can at once. Try again in a few seconds."];
  const [HALF, MOST] = [1_500_000, 2_500_000];

  /** A daemon with three connections to it, where a request holds three megabytes: all of them together six, and six more in small ones. */
  async function three() {
    const b = await start();
    const [mine, other, third] = [b.connect({ label: "mine" }), b.connect({ label: "other" }), b.connect({ label: "third" })];
    return { b, mine, other, third, calls: async () => Promise.all([mine, other, third].map(async ({ value }) => (await post(b, value, JSON.stringify(PING))).status)) };
  }

  test("as much of a connection's is read as one request may hold, and twice that of all: a call like any other always has room", async () => {
    const { b, mine, other, third, calls } = await three();
    const first = begun(b, mine.value);
    await first.sends(MOST);
    const second = begun(b, mine.value);
    await second.sends(1_000_000);
    await second.sends(1);
    const refused = await second.answer;
    expect(refused.headers.get("retry-after")).toBe("5");
    expect(await why(refused)).toEqual(BUSY);
    expect(await calls()).toEqual([200, 200, 200]);

    const beside = begun(b, other.value);
    await beside.sends(MOST);
    // Two of them have more there than a third of it, and this one has not: one of the two makes room.
    const over = begun(b, third.value);
    await over.sends(HALF);
    expect(await why(await first.answer)).toEqual(BUSY);
    expect([beside.letGo(), over.letGo()]).toEqual([false, false]);
    expect(await calls()).toEqual([200, 200, 200]);

    // Read whole or left by its sender, it is held no more.
    expect(await beside.ends()).toBe(400);
    const again = begun(b, mine.value);
    await again.sends(MOST);
    expect(await over.leaves()).toBe(400);
    const now = begun(b, third.value);
    await now.sends(MOST);
    expect([await again.ends(), await now.ends()]).toEqual([400, 400]);
  });

  test("a connection waits for its own: one that says how long it is has its room from the start, or none of it is read", async () => {
    const { b, mine } = await three();
    const first = begun(b, mine.value, MOST);
    await first.sends(10);
    expect(await why(await begun(b, mine.value, HALF).answer)).toEqual(BUSY);
    // However long the first has been coming.
    b.later(30_000);
    expect(await why(await begun(b, mine.value, HALF).answer)).toEqual(BUSY);
    expect(await first.leaves()).toBe(400);
    const second = begun(b, mine.value, HALF);
    await second.sends(10);
    expect(await second.ends()).toBe(400);
  });

  test("requests that say they are long and never come keep nobody else out: neither a file nor a call", async () => {
    const { b, mine, other, third, calls } = await three();
    const open = [];
    for (const { value } of [mine, other]) {
      for (const says of [999_999, 999_999, 999_999, 3_100_000]) open.push(begun(b, value, says));
      expect(await why(await begun(b, value, 999_999).answer)).toEqual(BUSY);
    }
    for (const one of open) await one.sends(1);
    const file = begun(b, third.value, 3_100_000);
    await file.sends(3_100_000);
    expect(await file.ends()).toBe(400);
    expect(await calls()).toEqual([200, 200, 200]);
    expect(open.map((one) => one.letGo())).toEqual(Array(8).fill(false));
  });

  test("where there is no more, one that stands still is let go of and hears why: never the one that only began", async () => {
    const { b, mine, other, third } = await three();
    const lines = warnings();
    const slow = begun(b, mine.value);
    // Whole as far as it came, and nothing is done on it.
    await slow.says(JSON.stringify({ ...PING, method: "tools/call", params: { name: "conversations_list" } }));
    await slow.sends(MOST);
    b.later(10_000);
    const quick = begun(b, other.value);
    await quick.sends(MOST);
    b.later(2_000);
    const newest = begun(b, third.value);
    await newest.sends(HALF);
    // It waited for more of its own, and sent nothing meanwhile.
    expect(await why(await slow.answer)).toEqual(BUSY);
    expect(callsMade(b)).toBe(0);
    expect([quick.letGo(), newest.letGo()]).toEqual([false, false]);
    expect(lines).toEqual([["a connected app's request found no room: too much is coming at once", { token_id: mine.id, label: "mine", most_of_it: "mine" }]]);

    // It went first, however little it was.
    const again = begun(b, mine.value);
    await again.sends(HALF);
    b.later(60_000);
    await quick.sends(500_000);
    await newest.sends(HALF);
    expect(await why(await again.answer)).toEqual(BUSY);
    expect([await quick.ends(), await newest.ends()]).toEqual([400, 400]);
    // A line for each connection's a minute, however often it finds none.
    for (let tried = 0; tried < 3; tried++) expect((await begun(b, mine.value, 3_100_000).leaves())).toBe(400);
    const held = begun(b, mine.value, 3_100_000);
    await held.sends(1);
    for (let tried = 0; tried < 3; tried++) expect((await begun(b, mine.value, 3_100_000).answer).status).toBe(429);
    expect(lines).toHaveLength(2);
  });

  test("where none does, the slowest is: what came the least in its time, not what began first or is the shortest", async () => {
    const { b, mine, other, third } = await three();
    const lines = warnings();
    const slower = begun(b, other.value);
    for (let sent = 0; sent < 4; sent++) {
      await slower.sends(600_000);
      b.later(4_000);
    }
    const steady = begun(b, mine.value);
    for (let sent = 0; sent < 2; sent++) {
      await steady.sends(1_100_000);
      b.later(2_000);
    }
    await slower.sends(100_000);
    // 2.5 million in 20 seconds, and 2.2 million in 4.
    const newest = begun(b, third.value);
    await newest.sends(MOST);
    expect(await why(await slower.answer)).toEqual(BUSY);
    expect([steady.letGo(), newest.letGo()]).toEqual([false, false]);
    // The log says who held the most of it too.
    await newest.sends(400_000);
    await begun(b, third.value, 1_500_000).answer;
    expect(lines).toEqual([
      ["a connected app's request found no room: too much is coming at once", { token_id: other.id, label: "other", most_of_it: "other" }],
      ["a connected app's request found no room: too much is coming at once", { token_id: third.id, label: "third", most_of_it: "third" }],
    ]);
  });

  test("and never one of a connection that has less there than its part: a file that comes slowly is not kept out by others that come fast", async () => {
    const { b, mine, other, third } = await three();
    const slow = begun(b, mine.value, HALF);
    for (let second = 0; second < 5; second++) {
      await slow.sends(100_000);
      b.later(1_000);
    }
    const fast = [];
    // Each sends as much as it may at once and stops, again and again.
    for (let time = 0; time < 5; time++) {
      for (const { value } of [other, third]) fast.push(begun(b, value));
      for (const one of fast.slice(-2)) await one.sends(2_900_000);
      b.later(1_000);
      await slow.sends(200_000);
      expect(slow.letGo()).toBe(false);
      for (const one of fast) await one.leaves();
    }
    expect(await slow.ends()).toBe(400);
  });

  test("over a real connection, one that is idle hears it as well", async () => {
    const { b, mine, other, third } = await three();
    let [said, sent] = ["", false];
    const asks = `POST /mcp HTTP/1.1\r\nHost: nouride.test\r\nAuthorization: Bearer ${mine.value}\r\nContent-Length: ${MOST}\r\n\r\n${" ".repeat(MOST - 10)}`;
    const socket = connect(Number(new URL(b.url).port), "127.0.0.1", () => socket.write(asks, () => (sent = true)));
    cleanup.push(() => socket.destroy());
    socket.on("data", (piece) => (said += String(piece)));
    await eventually(() => sent && b.tokens.list().some(({ id, lastUsedAt }) => id === mine.id && lastUsedAt !== null));
    b.later(10_000);
    await begun(b, other.value).sends(MOST);
    // What was sent may not have been read yet: only with the last byte of it do they have one more than there is room for.
    await begun(b, third.value).sends(2 * longestRequest(1).bytes - MOST - (MOST - 10) + 1);
    await eventually(() => said !== "");
    expect(said).toStartWith("HTTP/1.1 429 ");
    expect(said).toContain(BUSY[1] as string);
  });

  test("small ones have as much again and no more than that, and are let go of for no file, nor a file for them", async () => {
    const { b, mine, other, third, calls } = await three();
    const small = [mine, other].flatMap(({ value }) => [begun(b, value), begun(b, value), begun(b, value)]);
    for (const one of small) await one.sends(1_000_000);
    const own = begun(b, mine.value);
    await own.sends(400_000);
    expect(await why(await own.answer)).toEqual(BUSY);
    const over = begun(b, third.value);
    await over.sends(400_000);
    // A small one of another's made room for it.
    await eventually(() => small.some((one) => one.letGo()));
    expect(over.letGo()).toBe(false);
    expect(await over.leaves()).toBe(400);
    const left = small.filter((one) => !one.letGo());
    expect(left).toHaveLength(5);
    const back = begun(b, third.value);
    await back.sends(1_000_000);
    small.splice(0, 6, ...left, back);

    b.later(5_000);
    const files = [other, third].map(({ value }) => begun(b, value));
    for (const one of files) await one.sends(MOST);
    b.later(1_000);
    expect(small.map((one) => one.letGo())).toEqual(Array(6).fill(false));
    // One of them gives way now, and one is enough.
    const call = begun(b, third.value);
    await call.sends(400_000);
    await eventually(() => small.some((one) => one.letGo()));
    expect(small.filter((one) => one.letGo())).toHaveLength(1);
    expect([...files, call].map((one) => one.letGo())).toEqual([false, false, false]);
    expect(await calls()).toEqual([200, 200, 200]);
  });
});
