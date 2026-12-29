/**
 * How much a connected app may send: with one request beside its files, in a minute, and at once. Reading what it sent
 * keeps the daemon from everything else, so its minute is counted by that: a message for one, and what is long for more.
 * It is taken as the request comes, before that much of it is looked at: one that is refused in the end was read too.
 */

import type { Context } from "hono";
import { rateLimiter, type RateLimiter } from "@nouride/rate-limit";
import { type Asked, type Came, fail, type Longest, type Message, readRequest } from "./rpc.ts";

/** Characters in one request, beside its files. What a tool takes ends well before. */
export const LONGEST_WORDS = 500_000;
/** Messages of one connection: a program at work sends a few in a second. The most one request can cost is half of them. */
const PER_MINUTE = 600;
/** What takes the daemon about as long as one more message does: to read, and where they are words, to look through. */
const BYTES_OF_ONE = 1_000_000;
const PARTS_OF_ONE = 2_000;
const WORDS_OF_ONE = 10_000;
/** Up to this long, a request is a call like any other and has room beside the ones that bring files. */
const SMALL = 1_000_000;
/** A request that has come for less than this long is taken to come as fast as any. */
const JUST_BEGUN_MS = 1_000;
/** And one of which nothing came for this long stands still, however much of it came before. */
const STANDS_STILL_MS = 5_000;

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

/** Whose requests are counted together. */
interface Sender {
  id: string;
  label: string;
}

/** A request that is still coming. */
interface Coming {
  from: Sender;
  /** How long it is: by its own word, or as much as has come of one that says nothing. */
  says: number;
  came: number;
  since: number;
  /** When the last of it came. */
  last: number;
  ends: AbortController;
}

const sum = (requests: readonly Coming[], what: "says" | "came"): number => requests.reduce((all, one) => all + one[what], 0);

/**
 * What is being read now. A request is in memory until it is there whole, and one that is never finished for as long as
 * its sender likes: enough of them would leave the daemon none.
 *
 * A connection has as much of that as one request may hold, by what its requests say they are: it waits for its own. All
 * of them have twice as much, by what has come. Where that is full, one that stands still is let go of; and where none
 * does, the slowest of a connection that has more there than its even part. So nobody keeps the others out with requests
 * that are not finished, nor one that comes slowly with much that comes fast. Those of up to a million bytes are counted
 * by themselves, so a call like any other waits for no file.
 */
export class Reading {
  private readonly coming = new Set<Coming>();

  /** `full`: whose request found no room or was let go of, and who holds the most of it. */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly full: (whose: Sender, most: Sender) => void = () => {},
  ) {}

  /** One request read where there is room for it, or the answer that says why it was not. `takesOn` as `readRequest` has it. */
  async request(c: Context, from: Sender, longest: Longest, takesOn: (came: Came, says: number) => Response | null = () => null): Promise<Asked | Response> {
    const now = this.now();
    const one: Coming = { from, says: 0, came: 0, since: now, last: now, ends: new AbortController() };
    const { signal } = one.ends;
    const busy = () => c.json(fail(null, -32000, "Nouride is reading as much as it can at once. Try again in a few seconds."), 429, { "retry-after": "5" });
    this.coming.add(one);
    const asked = await readRequest(c, longest, (came, says) => (this.room(one, came.bytes, says, longest.bytes) ? takesOn(came, says) : busy()), signal).finally(() => this.coming.delete(one));
    // One that was let go of while it waited for more is told why, as one is that found no room.
    return asked instanceof Response && signal.aborted ? busy() : asked;
  }

  private room(one: Coming, came: number, says: number, longest: number): boolean {
    [one.came, one.says, one.last] = [came, Math.max(one.says, says, came), this.now()];
    let alike = [...this.coming].filter((other) => other.says > SMALL === one.says > SMALL);
    if (sum(alike.filter(({ from }) => from.id === one.from.id), "says") > longest) return this.turnsAway(one, alike);
    while (sum(alike, "came") > longest * 2) {
      const gives = this.givesWay(alike, longest * 2);
      this.turnsAway(gives, alike);
      if (gives === one) return false;
      this.coming.delete(gives);
      gives.ends.abort();
      alike = alike.filter((other) => other !== gives);
    }
    return true;
  }

  /** Whose place it is that others get, where there is no more than `room` for all of these and more has come. */
  private givesWay(among: readonly Coming[], room: number): Coming {
    const oldest = among.reduce((still, other) => (other.last < still.last ? other : still));
    if (this.now() - oldest.last >= STANDS_STILL_MS) return oldest;
    const part = room / new Set(among.map(({ from }) => from.id)).size;
    // Together they have more than the room, so one of them has more than its part.
    return among.filter(({ from }) => this.held(from.id, among) > part).reduce((slow, other) => (this.pace(other) < this.pace(slow) ? other : slow));
  }

  /** How fast it has come so far. */
  private pace({ came, since }: Coming): number {
    const ms = this.now() - since;
    return ms < JUST_BEGUN_MS ? Infinity : came / ms;
  }

  /** How much has come of all one connection sends. */
  private held(id: string, among: readonly Coming[]): number {
    return sum(among.filter(({ from }) => from.id === id), "came");
  }

  private turnsAway(one: Coming, among: readonly Coming[]): false {
    this.full(one.from, among.reduce((most, { from }) => (this.held(from.id, among) > this.held(most.id, among) ? from : most), one.from));
    return false;
  }
}

export class Allowance {
  private readonly minute: RateLimiter<"token">;

  constructor(now: () => number = Date.now) {
    this.minute = rateLimiter([{ by: "token", limit: PER_MINUTE, window: "1m" }], { now });
  }

  /**
   * One request's part of a connection's minute. Asked with all it owes so far, it takes what of that was not taken yet:
   * null where there was room for it, or in how many seconds there is. `inAll`: what it will owe by its own word. There
   * has to be room for that too, and nothing is taken for what did not come yet.
   */
  begun(connection: string): (owed: number, inAll?: number) => number | null {
    const token = { token: connection };
    let paid = 0;
    return (owed, inAll = owed) => {
      const over = Math.max(owed, inAll) - paid - this.minute.remaining(token);
      // Whole or not at all: one that tries again each second would otherwise use up what it waits for.
      if (over > 0) return Math.ceil(over / (PER_MINUTE / 60));
      for (; paid < owed; paid++) this.minute.check(token);
      return null;
    };
  }
}
