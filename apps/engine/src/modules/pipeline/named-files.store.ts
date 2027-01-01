/**
 * What the database says that may name a file, each text as it is stored: read when a conversation is deleted, so that a
 * file something else still names is not taken with it (`conversation-files.ts`, which looks for the names).
 *
 * Every text of what is still in use. What only records what was done is left out, since it opens no file again: a
 * turn's steps, a schedule's runs that are over, a finished job, an answered approval, the audit log. So is memory's own
 * archive of what was said, which keeps the words of a conversation deleted and not its files.
 */

import { childSessionsOf, type Port } from "@nouride/shared";
import type { SqliteDb } from "@nouride/runtime";

/** A chat as its files are kept: a one-to-one is its connection's, a group is every connection's that is in it. */
export interface FilesChat {
  platform: string;
  chatId: string;
  group: boolean;
  /** The connections it is read through: in a one-to-one, its own. */
  gatewayIds: readonly string[];
}

/** A row's text, and where the page after it goes on from. */
export interface NamedPage {
  at: number;
  text: string;
}

/** So many rows are read before whatever else waits has its turn: a few milliseconds of them. */
const PAGE = 200;

export class NamedFilesStore {
  constructor(private readonly db: SqliteDb) {}

  /**
   * Whether the chat goes on without this conversation: another agent's is there, or one that is at work in it for the
   * first time and has no conversation kept yet.
   */
  goesOn(chat: FilesChat, sessionId: string): boolean {
    const kept = this.db
      .prepare(
        `SELECT 1 FROM sessions WHERE chat_id = ? AND id <> ?
         AND (gateway IN (SELECT value FROM json_each(?)) OR (? AND substr(gateway, 1, instr(gateway, ':') - 1) = ?)) LIMIT 1`,
      )
      .get(chat.chatId, sessionId, JSON.stringify(chat.gatewayIds), chat.group ? 1 : 0, chat.platform);
    if (kept !== null) return true;
    return (
      this.db
        .prepare(
          `SELECT 1 FROM turn_records WHERE gateway_id IN (SELECT value FROM json_each(?)) AND chat_id = ?
           AND session_id <> ? AND NOT (session_id > ? AND session_id < ?) LIMIT 1`,
        )
        .get(JSON.stringify(chat.gatewayIds), chat.chatId, sessionId, ...childSessionsOf(sessionId)) !== null
    );
  }

  /** What each conversation holds, as its model is sent it. */
  contexts(after: number): NamedPage[] {
    return this.db.prepare<NamedPage>("SELECT rowid AS at, message AS text FROM session_messages WHERE rowid > ? ORDER BY rowid LIMIT ?").all(after, PAGE);
  }

  /** What each turn was asked and answered, which a conversation's page draws after the conversation was started over. */
  turns(after: number): NamedPage[] {
    return this.db
      .prepare<NamedPage>(
        `SELECT rowid AS at, prompt || char(10) || reply || char(10) || COALESCE(attachments, '') || COALESCE(question, '') || COALESCE(quoted, '') AS text
         FROM turn_records WHERE rowid > ? ORDER BY rowid LIMIT ?`,
      )
      .all(after, PAGE);
  }

  /** What was said in the rooms, but for the one that is gone. */
  lines(after: number, gone: FilesChat | null): NamedPage[] {
    return this.db
      .prepare<NamedPage>(
        `SELECT rowid AS at, text || char(10) || COALESCE(attachments, '') || COALESCE(quoted, '') AS text FROM chat_messages
         WHERE rowid > ? AND NOT (chat_id = ? AND gateway_id IN (SELECT value FROM json_each(?))) ORDER BY rowid LIMIT ?`,
      )
      .all(after, gone?.chatId ?? "", JSON.stringify(gone?.gatewayIds ?? []), PAGE);
  }

  /** What each mission says, with whose it is: its brief is a file in its own folder. */
  missions(): { id: string; agentId: string; text: string }[] {
    return this.db
      .prepare<{ id: string; agentId: string; text: string }>(
        `SELECT id, agent_id AS agentId, goal || char(10) || checks || files || answers || told || COALESCE(review, '') || COALESCE(reason, '') || COALESCE(report, '')
           || COALESCE(last_check, '') || COALESCE(request, '') || COALESCE(summary, '') || COALESCE(gist, '') AS text
         FROM missions`,
      )
      .all();
  }

  /**
   * The rest, a few rows of each: the chats' lists of files, the schedules and what a run of one holds for its next
   * step, and what is under way or waits in any conversation but `ended`, a message, a command for a person's yes, a job
   * and a turn's question.
   */
  rest(ended: { agentId?: string; chat: FilesChat }): string[] {
    return this.db
      .prepare<{ text: string }>(
        `SELECT COALESCE(local_path, '') || char(10) || COALESCE(handle, '') AS text FROM chat_attachments
         UNION ALL SELECT payload || COALESCE(proposal, '') FROM cron_jobs
         UNION ALL SELECT state FROM cron_runs WHERE state IS NOT NULL
         UNION ALL SELECT envelope FROM inbox WHERE status IN ('queued', 'placed') AND status = 'queued'
         UNION ALL SELECT params FROM approvals WHERE status = 'pending'
         UNION ALL SELECT command || char(10) || COALESCE(brief, '') FROM jobs
           WHERE status = 'running' AND NOT (agent_id = ? AND chat_id = ? AND gateway_id IN (SELECT value FROM json_each(?)))
         UNION ALL SELECT entry FROM turn_journal WHERE turn_id IN (SELECT id FROM turn_records)`,
      )
      .all(ended.agentId ?? "", ended.chat.chatId, JSON.stringify(ended.chat.gatewayIds))
      .map(({ text }) => text);
  }
}

export type NamedFilesPort = Port<NamedFilesStore>;
