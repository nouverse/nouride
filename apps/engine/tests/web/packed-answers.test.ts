/**
 * The control API's longer answers go packed to whoever takes them so (`web/control/packed.ts`): the same words, a
 * fraction of the size, and everything that is not a route's own words as it was.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { gunzipText } from "@nouride/runtime";
import type { ChatOpenPayload } from "@nouride/wire";
import { marked, markOf } from "@/modules/web/control/marks.ts";
import { packed } from "@/modules/web/control/packed.ts";
import { wholeInstall } from "../contracts/dashboard-wire/install.ts";

const LONG = { rows: Array.from({ length: 200 }, (_, n) => `row ${n}`) };
const TAKES = { "accept-encoding": "gzip, deflate, br, zstd" };

const app = new Hono();
app.use("*", packed);
app.use("*", marked);
app.get("/long", (c) => c.json(LONG));
app.get("/short", (c) => c.json({ rows: [] }));
app.get("/varied", (c) => c.json(LONG, 200, { vary: "origin", "content-length": String(JSON.stringify(LONG).length) }));
app.get("/refused", (c) => c.json({ error: "no".repeat(1_000) }, 403));
app.post("/long", (c) => c.json(LONG, 201));
app.get("/kept.json", () => new Response(JSON.stringify(LONG), { headers: { "content-type": "application/json", "accept-ranges": "bytes" } }));
app.get("/packed.json", () => new Response("gzip of its own", { headers: { "content-type": "application/json", "content-encoding": "gzip" } }));
app.get("/page", (c) => c.html("<p>".repeat(1_000)));
app.get("/nothing", () => new Response(null, { status: 204, headers: { "content-type": "application/json" } }));
app.get("/stream", () => new Response(new ReadableStream({ start: (to) => to.enqueue(new TextEncoder().encode(`data: ${"x".repeat(4_000)}\n\n`)) }), { headers: { "content-type": "text/event-stream" } }));

const words = async (answer: Response) => gunzipText(new Uint8Array(await answer.arrayBuffer()));

describe("a long answer", () => {
  test("goes packed to one that takes gzip: the same words and the same mark, a fraction of the size", async () => {
    const [plain, answer] = [await app.request("/long"), await app.request("/long", { headers: TAKES })];
    expect(answer.headers.get("content-encoding")).toBe("gzip");
    expect(answer.headers.get("content-type")).toBe(plain.headers.get("content-type"));
    expect(answer.headers.get("x-nouride-mark")).toBe(markOf("/long", JSON.stringify(LONG)));
    const bytes = new Uint8Array(await answer.arrayBuffer());
    const text = await plain.text();
    expect(gunzipText(bytes)).toBe(text);
    expect(bytes.length).toBeLessThan(text.length / 3);
  });

  test.each([[undefined], ["identity"], ["br"], ["gzip;q=0, *"]])("goes as it is to one that says %p", async (says) => {
    const answer = await app.request("/long", { headers: says ? { "accept-encoding": says } : {} });
    expect(answer.headers.get("content-encoding")).toBeNull();
    expect(await answer.json()).toEqual(LONG);
  });

  test("is two answers to a cache in front, whichever of them is sent", async () => {
    for (const headers of [{}, TAKES]) expect((await app.request("/long", { headers })).headers.get("vary")).toBe("accept-encoding");
    const answer = await app.request("/varied", { headers: TAKES });
    expect(answer.headers.get("vary")).toBe("origin, accept-encoding");
    // The length it had as words is not its length packed.
    expect(answer.headers.get("content-length")).toBeNull();
    expect(JSON.parse(await words(answer))).toEqual(LONG);
  });

  test("is packed whatever it answers: a refusal, and what came of a change", async () => {
    const refused = await app.request("/refused", { headers: TAKES });
    expect({ status: refused.status, coding: refused.headers.get("content-encoding") }).toEqual({ status: 403, coding: "gzip" });
    expect(JSON.parse(await words(refused))).toEqual({ error: "no".repeat(1_000) });
    const made = await app.request("/long", { method: "POST", headers: TAKES });
    expect({ status: made.status, coding: made.headers.get("content-encoding") }).toEqual({ status: 201, coding: "gzip" });
  });
});

describe("goes as it is", () => {
  test("a short answer", async () => {
    const answer = await app.request("/short", { headers: TAKES });
    expect([answer.headers.get("content-encoding"), answer.headers.get("vary")]).toEqual([null, null]);
    expect(await answer.json()).toEqual({ rows: [] });
  });

  test("the event stream, which is not waited for either", async () => {
    const answer = await app.request("/stream", { headers: TAKES });
    expect(answer.headers.get("content-encoding")).toBeNull();
    const reader = answer.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toStartWith("data: xxx");
    await reader.cancel();
  });

  test("a file somebody keeps, one packed already, a page, and an answer with nothing in it", async () => {
    for (const [path, status] of [["/kept.json", 200], ["/page", 200], ["/nothing", 204]] as const) {
      const answer = await app.request(path, { headers: TAKES });
      expect({ path, status: answer.status, coding: answer.headers.get("content-encoding") }).toEqual({ path, status, coding: null });
    }
    expect(await (await app.request("/packed.json", { headers: TAKES })).text()).toBe("gzip of its own");
  });
});

describe("the daemon's own routes", () => {
  let install: Awaited<ReturnType<typeof wholeInstall>>;
  beforeAll(async () => {
    install = await wholeInstall();
  });
  afterAll(() => install.close());

  test("an opening of a page of Chats is packed once: what is in it is words", async () => {
    const answer = await install.request(`/chat/open?session=${install.asked.session}`, undefined, TAKES);
    expect(answer.headers.get("content-encoding")).toBe("gzip");
    const { parts } = JSON.parse(await words(answer)) as ChatOpenPayload;
    expect(parts.transcript).toMatchObject({ status: 200, data: { turns: [{ prompt: "is the disk full?" }] } });
  });

  test("the graph of what is remembered, which had its own way of it, goes as the others do", async () => {
    const [plain, answer] = [await install.request("/memory/graph"), await install.request("/memory/graph", undefined, TAKES)];
    expect(answer.headers.get("content-encoding")).toBe("gzip");
    expect(answer.headers.get("x-nouride-mark")).toBe(plain.headers.get("x-nouride-mark")!);
    expect(JSON.parse(await words(answer))).toEqual(await plain.json());
  });

  test("somebody not signed in is refused as before", async () => {
    const answer = await install.request("/chat-list", null, TAKES);
    expect(answer.status).toBe(401);
    expect(Object.keys((await answer.json()) as object)).toContain("error");
  });
});
