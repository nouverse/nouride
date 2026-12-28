/**
 * An app that hears what goes on without asking again and again (`docs/SPEC.md` §7.7): while a call of its waits, on that
 * call's own answer; and between its calls, on a stream it keeps open (`GET /mcp`).
 *
 * On its call it is told what the agent is at, as MCP's progress. On its stream it is told that an agent ended a turn, that
 * a question waits, how a mission stands, and that it may use something else than before. Whose it is and what it may know
 * is asked again of its key each time there is something to tell, and every few seconds besides: a connection that was
 * taken back hears nothing more.
 */

import { contained, createLogger, STEPS_HEARD } from "@nouride/shared";
import { LEVELS } from "@/modules/mcp-server/news.ts";
import type { McpSurface } from "@/modules/mcp-server/surface.ts";
import type { Say } from "@/modules/mcp-server/tool-group.ts";
import type { McpToken } from "@/modules/mcp-server/tokens.store.ts";
import type { Client, Clients, Lists } from "./clients.ts";
import { MessageStream } from "./stream.ts";

const log = createLogger("web.mcp.listening");

/** A call that waits says something this often, new or not: a client that hears nothing takes it for lost. */
const PROGRESS_MS = 10_000;
/** A stream with nothing to tell is kept open this often, and its key asked for again. */
const BEAT_MS = 15_000;

const notification = (method: string, params?: object) => ({ jsonrpc: "2.0", method, ...(params ? { params } : {}) });

/** What a call wants to hear of itself under, where it asked to. */
export function progressTokenOf(params: Record<string, unknown> | undefined): string | number | null {
  const token = (params?._meta as { progressToken?: unknown } | null | undefined)?.progressToken;
  return typeof token === "string" || typeof token === "number" ? token : null;
}

/**
 * One call, answered on a stream: what it says while it waits, then what it comes to, and the end. Each line is a step
 * further than the one before; how many there will be nobody knows, so no total is given. `run` never throws.
 */
export function heardWhileItRuns(token: string | number, gone: AbortSignal, run: (say: Say) => Promise<object | null>, everyMs = PROGRESS_MS): Response {
  let steps = 0;
  let last: string | undefined;
  const say: Say = (line = last, rows) => {
    last = line;
    stream.send(notification("notifications/progress", { progressToken: token, progress: ++steps, ...(line ? { message: line } : {}), ...(rows ? { _meta: { [STEPS_HEARD]: rows } } : {}) }));
  };
  const again = setInterval(contained(log, "could not say that a call still runs", () => say()), everyMs);
  const stream = new MessageStream(gone, () => clearInterval(again));
  // Its answer begins now, whatever comes of it: one with nothing in it yet is held back on the road.
  stream.keep();
  void run(say).then((reply) => {
    if (reply) stream.send(reply);
    stream.end();
  });
  return stream.response;
}

/** What a connection is offered now, for its clients to be told when that changes. */
export function listsNow(surface: Pick<McpSurface, "offered">, token: McpToken): Lists {
  const { tools, prompts, resources } = surface.offered(token);
  return { tools: JSON.stringify(tools), prompts: JSON.stringify(prompts), resources: JSON.stringify(resources) };
}

export interface ListeningDeps {
  clients: Clients;
  surface: Pick<McpSurface, "hear" | "news" | "offered" | "listens">;
  /** The request it answers is over. */
  gone: AbortSignal;
  /** Whom the key it was opened with stands for now, or null once it opens nothing any more. */
  stillHeld: () => McpToken | null;
  /** Ended with the daemon's other streams when it stops. */
  untilStopped: (end: () => void) => () => void;
  everyMs?: number | undefined;
}

/** The stream a client keeps open between its calls. */
export function listening(client: Client, token: McpToken, { clients, surface, gone, stillHeld, untilStopped, everyMs = BEAT_MS }: ListeningDeps): Response {
  const { speaks, closed } = clients.opened(client);
  const stream = new MessageStream(gone, () => {
    clearInterval(beat);
    deaf();
    release();
    closed();
  });

  /** It may use something else than it was last told of: said, and what it knows from here on. */
  const tellLists = (now: Lists): void => {
    for (const list of ["tools", "prompts", "resources"] as const) if (client.lists?.[list] !== now[list]) stream.send(notification(`notifications/${list}/list_changed`));
    client.lists = now;
  };
  /** Whose it is now; the end of the stream once it is nobody's. */
  const held = (): McpToken | null => {
    const now = stillHeld();
    if (!now) stream.end();
    else if (speaks()) tellLists(listsNow(surface, now));
    return now;
  };

  const beat = setInterval(
    contained(log, "could not keep an app's stream open", () => {
      const now = held();
      if (now) surface.listens(now);
      stream.keep();
    }),
    everyMs,
  );
  const deaf = surface.hear((happened) => {
    const now = speaks() ? held() : null;
    const news = now && surface.news(now, happened);
    if (news && LEVELS.indexOf(news.level) >= LEVELS.indexOf(client.level)) stream.send(notification("notifications/message", { level: news.level, logger: "nouride", data: news.data }));
  });
  const release = untilStopped(() => stream.end());

  stream.keep();
  surface.listens(token);
  // One whose session is not known here was handed its lists before a restart, by a version that may have had others: it is
  // told to ask again. Of one that names no session nothing can be said, and it hears of what changes from here on.
  if (client.session === null) client.lists = listsNow(surface, token);
  else tellLists(listsNow(surface, token));
  return stream.response;
}
