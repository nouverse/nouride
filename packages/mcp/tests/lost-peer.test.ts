/**
 * A call made after the server went away, while the connection to it is being made again or cannot be: it fails at
 * once. It was sent into the transport that was over, which says nothing, and the turn waited out the whole time limit
 * of the call for each one its agent made.
 */

import { expect, test } from "bun:test";
import { serveHttp } from "@nouride/runtime";
import { McpClient } from "../src/client.ts";
import { streamableHttpTransport } from "../src/http.ts";
import { MCP_PROTOCOL_VERSION } from "../src/protocol.ts";
import { stdioTransport } from "../src/stdio.ts";
import { eventually } from "./wait.ts";

const LIMIT_MS = 3_000;

/** A server over HTTP that forgets every session once `forget()` is called, as one that restarted has. */
function forgetful() {
  let known = true;
  const server = serveHttp({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (req.method !== "POST") return new Response(null, { status: 405 });
      const message = (await req.json()) as { id?: number; method: string };
      if (!known) return new Response("no such session", { status: 404 });
      if (message.id === undefined) return new Response(null, { status: 202 });
      const result = message.method === "initialize" ? { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: "forgetful" } } : { content: [{ type: "text", text: "done" }] };
      return Response.json({ jsonrpc: "2.0", id: message.id, result }, { headers: { "mcp-session-id": "one" } });
    },
  });
  return { url: `http://127.0.0.1:${server.port}/mcp`, forget: () => void (known = false), stop: () => server.stop(true) };
}

test("a call to a server that dropped its session fails at once, the ones after it too", async () => {
  const server = forgetful();
  const client = new McpClient({ name: "forgetful", transport: streamableHttpTransport({ url: server.url, timeoutMs: LIMIT_MS }), timeoutMs: LIMIT_MS });
  try {
    await client.connect();
    expect((await client.callTool("probe", {})).text).toBe("done");
    server.forget();
    await expect(client.callTool("probe", {})).rejects.toThrow(/404/);
    expect(client.connected).toBe(false);

    const began = Date.now();
    await expect(client.callTool("probe", {})).rejects.toThrow();
    expect(Date.now() - began).toBeLessThan(LIMIT_MS / 2);
  } finally {
    await client.close();
    await server.stop();
  }
}, 15_000);

test("so does one to a program that exited", async () => {
  const program = `
for await (const line of console) {
  const message = JSON.parse(line);
  if (message.id === undefined) continue;
  if (message.method === "tools/call") process.exit(3);
  console.log(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "${MCP_PROTOCOL_VERSION}", capabilities: { tools: {} }, serverInfo: { name: "brittle" } } }));
}`;
  const client = new McpClient({ name: "brittle", transport: stdioTransport({ command: process.execPath, args: ["-e", program] }), timeoutMs: LIMIT_MS });
  try {
    await client.connect();
    await expect(client.callTool("probe", {})).rejects.toThrow(/exited with code 3/);
    await eventually(() => !client.connected, 5_000, "the program's end");

    const began = Date.now();
    await expect(client.callTool("probe", {})).rejects.toThrow();
    expect(Date.now() - began).toBeLessThan(LIMIT_MS / 2);
  } finally {
    await client.close();
  }
}, 15_000);
