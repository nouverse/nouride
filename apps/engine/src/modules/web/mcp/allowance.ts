/**
 * How much a connected app may send: with one request beside its files, and in a minute. Reading what it sent keeps the
 * daemon from everything else, so its minute is counted by that: a message for one, and what is long for more.
 */

import { rateLimiter, type RateLimiter } from "@nouride/rate-limit";
import type { Asked, Message } from "./rpc.ts";

/** Characters in one request, beside its files. What a tool takes ends well before. */
export const LONGEST_WORDS = 500_000;
/** Messages of one connection: a program at work sends a few in a second. */
const PER_MINUTE = 600;
/** What takes the daemon about as long as one more message does. Words are looked through; a file is unpacked and kept. */
const WORDS_OF_ONE = 10_000;
const FILES_OF_ONE = 2_000_000;

/** A file as it came, without what is in it. */
const wrapping = (file: unknown): unknown => (file && typeof file === "object" ? { ...file, data: undefined, text: undefined } : file);

function wordsOf(message: Message): number {
  const given = message.params?.arguments as { files?: unknown } | null | undefined;
  const words = Array.isArray(given?.files) ? { ...message, params: { ...message.params, arguments: { ...given, files: given.files.map(wrapping) } } } : message;
  return JSON.stringify(words).length;
}

/** How long a request is beside its files, and how many messages of a minute it stands for. */
export function weigh({ messages, length }: Asked): { words: number; counts: number } {
  // A short one is taken as it is: whether part of it is a file changes little.
  const words = length > LONGEST_WORDS ? messages.reduce((sum, message) => sum + wordsOf(message), 0) : length;
  return { words, counts: messages.length + Math.floor(words / WORDS_OF_ONE) + Math.floor(Math.max(0, length - words) / FILES_OF_ONE) };
}

export class Allowance {
  private readonly minute: RateLimiter<"token">;

  constructor(now: () => number = Date.now) {
    this.minute = rateLimiter([{ by: "token", limit: PER_MINUTE, window: "1m" }], { now });
  }

  /** Take `count` of a connection's minute: null where there was room for all of it, or in how many seconds there is. */
  spend(connection: string, count: number): number | null {
    const token = { token: connection };
    const over = count - this.minute.remaining(token);
    // Whole or not at all: one that tries again each second would otherwise use up what it waits for.
    if (over > 0) return Math.ceil(over / (PER_MINUTE / 60));
    for (let spent = 0; spent < count; spent++) this.minute.check(token);
    return null;
  }
}
