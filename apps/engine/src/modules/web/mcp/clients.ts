/**
 * The clients of a connection, while this daemon runs. One key may be at work in several places at once, two windows of an
 * editor say, and each is a client of its own: the session id it was given when it connected says which.
 *
 * What is kept of one is for its later requests alone: the calls it may still call off, the streams it hears on, how much
 * of what happens it wants to hear. No answer needs it, and it lets nobody in: who may do what is asked of the key, at
 * every request. So an id is refused for nothing. One from before a restart goes on as it is, with nothing known of it.
 */

import { newId } from "@nouride/shared";
import type { Level } from "@/modules/mcp-server/news.ts";
import type { Offered } from "@/modules/mcp-server/surface.ts";

/** What a client was handed of each kind, as one text, to be told when it is another. */
export type Lists = Record<keyof Offered, string>;

export interface Client {
  readonly connection: string;
  /** Null for one that named no session: no request after this one is known to be the same client's. */
  readonly session: string | null;
  /** How each of its calls under way is called off, by the ids it gave them. */
  readonly calls: Map<string | number, () => void>;
  /** The least it wants to be told of. */
  level: Level;
  /** What it was last told it may use; null where nobody here knows. */
  lists: Lists | null;
}

const SESSION = /^mcp_[0-9a-f]{20}$/;
/** How many are remembered before those that do nothing are let go of, the ones not heard from the longest first. */
const REMEMBERED = 500;

export const newSession = (): string => newId("mcp");

export class Clients {
  private readonly known = new Map<string, Client>();
  /** Every open stream, the newest last. */
  private readonly streams = new Set<{ client: Client }>();

  constructor(private readonly remembered = REMEMBERED) {}

  /** The client a request is of, by the session it names. An id that is none of this server's names nobody. */
  of(connection: string, session: string | undefined): Client {
    if (session === undefined || !SESSION.test(session)) return newClient(connection, null);
    const key = `${connection} ${session}`;
    const client = this.known.get(key) ?? newClient(connection, session);
    // Last again, as the one heard from just now.
    this.known.delete(key);
    this.known.set(key, client);
    for (const [other, one] of this.known) {
      if (this.known.size <= this.remembered) break;
      if (one !== client && one.calls.size === 0 && !this.newest(one)) this.known.delete(other);
    }
    return client;
  }

  /** A stream the client opened, until `closed`. `speaks`: a client that has several is told everything on one alone, its newest. */
  opened(client: Client): { speaks: () => boolean; closed: () => void } {
    const stream = { client };
    this.streams.add(stream);
    return { speaks: () => this.newest(client) === stream, closed: () => void this.streams.delete(stream) };
  }

  /** How many streams the clients of a connection have open together. */
  streamsOf(connection: string): number {
    return [...this.streams].filter(({ client }) => client.connection === connection).length;
  }

  private newest(client: Client): { client: Client } | undefined {
    return [...this.streams].findLast((stream) => stream.client === client);
  }
}

const newClient = (connection: string, session: string | null): Client => ({ connection, session, calls: new Map(), level: "info", lists: null });

/**
 * One call of a client's, which it may call off by its id while `run` goes on: null then, since it wants no answer any
 * more. `signal`: it did, or its request is gone, or `off` was called, which ends the call and still answers it.
 */
export async function underWay<T>(client: Client, id: string | number, gone: AbortSignal, run: (signal: AbortSignal, off: () => void) => Promise<T>): Promise<T | null> {
  const over = new AbortController();
  const off = () => over.abort();
  let wanted = true;
  const calledOff = () => {
    wanted = false;
    off();
  };
  client.calls.set(id, calledOff);
  try {
    const result = await run(AbortSignal.any([gone, over.signal]), off);
    return wanted ? result : null;
  } finally {
    // An id used again while the call before it ran is the later call's.
    if (client.calls.get(id) === calledOff) client.calls.delete(id);
  }
}
