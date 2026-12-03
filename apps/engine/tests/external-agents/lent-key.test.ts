/**
 * The lent tools' tokens are the same for a conversation after a restart. Antigravity names a lent tool by its server's
 * headers: on the live box a conversation resumed after a restart was given a new token, its tools were renamed, it
 * called the old name from its history, was told "unknown tool", and said Nouride's tools were gone.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { CliConnection } from "@/modules/external-agents/connection.ts";
import { LentTools, lentToolsKey } from "@/modules/external-agents/lent-tools.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "lent-key-"));
  dirs.push(dir);
  return dir;
};

describe("the lent tools' key", () => {
  test("made once in the data folder, readable by the daemon's user alone, and read back the same", () => {
    const dir = folder();
    const first = lentToolsKey(dir);
    expect(first.length).toBe(32);
    expect(statSync(join(dir, ".lent-tools-key")).mode & 0o777).toBe(0o600);
    expect(lentToolsKey(dir)).toEqual(first);
    expect([...readFileSync(join(dir, ".lent-tools-key"))]).toEqual([...first]);
  });

  test("on one key, a conversation's token and name are the same in a second life, and each conversation's its own", () => {
    const key = lentToolsKey(folder());
    const before = new LentTools(() => key);
    const after = new LentTools(() => key);
    expect(after.tokenFor("nouva", "telegram:nouva|8142")).toBe(before.tokenFor("nouva", "telegram:nouva|8142"));
    expect(after.conversationFor("nouva", "telegram:nouva|8142")).toBe(before.conversationFor("nouva", "telegram:nouva|8142"));
    expect(after.agentToken("nouva")).toBe(before.agentToken("nouva"));
    expect(after.tokenFor("nouva", "web:dashboard|other")).not.toBe(after.tokenFor("nouva", "telegram:nouva|8142"));
    expect(after.tokenFor("nox", "telegram:nouva|8142")).not.toBe(after.tokenFor("nouva", "telegram:nouva|8142"));
    // The second life knows whose it is, once the session that carries it opened.
    expect(after.resolve(after.tokenFor("nouva", "telegram:nouva|8142"))).toEqual({ agentId: "nouva", key: "telegram:nouva|8142" });
    // Another install's key, another token.
    expect(new LentTools(() => lentToolsKey(folder())).tokenFor("nouva", "telegram:nouva|8142")).not.toBe(before.tokenFor("nouva", "telegram:nouva|8142"));
  });

  test("with no key, a test's, each life's tokens are its own", () => {
    expect(new LentTools().tokenFor("nouva", "k")).not.toBe(new LentTools().tokenFor("nouva", "k"));
  });

  test("the service hands a resumed session the same headers after a restart", () => {
    const dir = folder();
    const life = () =>
      new ExternalAgents({
        workspaceDir: () => dir,
        secretsFor: () => ({}),
        sessions: { load: () => ({}), save: () => {} },
        mcpUrl: () => "http://127.0.0.1:18254/mcp/agent",
        lentKey: () => lentToolsKey(dir),
      });
    const connection = { row: { id: "antigravity", name: "Antigravity", mcpHttp: true } as CliRow, info: undefined } as unknown as CliConnection;
    const before = life().mcpServers("nouva", "telegram:nouva|8142", connection);
    const after = life().mcpServers("nouva", "telegram:nouva|8142", connection);
    expect(before).toHaveLength(1);
    expect(after).toEqual(before);
  });
});
