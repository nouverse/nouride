/** `nouride mcp-server token list`: each app that may come in, by the name it goes by, and what it may do. */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { mcpServerCommand } from "../src/commands/mcp-server.ts";

const TOKEN = { person: "mira", agents: ["nova", "kelana"], scopes: ["agents"], label: "app", lastUsedAt: null, expiresAt: null };

async function printed(tokens: object[]): Promise<string[]> {
  const lines: string[] = [];
  const log = spyOn(console, "log").mockImplementation((line: string) => void lines.push(String(line ?? "").replace(/\u001b\[[0-9;]*m/g, "")));
  try {
    await mcpServerCommand({ get: async () => ({ enabled: true, tokens }) } as unknown as Client, ["token", "list"]);
  } finally {
    log.mockRestore();
  }
  return lines;
}

test("by the name it was given or gave itself; before either, and from a daemon that keeps none, by its label", async () => {
  const lines = await printed([
    { ...TOKEN, id: "mct_1", name: "Claude Code", label: "claude_code" },
    { ...TOKEN, id: "mct_2", name: null },
    { ...TOKEN, id: "mct_3", label: "zed" },
    { ...TOKEN, id: "mct_4", name: "ChatGPT", signsIn: true },
    { ...TOKEN, id: "mct_5", name: "Zed", signsIn: false },
  ]);
  expect(lines).toEqual([
    "mct_1  Claude Code  mira → nova, kelana  agents · never used · never expires",
    "mct_2  app  mira → nova, kelana  agents · never used · never expires",
    "mct_3  zed  mira → nova, kelana  agents · never used · never expires",
    // No key was ever shown for it, so there is none to look for.
    "mct_4  ChatGPT  mira → nova, kelana  agents · signs in by itself · never used · never expires",
    "mct_5  Zed  mira → nova, kelana  agents · never used · never expires",
  ]);
});
