/**
 * A chat's new id in every row that names its old one (`keys.ts`): a Telegram group that became a supergroup, moved at
 * the start after its platform said so (`boot/chat-moves.ts`), when nothing holds the old id in memory.
 *
 * One transaction: all of it or none. Where the chat has rows under both ids, they become one (`ON_CHAT_MOVE`).
 *
 * A message stays in the chat it was sent in, whose numbers are its own: the new chat counts from 1 again. So a number
 * of the old chat is kept with that chat's id before it (`messageIdIn`), and one of the new chat, which was kept with
 * its id before it while the old id stood for both, stands alone. What a row records as it happened stays as it is.
 */

import type { SqliteDb } from "@nouride/runtime";
import { messageIdIn, placeOfMessage } from "@nouride/shared";
import { KEY_COLUMNS, ON_CHAT_MOVE, type DocumentKey, type KeyColumn } from "./keys.ts";

/** One chat's move on its platform: the id it had, and the id it has. */
export interface MovedChat {
  platform: string;
  from: string;
  to: string;
}

/** A clause over the rows of one table, and its parameters. */
interface Clause {
  sql: string;
  params: (string | number)[];
}

/** A name the registry gave, as SQL takes one: letters, digits and underscores, or a thrown error. Never input. */
function identifier(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`"${name}" is not a table's or a column's name`);
  return name;
}

/** The ids of a chat's own messages all begin with this where they are kept under its other id. */
const numbersOf = (chat: string): string => messageIdIn("", chat, "");

/** What is not a record: a record keeps the key as it was when it happened. */
const KEPT = KEY_COLUMNS.filter((key) => !key.record);
const ofKind = (kind: KeyColumn["kind"]): KeyColumn[] => KEPT.filter((key) => key.kind === kind);

/** Move every row, and say how many were written. Nothing is left to find afterwards, so a second run writes none. */
export function moveChatRows(db: SqliteDb, move: MovedChat): number {
  return db.transaction(() => {
    let written = joinConversations(db, move);
    // By the chat of their row, so before it changes.
    for (const key of ofKind("message")) written += moveMessages(db, key, move);
    for (const key of ofKind("json")) written += moveDocuments(db, key, move);
    for (const key of ofKind("chatId")) written += moveKey(db, key, chatRows(key, move), { sql: "?", params: [move.to] });
    for (const key of ofKind("session")) written += moveKey(db, key, sessionRows(key.column, move), sessionMoved(key.column, move));
    for (const key of ofKind("chatKey")) written += moveKey(db, key, chatKeyRows(key.column, move), chatKeyMoved(key.column, move));
    return written;
  });
}

/** Whose conversations are in a chat: each agent that talked there, on each of the platform's connections it did. */
export function conversationsIn(db: SqliteDb, platform: string, chatId: string): { agentId: string; gatewayId: string }[] {
  return db
    .prepare<{ agentId: string; gatewayId: string }>(
      `SELECT agent_id AS agentId, gateway AS gatewayId FROM sessions WHERE chat_id = ?1 AND substr(gateway, 1, ?2) = ?3
       UNION SELECT agent_id, gateway_id FROM turn_records WHERE chat_id = ?1 AND substr(gateway_id, 1, ?2) = ?3`,
    )
    .all(chatId, platform.length + 1, `${platform}:`);
}

/** One column's rows given their new value. Where its key takes one row and the new id has one, that one stays. */
function moveKey(db: SqliteDb, key: KeyColumn, rows: Clause, value: Clause): number {
  const table = identifier(key.table);
  const column = identifier(key.column);
  if (ON_CHAT_MOVE[key.table] !== "newer") return db.prepare(`UPDATE ${table} SET ${column} = ${value.sql} WHERE ${rows.sql}`).run(...value.params, ...rows.params).changes;
  const moved = db.prepare(`UPDATE OR IGNORE ${table} SET ${column} = ${value.sql} WHERE ${rows.sql}`).run(...value.params, ...rows.params).changes;
  return moved + db.prepare(`DELETE FROM ${table} WHERE ${rows.sql}`).run(...rows.params).changes;
}

/** The rows whose chat, in this column, is the old id on this platform: by their gateway, or by the platform itself. */
function chatRows(key: KeyColumn, { platform, from }: MovedChat): Clause {
  const beside = identifier(key.beside ?? "gateway_id");
  return { sql: `${identifier(key.column)} = ? AND (${beside} = ? OR substr(${beside}, 1, ?) = ?)`, params: [from, platform, platform.length + 1, `${platform}:`] };
}

/**
 * The rows that name a conversation of the chat, `ses_<agent>:<gateway>:<chat>`, or a turn inside one, whose id goes on
 * with `:sub:…` (`childSessionId`). The old id ends where the chat's part does, so a longer id is another chat's.
 */
function sessionRows(name: string, { platform, from }: MovedChat): Clause {
  const column = identifier(name);
  return {
    sql: `${column} GLOB ? AND instr(${column}, ?) > 0 AND substr(${column} || ':', instr(${column}, ?) + ?, 1) = ':'`,
    params: [`ses_*:${platform}:*`, `:${from}`, `:${from}`, from.length + 1],
  };
}

function sessionMoved(name: string, { from, to }: MovedChat): Clause {
  const column = identifier(name);
  return { sql: `substr(${column}, 1, instr(${column}, ?)) || ? || substr(${column}, instr(${column}, ?) + ?)`, params: [`:${from}`, to, `:${from}`, from.length + 1] };
}

/** Memory's key of the chat on any of the platform's connections: `<gateway>:<chat>`, whole. */
function chatKeyRows(name: string, { platform, from }: MovedChat): Clause {
  const column = identifier(name);
  return { sql: `substr(${column}, 1, ?) = ? AND substr(${column}, instr(${column}, ?)) = ?`, params: [platform.length + 1, `${platform}:`, `:${from}`, `:${from}`] };
}

function chatKeyMoved(name: string, { from, to }: MovedChat): Clause {
  const column = identifier(name);
  return { sql: `substr(${column}, 1, length(${column}) - ?) || ?`, params: [from.length, to] };
}

/** The chat a table's message is in: the one its row names. */
function chatOf(table: string): KeyColumn {
  const key = KEPT.find((one) => one.table === table && one.kind === "chatId" && one.column === "chat_id");
  if (!key) throw new Error(`${table} holds a message's id, and no chat_id beside it says which chat's`);
  return key;
}

/** The ids of a column's messages: a number of the old chat with that chat before it, one of the new chat alone. */
function moveMessages(db: SqliteDb, key: KeyColumn, move: MovedChat): number {
  const table = identifier(key.table);
  const column = identifier(key.column);
  const rows = chatRows(chatOf(key.table), move);
  const own = numbersOf(move.to);
  return (
    db.prepare(`UPDATE ${table} SET ${column} = ? || ${column} WHERE ${rows.sql} AND ${column} GLOB '[0-9]*'`).run(numbersOf(move.from), ...rows.params).changes +
    db.prepare(`UPDATE ${table} SET ${column} = substr(${column}, ?) WHERE ${rows.sql} AND substr(${column}, 1, ?) = ?`).run(own.length + 1, ...rows.params, own.length, own).changes
  );
}

/** The same for one id in a document. An id that is no message's of the platform (a turn's, another agent's) is as it was. */
function movedMessageId(id: string, { from, to }: MovedChat): string {
  if (/^\d/.test(id)) return messageIdIn(to, from, id);
  const place = placeOfMessage(to, id);
  return place.chatId === to ? place.messageId : id;
}

/**
 * The documents of one column that name the chat or a message in it. A message's id in a document is of the chat the
 * document names, or of its row's where it names none. One that does not parse is as it was.
 */
function moveDocuments(db: SqliteDb, key: KeyColumn, move: MovedChat): number {
  const paths = Object.entries(key.paths ?? {});
  const table = identifier(key.table);
  const column = identifier(key.column);
  const named = paths.find(([, kind]) => kind === "chatId")?.[0];
  const inRow = named === undefined && paths.some(([, kind]) => kind === "message") ? chatRows(chatOf(key.table), move) : null;
  const keys = db.prepare<{ name: string }>("SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk").all(key.table).map((one) => identifier(one.name));
  // Which rows are worth reading: the chat's own, and any that holds the old id. Each holds one of the keys looked for.
  const first = [...new Set(paths.flatMap(([path]) => /^\$\.(\w+)/.exec(path)?.[1] ?? []))];
  const holds = first.length > 0 ? ` AND (${first.map(() => `instr(${column}, ?) > 0`).join(" OR ")})` : "";
  const here = inRow ? `(${inRow.sql})` : "0";
  const keyColumns = keys.join(", ");
  const itsKey = keys.map((name) => `${name} = ?`).join(" AND ");
  const rows = db
    .prepare<Record<string, string>>(`SELECT ${keyColumns}, ${column} AS document, ${here} AS here FROM ${table} WHERE ${column} IS NOT NULL AND (${here} OR instr(${column}, ?) > 0)${holds}`)
    .all(...(inRow?.params ?? []), ...(inRow?.params ?? []), move.from, ...first.map((name) => `"${name}"`));
  const write = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${itsKey}`);
  let written = 0;
  for (const row of rows) {
    const document = movedDocument(row.document!, paths, named, Boolean(row.here), move);
    if (document !== null) written += write.run(document, ...keys.map((name) => row[name]!)).changes;
  }
  return written;
}

/** The document as it is once the chat has moved; null where that changes nothing in it. */
function movedDocument(text: string, paths: readonly [string, DocumentKey][], named: string | undefined, here: boolean, move: MovedChat): string | null {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return null;
  }
  const on = paths.find(([, kind]) => kind === "gateway")?.[0];
  const at = (path: string | undefined): string | undefined => (path ? valuesAt(document, path).map((one) => one.holder[one.key]).find((value): value is string => typeof value === "string") : undefined);
  const gateway = at(on);
  if (gateway !== undefined && !gateway.startsWith(`${move.platform}:`)) return null;
  const inChat = named === undefined ? here : at(named) === move.from;
  const rules: Record<DocumentKey, (value: string) => string> = {
    gateway: (value) => value,
    chatId: (value) => (value === move.from ? move.to : value),
    session: (value) => movedSessionId(value, move),
    message: (value) => (inChat ? movedMessageId(value, move) : value),
  };
  let changed = false;
  for (const [path, kind] of paths) {
    for (const { holder, key } of valuesAt(document, path)) {
      const value = holder[key];
      if (typeof value !== "string") continue;
      const next = rules[kind](value);
      changed ||= next !== value;
      holder[key] = next;
    }
  }
  return changed ? JSON.stringify(document) : null;
}

/** A conversation's id, or a turn's inside one, once its chat has moved: `sessionRows` and `sessionMoved` for one value. */
function movedSessionId(id: string, { platform, from, to }: MovedChat): string {
  const at = id.indexOf(`:${from}`) + 1;
  if (at === 0 || !id.startsWith("ses_") || !id.includes(`:${platform}:`) || !`${id}:`.startsWith(":", at + from.length)) return id;
  return `${id.slice(0, at)}${to}${id.slice(at + from.length)}`;
}

/** Where a path leads in a document: each holder and the key in it. `$.a.b`, `$.list[]`, `$.list[].b`, `$[].b`. */
function valuesAt(document: unknown, path: string): { holder: Record<string, unknown>; key: string }[] {
  const steps = path.slice(1).replaceAll("[]", ".[]").split(".").filter(Boolean);
  let at: { holder: Record<string, unknown>; key: string }[] = [{ holder: { root: document }, key: "root" }];
  for (const step of steps) {
    at = at.flatMap(({ holder, key }) => {
      const value = holder[key];
      if (typeof value !== "object" || value === null) return [];
      const inside = value as Record<string, unknown>;
      if (step !== "[]") return step in inside ? [{ holder: inside, key: step }] : [];
      return Array.isArray(value) ? value.map((_, index) => ({ holder: inside, key: String(index) })) : [];
    });
  }
  return at;
}

/**
 * The conversations an agent has under both ids made one, under the new: what was said before the move, then what was
 * said since. What was set on the newer one stands, and the older one's fills what it left unset.
 */
function joinConversations(db: SqliteDb, { platform, from, to }: MovedChat): number {
  const both = db
    .prepare<{ before: string; since: string }>(
      `SELECT was.id AS before, now.id AS since FROM sessions was JOIN sessions now ON now.agent_id = was.agent_id AND now.gateway = was.gateway AND now.chat_id = ?
       WHERE was.chat_id = ? AND substr(was.gateway, 1, ?) = ?`,
    )
    .all(to, from, platform.length + 1, `${platform}:`);
  for (const { before, since } of both) {
    db.prepare(
      `UPDATE session_messages SET session_id = ?1,
         seq = seq - 1 - (SELECT max(seq) FROM session_messages WHERE session_id = ?2) + coalesce((SELECT min(seq) FROM session_messages WHERE session_id = ?1), 0)
       WHERE session_id = ?2`,
    ).run(since, before);
    db.prepare(
      `UPDATE sessions SET
         context_token_count = sessions.context_token_count + was.context_token_count,
         created_at = min(sessions.created_at, was.created_at),
         started_at = min(sessions.started_at, was.started_at),
         model_override = coalesce(sessions.model_override, was.model_override),
         effort_override = coalesce(sessions.effort_override, was.effort_override),
         opened_by = coalesce(sessions.opened_by, was.opened_by),
         active_artifact = coalesce(sessions.active_artifact, was.active_artifact),
         title = coalesce(sessions.title, was.title),
         given_title = coalesce(sessions.given_title, was.given_title)
       FROM (SELECT * FROM sessions WHERE id = ?) AS was WHERE sessions.id = ?`,
    ).run(before, since);
    db.prepare("DELETE FROM sessions WHERE id = ?").run(before);
  }
  return both.length;
}
