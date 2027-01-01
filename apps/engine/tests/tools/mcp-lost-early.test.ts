/**
 * A server that goes away between its handshake and the moment its agent's servers are all in: started again, like one
 * lost later. Its agent waits up to ten seconds for a slow one among them, and a loss in that time was told to nobody:
 * the server stayed gone, its tools still offered, until a reload.
 */

import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { McpManager } from "@/modules/tools/mcp.ts";
import { fakeAgent, tempDir } from "../helpers.ts";
import { eventually } from "../wait.ts";

/** Writes each start down, answers, and at its first start exits once its tools were listed. "never" answers nothing. */
const SERVER = `
import { appendFileSync, readFileSync } from "node:fs";
const [starts, how] = process.argv.slice(2);
appendFileSync(starts, "started\\n");
const first = readFileSync(starts, "utf8").split("\\n").length === 2;
for await (const line of console) {
  const message = JSON.parse(line);
  if (message.id === undefined || how === "never") continue;
  const reply = (result) => console.log(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
  if (message.method === "initialize") reply({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "brief", version: "1" } });
  else if (message.method === "tools/list") {
    reply({ tools: [{ name: "probe", description: "here", inputSchema: { type: "object", properties: {} } }] });
    if (first) setTimeout(() => process.exit(0), 50);
  } else reply({ content: [{ type: "text", text: "alive" }] });
}
`;

test("a server lost while its agent still waits for a slow one is started again", async () => {
  const dir = tempDir("mcp-lost-early");
  writeFileSync(join(dir, "server.js"), SERVER);
  const server = (name: string, how: string) => ({ name, transport: "stdio" as const, command: process.execPath, args: [join(dir, "server.js"), join(dir, name), how] });
  const manager = new McpManager({ connectWaitMs: 1_500 });
  try {
    await manager.connectAgent(fakeAgent({ config: { id: "nouva", mcpServers: [server("brief", "answers"), server("slow", "never")] } as never }));
    expect(manager.toolsFor("nouva").has("brief__probe")).toBe(true);
    await eventually(() => manager.status().some((one) => one.server === "brief" && one.connected), 8_000, "the lost server's second start");
    expect(readFileSync(join(dir, "brief"), "utf8")).toBe("started\nstarted\n");
  } finally {
    await manager.close();
    removePath(dir);
  }
}, 20_000);
