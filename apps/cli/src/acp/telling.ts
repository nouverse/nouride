/**
 * What an editor is told of one session, whichever door its rows come through: each row once and in its order, and with
 * an answer the files that came with it.
 */

import type { SessionChannel } from "@nouride/acp";
import { askedIn, type EventRow, type TurnEnd, TurnUpdates, type WaitingCall } from "./updates.ts";

/** A row, with its place in the stream. */
export interface Row extends EventRow {
  seq: number;
}

/** A file an agent sent. `link` opens it, and is absent for one that is kept no more. */
export interface SentFile {
  id: string;
  /** The turn that sent it. */
  turn: string;
  name: string;
  /** What the agent wrote under it. */
  said?: string;
  link?: string;
  /** The page that shows it whole, such as a site it made. */
  page?: string;
  /** What is in it, for a picture an editor can draw. */
  picture?: () => Promise<Picture | null>;
}

export interface Picture {
  data: string;
  mimeType: string;
}

/** The pictures an editor draws: any other is a file to open. */
export const DRAWN: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export class Telling {
  /** The newest row told of; null for a session whose earlier ones are not known here, until it is asked something. */
  seen: number | null = null;
  /** How the turn that ended last did, and which row said so. */
  ended: (TurnEnd & { seq: number }) | null = null;
  private readonly updates = new TurnUpdates();
  /** The turns told of to their end, and the files told of. */
  private readonly over = new Set<string>();
  private readonly shown = new Set<string>();
  /** One thing after another, for two prompts of a session may read at once. */
  private last: Promise<unknown> = Promise.resolve();

  /** The editor asked something. `latest`: the newest row there was before, for a session it has asked nothing in yet. */
  asked(latest: number): void {
    // Lower than what was told of already: the database was put back from a copy, and counts from there again.
    this.seen = Math.min(this.seen ?? latest, latest);
    this.updates.next();
  }

  /**
   * Rows, as they come, and the files known by then: each is told of behind its turn's answer, or first of all where that
   * was told before. Resolves to the calls that wait for a yes, for the door to ask.
   */
  rows(rows: readonly Row[], channel: SessionChannel, files: readonly SentFile[] = []): Promise<WaitingCall[]> {
    return this.inTurn(async () => {
      const waiting: WaitingCall[] = [];
      await this.files(files.filter(({ turn }) => this.over.has(turn)), channel);
      for (const row of rows) {
        if (this.seen !== null && row.seq <= this.seen) continue;
        this.seen = row.seq;
        const read = this.updates.read(row);
        for (const update of read.updates) channel.update(update);
        if (read.waiting) waiting.push(read.waiting);
        if (!read.ended) continue;
        this.ended = { ...read.ended, seq: row.seq };
        this.over.add(row.turnId ?? "");
        await this.files(files.filter(({ turn }) => turn === row.turnId), channel);
      }
      return waiting;
    });
  }

  /** A session from before, told from its beginning: what was asked in it too, and nothing that was taken back since. */
  async history(rows: readonly Row[], channel: SessionChannel, files: readonly SentFile[]): Promise<void> {
    const takenBack = new Set(rows.flatMap(({ kind, turnId, data }) => (kind === "unstep" && Array.isArray(data.steps) ? data.steps.map((step) => `${turnId} ${step}`) : [])));
    for (const row of rows) {
      if (takenBack.has(`${row.turnId} ${row.data.step}`)) continue;
      const asked = askedIn(row);
      if (asked) {
        this.updates.next();
        channel.update({ sessionUpdate: "user_message_chunk", content: { type: "text", text: asked } });
      }
      await this.rows([row], channel, files);
    }
  }

  /** Something no agent wrote, in the answer. */
  aside(said: string, channel: SessionChannel): Promise<void> {
    return this.inTurn(async () => {
      for (const update of this.updates.aside(said)) channel.update(update);
    });
  }

  private async files(files: readonly SentFile[], channel: SessionChannel): Promise<void> {
    for (const file of files) {
      if (this.shown.has(file.id)) continue;
      this.shown.add(file.id);
      for (const update of this.updates.aside(fileLine(file))) channel.update(update);
      const picture = await file.picture?.();
      if (picture) channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "image", ...picture } });
    }
  }

  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const done = this.last.then(job);
    this.last = done.catch(() => {});
    return done;
  }
}

/** A file in the answer's words: what the agent said of it, and a link that opens it. */
export function fileLine({ name, said, link, page }: SentFile): string {
  const called = name.replace(/[\\[\]]/g, "\\$&");
  const line = link ? `[${called}](${link})` : `${called} (not kept any more)`;
  return [said, page ? `${line} · [see it as a page](${page})` : line].filter(Boolean).join("\n\n");
}
