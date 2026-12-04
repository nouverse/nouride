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
import { lentToolNamed } from "@/modules/external-agents/permission.ts";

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

  /**
   * Antigravity keeps one connection per server name in its process, and a second conversation's `nouride` became
   * `nouride_<a suffix of its own>`, a different one in each process: on the box `mcp_nouride_06d8ce6a_ask_agent`,
   * `mcp_nouride_408b0ea5_nouride` and `mcp_nouride_4354aa04_nouride`, each called from a session's history after it
   * was loaded where its server had another name, refused as an unknown tool.
   */
  test("a CLI that shares its servers among its sessions gets one named for each conversation, the same after a restart", () => {
    const dir = folder();
    const life = () => new ExternalAgents({ workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} }, mcpUrl: () => "http://127.0.0.1:18254/mcp/agent", lentKey: () => lentToolsKey(dir) });
    const shared = { row: { id: "antigravity", name: "Antigravity", mcpHttp: true, mcpSharedServers: true } as CliRow, info: undefined } as unknown as CliConnection;
    const [first, second] = [life(), life()];
    const named = (agents: ExternalAgents, agent: string, key: string) => agents.mcpServers(agent, key, shared)[0]!.name;
    expect(named(first, "nouva", "telegram:nouva|8142")).toMatch(/^nouride_[0-9a-f]{8}$/);
    expect(named(second, "nouva", "telegram:nouva|8142")).toBe(named(first, "nouva", "telegram:nouva|8142"));
    const others = [named(first, "nouva", "telegram:nouva|-100"), named(first, "nouva", "telegram:nouva|8142|asked"), named(first, "nox", "telegram:nouva|8142")];
    expect(new Set([named(first, "nouva", "telegram:nouva|8142"), ...others]).size).toBe(4);
    // What it calls them by reads as Nouride's own tool.
    expect(lentToolNamed(`mcp_${named(first, "nouva", "telegram:nouva|8142")}_ask_agent`)).toBe("ask_agent");
    // A CLI whose every session has its own connection keeps the plain name its instructions are written for.
    const own = { row: { id: "claude-code", name: "Claude Code", mcpHttp: true } as CliRow, info: undefined } as unknown as CliConnection;
    expect(first.mcpServers("nouva", "telegram:nouva|8142", own)[0]!.name).toBe("nouride");
  });
});
