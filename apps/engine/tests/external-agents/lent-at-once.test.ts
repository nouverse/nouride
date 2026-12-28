/**
 * How much of what agents' own CLIs send is read at once (`/mcp/agent`): as much of one agent's as a request may hold, so
 * that requests which are never finished leave the daemon its memory, and no agent keeps another from its tools.
 */

import { expect, test } from "bun:test";
import { Hono } from "hono";
import type { Session } from "@/modules/external-agents/lent-tools.ts";
import { mountAgentMcp } from "@/modules/web/mcp/agent.ts";
import { unfinished } from "../mcp-server/unfinished.ts";

const HERE = { peerAddress: "127.0.0.1" };

test("one that is still coming has its room, a second as long waits, and a call beside them is answered", async () => {
  const door = new Hono();
  // A request holds three megabytes here.
  mountAgentMcp(door, { config: { attachments: { maxSizeMb: 1 } }, lent: { resolve: (token) => ({ agentId: token }) as unknown as Session, listed: () => [], call: async () => ({ content: "", isError: false }) }, version: "test" });
  const begun = (agent: string, says: number) => unfinished(door, "/mcp/agent", { authorization: `Bearer ${agent}`, "content-length": String(says) }, HERE);
  const pings = async (agent: string) => (await door.request("/mcp/agent", { method: "POST", headers: { authorization: `Bearer ${agent}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) }, HERE)).status;

  const first = begun("coder", 2_500_000);
  await first.sends(2_500_000);
  const second = await begun("coder", 1_500_000).answer;
  expect([second.status, ((await second.json()) as { error: { message: string } }).error.message]).toEqual([429, "Nouride is reading as much as it can at once. Try again in a few seconds."]);
  expect([await pings("coder"), await pings("writer")]).toEqual([200, 200]);
  const other = begun("writer", 2_500_000);
  await other.sends(2_500_000);
  expect([await first.ends(), await other.ends()]).toEqual([400, 400]);
  expect(await begun("coder", 1_500_000).leaves()).toBe(400);
});
