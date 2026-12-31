/**
 * The keys an app's sessions are saved by from the computers they are on (`mcp_session_keys`): one for each computer, of
 * one connection. Such a key saves a session and reads what one opens with (`session-saves.ts`), and nothing else: it lies
 * in a file there, and an app that signs in by itself holds none a hook of its could read.
 */

import { randomBytes, sha256Text, type SqliteDb } from "@nouride/runtime";
import { type Port, SESSION_KEY } from "@nouride/shared";

/** When a connection's computers were last heard from, null where none was. */
export interface SessionsHeard {
  /** The last command made was not run yet. */
  waiting: boolean;
  /** One of them asked for something: the command was run there. */
  usedAt: number | null;
  /** A session of one of them was kept. */
  savedAt: number | null;
}

export class SessionKeyStore {
  constructor(private readonly db: SqliteDb) {}

  /** A key for one more computer, in place of one whose command nobody ran. This is the only time it is there whole. */
  create(connection: string, now: number): string {
    const value = `${SESSION_KEY}${randomBytes(32).toString("base64url")}`;
    this.db.prepare("DELETE FROM mcp_session_keys WHERE connection = ? AND last_used_at IS NULL").run(connection);
    this.db.prepare("INSERT INTO mcp_session_keys (hash, connection, created_at) VALUES (?, ?, ?)").run(sha256Text(value), connection, now);
    return value;
  }

  /** The connection a key is of, whose permissions say what it may; null for a key that is of none any more. */
  use(value: string, now: number): string | null {
    return this.db.prepare<{ connection: string }>("UPDATE mcp_session_keys SET last_used_at = ? WHERE hash = ? RETURNING connection").get(now, sha256Text(value))?.connection ?? null;
  }

  /** This one opens nothing any more: its computer has another. It stays, by no key's fingerprint, for when it was heard from. */
  end(value: string): void {
    this.db.prepare("UPDATE mcp_session_keys SET hash = 'ended ' || hash WHERE hash = ?").run(sha256Text(value));
  }

  saved(value: string, now: number): void {
    this.db.prepare("UPDATE mcp_session_keys SET last_saved_at = ? WHERE hash = ?").run(now, sha256Text(value));
  }

  heard(connection: string): SessionsHeard {
    const { unused, ...heard } = this.db.prepare<Omit<SessionsHeard, "waiting"> & { unused: number }>("SELECT count(*) - count(last_used_at) AS unused, max(last_used_at) AS usedAt, max(last_saved_at) AS savedAt FROM mcp_session_keys WHERE connection = ?").get(connection)!;
    return { waiting: unused > 0, ...heard };
  }
}

export type SessionKeyPort = Port<SessionKeyStore>;

/** The keys of a connection that was taken back, or whose sessions are not to be saved any more, forgotten. */
export function endSessionKeys(db: SqliteDb, connection: string): void {
  db.prepare("DELETE FROM mcp_session_keys WHERE connection = ?").run(connection);
}
