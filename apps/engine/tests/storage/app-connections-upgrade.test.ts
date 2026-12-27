/**
 * Migration 120 (`app` and `name` on `mcp_tokens`) on a database as the release before it left it (schema 119): every
 * key comes through as it was, still opens the door with the scopes it had, and is listed under the name it was made
 * with. A key made from then on without a name takes the one its app gives.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, sha256Text } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { McpTokenStore } from "@/modules/mcp-server/tokens.store.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

describe("upgrading a database from before a key named the app it is for", () => {
  test("keeps every key as it was, working, under the name it was made with", async () => {
    const dir = tempDir("app-connections-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 119));
    expect(old.userVersion()).toBe(119);
    // Rows as that release wrote them: one in use, one with no end, one taken back.
    const insert = old.prepare("INSERT INTO mcp_tokens (id, token_hash, person, agents, scopes, label, created_at, last_used_at, revoked_at, expires_at) VALUES (?, ?, 'mira', ?, ?, ?, ?, ?, ?, ?)");
    insert.run("aaaaaaaaaaaa", sha256Text("nmcp_one"), "nova,kelana", "memory personas", "claude_code", 1_000, 2_000, null, 9_000);
    insert.run("bbbbbbbbbbbb", sha256Text("nmcp_two"), "nova", "memory:write", "zed", 1_001, null, null, null);
    insert.run("cccccccccccc", sha256Text("nmcp_three"), "nova", "memory", "codex", 1_002, null, 3_000, null);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM mcp_tokens ORDER BY created_at").all();
    expect(before.every((row) => !("app" in row) && !("name" in row))).toBe(true);
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(db.userVersion()).toBe(MIGRATIONS.at(-1)!.version);
      expect(MIGRATIONS.find((one) => one.version === 120)?.name).toBe("120_app_connections.sql");
      const rows = db.prepare<Record<string, unknown>>("SELECT * FROM mcp_tokens ORDER BY created_at").all();
      // Every column that was there holds what it held. Columns of later migrations are those migrations' own to test.
      expect(rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => column in before[0]!)))).toEqual(before);
      expect(rows.map((row) => [row.app, row.name])).toEqual([[null, "claude_code"], [null, "zed"], [null, "codex"]]);

      const tokens = new McpTokenStore(db);
      expect(tokens.use("nmcp_one", 5_000)).toMatchObject({ id: "aaaaaaaaaaaa", person: "mira", agents: ["nova", "kelana"], scopes: ["memory", "personas"], label: "claude_code", name: "claude_code" });
      expect(tokens.use("nmcp_one", 9_000)).toBeNull();
      expect(tokens.use("nmcp_two", 9_000)).toMatchObject({ scopes: ["memory:write"], expiresAt: null });
      expect(tokens.use("nmcp_three", 5_000)).toBeNull();
      // A name from before is a person's: an app does not put its own over it.
      tokens.named("aaaaaaaaaaaa", "Something else", "something_else");
      expect(tokens.nameOf("aaaaaaaaaaaa")).toBe("claude_code");

      const { token } = tokens.create({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "app", app: "other", now: 10_000, expiresAt: null });
      expect([token.app, token.name, tokens.nameOf(token.id)]).toEqual(["other", null, "New app"]);
      tokens.named(token.id, "Zed", "zed");
      expect(tokens.nameOf(token.id)).toBe("Zed");
    } finally {
      db.close();
    }
  });
});
