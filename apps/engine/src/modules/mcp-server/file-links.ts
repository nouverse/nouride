/**
 * An address that opens one file an agent sent an app, for whoever has it: the app, the shell beside it, or its person,
 * whose browser has no key of the app's. So it opens that one file and nothing else, and for an hour.
 *
 * What it opens is written in it, signed with a key this daemon makes when it starts and keeps nowhere: a restart ends
 * every link, and the app reads the conversation again for a new one. The signature says only that the link was given.
 * Whether it opens is asked of the connection as it stands each time (`AppConversations.linked`), so one that was taken
 * back, ended, or lost the agent opens nothing more.
 */

import { base64Url, deriveKey, randomBytes, timingSafeEqual } from "@nouride/runtime";

/** Long enough to be fetched once an answer was read, or opened by a person who comes back to it. */
const LINK_MS = 60 * 60 * 1000;
const TICKET = /^([0-9a-f]{12})\.(turn_[0-9a-f]{20})\.(\d{1,4})\.([0-9a-z]{8,11})\.([A-Za-z0-9_-]{43})$/;

/** A file of an answer: the turn that sent it, its place among that turn's files, and the connection it was sent to. */
export interface LinkedFile {
  connection: string;
  turn: string;
  at: number;
}

export class FileLinks {
  private readonly key = randomBytes(32);

  constructor(private readonly now: () => number = Date.now) {}

  /** What the address of that file carries, from now until an hour from now. */
  ticket({ connection, turn, at }: LinkedFile): string {
    const opens = `${connection}.${turn}.${at}.${(this.now() + LINK_MS).toString(36)}`;
    return `${opens}.${this.signed(opens)}`;
  }

  /** The file a ticket opens; null for one that was never given, was changed, or is over. */
  read(ticket: string): LinkedFile | null {
    const parts = TICKET.exec(ticket);
    if (!parts) return null;
    const [, connection, turn, at, until, mac] = parts as unknown as [string, string, string, string, string, string];
    const [given, wanted] = [Buffer.from(mac), Buffer.from(this.signed(ticket.slice(0, -mac.length - 1)))];
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted) || parseInt(until, 36) <= this.now()) return null;
    return { connection, turn, at: Number(at) };
  }

  /** A keyed hash by the key's own derivation (HKDF): 32 bytes, 43 characters. */
  private signed(opens: string): string {
    return base64Url(deriveKey(this.key, `app-file\0${opens}`));
  }
}
