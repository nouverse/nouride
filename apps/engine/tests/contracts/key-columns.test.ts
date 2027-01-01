/**
 * `db/keys.ts` against the schema that ships — every migration applied.
 *
 * The registry exists because hand-kept lists of key columns only ever shrank: a dropped table made the gateway
 * rename throw, so it was noticed, and every table added after the rename was written was missed in silence — the room
 * log, the event stream, the inbox, the turn journal, all of memory. So this walks the real schema in both directions:
 * a column of text fails until it is classified or said to hold no key, an entry naming a column that is gone fails,
 * and the rename, and the move of a chat to its new id, are each run over a row in every table to prove the registry is
 * what they rewrite.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { moveChatRows } from "@/db/chat-move.ts";
import { openAndMigrate } from "@/db/index.ts";
import { IN_FLIGHT, KEY_COLUMNS, ON_CHAT_MOVE, ON_CONVERSATION_DELETE, type DocumentKey, type KeyColumn, type KeyKind } from "@/db/keys.ts";
import { applyRename, planRename } from "@/modules/gateways/rename.ts";
import { tempDir } from "../helpers.ts";

/**
 * What a key's column is called, here. A heuristic, and the reason the registry is checked both ways: a column named
 * like this that nobody classified is the next one an operation would miss.
 */
const KEY_SHAPED = /(?:^|_)(?:gateway|session|chat|agent|person|sender|subject|readers)(?:_id)?$|^agents$|^(?:delivery|envelope|entry|data)$/;

/** Names that read like a key and hold none — and why. */
const NOT_KEYS: Record<string, string> = {
  "cron_jobs.session": "which history a job runs against — `fresh`, `isolated` or `chat` — a mode, not a conversation's id",
  "memory_messages.agent": "1 where an agent said the row: a mark, not an agent's id",
};

/**
 * Every other column of text, by table: words, states, paths, and ids of things that are no key here. A name alone said
 * nothing of a document that holds a chat (`proposal`, `state`), and both were missed for it, so a new column is a line
 * here or an entry of the registry, with `paths` where it is JSON that names one.
 */
const NO_KEY: Record<string, string> = {
  agent_pins: "user_id",
  // `params` and `extras_json` are what a person was asked to allow, word for word.
  approvals: "id tool params status resolved_by decision reason preview_json hardline_class extras_json",
  artifact_shares: "id path title created_by password_hash revoked_by",
  audit_log: "id actor action details turn_id",
  auto_approve: "enabled_by",
  // `ref` is a hash of where the platform has the message, which a move does not change (`messageAttachmentRefs`).
  chat_attachments: "ref name mime_type kind local_path handle sender_name",
  chat_events: "id audience kind text actor details",
  chat_members: "added_by",
  chat_messages: "sender_name text attachments",
  chat_rooms: "title created_by tag",
  conversation_pins: "user_id",
  cron_held: "job_id run_id step_id kind text",
  cron_jobs: "id name schedule payload session created_by disabled_reason webhook_token reach_test turned_on_by allowed owner",
  cron_runs: "id job_id job_name status result held steps",
  cron_step_said: "job_id step_id hash",
  // Each row is a document of its own: `commons/daemon-state-chats.ts` says of every one whether it names a chat.
  daemon_state: "name value",
  device_tokens: "id token_hash user_id label",
  events: "turn_id kind",
  exec_grants: "grant_key id command_text argv cwd file_sha256 created_by approval_id policy_snapshot revoked_by",
  inbox: "status reason",
  jobs: "id command cwd status log_path on_complete kind brief report turn_id title stopped_by",
  knowledge_documents: "collection path title status reason needs tags",
  knowledge_sections: "item collection path trail text",
  llm_usage: "id model provider turn_id upstream_provider upstream_model purpose basis stop_reason effort",
  log_entries: "level component message",
  mcp_access: "hash connection",
  mcp_clients: "id name redirects",
  mcp_oauth: "server discovery client_id token_method scope logged_in_by",
  mcp_session_keys: "hash connection",
  mcp_tokens: "id token_hash scopes label app name next_hash client_id refresh_family refresh_hash account",
  memory_attempts: "episode_id last_error",
  memory_changes: "id change text previous source cause",
  memory_episode_agents: "episode_id",
  memory_episode_documents: "episode_id document",
  memory_episode_people: "episode_id role",
  memory_episode_related: "episode_id related_id",
  memory_episode_tags: "episode_id tag",
  memory_episodes: "id status kind day week month summary preview",
  memory_facts: "id section text source doubts still",
  memory_files: "path",
  memory_groups: "slug",
  // `source` is where the platform has the message (`messageSource`), which a move does not change.
  memory_messages: "kind day name text source episode",
  memory_pass_runs: "id day report",
  memory_tag_aliases: "alias tag",
  memory_vectors: "item model vector text_hash",
  mission_cards: "mission_id asks",
  missions: "id goal checks review status wait_kind reason report files last_check answers workdir parent_id job_id request branch told summary owner title paused_by after_id opened_again gist by_app",
  open_door: "name",
  room_mention: "set_by",
  room_names: "platform_title chosen_title",
  room_pins: "name text",
  rsi_tool_seen: "tool_name",
  sender_access: "sender_name status code resolved_by not_for",
  session_messages: "hash message",
  sessions: "session_type status model_override effort_override opened_by active_artifact title given_title",
  sign_ins: "site account place",
  skill_candidates: "name description why",
  skill_drafts: "id trigger_kind trigger_reason name description requires body transcript model status decided_by published_path target files needs_tools carries retire based_on",
  skill_reads: "path",
  skill_reviews: "report",
  tool_grants: "id grant_key tool scope_dir created_by approval_id revoked_by",
  turn_journal: "turn_id",
  turn_records: "id status prompt reply error model attachments question",
  user_sessions: "id user_id token_hash device_id",
  users: "id username password_hash role display_name",
  work_for_another: "kind task outcome ref said",
};
const holdsNoKey = (table: string, column: string) => NO_KEY[table]?.split(" ").includes(column) ?? false;

interface Column {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

let dir: string;
let db: SqliteDb;
/** The same schema once more, for the chat's move. */
let moving: SqliteDb;
/** Every ordinary table, with its columns — not SQLite's own, nor a virtual table and the shadow tables behind it. */
let tables: Map<string, Column[]>;

beforeAll(async () => {
  dir = tempDir("key-columns");
  db = await openAndMigrate(join(dir, "test.db"));
  moving = await openAndMigrate(join(dir, "moving.db"));
  const all = db.prepare<{ name: string; sql: string }>("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  const virtual = all.filter((table) => /^CREATE VIRTUAL TABLE/i.test(table.sql)).map((table) => table.name);
  tables = new Map(
    all
      .filter((table) => !virtual.some((name) => table.name === name || table.name.startsWith(`${name}_`)))
      .map((table) => [table.name, db.prepare<Column>("SELECT name, type, \"notnull\", pk FROM pragma_table_info(?)").all(table.name)]),
  );
});

afterAll(() => {
  db.close();
  moving.close();
  removePath(dir);
});

const keyOf = (table: string, column: string) => `${table}.${column}`;
const registered = (table: string, column: string): KeyColumn | undefined =>
  KEY_COLUMNS.find((key) => key.table === table && key.column === column);

describe("the registry and the schema", () => {
  test("every entry names a column that exists, once", () => {
    const missing = KEY_COLUMNS.filter((key) => !tables.get(key.table)?.some((column) => column.name === key.column)).map((key) => keyOf(key.table, key.column));
    expect(missing).toEqual([]);
    const names = KEY_COLUMNS.map((key) => keyOf(key.table, key.column));
    expect(names.length).toBe(new Set(names).size);
  });

  test("every column named like a key is classified — a new one fails here until it is", () => {
    const unclassified: string[] = [];
    for (const [table, columns] of tables) {
      for (const column of columns) {
        if (!KEY_SHAPED.test(column.name)) continue;
        if (registered(table, column.name) || NOT_KEYS[keyOf(table, column.name)]) continue;
        unclassified.push(keyOf(table, column.name));
      }
    }
    expect(unclassified).toEqual([]);
  });

  test("every other column of text is said to hold no key, and only those are: a document that names a chat has any name", () => {
    const unsaid = [...tables].flatMap(([table, columns]) =>
      columns.filter((column) => !/INT|REAL/i.test(column.type) && !registered(table, column.name) && !holdsNoKey(table, column.name)).map((column) => keyOf(table, column.name)),
    );
    expect(unsaid).toEqual([]);
    const wrong = Object.entries(NO_KEY).flatMap(([table, names]) =>
      names.split(" ").filter((name) => registered(table, name) || !tables.get(table)?.some((column) => column.name === name)).map((name) => keyOf(table, name)),
    );
    expect(wrong).toEqual([]);
  });

  test("a chat's id says beside which column it is read, and a message's id is in a row that names its chat", () => {
    const at = (table: string, column: string) => registered(table, column)?.kind;
    const alone = KEY_COLUMNS.filter((key) => key.kind === "chatId" && !key.record && !["gateway", "platform"].includes(at(key.table, key.beside ?? "gateway_id") ?? "")).map((key) => keyOf(key.table, key.column));
    expect(alone).toEqual([]);
    const chatless = KEY_COLUMNS.filter((key) => {
      const kinds = Object.values(key.paths ?? {});
      return (key.kind === "message" || (kinds.includes("message") && !kinds.includes("chatId"))) && at(key.table, "chat_id") !== "chatId";
    });
    expect(chatless.map((key) => keyOf(key.table, key.column))).toEqual([]);
  });

  test("every table whose key names a chat says what a move does with a row under each of its ids, and no other table does", () => {
    const named = new Set<string>();
    for (const [table, columns] of tables) {
      const unique = [
        columns.filter((column) => column.pk > 0).map((column) => column.name),
        ...db.prepare<{ name: string }>("SELECT name FROM pragma_index_list(?) WHERE \"unique\" = 1").all(table).map((index) => db.prepare<{ name: string }>("SELECT name FROM pragma_index_info(?)").all(index.name).map((one) => one.name)),
      ].flat();
      if (unique.some((name) => ["chatId", "session", "chatKey", "message"].includes(registered(table, name)?.kind ?? "") && !registered(table, name)?.record)) named.add(table);
    }
    expect(Object.keys(ON_CHAT_MOVE).sort()).toEqual([...named].sort());
  });

  test("a document says where in it the key is, and nothing else does", () => {
    for (const key of KEY_COLUMNS) {
      expect({ key: keyOf(key.table, key.column), paths: key.kind === "json" ? Object.keys(key.paths ?? {}).length > 0 : key.paths === undefined }).toEqual({
        key: keyOf(key.table, key.column),
        paths: true,
      });
    }
  });

  test("work in flight is told apart by a condition the schema can run", () => {
    for (const [table, condition] of Object.entries(IN_FLIGHT)) {
      expect(tables.has(table)).toBe(true);
      expect(() => db.prepare(`SELECT COUNT(*) AS n FROM ${table}${condition ? ` WHERE ${condition}` : ""}`).get()).not.toThrow();
    }
  });

  test("every table that names a conversation says what deleting one does to it, and no other table does", () => {
    const conversational = [...tables.keys()].filter((table) => {
      const keys = KEY_COLUMNS.filter((key) => key.table === table);
      return keys.some((key) => key.kind === "session") || (keys.some((key) => key.kind === "gateway") && keys.some((key) => key.kind === "chatId"));
    });
    expect(Object.keys(ON_CONVERSATION_DELETE).sort()).toEqual(conversational.sort());
  });
});

const FROM = "telegram:bot";
const TO = "telegram:nouva";
/** Another gateway — for what is in flight, which the rename refuses rather than rewrites. */
const OTHER = "telegram:other";

/** The chat every row below is in, by the id it had, and a message of it by its number there. */
const OLD_CHAT = "-5100";
const NEW_CHAT = "-1006000";
const MESSAGE = "77";

/** A value in the shape a key of this kind takes, naming `gateway`, a chat on it and its agent; null for any other kind. */
function keyValue(kind: KeyKind, gateway: string, chat = OLD_CHAT): string | null {
  const shapes: Partial<Record<KeyKind, string>> = {
    gateway,
    platform: gateway.split(":")[0]!,
    session: `ses_nouva:${gateway}:${chat}`,
    chatKey: `${gateway}:${chat}`,
    placeKey: `${gateway}:${chat}:${MESSAGE}`,
    chatId: chat,
    message: MESSAGE,
    agent: "nouva",
  };
  return shapes[kind] ?? null;
}

/** A JSON document with each path set: `$.head.gatewayId` as `{"head":{"gatewayId":…}}`, `$.list[].id` as a list of one. */
function document(paths: Readonly<Record<string, DocumentKey>>, gateway: string, chat = OLD_CHAT): string {
  const root: Record<string, unknown> = {};
  for (const [path, kind] of Object.entries(paths)) {
    // `[]` is the entry 0 of a list its holder keeps under the step before it.
    const steps = ["root", ...path.slice(1).replaceAll("[]", ".[]").split(".").filter(Boolean)];
    let at: Record<string, unknown> = root;
    steps.forEach((step, index) => {
      const key = step === "[]" ? "0" : step;
      if (index === steps.length - 1) at[key] = keyValue(kind, gateway, chat);
      else at = (at[key] ??= steps[index + 1] === "[]" ? [] : {}) as Record<string, unknown>;
    });
  }
  return JSON.stringify(root.root);
}

/**
 * One row in `table`, every column filled: each registered key naming `gateway` in its shape, a record naming it too,
 * everything else a placeholder of its type. The inbox's row is a settled one: in flight, the rename refuses rather than
 * rewrite it (tested in `gateway-rename.test.ts`).
 */
function seed(db: SqliteDb, table: string, columns: Column[], gateway: string, row: { chat: string; at: number } = { chat: OLD_CHAT, at: 1 }): void {
  const made = db.prepare<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)!.sql;
  const yesOrNo = (name: string) => made.includes(`${name} IN (0, 1)`);
  const values = columns.map((column) => {
    const key = registered(table, column.name);
    if (key?.kind === "json") return document(key.paths ?? {}, gateway, row.chat);
    if (key?.kind === "text") return JSON.stringify({ gateway_id: gateway });
    const named = key ? keyValue(key.kind, gateway, row.chat) : null;
    if (named !== null) return named;
    if (table === "inbox" && column.name === "status") return "done";
    if (/INT/i.test(column.type)) return yesOrNo(column.name) ? 1 : row.at;
    if (/REAL/i.test(column.type)) return 1.5;
    return `${column.name}-value${row.at === 1 ? "" : row.at}`;
  });
  db.prepare(`INSERT INTO ${table} (${columns.map((column) => `"${column.name}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...values);
}

/** Whether a column's value holds a gateway's id, as itself, in a longer key or inside a document. */
const NAMES_A_GATEWAY = (key: KeyColumn) => [key.kind, ...Object.values(key.paths ?? {})].some((kind) => ["gateway", "session", "chatKey", "placeKey"].includes(kind));

describe("the rename reaches every column the registry says names a gateway", () => {
  test("after it, only records still name the old id — and every key it rewrote names the new one", () => {
    db.exec("PRAGMA foreign_keys = OFF");
    // Work in flight, which every row of the journal is, names another gateway.
    for (const [table, columns] of tables) seed(db, table, columns, IN_FLIGHT[table] === null ? OTHER : FROM);

    const plan = planRename({ db, config: "", from: FROM, to: TO, existing: [] });
    applyRename(db, plan);

    const stillOld: string[] = [];
    for (const [table, columns] of tables) {
      for (const column of columns) {
        const n = db.prepare<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE CAST("${column.name}" AS TEXT) LIKE ?`).get(`%${FROM}%`)!.n;
        if (n > 0) stillOld.push(keyOf(table, column.name));
      }
    }
    // The records that were seeded naming it — a gateway as it was, a log line — and nothing else.
    const records = KEY_COLUMNS.filter((key) => key.record && (key.kind === "text" || NAMES_A_GATEWAY(key)));
    expect(records.length).toBeGreaterThan(0);
    expect(stillOld.sort()).toEqual(records.map((key) => keyOf(key.table, key.column)).sort());

    const rewritten = KEY_COLUMNS.filter((key) => !key.record && NAMES_A_GATEWAY(key) && IN_FLIGHT[key.table] !== null);
    const notNew = rewritten
      .filter((key) => db.prepare<{ n: number }>(`SELECT COUNT(*) AS n FROM ${key.table} WHERE "${key.column}" LIKE ?`).get(`%${TO}%`)!.n === 0)
      .map((key) => keyOf(key.table, key.column));
    expect(notNew).toEqual([]);
  });
});

describe("a chat's move reaches every column the registry says names a chat", () => {
  const move = { platform: "telegram", from: OLD_CHAT, to: NEW_CHAT };
  /** The old id wherever a value still has it, but in a message's own id, and in the key of where that message is. */
  const names = (value: unknown) => String(value).replaceAll(`${OLD_CHAT}~${MESSAGE}`, "").replaceAll(`${FROM}:${OLD_CHAT}:${MESSAGE}`, "").includes(OLD_CHAT);
  const rowsOf = (table: string) => moving.prepare<Record<string, unknown>>(`SELECT * FROM ${table}`).all();

  test("after it only records name the old id, every message's number names the chat it is of, and a second run finds nothing", () => {
    moving.exec("PRAGMA foreign_keys = OFF");
    for (const [table, columns] of tables) seed(moving, table, columns, FROM);
    expect(moveChatRows(moving, move)).toBeGreaterThan(tables.size / 2);

    const stillOld = [...tables].flatMap(([table, columns]) => columns.filter((column) => rowsOf(table).some((row) => names(row[column.name]))).map((column) => keyOf(table, column.name)));
    const records = KEY_COLUMNS.filter((key) => key.record && key.kind === "chatId");
    expect(stillOld.sort()).toEqual(records.map((key) => keyOf(key.table, key.column)).sort());

    for (const key of KEY_COLUMNS.filter((one) => !one.record)) {
      const kinds = key.paths ? Object.values(key.paths) : [key.kind];
      const text = String(rowsOf(key.table)[0]![key.column]);
      if (kinds.some((kind) => ["chatId", "session", "chatKey"].includes(kind))) expect({ key: keyOf(key.table, key.column), text }).toEqual({ key: keyOf(key.table, key.column), text: expect.stringContaining(NEW_CHAT) });
      // Each message in it once: the number of the old chat, said to be of it.
      const messages = kinds.filter((kind) => kind === "message").length;
      expect({ key: keyOf(key.table, key.column), messages: text.split(`${OLD_CHAT}~${MESSAGE}`).length - 1 }).toEqual({ key: keyOf(key.table, key.column), messages });
    }
    expect(moveChatRows(moving, move)).toBe(0);
  });

  test("a row under each id of every table: nothing stops it, and nothing under either is lost but what the newer one says again", () => {
    for (const [table, columns] of tables) {
      moving.exec(`DELETE FROM ${table}`);
      seed(moving, table, columns, FROM);
      seed(moving, table, columns, FROM, { chat: NEW_CHAT, at: 2 });
    }
    moveChatRows(moving, move);
    const one = [...tables.keys()].filter((table) => rowsOf(table).length === 1);
    // One conversation, and one of each thing a chat has once. A message of each chat is two, whatever its number.
    expect(one.sort()).toEqual(["chat_members", "chat_rooms", "memory_groups", "room_mention", "room_names", "sessions"]);
    const newer = rowsOf("room_names")[0]!;
    expect([newer.chat_id, newer.platform_title, newer.updated_at]).toEqual([NEW_CHAT, "platform_title-value2", 2]);
    expect(rowsOf("chat_messages").map((row) => [row.chat_id, row.id]).sort()).toEqual([[NEW_CHAT, `${OLD_CHAT}~${MESSAGE}`], [NEW_CHAT, MESSAGE]]);
  });

  test("another chat's rows, and the same id on another platform, stay as they are", () => {
    for (const [table, columns] of tables) {
      moving.exec(`DELETE FROM ${table}`);
      // The moved chat's id with another number after it, and a topic of the new one: each a chat of its own.
      seed(moving, table, columns, FROM, { chat: `${OLD_CHAT}1`, at: 1 });
      seed(moving, table, columns, FROM, { chat: `${NEW_CHAT}:45`, at: 2 });
      seed(moving, table, columns, "discord:bot", { chat: OLD_CHAT, at: 3 });
    }
    const before = [...tables.keys()].map(rowsOf);
    expect(moveChatRows(moving, move)).toBe(0);
    expect([...tables.keys()].map(rowsOf)).toEqual(before);
  });
});
