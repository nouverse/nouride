/**
 * Conversation persistence — §6.4, §14 SPEC.
 *
 * A conversation is a `sessions` row, keyed by (agent, chat, gateway), and its messages, one
 * `session_messages` row each (`069_baseline.sql`). The reason it is persisted at all: a restart
 * mid-conversation should not amnesia the agent.
 *
 * It was one JSON column, on the argument that a conversation is always read and written whole. Read
 * whole, yes; but writing it whole meant every turn rewrote the entire history — a 300 KB conversation
 * is some seventy pages through the WAL and again at the checkpoint, for the few kilobytes a turn adds.
 * Callers still hand `save` the whole conversation; the store keeps every row that is unchanged
 * and writes the rest (`planKeep`).
 */

import {
  createLogger,
  sessionIdFor,
  type ChatMessage,
  type Session,
  type SessionKey,
  type SessionType,
  type Port,
} from "@nouride/shared";
import { sha256Text, type SqliteDb } from "@nouride/runtime";

const log = createLogger("sessions");

interface SessionRow {
  id: string;
  agent_id: string;
  chat_id: string;
  gateway: string;
  context_token_count: number;
  session_type: string;
  status: string;
  created_at: number;
  started_at: number;
  updated_at: number;
  opened_by: string | null;
  title: string | null;
  given_title: string | null;
}

/**
 * The first person who said something in a conversation, as `[[people]]` writes an id (`web:<account id>`,
 * `telegram:814…`), from its turn records: a turn with no cause, from a sender that is neither the daemon's own nor
 * another agent's. `083_conversation_opener.sql` filled the rows from before with the same words.
 */
const PERSON = "substr(t.gateway_id, 1, instr(t.gateway_id, ':') - 1) || ':' || t.sender_id";
const A_PERSON = `t.cause IS NULL AND t.sender_id IS NOT NULL AND t.sender_id <> ''
    AND t.sender_id <> 'nouride:system' AND t.sender_id NOT LIKE 'agent:%' AND instr(t.gateway_id, ':') > 1`;
const FIRST_PERSON = `(SELECT ${PERSON} FROM turn_records t WHERE t.session_id = ? AND ${A_PERSON} ORDER BY t.started_at, t.rowid LIMIT 1)`;

/**
 * The same question of one turn, for a conversation whose row is not written yet: its first turn is still running.
 * `FIRST_PERSON`'s rule in code; a test holds the two to one answer.
 */
export function personWhoOpened(turn: { gatewayId: string; senderId?: string | undefined; cause?: unknown }): string | undefined {
  const at = turn.gatewayId.indexOf(":");
  const sender = turn.senderId ?? "";
  if (turn.cause || at < 1 || !sender || sender === "nouride:system" || sender.startsWith("agent:")) return undefined;
  return `${turn.gatewayId.slice(0, at)}:${sender}`;
}

export interface LoadedSession extends Session {
  messages: ChatMessage[];
}

/** A conversation's `/model` and `/effort` as its row keeps them (076): null is none, the agent's own. */
export interface StoredChoices {
  model: string | null;
  effort: string | null;
}

/** How to page and narrow the conversation list. Every field is optional; none of them is a default. */
export interface SessionListOptions {
  /** At most this many, newest first. Capped at 500 — this is a list somebody scrolls. */
  limit?: number;
  /** Only conversations last touched before this moment. The "load more" cursor. */
  before?: number;
  agentId?: string;
  /** Matched against the conversation's opening question and its chat id. */
  query?: string;
  /**
   * With `query`, a search of people too: a conversation whose opener's address holds the words, or whose opener is one
   * of these (`opened_by`: those whose name holds them, where names are kept). An open agent's page lists strangers, who
   * are looked for by name or number; the household's list is searched by what was asked, and does not pass it.
   */
  queryOpeners?: readonly string[];
  /** Leave out one connection's conversations — the missions' own, which are not a person's chats. */
  notGateway?: string;
  /** Only one connection's conversations: an agent's newest in the dashboard, past a busy bot's chats elsewhere. */
  gateway?: string;
  /** Only these connections' conversations: an open agent's with the public, on the connections it owns. None given is none. */
  gateways?: readonly string[];
  /**
   * Leave out each of these agents' conversations on these connections of its own: an open agent's with the public,
   * which have a place of their own. Another agent's conversation on such a connection is a known person's, and stays.
   */
  notPublic?: readonly { agentId: string; gateways: readonly string[] }[];
  /** Only the conversations one of these opened (`opened_by`): a reader's own. None given is none of them. */
  openedBy?: readonly string[];
  /** Only the conversations none of these opened, or nobody did: the ones nobody in People is known for. */
  notOpenedBy?: readonly string[];
}

/**
 * An address's own part in SQL: what comes before an `@` that is not its first character. A WhatsApp number's
 * `62812@s.whatsapp.net` is `62812`; a Telegram `@name` and an id with no `@` are themselves.
 */
const ownPart = (expr: string) => `(CASE WHEN instr(${expr}, '@') > 1 THEN substr(${expr}, 1, instr(${expr}, '@') - 1) ELSE ${expr} END)`;

export class SessionStore {
  constructor(private readonly db: SqliteDb) {}

  /** Existing session, or a fresh empty one that is not written until it has content. */
  load(key: SessionKey, type: SessionType = "main"): LoadedSession {
    const id = sessionIdFor(key);
    const row = this.db
      .prepare<SessionRow>("SELECT * FROM sessions WHERE id = ?")
      .get(id);

    if (!row) {
      const now = Date.now();
      return {
        id,
        agentId: key.agentId,
        chatId: key.chatId,
        gatewayId: key.gatewayId,
        sessionType: type,
        status: "active",
        contextTokenCount: 0,
        createdAt: now,
        startedAt: now,
        updatedAt: now,
        messages: [],
      };
    }

    return { ...toSession(row), messages: this.messagesOf(id) };
  }

  /** Whether a conversation still holds anything said in it. */
  kept(id: string): boolean {
    return this.db.prepare<{ one: number }>("SELECT 1 AS one FROM session_messages WHERE session_id = ? LIMIT 1").get(id) !== null;
  }

  /** A conversation by its id, with its messages, or null where there is none: for what holds only the id. */
  byId(id: string): LoadedSession | null {
    const row = this.db.prepare<SessionRow>("SELECT * FROM sessions WHERE id = ?").get(id);
    return row ? { ...toSession(row), messages: this.messagesOf(id) } : null;
  }

  save(key: SessionKey, messages: ChatMessage[], tokenCount: number): void {
    this.write(key, messages, tokenCount, false);
  }

  /**
   * `/new` — drop the history, keep the row so created_at survives.
   *
   * `started_at` does *not* survive: it dates the conversation, not the chat. `created_at` is the wrong
   * column for "did this conversation start before today's boundary" — the rollover would fire, clear
   * the history, and still see the old day, so every message after it would roll over again, each
   * capturing an empty conversation.
   */
  clear(key: SessionKey): void {
    this.write(key, [], 0, true);
  }

  /**
   * This conversation's `/model` and `/effort` (076). On its row rather than in memory: the daemon restarts at every
   * update, and each restart dropped them. What a stored value means, and one no longer usable, is `ModelOverrides`'.
   */
  choices(id: string): StoredChoices {
    const row = this.db
      .prepare<{ model_override: string | null; effort_override: string | null }>("SELECT model_override, effort_override FROM sessions WHERE id = ?")
      .get(id);
    return { model: row?.model_override ?? null, effort: row?.effort_override ?? null };
  }

  /**
   * Keep `/model`'s choice on the conversation's row. Made before its first message, it writes the row then, since the
   * row is where it is kept: not started (0), so a room's look-back and a daily rollover still count from that message.
   */
  keepModel(key: SessionKey, model: string): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO sessions (id, agent_id, chat_id, gateway, created_at, started_at, updated_at, model_override)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(id) DO UPDATE SET model_override = excluded.model_override`,
      )
      .run(sessionIdFor(key), key.agentId, key.chatId, key.gatewayId, now, now, model);
  }

  /**
   * The conversation an answer with no model in it was written into (a command's, a notice's, `TurnStore.note`): its
   * row, not started (0), when it has none yet, as `keepModel` writes one. Without it, `/status` sent before the first
   * message left a turn the dashboard listed under no conversation and `DELETE /sessions/<id>` could not reach. Who
   * opened it is read from the turn just noted; a row already there is left as it is.
   */
  keepAnswered(key: SessionKey): void {
    const id = sessionIdFor(key);
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO sessions (id, agent_id, chat_id, gateway, created_at, started_at, updated_at, opened_by)
         VALUES (?, ?, ?, ?, ?, 0, ?, ${FIRST_PERSON})
         ON CONFLICT(id) DO NOTHING`,
      )
      .run(id, key.agentId, key.chatId, key.gatewayId, now, now, id);
  }

  /**
   * The conversation a first message was just taken for, before that message is a turn: its row, not started (0), its
   * opener the sender, as `keepAnswered` writes one from a turn. A message with a file waits for the rest of its burst
   * before it is a turn (`BATCH_WINDOW_MS`), and until then the id its sender was answered with named nothing: the
   * plan, the model and the page beside a new chat were refused, and not asked for again until the turn ended. A row a
   * choice wrote a moment before takes the opener; a conversation that has started, or is somebody's, is left as it is.
   */
  keepOpened(key: SessionKey, openedBy: string | undefined): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO sessions (id, agent_id, chat_id, gateway, created_at, started_at, updated_at, opened_by)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(id) DO UPDATE SET opened_by = COALESCE(sessions.opened_by, excluded.opened_by) WHERE sessions.started_at = 0`,
      )
      .run(sessionIdFor(key), key.agentId, key.chatId, key.gatewayId, now, now, openedBy ?? null);
  }

  /**
   * Name the conversation (107), once: a name it has already is kept. `startedAt`: the conversation named, as it was
   * when its turn began; one started again since (`/new` while the name was asked for) is another, and is not named.
   * False where it had a name, was started again, or is not there.
   */
  nameOnce(id: string, title: string, startedAt: number): boolean {
    return Number(this.db.prepare("UPDATE sessions SET title = ? WHERE id = ? AND title IS NULL AND started_at = ?").run(title, id, startedAt).changes ?? 0) > 0;
  }

  /** Whether it has its automatic name (`nameOnce`): another would not be kept. */
  named(id: string): boolean {
    return this.db.prepare<{ one: number }>("SELECT 1 AS one FROM sessions WHERE id = ? AND title IS NOT NULL").get(id) !== null;
  }

  /**
   * The name a person gives it (108), or null to take theirs away: the automatic one (`nameOnce`) is then back, or the
   * first thing asked in it. A column of its own, so neither writes over the other. Theirs stays through `/new`, `/reset`
   * and the daily rollover: a chat on Telegram is one row for good, and its name would be gone by the next morning.
   *
   * One whose first turn is still running has no row yet, and is given one first (`keepAnswered`).
   */
  rename(key: SessionKey, title: string | null): void {
    this.keepAnswered(key);
    this.db.prepare("UPDATE sessions SET given_title = ? WHERE id = ?").run(title, sessionIdFor(key));
  }

  /** The conversation's active artifact (103): a path in its agent's folder, under `artifacts/`; null for none. */
  activeArtifact(id: string): string | null {
    return this.db.prepare<{ active_artifact: string | null }>("SELECT active_artifact FROM sessions WHERE id = ?").get(id)?.active_artifact ?? null;
  }

  /** Point the conversation at an artifact, or at none. Its rules (the agent's own folder, the real path) are the caller's. */
  setArtifact(id: string, path: string | null): void {
    this.db.prepare("UPDATE sessions SET active_artifact = ? WHERE id = ?").run(path, id);
  }

  /** And `/effort`'s, the same way. */
  keepEffort(key: SessionKey, effort: string): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO sessions (id, agent_id, chat_id, gateway, created_at, started_at, updated_at, effort_override)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(id) DO UPDATE SET effort_override = excluded.effort_override`,
      )
      .run(sessionIdFor(key), key.agentId, key.chatId, key.gatewayId, now, now, effort);
  }

  /** Drop `/model`'s choice: `/model default`, and the endings that drop it (`pipeline/conversation-end.ts`). */
  dropModel(id: string): void {
    this.db.prepare("UPDATE sessions SET model_override = NULL WHERE id = ?").run(id);
  }

  /**
   * Every conversation of an agent back on its agent's own model and effort: what answers the agent was changed, and
   * a model picked in a chat is a name the one before took. Kept, a chat on Gemini asked Claude Code for Gemini.
   */
  dropChoicesOf(agentId: string): void {
    this.db.prepare("UPDATE sessions SET model_override = NULL, effort_override = NULL WHERE agent_id = ? AND (model_override IS NOT NULL OR effort_override IS NOT NULL)").run(agentId);
  }

  /** And `/effort`'s: `/effort default`, a lock, and the same endings. */
  dropEffort(id: string): void {
    this.db.prepare("UPDATE sessions SET effort_override = NULL WHERE id = ?").run(id);
  }

  /**
   * The conversation row's counters, and the messages that changed — in one transaction, or a savepoint
   * inside the turn's settle (`pipeline/turn.ts`), which commits it with the journal and the record.
   *
   * Which rows stay is decided on their hashes alone, read without their messages (the column comes
   * before `message` in the row, so SQLite stops short of its overflow pages).
   */
  private write(
    key: SessionKey,
    messages: ChatMessage[],
    tokenCount: number,
    restart: boolean,
  ): void {
    const id = sessionIdFor(key);
    const now = Date.now();
    /**
     * A new conversation started when its first message came, not when its first turn was written at the end: written
     * then, the usage that turn recorded was older than the conversation, and `/status` — which counts usage since it
     * started — said a coding CLI's tokens were "none reported" after its first answer (0.8.13, found live). A row a
     * choice wrote before any message has not started (`keepModel`), and takes its start from this save.
     */
    const started = Math.min(now, ...messages.flatMap((message) => (typeof message.timestamp === "number" ? [message.timestamp] : [])));
    const texts = messages.map((message) => JSON.stringify(message));
    const hashes = texts.map(messageHash);

    this.db.transaction(() => {
      this.db
        .prepare(
          // Who opened it, once a person has said something in it — the turn this save ends is recorded already — and
          // never anyone after: a second person in a chat does not make it theirs.
          `INSERT INTO sessions (id, agent_id, chat_id, gateway, context_token_count,
                                 session_type, status, created_at, started_at, updated_at, opened_by)
           VALUES (?, ?, ?, ?, ?, 'main', 'active', ?, ?, ?, ${FIRST_PERSON})
           ON CONFLICT(id) DO UPDATE SET
             context_token_count = excluded.context_token_count,
             started_at = CASE WHEN ? OR sessions.started_at = 0 THEN excluded.started_at ELSE sessions.started_at END,
             updated_at = excluded.updated_at,
             opened_by = COALESCE(sessions.opened_by, excluded.opened_by),
             title = CASE WHEN ? THEN NULL ELSE sessions.title END`,
        )
        .run(id, key.agentId, key.chatId, key.gatewayId, tokenCount, now, started, now, id, restart ? 1 : 0, restart ? 1 : 0);

      const stored = this.db
        .prepare<{ seq: number; hash: string | null }>("SELECT seq, hash FROM session_messages WHERE session_id = ? ORDER BY seq")
        .all(id);
      const { from, kept } = planKeep(
        stored.map((row) => row.hash),
        hashes,
      );
      if (kept === 0) {
        if (stored.length > 0) this.db.prepare("DELETE FROM session_messages WHERE session_id = ?").run(id);
      } else {
        const first = stored[from]!.seq;
        const last = stored[from + kept - 1]!.seq;
        if (from > 0) this.db.prepare("DELETE FROM session_messages WHERE session_id = ? AND seq < ?").run(id, first);
        if (from + kept < stored.length) this.db.prepare("DELETE FROM session_messages WHERE session_id = ? AND seq > ?").run(id, last);
      }
      const next = kept === 0 ? 0 : stored[from + kept - 1]!.seq + 1;
      const insert = this.db.prepare("INSERT INTO session_messages (session_id, seq, hash, message) VALUES (?, ?, ?, ?)");
      for (let i = kept; i < texts.length; i += 1) insert.run(id, next + i - kept, hashes[i]!, texts[i]!);
    });
  }

  /**
   * A conversation's messages, in order.
   *
   * One that cannot be read starts the conversation fresh instead of throwing, as a corrupt `context`
   * column did. Skipping only that message is not an option: a tool result whose call is gone, or a call
   * whose result is, is a request Anthropic refuses outright — the whole history would fail where an empty
   * one answers. The next save replaces the rows, the unreadable one with them.
   */
  private messagesOf(id: string): ChatMessage[] {
    const rows = this.db
      .prepare<{ message: string }>("SELECT message FROM session_messages WHERE session_id = ? ORDER BY seq")
      .all(id);
    const messages: ChatMessage[] = [];
    for (const row of rows) {
      const message = parseMessage(row.message);
      if (!message) {
        log.error("a message of this conversation is unreadable: starting fresh", { session: id, messages: rows.length });
        return [];
      }
      messages.push(message);
    }
    return messages;
  }

  /**
   * Every conversation, newest first — a page at a time, and searchable.
   *
   * This was `LIMIT 100` with no way to ask for the next hundred, which made the dashboard's history
   * a list that silently stopped. The reasoning at the time was that "an operator who needs the
   * thousandth-oldest conversation is looking for something a list cannot help them find anyway", and
   * that is true of a *list*. It is the argument for search, not for a cap: the answer to a long
   * history is to be able to page through it and to search it, not to pretend the older half is not
   * there.
   *
   * `before` is a cursor on `updated_at` rather than an offset, so a conversation that moves to the
   * top while somebody is scrolling does not push a row they have already seen onto the next page.
   */
  list(options: SessionListOptions = {}): Session[] {
    const { where, params } = this.filter(options);
    const limit = Math.max(1, Math.min(options.limit ?? 100, 500));
    return this.db
      .prepare<SessionRow>(
        `SELECT s.* FROM sessions s ${where} ORDER BY s.updated_at DESC LIMIT ?`,
      )
      .all(...params, limit)
      .map(toSession);
  }

  /** Every agent with a conversation among these, the one talked to last first: whether or not it is still there. */
  agents(options: Omit<SessionListOptions, "limit" | "before" | "agentId" | "query"> = {}): string[] {
    const { where, params } = this.filter(options);
    return this.db
      .prepare<{ agent_id: string }>(`SELECT s.agent_id FROM sessions s ${where} GROUP BY s.agent_id ORDER BY MAX(s.updated_at) DESC`)
      .all(...params)
      .map((row) => row.agent_id);
  }

  /** How many there are in total — the number the history badge should be showing. */
  count(options: Omit<SessionListOptions, "limit" | "before"> = {}): number {
    const { where, params } = this.filter(options);
    const row = this.db
      .prepare<{ n: number }>(`SELECT COUNT(*) AS n FROM sessions s ${where}`)
      .get(...params);
    return row?.n ?? 0;
  }

  /**
   * The shared WHERE clause, and why the search reaches into `turn_records`.
   *
   * What the dashboard shows as a conversation's name is the first thing that was asked in it, which
   * lives in the turn records rather than here — so a search that only looked at this table could
   * match nothing a reader can see on screen. The alternative was to fetch every title and filter in
   * the route, which is the same join done worse: unindexed, in application memory, and paged after
   * the fact. Same database, one statement.
   */
  private filter(options: SessionListOptions): { where: string; params: unknown[] } {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options.agentId) {
      clauses.push("s.agent_id = ?");
      params.push(options.agentId);
    }
    if (options.notGateway) {
      clauses.push("s.gateway <> ?");
      params.push(options.notGateway);
    }
    if (options.gateway) {
      clauses.push("s.gateway = ?");
      params.push(options.gateway);
    }
    if (options.gateways) {
      if (options.gateways.length === 0) clauses.push("0");
      else {
        clauses.push(`s.gateway IN (${options.gateways.map(() => "?").join(", ")})`);
        params.push(...options.gateways);
      }
    }
    for (const open of options.notPublic ?? []) {
      if (open.gateways.length === 0) continue;
      clauses.push(`NOT (s.agent_id = ? AND s.gateway IN (${open.gateways.map(() => "?").join(", ")}))`);
      params.push(open.agentId, ...open.gateways);
    }
    if (options.notOpenedBy && options.notOpenedBy.length > 0) {
      clauses.push(`(s.opened_by IS NULL OR s.opened_by NOT IN (${options.notOpenedBy.map(() => "?").join(", ")}))`);
      params.push(...options.notOpenedBy);
    }
    if (options.openedBy) {
      if (options.openedBy.length === 0) clauses.push("0");
      else {
        clauses.push(`s.opened_by IN (${options.openedBy.map(() => "?").join(", ")})`);
        params.push(...options.openedBy);
      }
    }
    if (options.before !== undefined) {
      clauses.push("s.updated_at < ?");
      params.push(options.before);
    }
    const query = options.query?.trim();
    if (query) {
      // Escaped, because `%` and `_` are wildcards and an operator searching for `100%` means it
      // literally. LIKE is case-insensitive for ASCII in SQLite, which is the whole requirement.
      const like = `%${query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
      const openers = options.queryOpeners;
      // A search of people: the chat's id and the opener's address on their own part, without the app's name before
      // or its domain after (`@s.whatsapp.net`, `@g.us`), which every row of that app holds and no person typed. An
      // address typed whole, `62812@s.whatsapp.net` as the page shows one with no name, is matched whole.
      const whole = query.indexOf("@") > 0;
      const own = (expr: string) => (whole ? expr : ownPart(expr));
      const chat = openers ? own("s.chat_id") : "s.chat_id";
      const people = openers
        ? ` OR ${own("substr(s.opened_by, instr(s.opened_by, ':') + 1)")} LIKE ? ESCAPE '\\'${openers.length > 0 ? ` OR s.opened_by IN (${openers.map(() => "?").join(", ")})` : ""}`
        : "";
      clauses.push(
        `((SELECT t.prompt FROM turn_records t WHERE t.session_id = s.id ORDER BY t.rowid LIMIT 1)
            LIKE ? ESCAPE '\\'
          OR s.title LIKE ? ESCAPE '\\'
          OR s.given_title LIKE ? ESCAPE '\\'
          OR ${chat} LIKE ? ESCAPE '\\'${people})`,
      );
      params.push(like, like, like, like, ...(openers ? [like, ...openers] : []));
    }

    return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
  }

  /**
   * Who opened a chat, whichever agent's conversation there says it: one person's private chat is theirs with every
   * agent. From a turn while no conversation there has a row yet. What decides who may stop a turn in a chat, or read a
   * helper's work in it.
   */
  openerOfChat(gatewayId: string, chatId: string): string | undefined {
    const row = this.db
      .prepare<{ opener: string | null }>(
        `SELECT COALESCE(
           (SELECT opened_by FROM sessions WHERE gateway = ? AND chat_id = ? AND opened_by IS NOT NULL ORDER BY created_at LIMIT 1),
           (SELECT ${PERSON} FROM turn_records t WHERE t.gateway_id = ? AND t.chat_id = ? AND ${A_PERSON} ORDER BY t.started_at, t.rowid LIMIT 1)
         ) AS opener`,
      )
      .get(gatewayId, chatId, gatewayId, chatId);
    return row?.opener ?? undefined;
  }

  /**
   * The transcript of one conversation, by its id.
   *
   * Separate from `load`, which takes the three fields the id is built from — a caller holding a
   * session row has the id already, and reconstructing a key from it just to look up the row it came
   * from is a round trip through a format that could drift.
   */
  messagesById(id: string): ChatMessage[] | null {
    const row = this.db
      .prepare<SessionRow>(
        "SELECT * FROM sessions WHERE id = ? OR chat_id = ? ORDER BY updated_at DESC LIMIT 1",
      )
      .get(id, id);
    if (!row) return null;
    return this.messagesOf(row.id);
  }

  /**
   * One conversation's row, by id or by chat id.
   *
   * The same lenient lookup `messagesById` does, for the same reason: a caller holding a chat id from
   * a URL should not have to reconstruct a session key to ask whether the conversation exists.
   */
  find(id: string): Session | null {
    const row = this.db
      .prepare<SessionRow>(
        "SELECT * FROM sessions WHERE id = ? OR chat_id = ? ORDER BY updated_at DESC LIMIT 1",
      )
      .get(id, id);
    return row ? toSession(row) : null;
  }

  /**
   * Delete one conversation outright.
   *
   * Distinct from `clear`, which empties the history and keeps the row so the agent stays in the
   * chat. This is the dashboard's delete: the conversation should stop being listed at all. Turn
   * records are the caller's to remove — they are a different table with a different lifetime, and a
   * store that reached into it would be two stores.
   */
  delete(id: string): boolean {
    return this.db.transaction(() => {
      this.db.prepare("DELETE FROM session_messages WHERE session_id = ?").run(id);
      return Number(this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id).changes ?? 0) > 0;
    });
  }

  /**
   * Delete conversations untouched for `retentionDays`.
   *
   * `updated_at`, not `created_at`: a chat that has run daily for a year is the *least* disposable
   * row in the table, and keying on when it started would delete exactly that one first.
   *
   * `0` disables the sweep rather than deleting everything — the same off position `[attachments]
   * retention_days` uses. A knob whose zero means "wipe the database" is a knob that eventually
   * wipes a database.
   */
  sweep(retentionDays: number, now: number = Date.now()): number {
    if (retentionDays <= 0) return 0;
    const cutoff = now - retentionDays * 24 * 60 * 60_000;
    return this.db.transaction(() => {
      this.db.prepare("DELETE FROM session_messages WHERE session_id IN (SELECT id FROM sessions WHERE updated_at < ?)").run(cutoff);
      return Number(this.db.prepare("DELETE FROM sessions WHERE updated_at < ?").run(cutoff).changes ?? 0);
    });
  }

}

function toSession(row: SessionRow): Session {
  const title = row.given_title ?? row.title;
  return {
    id: row.id,
    agentId: row.agent_id,
    chatId: row.chat_id,
    // The `gateway` column holds the instance id (`telegram:nouva`), which is what keys a
    // conversation — two bots on one platform are two different chats.
    gatewayId: row.gateway,
    sessionType: row.session_type as SessionType,
    status: row.status as Session["status"],
    contextTokenCount: row.context_token_count,
    createdAt: row.created_at,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    ...(row.opened_by ? { openedBy: row.opened_by } : {}),
    ...(title ? { title } : {}),
  };
}

/**
 * One stored message, or null when it is not one.
 *
 * Null rather than a throw: the alternative is an agent that can never answer in that chat again, in a
 * way only a SQL client can fix. Losing history is bad; being permanently stuck is worse.
 */
function parseMessage(text: string): ChatMessage | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as ChatMessage) : null;
  } catch {
    return null;
  }
}

/** What a stored message is compared by: 64 bits of its sha256 — a collision within one conversation is not a risk worth a wider column. */
function messageHash(text: string): string {
  return sha256Text(text).slice(0, 16);
}

/**
 * Which stored rows a save keeps: `kept` of them, starting at `from`, equal to the first `kept` messages it is
 * handed. Everything before `from` and after the kept run is deleted, and the messages after the first `kept`
 * are written after it. Pure, and the whole of what makes a turn's write small.
 *
 * What a conversation's saves look like, and what each keeps:
 * - a turn added messages: every stored row, and the new ones are written;
 * - the conversation reached its cap (`capStoredTurns`) and its oldest turn went: the rows after that turn;
 * - compaction replaced the history with a summary, or an older message was changed (a tool result trimmed to
 *   make room): the rows before the first that differs — compaction's summary differs at the first, so a
 *   compaction writes the conversation once, as every turn used to;
 * - `/new`: none.
 *
 * Of the runs that line up, the longest is kept, the earliest on a tie. A row without a hash (moved by `055`)
 * matches nothing, so it is written once more, with its hash.
 */
export function planKeep(stored: readonly (string | null)[], next: readonly string[]): { from: number; kept: number } {
  let best = { from: 0, kept: 0 };
  if (next.length === 0) return best;
  // A run starting at `from` keeps at most what is left after it: once that is no more than the best, stop.
  for (let from = 0; stored.length - from > best.kept; from += 1) {
    if (stored[from] !== next[0]) continue;
    let kept = 1;
    while (kept < next.length && from + kept < stored.length && stored[from + kept] === next[kept]) kept += 1;
    if (kept > best.kept) best = { from, kept };
  }
  return best;
}

/**
 * A conversation's history, as the daemon depends on it.
 *
 * Business logic takes this, never `SessionStore` — see `Port` in `@nouride/shared` for why it is derived
 * from the class rather than hand-written, and what that does and does not buy.
 */
export type SessionsPort = Port<SessionStore>;
