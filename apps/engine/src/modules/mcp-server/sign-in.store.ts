/**
 * What is kept of apps that sign in by themselves (`sign-in.ts`): who each says it is, and the keys it holds for its
 * connection, by their fingerprints alone. A short key opens the connection for an hour; another one renews it.
 *
 * What renews is good once. It has two halves: one stays the same for as long as the app is signed in, the other is new
 * each time. So one that was used before is known for what it is without a list of them, and that is the end of the
 * connection: either whoever brings it or whoever used it first is not the app.
 */

import { base64Url, randomBytes, randomHex, sha256Text, type SqliteDb } from "@nouride/runtime";
import { APP_KEY, APP_RENEWS } from "@nouride/shared";

/** An app as it told of itself. Nobody vouches for its name: what is known of it is where it sends a person back to. */
export interface AppClient {
  id: string;
  /** Empty where it said none. */
  name: string;
  redirects: string[];
}

/** The keys an app is given, whole: this is the only time they are. */
export interface AppKeys {
  opens: string;
  renews: string;
  /** When the short one ends. */
  endsAt: number;
}

export type Renewed = { connection: string; keys: AppKeys } | { usedBefore: string } | null;

const SHORT_KEY_MS = 60 * 60 * 1000;
/** For how long an app nobody let in is remembered, and how many of them at once: anybody may say who they are. */
const NOT_LET_IN_MS = 7 * 24 * 60 * 60 * 1000;
const MOST_NOT_LET_IN = 200;

/** 32 random bytes, 43 characters. */
const HALF = 43;
const half = (): string => base64Url(randomBytes(32));

/** What renews, in its halves; null for anything else. */
const familyOf = (value: string): string | null =>
  value.startsWith(APP_RENEWS) && value.length === APP_RENEWS.length + 2 * HALF ? value.slice(0, APP_RENEWS.length + HALF) : null;

export class AppSignInStore {
  constructor(private readonly db: SqliteDb) {}

  /** An app that says who it is. The oldest that nobody let in make room for it, but for those that sign in now. */
  register({ name, redirects }: Omit<AppClient, "id">, now: number, signingIn: readonly string[]): AppClient {
    const id = randomHex(16);
    const kept = JSON.stringify(signingIn);
    this.db.prepare("DELETE FROM mcp_clients WHERE allowed_at IS NULL AND id NOT IN (SELECT value FROM json_each(?)) AND created_at <= ?").run(kept, now - NOT_LET_IN_MS);
    this.db
      .prepare(
        "DELETE FROM mcp_clients WHERE id IN (SELECT id FROM mcp_clients WHERE allowed_at IS NULL AND id NOT IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?)",
      )
      .run(kept, MOST_NOT_LET_IN - 1);
    this.db.prepare("INSERT INTO mcp_clients (id, name, redirects, created_at) VALUES (?, ?, ?, ?)").run(id, name, JSON.stringify(redirects), now);
    return { id, name, redirects };
  }

  client(id: string): AppClient | null {
    const row = this.db.prepare<{ id: string; name: string; redirects: string }>("SELECT id, name, redirects FROM mcp_clients WHERE id = ?").get(id);
    return row ? { ...row, redirects: JSON.parse(row.redirects) as string[] } : null;
  }

  /** The connection this app signed in to before for that person, past its time or not; null where there is none. */
  connectionOf(client: string, person: string): string | null {
    return this.db.prepare<{ id: string }>("SELECT id FROM mcp_tokens WHERE client_id = ? AND person = ? AND revoked_at IS NULL ORDER BY created_at DESC").get(client, person)?.id ?? null;
  }

  /** Every connection this app is signed in to, for whomever, the newest first. */
  connectionsOf(client: string): string[] {
    return this.db.prepare<{ id: string }>("SELECT id FROM mcp_tokens WHERE client_id = ? AND revoked_at IS NULL ORDER BY created_at DESC").all(client).map((row) => row.id);
  }

  /**
   * The app is signed in to a connection: it gets its keys, and whatever was signed in there before holds none any more.
   * No call has come with these yet.
   */
  signIn(connection: string, client: string, now: number): AppKeys {
    const family = `${APP_RENEWS}${half()}`;
    return this.db.transaction(() => {
      this.db.prepare("UPDATE mcp_clients SET allowed_at = COALESCE(allowed_at, ?) WHERE id = ?").run(now, client);
      this.db.prepare("DELETE FROM mcp_access WHERE connection = ?").run(connection);
      this.db.prepare("UPDATE mcp_tokens SET client_id = ?, refresh_family = ?, next_hash = NULL, last_used_at = NULL WHERE id = ?").run(client, sha256Text(family), connection);
      return this.keysFor(connection, family, now);
    });
  }

  /**
   * New keys for the one that renews. `usedBefore` names the connection where that one was renewed already; null is for
   * anything that renews nothing here: made up, another app's, or its connection is over.
   */
  renew(value: string, client: string, now: number): Renewed {
    const held = this.held(value, client, now);
    if (!held) return null;
    if (held.refresh_hash !== sha256Text(value)) return { usedBefore: held.id };
    return { connection: held.id, keys: this.db.transaction(() => this.keysFor(held.id, familyOf(value)!, now)) };
  }

  /** The connection an app gives back with what renews it, used before or not. A short key is just forgotten. */
  givenBack(value: string, client: string, now: number): string | null {
    const held = this.held(value, client, now);
    if (held) return held.id;
    this.db.prepare("DELETE FROM mcp_access WHERE hash = ? AND connection IN (SELECT id FROM mcp_tokens WHERE client_id = ?)").run(sha256Text(value), client);
    return null;
  }

  private held(value: string, client: string, now: number): { id: string; refresh_hash: string } | null {
    const family = familyOf(value);
    if (!family) return null;
    return (
      this.db
        .prepare<{ id: string; refresh_hash: string }>("SELECT id, refresh_hash FROM mcp_tokens WHERE refresh_family = ? AND client_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)")
        .get(sha256Text(family), client, now) ?? null
    );
  }

  private keysFor(connection: string, family: string, now: number): AppKeys {
    const { expires_at: end } = this.db.prepare<{ expires_at: number | null }>("SELECT expires_at FROM mcp_tokens WHERE id = ?").get(connection)!;
    const keys: AppKeys = { opens: `${APP_KEY}${half()}`, renews: `${family}${half()}`, endsAt: Math.min(now + SHORT_KEY_MS, end ?? Infinity) };
    this.db.prepare("DELETE FROM mcp_access WHERE expires_at <= ?").run(now);
    this.db.prepare("INSERT INTO mcp_access (hash, connection, expires_at) VALUES (?, ?, ?)").run(sha256Text(keys.opens), connection, keys.endsAt);
    this.db.prepare("UPDATE mcp_tokens SET refresh_hash = ? WHERE id = ?").run(sha256Text(keys.renews), connection);
    return keys;
  }
}
