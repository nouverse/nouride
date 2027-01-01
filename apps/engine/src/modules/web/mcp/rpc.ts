/**
 * JSON-RPC over HTTP as MCP has it, for whichever address speaks it: `/mcp` for connected apps (`index.ts`), `/mcp/agent`
 * for an agent's own CLI (`agent.ts`). One POST is read, held to what one may hold, and what is in it answered.
 *
 * The daemon does one thing at a time: while it reads a request, every chat, mission and page waits. How long a request is
 * says little of how long that takes. One made of nothing but `{}` takes a hundred times what a file of its length does,
 * and thirty times the memory, and one of lists in lists takes a second to write out again. So what it is made of is
 * counted as it comes, and one that holds too much is let go of before any of it is parsed.
 */

import type { Context } from "hono";
import { formatBytes, toJson } from "@nouride/shared";
import { MCP_PROTOCOL_VERSIONS } from "@nouride/mcp";
import { LONGEST_REQUEST } from "@nouride/runtime";
import type { Say } from "@/modules/mcp-server/tool-group.ts";
import { bodyOf } from "../body.ts";

export interface Message {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export type Reply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

export const ok = (id: Message["id"], result: unknown): Reply => ({ jsonrpc: "2.0", id: id ?? null, result });
export const fail = (id: Message["id"], code: number, message: string): Reply => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Messages sent as one. Few clients send more than one at a time, and those a handful. */
const MOST_MESSAGES = 50;
/** Names and values in one request: a table a model writes has thousands. */
const MOST_PARTS = 100_000;
/** How deep lists and objects stand in each other: what a tool takes ends after a few. */
const MOST_LEVELS = 64;

const INVALID = -32600;

/** How long one request may be, in bytes, and what its sender is told to do with a longer one. */
export interface Longest {
  bytes: number;
  instead: string;
}

/** Where one file may be so large, a request is as long as that in base64 and room for the rest, or as long as any may be. */
export const longestRequest = (maxFileMb: number, instead = "Send this in parts."): Longest => ({
  bytes: Math.min(Math.ceil((maxFileMb * 4) / 3 + 1) * 1024 * 1024, LONGEST_REQUEST),
  instead,
});

/** One POST, read: `batch` for a list of messages, which is answered with one, and how long it was. */
export interface Asked {
  messages: Message[];
  batch: boolean;
  length: number;
}

/** What has come of a request so far. */
export interface Came {
  bytes: number;
  /** Names and values. */
  parts: number;
}

/**
 * The refusal of a client that says it negotiated a version this server does not speak, as it says on every request after
 * `initialize`. One that says none is from before the header, and is answered as ever.
 */
export function unspoken(c: Context): Response | null {
  const version = c.req.header("mcp-protocol-version");
  if (version === undefined || MCP_PROTOCOL_VERSIONS.includes(version)) return null;
  return c.json(fail(null, INVALID, `unsupported MCP-Protocol-Version "${version}": this server speaks ${MCP_PROTOCOL_VERSIONS.join(", ")}`), 400);
}

const [QUOTE, BACKSLASH, COMMA, BRACKET, BRACE, BRACKET_END, BRACE_END] = [0x22, 0x5c, 0x2c, 0x5b, 0x7b, 0x5d, 0x7d];

/**
 * What a JSON text is made of so far, as its pieces come: a comma or an opening stands before each name and value.
 * `deepest`: the most lists and objects that stood in each other.
 */
function counting(): (piece: Uint8Array) => Came & { deepest: number } {
  let [bytes, parts, level, deepest] = [0, 0, 0, 0];
  let quoted = false;
  let escaped = false;
  return (piece) => {
    bytes += piece.length;
    for (let at = 0; at < piece.length; at++) {
      const byte = piece[at];
      if (escaped) escaped = false;
      else if (byte === QUOTE) quoted = !quoted;
      else if (quoted) escaped = byte === BACKSLASH;
      else if (byte === COMMA) parts++;
      else if (byte === BRACKET || byte === BRACE) {
        parts++;
        if (++level > deepest) deepest = level;
      } else if (byte === BRACKET_END || byte === BRACE_END) level--;
    }
    return { bytes, parts, deepest };
  };
}

/**
 * What one POST asks, or the answer that says why it is not looked into. `longest`: how long one may be here.
 * `takesOn` is asked with all that has come before more of it is read, and first, when nothing has, with how long the
 * request says it is. `ends`: it is let go of while more of it is waited for.
 */
export async function readRequest(c: Context, longest: Longest, takesOn: (came: Came, says: number) => Response | null = () => null, ends?: AbortSignal): Promise<Asked | Response> {
  const refused = unspoken(c);
  if (refused) return refused;
  const no = (status: 400 | 413, why: string, code = INVALID): Response => c.json(fail(null, code, why), status);
  const tooLong = () => no(413, `A request holds ${formatBytes(longest.bytes)} at most, files in base64 included. ${longest.instead}`);

  const says = Number(c.req.header("content-length") ?? 0);
  if (says > longest.bytes) return tooLong();
  const count = counting();
  const over = (piece: Uint8Array): Response | null => {
    const came = count(piece);
    if (came.parts > MOST_PARTS) return no(413, `A request holds ${MOST_PARTS} values at most. Send this in parts.`);
    if (came.deepest > MOST_LEVELS) return no(400, `In a request, at most ${MOST_LEVELS} lists and objects stand in each other.`);
    return takesOn(came, 0);
  };
  let stopped = takesOn({ bytes: 0, parts: 0 }, says) as Response | null;
  if (stopped !== null) return stopped;
  const text = await bodyOf(c.req.raw, longest.bytes, (piece) => (stopped = over(piece)) === null, ends);
  if (stopped) return stopped;
  if (text === null) return tooLong();
  if (text === undefined) return no(400, "parse error", -32700);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return no(400, "parse error", -32700);
  }
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as Message[];
  if (messages.length > MOST_MESSAGES) return no(400, `A request holds ${MOST_MESSAGES} messages at most, and this one has ${messages.length}. Send them in several.`);
  if (messages.length === 0 || messages.some((m) => !m || typeof m !== "object" || m.jsonrpc !== "2.0")) return no(400, "invalid request");
  return { messages, batch, length: text.length };
}

/**
 * What was asked, each message answered by `answer`, one after the other. `heard`: the answer of one that is told how it
 * goes meanwhile, and null for every other, which is answered whole, as JSON.
 */
export async function answered(
  c: Context,
  { messages, batch }: Asked,
  answer: (message: Message, say?: Say) => Promise<Reply | null>,
  failed: (message: Message, err: unknown) => void,
  heard?: (message: Message, run: (say: Say) => Promise<Reply | null>) => Response | null,
): Promise<Response> {
  const settled = async (message: Message, say?: Say): Promise<Reply | null> => {
    try {
      return await answer(message, say);
    } catch (err) {
      failed(message, err);
      return fail(message.id, -32603, "internal error");
    }
  };
  const [first] = messages as [Message];
  // One that wants no answer has none to be told of.
  const streamed = batch || first.id === undefined || first.id === null ? null : heard?.(first, (say) => settled(first, say));
  if (streamed) return streamed;

  const replies: Reply[] = [];
  for (const message of messages) {
    const reply = await settled(message);
    if (reply) replies.push(reply);
  }
  if (replies.length === 0) return c.body(null, 202);
  return c.body(toJson(batch ? replies : replies[0]), 200, { "content-type": "application/json" });
}
