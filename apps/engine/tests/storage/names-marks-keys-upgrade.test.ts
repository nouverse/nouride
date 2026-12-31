/**
 * Migrations 130 (the name an answer was given to), 131 (what a fact's line says beside its words) and 132 (the keys that
 * sessions are saved by) on a database as the release before them left it (schema 119): each answer, fact and connection
 * comes through as it was, and is used from then on as one of today is.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, sha256Text, type SqliteDb } from "@nouride/runtime";
import { AuditLog } from "@/commons/audit.store.ts";
import { openAndMigrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { AccessStore } from "@/modules/access/access.store.ts";
import { endSessionKeys, SessionKeyStore } from "@/modules/mcp-server/session-keys.store.ts";
import { MemoryIndexStore } from "@/modules/memory/memory-index.store.ts";
import { ftsDoc } from "@/modules/memory/terms.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

const TABLES = ["sender_access", "memory_facts", "mcp_tokens"];
const rowsIn = (db: SqliteDb) => TABLES.map((table) => db.prepare<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY rowid`).all());

test("an install from before keeps its answers, its facts and its connections, and uses each as one of today", async () => {
  const dir = tempDir("names-marks-keys-upgrade");
  dirs.push(dir);
  const path = join(dir, "nouride.db");
  const old = await openAndMigrate(path, MIGRATIONS.filter((one) => one.version <= 119));
  expect(old.userVersion()).toBe(119);
  const answered = old.prepare("INSERT INTO sender_access (gateway_id, sender_id, sender_name, status, requested_at, resolved_at, resolved_by) VALUES ('telegram:main', ?, ?, ?, 1000, 1000, 'owner')");
  answered.run("@kim", null, "approved");
  answered.run("@rio", "Rio", "blocked");
  answered.run("5550009999", "Mira", "approved");
  const learned = old.prepare("INSERT INTO memory_facts (id, subject, position, section, text, source, readers) VALUES (?, 'mira', ?, 'Plans', ?, '2026-08-01-1200-nova', ',mira,')");
  learned.run("one", 0, "Wants to learn the piano.");
  learned.run("two", 1, "Wants to move to the coast.");
  old.prepare("INSERT INTO mcp_tokens (id, token_hash, person, agents, scopes, label, created_at) VALUES ('aaaaaaaaaaaa', ?, 'mira', 'nova', 'memory', 'claude_code', 1000)").run(sha256Text("nmcp_one"));
  const before = rowsIn(old);
  old.close();

  const db = await openAndMigrate(path);
  try {
    expect(db.userVersion()).toBe(MIGRATIONS.at(-1)!.version);
    expect([130, 131, 132].map((version) => MIGRATIONS.find((one) => one.version === version)?.name)).toEqual(["130_access_known_as.sql", "131_fact_marks.sql", "132_session_keys.sql"]);
    expect(rowsIn(db)).toMatchObject(before);
    expect(db.prepare("SELECT known_as FROM sender_access WHERE known_as IS NOT NULL").all()).toEqual([]);
    expect(db.prepare("SELECT * FROM access_told_no").all()).toEqual([]);

    const access = new AccessStore({ db, audit: new AuditLog(db), codeTtlMs: 60_000, notifyCooldownMs: 0, denyCooldownMs: 5_000, now: () => 2_000 });
    access.readAsSent();
    const writes = (...ids: string[]) => access.check({ gatewayId: "telegram:main", senderId: ids[0]!, chatId: "chat", mode: "allowlist", staticAllowlist: [], alsoKnownAs: ids.slice(1) }).action;
    expect([writes("5550001111", "@kim"), writes("5550002222", "@kim"), writes("5550001111", "@kim_two")]).toEqual(["allow", "ignore", "allow"]);
    expect([writes("5550003333", "@rio"), writes("5550009999")]).toEqual(["ignore", "allow"]);

    const index = new MemoryIndexStore(db);
    const facts = index.facts(["mira"]);
    expect(facts.map(({ text, doubts, still }) => ({ text, doubts, still }))).toEqual([
      { text: "Wants to learn the piano.", doubts: undefined, still: undefined },
      { text: "Wants to move to the coast.", doubts: undefined, still: undefined },
    ]);
    const marked = facts.map((fact) => ({ ...fact, doubts: ["7f2a"], still: "2026-12-31" }));
    index.putFacts("mira", marked.map((fact) => ({ ...fact, doc: ftsDoc({ body: fact.text }) })), { path: "people/mira.md", state: { mtimeMs: 1, size: 1 } });
    expect(index.facts(["mira"])).toEqual(marked);

    const keys = new SessionKeyStore(db);
    expect(keys.heard("aaaaaaaaaaaa")).toEqual({ waiting: false, usedAt: null, savedAt: null });
    const key = keys.create("aaaaaaaaaaaa", 3_000);
    expect(keys.use(key, 4_000)).toBe("aaaaaaaaaaaa");
    endSessionKeys(db, "aaaaaaaaaaaa");
    expect(keys.use(key, 5_000)).toBeNull();
  } finally {
    db.close();
  }
});
