/**
 * How much a connected app may send: with one request beside its files, in a minute, and at once. Reading what it sent
 * keeps the daemon from everything else, so its minute is counted by that: a message for one, and what is long for more.
 * It is taken as the request comes, before that much of it is looked at: one that is refused in the end was read too.
 */

import { rateLimiter, type RateLimiter } from "@nouride/rate-limit";
import type { Asked, Came, Message } from "./rpc.ts";

/** Characters in one request, beside its files. What a tool takes ends well before. */
export const LONGEST_WORDS = 500_000;
/** Messages of one connection: a program at work sends a few in a second. */
const PER_MINUTE = 600;
/** What takes the daemon about as long as one more message does: to read, and where they are words, to look through. */
const BYTES_OF_ONE = 1_000_000;
const PARTS_OF_ONE = 2_000;
const WORDS_OF_ONE = 10_000;
/** Up to this long, a request is a call like any other and has room beside the ones that bring files. */
const SMALL = 1_000_000;

/** A file as it came, without what is in it. */
const wrapping = (file: unknown): unknown => (file && typeof file === "object" ? { ...file, data: undefined, text: undefined } : file);

function wordsOf(message: Message): number {
  const given = message.params?.arguments as { files?: unknown } | null | undefined;
  const words = Array.isArray(given?.files) ? { ...message, params: { ...message.params, arguments: { ...given, files: given.files.map(wrapping) } } } : message;
  return JSON.stringify(words).length;
}

/** How long a request is beside its files. A short one is taken as it is: whether part of it is a file changes little. */
export const wordsIn = ({ messages, length }: Asked): number => (length > LONGEST_WORDS ? messages.reduce((sum, message) => sum + wordsOf(message), 0) : length);

/** How many messages of a minute a request stands for, by what came of it and, once it was read, what was in it. */
export const costOf = ({ bytes, parts }: Came, messages = 1, words = 0): number =>
  messages + Math.floor(bytes / BYTES_OF_ONE) + Math.floor(parts / PARTS_OF_ONE) + Math.floor(words / WORDS_OF_ONE);

/**
 * What is being read now, of each connection and of all. A request is in memory until it is there whole, and one that is
 * never finished for as long as its sender likes: enough of them would leave the daemon none.
 */
export class Reading {
  private readonly of = new Map<string, number>();
  private all = 0;

  /**
   * One request of a connection's. `room` is asked with its length so far: false where that is more than is read at once.
   * A connection has as much as one request may hold (`longest`) and all of them twice that, and small ones double.
   */
  begun(connection: string, longest: number): { room: (bytes: number) => boolean; done: () => void } {
    let held = 0;
    const hold = (bytes: number): number => {
      const its = (this.of.get(connection) ?? 0) + bytes - held;
      this.all += bytes - held;
      held = bytes;
      if (its > 0) this.of.set(connection, its);
      else this.of.delete(connection);
      return its;
    };
    return {
      room: (bytes) => {
        const most = bytes > SMALL ? longest : longest * 2;
        // Never less than was asked for before: a request says how long it is before any of it comes.
        return hold(Math.max(held, bytes)) <= most && this.all <= most * 2;
      },
      done: () => void hold(0),
    };
  }
}

export class Allowance {
  private readonly minute: RateLimiter<"token">;

  constructor(now: () => number = Date.now) {
    this.minute = rateLimiter([{ by: "token", limit: PER_MINUTE, window: "1m" }], { now });
  }

  /**
   * One request's part of a connection's minute. Asked with all it owes so far, it takes what of that was not taken yet:
   * null where there was room for it, or in how many seconds there is.
   */
  begun(connection: string): (owed: number) => number | null {
    let paid = 0;
    return (owed) => {
      const seconds = owed > paid ? this.spend(connection, owed - paid) : null;
      if (seconds === null) paid = Math.max(paid, owed);
      return seconds;
    };
  }

  private spend(connection: string, count: number): number | null {
    const token = { token: connection };
    const over = count - this.minute.remaining(token);
    // Whole or not at all: one that tries again each second would otherwise use up what it waits for.
    if (over > 0) return Math.ceil(over / (PER_MINUTE / 60));
    for (let spent = 0; spent < count; spent++) this.minute.check(token);
    return null;
  }
}
