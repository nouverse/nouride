/**
 * Tokens for Nouride's MCP server (`mcp_tokens` in `069_baseline.sql`), each one app a person connected. The value is
 * made here, shown once, and only its hash kept; a request is matched by hashing what it carries. An app that signs in
 * by itself is one among them, opened by short keys of its own (`sign-in.store.ts`).
 */

import { randomBytes, sha256Text, type SqliteDb } from "@nouride/runtime";
import { APP_KEY, type Port } from "@nouride/shared";
import { appNameOf } from "./app-name.ts";
import { scopesFromColumn, scopesToColumn, type Scope } from "./scopes.ts";
import { endSessionKeys } from "./session-keys.store.ts";

export interface McpToken {
  id: string;
  /** The `[[people]]` key it belongs to: memory is what this person would see. */
  person: string;
  /**
   * The dashboard account of theirs it acts by, as People writes one, and by no other of theirs once that is gone. Null
   * for whoever has none, and is known here by a chat or by name alone.
   */
  account: string | null;
  agents: string[];
  scopes: Scope[];
  /** The client — `claude_code`, `zed` — and where its notes say they came from. */
  label: string;
  /** Which of the dashboard's cards it was connected from; null for one made on the command line. */
  app: string | null;
  /** What it is listed as, and what an agent is told; null until the app's first call says what it is called (`app-name.ts`). */
  name: string | null;
  createdAt: number;
  lastUsedAt: number | null;
  /** When it stops working, and how many days it was given; both null for one that never does. */
  expiresAt: number | null;
  lastsDays: number | null;
  /** It is being set up again: until a call carries its new key, or its app has signed in anew, what the app holds still works. */
  renewing: boolean;
  /** Its app signs in by itself: there is no key for anybody to put in it. */
  signsIn: boolean;
}

interface Row {
  id: string;
  person: string;
  account: string | null;
  agents: string;
  scopes: string;
  label: string;
  app: string | null;
  name: string | null;
  created_at: number;
  last_used_at: number | null;
  expires_at: number | null;
  lasts_days: number | null;
  next_hash: string | null;
  signs_in: number;
}

const COLUMNS = "id, person, account, agents, scopes, label, app, name, created_at, last_used_at, expires_at, lasts_days, next_hash, signs_in";

const DAY_MS = 24 * 60 * 60 * 1000;
const endOf = (from: number, days: number | null): number | null => (days === null ? null : from + days * DAY_MS);
const newValue = (): string => `${APP_KEY}${randomBytes(32).toString("base64url")}`;

/** Who a connection acts for and what it may do. `lastsDays` null is one that never ends, which somebody has to ask for. */
export interface Access {
  person: string;
  agents: readonly string[];
  scopes: readonly Scope[];
  lastsDays: number | null;
}

/** A connection as it is made. With no `name`, it takes the one its app gives at its first call. */
export interface NewToken extends Access {
  label: string;
  app?: string | null;
  name?: string | null;
  now: number;
}

export class McpTokenStore {
  constructor(
    private readonly db: SqliteDb,
    /** The dashboard account somebody in People has now, by their key (`app-person.ts`). */
    readonly accountOf: (person: string) => string | null,
  ) {}

  /** As the row says it. One with no account yet goes by the one its person has now. */
  private read(row: Row): McpToken {
    return {
      id: row.id,
      person: row.person,
      account: row.account ?? this.accountOf(row.person),
      agents: row.agents.split(",").filter(Boolean),
      scopes: scopesFromColumn(row.scopes),
      label: row.label,
      app: row.app,
      name: row.name,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      expiresAt: row.expires_at,
      lastsDays: row.lasts_days,
      renewing: row.next_hash !== null,
      signsIn: row.signs_in === 1,
    };
  }

  /** A new token; `value` is the only time it exists outside the client that holds it. */
  create(input: NewToken): { token: McpToken; value: string } {
    const value = newValue();
    return { token: this.insert(input, value, false), value };
  }

  /** A connection for an app that signs in by itself: it opens to nobody until the app has. */
  awaiting(input: NewToken): McpToken {
    return this.insert(input, newValue(), true);
  }

  private insert(input: NewToken, value: string, signsIn: boolean): McpToken {
    const id = randomBytes(6).toString("hex");
    const row: Row = {
      id,
      person: input.person,
      account: this.accountOf(input.person),
      agents: input.agents.join(","),
      scopes: scopesToColumn(input.scopes),
      label: input.label,
      app: input.app ?? null,
      name: input.name ?? null,
      created_at: input.now,
      last_used_at: null,
      expires_at: endOf(input.now, input.lastsDays),
      lasts_days: input.lastsDays,
      next_hash: null,
      signs_in: signsIn ? 1 : 0,
    };
    this.db
      .prepare("INSERT INTO mcp_tokens (id, token_hash, person, account, agents, scopes, label, app, name, created_at, expires_at, lasts_days, signs_in) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, sha256Text(value), row.person, row.account, row.agents, row.scopes, row.label, row.app, row.name, row.created_at, row.expires_at, row.lasts_days, row.signs_in);
    return this.read(row);
  }

  /**
   * Whose a connection is, what it may do and how long it lasts from now, changed where it stands: its app keeps its key,
   * and its next call is held to what is said here, by the account its person has now. Null for one that is not there.
   */
  change(id: string, to: Partial<Access>, now: number): McpToken | null {
    const was = this.live(id);
    if (!was) return null;
    const next = { ...was, ...to, ...(to.lastsDays === undefined ? {} : { expiresAt: endOf(now, to.lastsDays) }) };
    this.db
      .prepare("UPDATE mcp_tokens SET person = ?, account = ?, agents = ?, scopes = ?, lasts_days = ?, expires_at = ? WHERE id = ?")
      .run(next.person, this.accountOf(next.person), next.agents.join(","), scopesToColumn(next.scopes), next.lastsDays, next.expiresAt, id);
    // The computers set up until now are the person's before: what is said there is not the next one's, who is not told of there.
    if (!next.scopes.includes("sessions") || next.person !== was.person) endSessionKeys(this.db, id);
    return this.live(id);
  }

  /**
   * A connection set up again: a new key for it, and it lasts as long again as it was given, by the account its person has
   * now. The key its app holds goes on until the new one is first used, so to look at how an app is set up breaks nothing;
   * one past its time is not brought back by it. For an app that signs in by itself there is no key to give, and a yes says
   * how long: it only waits to be signed in to again. Null for one that is not there.
   */
  renew(id: string, now: number): { token: McpToken; value: string | null } | null {
    const was = this.live(id);
    if (!was) return null;
    const value = newValue();
    const hash = sha256Text(value);
    const account = this.accountOf(was.person);
    if (was.signsIn) {
      // Nobody is given it, so nothing is ever opened by it.
      this.db.prepare("UPDATE mcp_tokens SET next_hash = ?, account = ? WHERE id = ?").run(hash, account, id);
      return { token: this.live(id)!, value: null };
    }
    const ended = was.expiresAt !== null && was.expiresAt <= now;
    this.db
      .prepare("UPDATE mcp_tokens SET next_hash = ?, token_hash = COALESCE(?, token_hash), expires_at = ?, account = ? WHERE id = ?")
      .run(hash, ended ? hash : null, endOf(now, was.lastsDays), account, id);
    return { token: this.live(id)!, value };
  }

  /**
   * As the daemon starts, each connection with no account yet takes the one its person has: used since or not, it stops
   * once that one is taken off them. One from before its account was written down has none until then.
   */
  settleAccounts(): void {
    for (const { id, person } of this.db.prepare<Pick<Row, "id" | "person">>("SELECT id, person FROM mcp_tokens WHERE account IS NULL AND revoked_at IS NULL").all()) {
      this.db.prepare("UPDATE mcp_tokens SET account = ? WHERE id = ?").run(this.accountOf(person), id);
    }
  }

  /** The name an app gave itself, for a connection that has none yet; one a person gave it is kept. */
  named(id: string, name: string, label: string): void {
    this.db.prepare("UPDATE mcp_tokens SET name = ?, label = ? WHERE id = ? AND name IS NULL").run(name, label, id);
  }

  /** What a connection is called, one taken back too: its conversations are still there. Null for one that never was. */
  nameOf(id: string): string | null {
    const row = this.db.prepare<{ name: string | null }>("SELECT name FROM mcp_tokens WHERE id = ?").get(id);
    return row ? appNameOf(row) : null;
  }

  /**
   * The live token this value is, marking it used; null for anything else — a revoked one, and one past its time. A token
   * that never expired was a credential copied into an editor's settings that stayed good for as long as nobody
   * remembered to revoke it.
   */
  use(value: string, now: number): McpToken | null {
    const row = this.opened(value, now);
    if (!row) return null;
    // A key made again, at its first use: the one before it opens nothing from here on.
    if (row.next_hash === sha256Text(value)) {
      this.db.prepare("UPDATE mcp_tokens SET token_hash = next_hash, next_hash = NULL WHERE id = ?").run(row.id);
      row.next_hash = null;
    }
    // One whose person had no account until now is held to the one they have, from this call on.
    const account = row.account ?? this.accountOf(row.person);
    this.db.prepare("UPDATE mcp_tokens SET last_used_at = ?, account = ? WHERE id = ?").run(now, account, row.id);
    return this.read({ ...row, account, last_used_at: now });
  }

  /** The connection a key opens now, which is no use of it: asked for a stream that was opened with it and goes on. */
  opens(value: string, now: number): McpToken | null {
    const row = this.opened(value, now);
    return row ? this.read(row) : null;
  }

  private opened(value: string, now: number): Row | null {
    if (!value.startsWith(APP_KEY)) return null;
    const hash = sha256Text(value);
    return (
      this.db
        .prepare<Row>(
          `SELECT ${COLUMNS} FROM mcp_tokens
           WHERE (token_hash = ? OR next_hash = ? OR id = (SELECT connection FROM mcp_access WHERE hash = ? AND expires_at > ?))
             AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`,
        )
        .get(hash, hash, hash, now, now) ?? null
    );
  }

  /** One that was not taken back, past its time or not. */
  live(id: string): McpToken | null {
    const row = this.db.prepare<Row>(`SELECT ${COLUMNS} FROM mcp_tokens WHERE id = ? AND revoked_at IS NULL`).get(id);
    return row ? this.read(row) : null;
  }

  /** A connection by its id, for something it was given before: null once it was taken back or its time is over. */
  working(id: string, now: number): McpToken | null {
    const token = this.live(id);
    return token && (token.expiresAt === null || token.expiresAt > now) ? token : null;
  }

  list(): McpToken[] {
    return this.db.prepare<Row>(`SELECT ${COLUMNS} FROM mcp_tokens WHERE revoked_at IS NULL ORDER BY created_at`).all().map((row) => this.read(row));
  }

  revoke(id: string, now: number): boolean {
    const revoked = this.db.prepare("UPDATE mcp_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now, id).changes > 0;
    endSessionKeys(this.db, id);
    return revoked;
  }

  /**
   * Every live token of one person, revoked — they were removed from People. A token is resolved by its
   * person's key when it is used, so one left live answered again for whoever was given that key next.
   */
  revokeFor(person: string, now: number): string[] {
    const revoked = this.db.prepare<{ id: string }>("UPDATE mcp_tokens SET revoked_at = ? WHERE person = ? AND revoked_at IS NULL RETURNING id").all(now, person);
    for (const { id } of revoked) endSessionKeys(this.db, id);
    return revoked.map(({ id }) => id);
  }
}

export type McpTokenPort = Port<McpTokenStore>;
