/**
 * Migration 120 (`app` and `name` on `mcp_tokens`) on a database as the release before it left it (schema 119): every
 * key comes through as it was, still opens the door with the scopes it had, and is listed under the name it was made
 * with. A key made from then on without a name takes the one its app gives. And migrations 121 (`next_hash` and
 * `lasts_days`), 123 (an app that signs in by itself) and 125 (the account an app acts by), on keys as the one before
 * each left them.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, sha256Text } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { AppSignInStore } from "@/modules/mcp-server/sign-in.store.ts";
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

      const tokens = new McpTokenStore(db, () => null);
      expect(tokens.use("nmcp_one", 5_000)).toMatchObject({ id: "aaaaaaaaaaaa", person: "mira", agents: ["nova", "kelana"], scopes: ["memory", "personas"], label: "claude_code", name: "claude_code" });
      expect(tokens.use("nmcp_one", 9_000)).toBeNull();
      expect(tokens.use("nmcp_two", 9_000)).toMatchObject({ scopes: ["memory:write"], expiresAt: null });
      expect(tokens.use("nmcp_three", 5_000)).toBeNull();
      // A name from before is a person's: an app does not put its own over it.
      tokens.named("aaaaaaaaaaaa", "Something else", "something_else");
      expect(tokens.nameOf("aaaaaaaaaaaa")).toBe("claude_code");

      const { token } = tokens.create({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "app", app: "other", now: 10_000, lastsDays: null });
      expect([token.app, token.name, tokens.nameOf(token.id)]).toEqual(["other", null, "New app"]);
      tokens.named(token.id, "Zed", "zed");
      expect(tokens.nameOf(token.id)).toBe("Zed");
    } finally {
      db.close();
    }
  });
});

describe("upgrading a database from before a connection could be given a new key", () => {
  test("knows how long each was given, and waits for no new key of any", async () => {
    const dir = tempDir("app-key-again-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const DAY = 86_400_000;

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 120));
    expect(old.userVersion()).toBe(120);
    const insert = old.prepare("INSERT INTO mcp_tokens (id, token_hash, person, agents, scopes, label, name, created_at, expires_at) VALUES (?, ?, 'mira', 'nova', 'agents', 'zed', 'Zed', ?, ?)");
    const made = 1_700_000_000_000;
    insert.run("aaaaaaaaaaaa", sha256Text("nmcp_quarter"), made, made + 90 * DAY);
    insert.run("bbbbbbbbbbbb", sha256Text("nmcp_always"), made + 1, null);
    insert.run("cccccccccccc", sha256Text("nmcp_moment"), made + 2, made + 3);
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 121)?.name).toBe("121_app_key_again.sql");
      const tokens = new McpTokenStore(db, () => null);
      expect(tokens.list().map((one) => [one.id, one.expiresAt, one.lastsDays, one.renewing])).toEqual([
        ["aaaaaaaaaaaa", made + 90 * DAY, 90, false],
        ["bbbbbbbbbbbb", null, null, false],
        ["cccccccccccc", made + 3, 1, false],
      ]);
      const again = tokens.renew("aaaaaaaaaaaa", made + 89 * DAY)!;
      expect(again.token).toMatchObject({ expiresAt: made + 179 * DAY, renewing: true });
      expect(tokens.use("nmcp_quarter", made + 100 * DAY)?.id).toBe("aaaaaaaaaaaa");
      expect(tokens.use(again.value!, made + 100 * DAY)).toMatchObject({ id: "aaaaaaaaaaaa", renewing: false });
      expect(tokens.use("nmcp_quarter", made + 100 * DAY)).toBeNull();
    } finally {
      db.close();
    }
  });
});

describe("upgrading a database from before an app could sign in by itself", () => {
  test("takes every key for what it is, with its app put to it by hand, and lets another app sign in beside them", async () => {
    const dir = tempDir("app-sign-in-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");
    const HOUR = 3_600_000;

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 122));
    expect(old.userVersion()).toBe(122);
    const insert = old.prepare("INSERT INTO mcp_tokens (id, token_hash, next_hash, person, agents, scopes, label, name, created_at) VALUES (?, ?, ?, 'mira', 'nova', 'agents', 'zed', 'Zed', ?)");
    const made = 1_700_000_000_000;
    insert.run("aaaaaaaaaaaa", sha256Text("nmcp_kept"), null, made);
    insert.run("bbbbbbbbbbbb", sha256Text("nmcp_before"), sha256Text("nmcp_after"), made + 1);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM mcp_tokens ORDER BY created_at").all();
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 123)?.name).toBe("123_app_sign_in.sql");
      const rows = db.prepare<Record<string, unknown>>("SELECT * FROM mcp_tokens ORDER BY created_at").all();
      expect(rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => column in before[0]!)))).toEqual(before);
      const [tokens, signIns] = [new McpTokenStore(db, () => null), new AppSignInStore(db)];
      expect(tokens.list().map((one) => [one.id, one.signsIn, one.renewing])).toEqual([["aaaaaaaaaaaa", false, false], ["bbbbbbbbbbbb", false, true]]);
      expect([tokens.use("nmcp_kept", made + 2)?.id, tokens.use("nmcp_before", made + 2)?.id, tokens.use("nmcp_after", made + 2)?.id, tokens.use("nmcp_before", made + 3)]).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb", "bbbbbbbbbbbb", null]);

      const client = signIns.register({ name: "ChatGPT", redirects: ["https://app.example.com/back"] }, made, []);
      // None of those from before is taken for one it signed in to.
      expect(signIns.connectionOf(client.id, "mira")).toBeNull();
      const { id } = tokens.awaiting({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "chatgpt", now: made + 5, lastsDays: null });
      const keys = signIns.signIn(id, client.id, made + 5);
      expect([tokens.use(keys.opens, made + 4 + HOUR)?.id, tokens.use(keys.opens, made + 5 + HOUR)]).toEqual([id, null]);
      expect(tokens.list().map((one) => [one.id, one.signsIn])).toEqual([["aaaaaaaaaaaa", false], ["bbbbbbbbbbbb", false], [id, true]]);
    } finally {
      db.close();
    }
  });
});

describe("upgrading a database from before an app was held to one account", () => {
  test("holds each to the account its person has when it next calls, and to that one from then on", async () => {
    const dir = tempDir("app-account-upgrade");
    dirs.push(dir);
    const path = join(dir, "nouride.db");

    const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 124));
    expect(old.userVersion()).toBe(124);
    const insert = old.prepare("INSERT INTO mcp_tokens (id, token_hash, person, agents, scopes, label, name, created_at) VALUES (?, ?, ?, 'nova', 'agents', 'zed', 'Zed', ?)");
    insert.run("aaaaaaaaaaaa", sha256Text("nmcp_calls"), "mira", 1);
    insert.run("bbbbbbbbbbbb", sha256Text("nmcp_silent"), "mira", 2);
    insert.run("cccccccccccc", sha256Text("nmcp_chat"), "rio", 3);
    const before = old.prepare<Record<string, unknown>>("SELECT * FROM mcp_tokens ORDER BY created_at").all();
    old.close();

    const db = await openAndMigrate(path);
    try {
      expect(MIGRATIONS.find((one) => one.version === 125)?.name).toBe("125_app_account.sql");
      const rows = () => db.prepare<Record<string, unknown>>("SELECT * FROM mcp_tokens ORDER BY created_at").all();
      expect(rows().map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => column in before[0]!)))).toEqual(before);
      expect(rows().map((row) => row.account)).toEqual([null, null, null]);

      // Rio has no account here, and is known by a chat alone.
      const has: Record<string, string> = { mira: "web:usr_1" };
      const tokens = new McpTokenStore(db, (person) => has[person] ?? null);
      expect([tokens.use("nmcp_calls", 10)?.account, tokens.use("nmcp_chat", 10)?.account]).toEqual(["web:usr_1", null]);
      expect(rows().map((row) => row.account)).toEqual(["web:usr_1", null, null]);
      has.mira = "web:usr_2";
      has.rio = "web:usr_3";
      // One that has not called since goes by the account there is, and is not held to it by being looked at.
      expect(tokens.list().map((one) => one.account)).toEqual(["web:usr_1", "web:usr_2", "web:usr_3"]);
      expect([tokens.use("nmcp_calls", 11)?.account, tokens.opens("nmcp_silent", 11)?.account, tokens.use("nmcp_chat", 11)?.account]).toEqual(["web:usr_1", "web:usr_2", "web:usr_3"]);
      expect(rows().map((row) => row.account)).toEqual(["web:usr_1", null, "web:usr_3"]);

      // As a daemon starts, one that has not called takes its own too, so what comes after takes nothing from it unseen.
      const [nobodys, takenBack, rios] = ["nobody", "mira", "rio"].map((person, at) => tokens.create({ person, agents: ["nova"], scopes: ["agents"], label: "zed", now: 4 + at, lastsDays: null }).token.id);
      tokens.revoke(takenBack!, 11);
      db.prepare("UPDATE mcp_tokens SET account = NULL WHERE id IN (?, ?, ?)").run(nobodys!, takenBack!, rios!);
      tokens.settleAccounts();
      expect(rows().map((row) => row.account)).toEqual(["web:usr_1", "web:usr_2", "web:usr_3", null, null, "web:usr_3"]);
      delete has.mira;
      expect(tokens.use("nmcp_silent", 12)?.account).toBe("web:usr_2");
    } finally {
      db.close();
    }
  });
});
