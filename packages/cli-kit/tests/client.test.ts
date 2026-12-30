/**
 * The client a command is handed: which token it takes, and how it sends files.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serveHttp } from "@nouride/runtime";
import { connectTo } from "@nouride/cli-kit";

const VARIABLES = ["NOURIDE_URL", "NOURIDE_TOKEN"] as const;
let before: (string | undefined)[] = [];
const cleanup: (() => unknown)[] = [];
beforeEach(() => {
  before = VARIABLES.map((name) => process.env[name]);
});
afterEach(async () => {
  VARIABLES.forEach((name, index) => (before[index] === undefined ? delete process.env[name] : (process.env[name] = before[index])));
  for (const undo of cleanup.splice(0)) await undo();
});

describe("the token", () => {
  test("a connected app's key is no command's: said before the daemon is looked for, and the key not repeated", async () => {
    process.env.NOURIDE_TOKEN = "nmcp_0123456789abcdef";
    let looked = false;
    const error = (await connectTo(async () => ((looked = true), Promise.reject(new Error("no config"))), { soft: true }).catch((err: unknown) => err)) as Error & { hint: string };
    expect(error.message).toBe("$NOURIDE_TOKEN holds the key of a connected app, which opens nothing here.");
    expect(error.hint).toBe("Only `nouride acp` takes one. Unset it to ask this machine's own daemon.");
    expect(looked).toBe(false);
  });
});

describe("a request", () => {
  test("sends a form as a form, with the files in it, and anything else as JSON", async () => {
    const got: { type: string; said: unknown }[] = [];
    const server = serveHttp({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async (request) => {
        const type = request.headers.get("content-type") ?? "";
        const said = type.startsWith("multipart/form-data") ? await Promise.all((await request.formData()).getAll("files").map(async (one) => [(one as File).name, await (one as File).text()])) : await request.text();
        got.push({ type: type.split(";")[0]!, said });
        return Response.json({ ok: true });
      },
    });
    cleanup.push(() => server.stop(true));
    process.env.NOURIDE_URL = `http://127.0.0.1:${server.port}`;
    process.env.NOURIDE_TOKEN = "a-control-token";
    const client = await connectTo(async () => ({ port: 0, dataDir: "/nowhere", install: "test", controlEnabled: true, startHint: () => "" }), { soft: true });
    const form = new FormData();
    form.append("files", new File(["# Senin"], "catatan harian.md", { type: "text/markdown" }));
    await client.softPost("/chat/upload", form);
    await client.softPost("/message", { text: "hello" });
    await client.softPost("/stop");
    expect(got).toEqual([
      { type: "multipart/form-data", said: [["catatan harian.md", "# Senin"]] },
      { type: "application/json", said: '{"text":"hello"}' },
      { type: "", said: "" },
    ]);
  });
});

describe("a request answered when the work is done", () => {
  test("is waited for however long it takes, and no other request is", async () => {
    const server = serveHttp({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => Response.json({ replies: ["the answer"] }),
    });
    cleanup.push(() => server.stop(true));
    process.env.NOURIDE_URL = `http://127.0.0.1:${server.port}`;
    process.env.NOURIDE_TOKEN = "a-control-token";
    const client = await connectTo(async () => ({ port: 0, dataDir: "/nowhere", install: "test", controlEnabled: true, startHint: () => "" }), { soft: true });
    // `fetch`'s own limit is minutes long: what it is told is what can be seen of it here.
    const asked = spyOn(globalThis, "fetch");
    cleanup.push(() => asked.mockRestore());
    expect(await client.softPost<{ replies: string[] }>("/message", { text: "hello" }, { wait: true })).toEqual({ replies: ["the answer"] });
    await client.softPost("/stop");
    expect(asked.mock.calls.map(([, init]) => (init as { timeout?: boolean }).timeout)).toEqual([false, undefined]);
  });
});

describe("whose daemon answers", () => {
  test("is asked again after a refusal, once for requests made at once, and no more once it is this install's", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "client-refusal-"));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    writeFileSync(join(dataDir, ".control-token"), "a-control-token");
    let looked = 0;
    const daemon = (port: number) =>
      serveHttp({
        port,
        hostname: "127.0.0.1",
        fetch: (request) => {
          if (new URL(request.url).pathname === "/health") looked++;
          return Response.json({ install: "test", ok: true });
        },
      });
    const first = daemon(0);
    const port = first.port;
    await first.stop(true);
    delete process.env.NOURIDE_TOKEN;
    process.env.NOURIDE_URL = `http://127.0.0.1:${port}`;
    const client = await connectTo(async () => ({ port, dataDir, install: "test", controlEnabled: true, startHint: () => "" }), { soft: true });
    await expect(client.softPost("/stop")).rejects.toThrow("Cannot reach the daemon");

    const up = daemon(port);
    cleanup.push(() => up.stop(true));
    await Promise.all([client.softPost("/stop"), client.softPost("/stop")]);
    await client.softPost("/stop");
    expect(looked).toBe(1);
  });
});
