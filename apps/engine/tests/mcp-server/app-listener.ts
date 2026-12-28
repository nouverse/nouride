/**
 * What a client hears of `/mcp` as it comes: one answer read message by message, for a test to look at while it is still
 * open. A call that asked to hear how it goes, and the stream a client keeps open between its calls.
 */

import type { AppBench } from "./app-bench.ts";

export interface Message {
  jsonrpc: string;
  id?: string | number | null;
  method?: string;
  params?: { progressToken?: string | number; progress?: number; message?: string; _meta?: Record<string, unknown>; level?: string; logger?: string; data?: Record<string, unknown> & { event: string; text: string } };
  result?: Record<string, unknown> & { structuredContent?: Record<string, unknown> };
  error?: { code: number; message: string };
}

export interface Listener {
  status: number;
  headers: Headers;
  messages: Message[];
  /** How often it was told that there is nothing to tell. */
  beats: number;
  /** The answer has ended, whoever ended it. */
  over: boolean;
  /** Let go of it, as a client that closes its connection does. */
  leave: () => void;
}

const STREAMS = "application/json, text/event-stream";

/** One request, its answer read as it comes. */
async function heard(url: string, init: RequestInit): Promise<Listener> {
  const off = new AbortController();
  const response = await fetch(url, { ...init, signal: off.signal });
  const listener: Listener = { status: response.status, headers: response.headers, messages: [], beats: 0, over: false, leave: () => off.abort() };
  const read = async () => {
    const decoder = new TextDecoder();
    let unread = "";
    for await (const chunk of response.body ?? []) {
      unread += decoder.decode(chunk, { stream: true });
      for (let end = unread.indexOf("\n\n"); end >= 0; end = unread.indexOf("\n\n")) {
        const said = unread.slice(0, end);
        unread = unread.slice(end + 2);
        if (said.startsWith(":")) listener.beats += 1;
        else listener.messages.push(JSON.parse(said.slice(said.indexOf("data: ") + "data: ".length)) as Message);
      }
    }
  };
  // A daemon that stops, and a client that leaves, cut it off in the middle.
  void read()
    .catch(() => {})
    .finally(() => (listener.over = true));
  return listener;
}

const headersOf = (value: string, session?: string): Record<string, string> => ({ authorization: `Bearer ${value}`, "content-type": "application/json", ...(session ? { "mcp-session-id": session } : {}) });

/** One message, as a client with that session sends it. */
export const post = (b: Pick<AppBench, "url">, value: string, message: object, { session, accept }: { session?: string; accept?: string } = {}): Promise<Response> =>
  fetch(b.url, { method: "POST", headers: { ...headersOf(value, session), ...(accept ? { accept } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", ...message }) });

/** A client that connects: the session it is given. */
export async function joins(b: Pick<AppBench, "url">, value: string): Promise<string> {
  const response = await post(b, value, { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "Zed" } } });
  return response.headers.get("mcp-session-id")!;
}

/** The stream a client keeps open between its calls. */
export const listens = (b: Pick<AppBench, "url">, value: string, session?: string): Promise<Listener> => heard(b.url, { headers: { ...headersOf(value, session), accept: "text/event-stream" } });

/** A call that asks to hear how it goes, under `progressToken`. */
export const callsHearing = (b: Pick<AppBench, "url">, value: string, tool: string, args: object, { progressToken = "p", id = 1, session }: { progressToken?: unknown; id?: string | number; session?: string } = {}): Promise<Listener> =>
  heard(b.url, {
    method: "POST",
    headers: { ...headersOf(value, session), accept: STREAMS },
    body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: tool, arguments: args, _meta: { progressToken } } }),
  });

/** What a stream told of what happened, in the order it came. */
export const newsOf = ({ messages }: Listener) => messages.flatMap(({ method, params }) => (method === "notifications/message" ? [params!] : []));
/** The lists it was told to ask for again. */
export const listsOf = ({ messages }: Listener) => messages.flatMap(({ method }) => /^notifications\/(\w+)\/list_changed$/.exec(method ?? "")?.[1] ?? []);
