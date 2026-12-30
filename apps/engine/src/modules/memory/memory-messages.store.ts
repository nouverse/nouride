/**
 * Memory's verbatim archive — `memory_messages` in `100_memory_messages.sql`.
 *
 * Every message of a chat, whole, appended as it is said: a person's, an agent's answer, an asked agent's, what an
 * agent sends into another chat. It is the truth memory reads conversations from: the turn log is operational and
 * swept after `session_days`, and an episode file is a copy a cut makes of rows here. A row goes only when a person
 * deletes the conversation or forgets someone.
 *
 * Each row is written once, by what wrote it (`source`): a write that runs twice — a turn's answer finished twice, the
 * backfill run again — keeps one row. A cut files rows into an episode (`episode`) and marks every row it read
 * (`cut`), so a row is filed exactly once and the next cut starts at the first row not read yet.
 *
 * Its words are in their own FTS5 index (`memory-fts.store.ts`), written in the same transaction as the row.
 */

import type { SqliteDb } from "@nouride/runtime";
import type { Port } from "@nouride/shared";
import { marks } from "./episode-filter.ts";
import { MemoryFtsStore } from "./memory-fts.store.ts";
import type { FtsDoc, FtsQuery } from "./terms.ts";

export interface ArchivedMessage {
  /** `<gatewayId>:<chatId>`. */
  chat: string;
  gateway: string;
  kind: "dm" | "group";
  /** The install's day it was said on, `YYYY-MM-DD`. */
  day: string;
  at: number;
  /** A person's id on the gateway, or the agent's id. */
  sender: string;
  agent: boolean;
  name?: string;
  text: string;
  source: string;
  /** Passed on from another chat by the person who sent it. */
  forwarded?: boolean;
}

export interface MessageRow extends ArchivedMessage {
  id: number;
  episode: string | null;
  cut: boolean;
}

interface Row {
  id: number;
  chat: string;
  gateway: string;
  kind: "dm" | "group";
  day: string;
  at: number;
  sender: string;
  agent: number;
  name: string | null;
  text: string;
  source: string;
  episode: string | null;
  cut: number;
  forwarded: number;
}


function message(row: Row): MessageRow {
  return {
    id: row.id,
    chat: row.chat,
    gateway: row.gateway,
    kind: row.kind,
    day: row.day,
    at: row.at,
    sender: row.sender,
    agent: row.agent === 1,
    ...(row.name ? { name: row.name } : {}),
    text: row.text,
    source: row.source,
    episode: row.episode,
    cut: row.cut === 1,
    ...(row.forwarded === 1 ? { forwarded: true } : {}),
  };
}

/** Who may read which rows, already decided by the caller (`archive-search.ts`), as SQL over `m`: never the asking chat's talk not cut yet. */
export interface MessageScope {
  chat: string;
  /** In a person's direct chat: the episodes they took part in are theirs to read, by any of these identities. */
  participants?: readonly string[];
  /** And the talk not in an episode they spoke in, by its chat and day. */
  spans?: readonly { chat: string; day: string }[];
}

function scopeSql(scope: MessageScope, days: { since?: string; until?: string }): { sql: string; params: unknown[] } {
  const reach = ["m.chat = ?"];
  const params: unknown[] = [scope.chat];
  if (scope.participants?.length) {
    reach.push(`(m.episode IS NOT NULL AND EXISTS (SELECT 1 FROM memory_episode_people p WHERE p.episode_id = m.episode AND p.role = 'participant' AND p.person IN (${marks(scope.participants)})))`);
    params.push(...scope.participants);
  }
  if (scope.spans?.length) {
    reach.push("(m.episode IS NULL AND EXISTS (SELECT 1 FROM json_each(?) s WHERE s.value = m.chat || ' ' || m.day))");
    params.push(JSON.stringify(scope.spans.map((span) => `${span.chat} ${span.day}`)));
  }
  // Not the asking chat's own talk not cut yet: it is the conversation being had, in its context already, and its newest
  // line is the question holding the very words searched for, found first every time.
  const clauses = [`(${reach.join(" OR ")})`, "NOT (m.chat = ? AND m.cut = 0)"];
  params.push(scope.chat);
  if (days.since) {
    clauses.push("m.day >= ?");
    params.push(days.since);
  }
  if (days.until) {
    clauses.push("m.day <= ?");
    params.push(days.until);
  }
  return { sql: clauses.join(" AND "), params };
}

export class MemoryMessagesStore {
  private readonly fts: MemoryFtsStore;

  constructor(private readonly db: SqliteDb) {
    this.fts = new MemoryFtsStore(db);
  }

  /** Keep one message, with its words. Its id, or null when what wrote it was kept already. */
  append(said: ArchivedMessage, doc: FtsDoc): number | null {
    return this.db.transaction(() => {
      const row = this.db
        .prepare<{ id: number }>(
          `INSERT INTO memory_messages (chat, gateway, kind, day, at, sender, agent, name, text, source, forwarded)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source) DO NOTHING RETURNING id`,
        )
        .get(said.chat, said.gateway, said.kind, said.day, said.at, said.sender, said.agent ? 1 : 0, said.name ?? null, said.text, said.source, said.forwarded ? 1 : 0);
      if (!row) return null;
      this.fts.addMessage(row.id, doc);
      return row.id;
    });
  }

  /** Many writes as one commit: a fill's thousands of rows took a commit each, and a minute and a half of a start. */
  inOneWrite<T>(fn: () => T): T {
    return this.db.transaction(fn);
  }

  /** A message said again in other words — a person's edit, a name taken out by a forget. Whether it was kept. */
  revise(source: string, text: string, doc: FtsDoc): boolean {
    return this.db.transaction(() => {
      const row = this.db.prepare<{ id: number }>("UPDATE memory_messages SET text = ? WHERE source = ? RETURNING id").get(text, source);
      if (!row) return false;
      this.fts.putMessage(row.id, doc);
      return true;
    });
  }

  /** A row's text, said again in other words — a name taken out by a forget. */
  rewrite(id: number, text: string, doc: FtsDoc): void {
    this.db.transaction(() => {
      this.db.prepare("UPDATE memory_messages SET text = ? WHERE id = ?").run(text, id);
      this.fts.putMessage(id, doc);
    });
  }

  /** The rows the words match, unranked. */
  matching(match: FtsQuery): number[] {
    return this.fts.matchingMessages(match);
  }

  /** Every row in no episode: the talk not cut yet, and the talk no agent was part of. */
  outsideEpisodes(): MessageRow[] {
    return this.db.prepare<Row>("SELECT id, chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut, forwarded FROM memory_messages WHERE episode IS NULL ORDER BY at, id").all().map(message);
  }

  get(id: number): MessageRow | null {
    const row = this.db.prepare<Row>(`SELECT id, chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut, forwarded FROM memory_messages WHERE id = ?`).get(id);
    return row ? message(row) : null;
  }

  /** These rows, by id, in the order they were said. */
  rows(ids: readonly number[]): MessageRow[] {
    if (ids.length === 0) return [];
    return this.db.prepare<Row>(`SELECT id, chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut, forwarded FROM memory_messages WHERE id IN (${marks(ids)}) ORDER BY at, id`).all(...ids).map(message);
  }

  /** A chat's rows no cut has read, said before `before`, in order. */
  uncut(chat: string, before: number): MessageRow[] {
    return this.db.prepare<Row>(`SELECT id, chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut, forwarded FROM memory_messages WHERE cut = 0 AND chat = ? AND at < ? ORDER BY at, id`).all(chat, before).map(message);
  }

  /** The chats with rows no cut has read, said before `before`. */
  chatsUncut(before: number): { chat: string; gateway: string }[] {
    return this.db.prepare<{ chat: string; gateway: string }>("SELECT DISTINCT chat, gateway FROM memory_messages WHERE cut = 0 AND at < ?").all(before);
  }

  /** Every chat's rows no cut has read, said since `since`, in order: the talk not in memory's conversations yet. */
  uncutSince(since: number): MessageRow[] {
    return this.db.prepare<Row>(`SELECT id, chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut, forwarded FROM memory_messages WHERE cut = 0 AND at >= ? ORDER BY at, id`).all(since).map(message);
  }

  /** Mark rows read by a cut, filed into `episode`, or into none. */
  markCut(ids: readonly number[], episode: string | null): void {
    if (ids.length === 0) return;
    this.db.prepare(`UPDATE memory_messages SET cut = 1, episode = ? WHERE id IN (${marks(ids)})`).run(episode, ...ids);
  }

  /** An episode's rows, in the order they were said. */
  ofEpisode(episode: string): MessageRow[] {
    return this.db.prepare<Row>(`SELECT id, chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut, forwarded FROM memory_messages WHERE episode = ? ORDER BY at, id`).all(episode).map(message);
  }

  /** The rows in no episode of one chat on one day: talk not cut yet, or that no agent took part in. */
  span(chat: string, day: string): MessageRow[] {
    return this.db.prepare<Row>(`SELECT id, chat, gateway, kind, day, at, sender, agent, name, text, source, episode, cut, forwarded FROM memory_messages WHERE episode IS NULL AND chat = ? AND day = ? ORDER BY at, id`).all(chat, day).map(message);
  }

  /** Who spoke in the talk in no episode, once per chat, day and sender: what a person's direct chat may read of it. */
  speakersOutsideEpisodes(): { chat: string; gateway: string; day: string; sender: string }[] {
    return this.db.prepare<{ chat: string; gateway: string; day: string; sender: string }>("SELECT DISTINCT chat, gateway, day, sender FROM memory_messages WHERE episode IS NULL AND agent = 0").all();
  }

  /** The rows the words match, best first, and only those `scope` reaches. */
  rank(match: FtsQuery, scope: MessageScope, days: { since?: string; until?: string }, limit: number): { id: number; score: number }[] {
    return this.fts.rankMessages(match, scopeSql(scope, days), limit);
  }

  /** Rows a person deleted: those of these episodes. How many went. */
  deleteEpisodes(episodes: readonly string[]): number {
    if (episodes.length === 0) return 0;
    return this.deleteIds(this.db.prepare<{ id: number }>(`SELECT id FROM memory_messages WHERE episode IN (${marks(episodes)})`).all(...episodes).map((row) => row.id));
  }

  /** A chat's rows in no episode — what a deleted conversation had not been filed as yet. How many went. */
  deleteOutsideEpisodes(chat: string): number {
    return this.deleteIds(this.db.prepare<{ id: number }>("SELECT id FROM memory_messages WHERE chat = ? AND episode IS NULL").all(chat).map((row) => row.id));
  }

  /** These rows, with their words. How many went. */
  deleteIds(ids: readonly number[]): number {
    if (ids.length === 0) return 0;
    this.db.transaction(() => {
      this.fts.dropMessages(ids);
      this.db.prepare(`DELETE FROM memory_messages WHERE id IN (${marks(ids)})`).run(...ids);
    });
    return ids.length;
  }
}

export type MemoryMessagesPort = Port<MemoryMessagesStore>;
