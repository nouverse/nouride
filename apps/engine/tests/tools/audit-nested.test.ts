import { tmpdir } from "node:os";
import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";

const TMP = tmpdir();
const TOKEN = `ghp_${"a1B2c3D4e5".repeat(4)}`;

async function recorded(args: Record<string, unknown>): Promise<string> {
  const rows: unknown[] = [];
  const tools = createBuiltinTools({ security: DEFAULT_CONFIG.security, audit: { record: (entry: unknown) => void rows.push(entry) } as never });
  const ctx = { agentId: "nix", senderId: "u1", gatewayId: "telegram", chatId: "c1", turnId: "t1", callId: "call1", workspaceRoots: [TMP], workspaceReadOnlyRoots: [] } as never;
  // The call itself fails in this bare context: its row is written all the same.
  await tools.get("edit")!.execute(args, ctx);
  expect(rows).toHaveLength(1);
  return JSON.stringify(rows);
}

describe("a credential inside a nested argument, in the audit log", () => {
  test("is redacted inside a list of objects and an object in an object", async () => {
    const row = await recorded({ path: "missing.env", edits: [{ old_string: "A=", new_string: `A=${TOKEN}` }], extra: { headers: [[{ Authorization: TOKEN }]] } });
    expect(row).not.toContain(TOKEN);
    expect(row).toContain("A=[redacted:");
    expect(row).toContain("old_string");
  });

  test("a `stdin` at any depth is not recorded", async () => {
    const row = await recorded({ path: "missing.env", edits: [{ stdin: "hunter2-plain-words" }] });
    expect(row).not.toContain("hunter2-plain-words");
    expect(row).toContain("[not recorded]");
  });

  test("a value nested too deep or in itself is cut there, and the row is still written", async () => {
    let deep: unknown = TOKEN;
    for (let i = 0; i < 100_000; i += 1) deep = [deep];
    const loop: Record<string, unknown> = { note: "kept" };
    loop.self = loop;
    loop.again = [loop, loop];
    const row = await recorded({ path: "missing.env", deep, loop });
    expect(row).not.toContain(TOKEN);
    expect(row).toContain('"note":"kept"');
  });
});
