/**
 * `POST /mcp` — Nouride as an MCP server, for other tools (`docs/SPEC.md` §7.7).
 *
 * The protocol only: JSON-RPC over HTTP (MCP's Streamable HTTP), in MCP 2025-06-18, 2025-03-26 or 2024-11-05 —
 * whichever of them the client asks for, and the newest for a client that asks for another. Outside `/api/control` on
 * purpose, like `/hooks`: it does not take the dashboard's session, only a token of its own — `Authorization: Bearer
 * nmcp_…`, made with `nouride mcp-server token create`, belonging to a person and naming its agents and scopes.
 *
 * An answer is JSON. A call that asked to hear how it goes is answered on a stream, and `GET /mcp` opens one a client
 * keeps between its calls (`listening.ts`): a client that reads neither misses nothing it could not ask for.
 *
 * Off (404, as if absent) until `[mcp_server] enabled`. What a token reaches is `modules/mcp-server`'s. Every call of a
 * tool is in the audit log under the connection that made it, refused ones too: by its name, never what was in it.
 *
 * `GET /mcp?file=…` is one file an agent sent an app, by the link its answer gave (`mcp-server/file-links.ts`): at this
 * address and no other, so whoever puts a proxy in front lets one path through. It takes no token: the link is one.
 *
 * An app that can sign in by itself is told where at its first call without a token (`sign-in.ts`), and comes back with
 * one that is good for an hour.
 */

import type { Context, Hono } from "hono";
import { APP_GATEWAY_ID, createLogger, type GlobalConfig } from "@nouride/shared";
import { MCP_PROTOCOL_VERSIONS, negotiateVersion } from "@nouride/mcp";
import type { AuditPort } from "@/commons/audit.store.ts";
import { labelOf, nameGiven } from "@/modules/mcp-server/app-name.ts";
import { LEVELS } from "@/modules/mcp-server/news.ts";
import type { McpSurface } from "@/modules/mcp-server/surface.ts";
import type { CallHow, Say } from "@/modules/mcp-server/tool-group.ts";
import type { McpToken, McpTokenPort } from "@/modules/mcp-server/tokens.store.ts";
import { askedAt } from "../asked-at.ts";
import { disposition, fileResponse } from "../control/file-response.ts";
import type { OpenStreams } from "../control/streams.ts";
import { type Client, Clients, newSession, underWay } from "./clients.ts";
import { heardWhileItRuns, listening, listsNow, progressTokenOf } from "./listening.ts";
import { challenge } from "./sign-in.ts";
import { readsStreams } from "./stream.ts";

const log = createLogger("web.mcp");

/** Said to whoever comes without a key that works. Most apps show it to their person as it is. */
const NO_KEY = "This app has no key to this Nouride. Connect it on Nouride's Connected apps page.";
const NOT_CONNECTED = "This app is not connected to this Nouride any more, or its key is not whole. Connect it again on Nouride's Connected apps page.";

/** At most this many streams of one connection at a time: its clients keep one each. */
const MOST_STREAMS = 32;

export interface McpDeps {
  config: Pick<GlobalConfig, "mcpServer" | "dashboard">;
  tokens: Pick<McpTokenPort, "use" | "named" | "working" | "opens">;
  surface: McpSurface;
  audit: Pick<AuditPort, "record">;
  version: string;
  now?: () => number;
  /** The daemon's open streams, ended as it stops. */
  streams?: Pick<OpenStreams, "add">;
  /** How often a call that waits, and a stream with nothing to tell, are heard from: a test does not wait that long. */
  everyMs?: { progress: number; stream: number };
}

export interface Message {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export type Reply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

export const ok = (id: Message["id"], result: unknown): Reply => ({ jsonrpc: "2.0", id: id ?? null, result });
export const fail = (id: Message["id"], code: number, message: string): Reply => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Whom a message is from, and how it is answered. */
interface From {
  token: McpToken;
  client: Client;
  how: CallHow;
  /** Make its sender a client of its own from here on, and tell it its session. */
  connects: () => Client;
  /** Have something ended with the daemon, until the function this returns is called. */
  untilStopped: (end: () => void) => () => void;
}

async function answer(deps: McpDeps, { token, client, how, connects, untilStopped }: From, message: Message): Promise<Reply | null> {
  const { id, method } = message;
  const params = message.params ?? {};
  // A notification wants no answer — `notifications/initialized` is the one every client sends. One is acted on: a call
  // its client has no more use for ends its wait, and a command of its own stops.
  if (id === undefined || id === null) {
    if (method === "notifications/cancelled") client.calls.get(params.requestId as string | number)?.();
    return null;
  }
  switch (method) {
    case "initialize": {
      // One connected as "another app" is listed by what it says it is, the first time it says so (`named`).
      const name = nameGiven(params.clientInfo);
      if (name) deps.tokens.named(token.id, name, labelOf(name));
      // It lists what it may use from here on, so this is what it knows of.
      connects().lists = listsNow(deps.surface, token);
      return ok(id, {
        // The client's version when it is one spoken here, else the newest (`negotiateVersion`). Until 0.7.13 any
        // string a client sent came back as though agreed — `2099-01-01` included — and a client sending none got 2024-11-05.
        protocolVersion: negotiateVersion(params.protocolVersion),
        // Said on the stream a client keeps open, as what happens here is (`logging`).
        capabilities: { tools: { listChanged: true }, prompts: { listChanged: true }, resources: { listChanged: true }, logging: {} },
        serverInfo: { name: "nouride", version: deps.version },
        instructions: deps.surface.instructions(token),
      });
    }
    case "ping":
      return ok(id, {});
    case "logging/setLevel": {
      const level = LEVELS.find((one) => one === params.level);
      if (!level) return fail(id, -32602, `no such level: ${LEVELS.join(", ")}`);
      client.level = level;
      return ok(id, {});
    }
    case "tools/list":
      return ok(id, {
        tools: deps.surface.offered(token).tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.parameters,
          ...(tool.readOnly ? { annotations: { readOnlyHint: true } } : {}),
        })),
      });
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      const args = params.arguments && typeof params.arguments === "object" ? (params.arguments as Record<string, unknown>) : {};
      const result = await underWay(client, id, how.signal, async (signal, off) => {
        const release = untilStopped(off);
        const result = await deps.surface.call(token, name, args, { ...how, signal }).finally(release);
        const chatId = result.structured?.conversation;
        deps.audit.record({
          action: "mcp_call",
          actor: `mcp:${token.label}`,
          ...(typeof chatId === "string" ? { gatewayId: APP_GATEWAY_ID, chatId } : {}),
          details: { connection: token.id, person: token.person, tool: name.slice(0, 64), ...(result.isError ? { refused: true } : {}) },
        });
        return result;
      });
      if (!result) return null;
      return ok(id, { content: [{ type: "text", text: result.text }, ...(result.part ? [result.part] : [])], ...(result.structured ? { structuredContent: result.structured } : {}), isError: result.isError });
    }
    case "prompts/list":
      return ok(id, { prompts: deps.surface.offered(token).prompts });
    case "prompts/get": {
      const text = deps.surface.prompt(token, typeof params.name === "string" ? params.name : "");
      return text === null ? fail(id, -32602, "no such prompt") : ok(id, { messages: [{ role: "user", content: { type: "text", text } }] });
    }
    case "resources/list":
      return ok(id, { resources: deps.surface.offered(token).resources });
    case "resources/read": {
      const uri = typeof params.uri === "string" ? params.uri : "";
      const text = deps.surface.resource(token, uri);
      return text === null ? fail(id, -32602, "no such resource") : ok(id, { contents: [{ uri, mimeType: "text/markdown", text }] });
    }
    default:
      return fail(id, -32601, `method not found: ${method ?? "(none)"}`);
  }
}

/** The file a link opens, to be saved: never drawn here, where it would be a page of the dashboard's own address. */
function linkedFile(c: Context, deps: McpDeps, ticket: string, now: number): Response {
  const file = deps.surface.linked(ticket, (id) => deps.tokens.working(id, now));
  // Read by a person as often as by a program: whoever comes back to an answer an hour later presses it.
  if (!file) return c.text("This link does not open anything any more. Ask the app for the file again.", 404, { "cache-control": "no-store" });
  deps.audit.record({ action: "mcp_file", actor: `mcp:${file.token.label}`, gatewayId: APP_GATEWAY_ID, chatId: file.conversation, details: { connection: file.token.id, person: file.token.person } });
  return fileResponse(file.path, file.size, c.req.header("range"), { "content-type": file.type, "content-disposition": disposition("attachment", file.name), "cache-control": "no-store" });
}

export function mountMcp(app: Hono, deps: McpDeps): void {
  const now = deps.now ?? Date.now;
  const clients = new Clients();
  const untilStopped: From["untilStopped"] = (end) => deps.streams?.add(end) ?? (() => {});
  app.all("/mcp", async (c) => {
    if (!deps.config.mcpServer.enabled) return c.json({ error: "not_found", path: "/mcp" }, 404);
    const ticket = c.req.method === "GET" || c.req.method === "HEAD" ? c.req.query("file") : undefined;
    if (ticket !== undefined) return linkedFile(c, deps, ticket, now());
    // Whoever only looks here, a browser say, finds no page: a client says that it reads a stream.
    const listens = c.req.method === "GET" && readsStreams(c);
    if (c.req.method !== "POST" && !listens) return c.body(null, 405, { allow: "GET, POST" });

    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    const token = bearer ? deps.tokens.use(bearer, now()) : null;
    if (!token) {
      const asks = challenge(c.req.raw, deps.config.dashboard.publicUrl, bearer ? "with one" : "with none");
      return c.json({ error: bearer ? NOT_CONNECTED : NO_KEY }, 401, { "www-authenticate": asks });
    }
    // A call may wait for an agent's answer longer than an idle connection is kept (`[mcp_server] max_wait_seconds`),
    // and a stream is open for as long as its client listens.
    (c.env as { keepOpen?: (seconds: number) => void } | undefined)?.keepOpen?.(0);
    const { signal } = c.req.raw;
    let client = clients.of(token.id, c.req.header("mcp-session-id"));

    if (listens) {
      const refused = unspoken(c);
      if (refused) return refused;
      if (clients.streamsOf(token.id) >= MOST_STREAMS) return c.json({ error: `this connection listens ${MOST_STREAMS} times already` }, 429);
      deps.audit.record({ action: "mcp_stream", actor: `mcp:${token.label}`, details: { connection: token.id, person: token.person } });
      const stillHeld = () => (deps.config.mcpServer.enabled ? deps.tokens.opens(bearer, now()) : null);
      return listening(client, token, { clients, surface: deps.surface, gone: signal, stillHeld, untilStopped, everyMs: deps.everyMs?.stream });
    }

    const connects = (): Client => {
      const session = newSession();
      c.header("mcp-session-id", session);
      return (client = clients.of(token.id, session));
    };
    const how = { signal, address: askedAt(c.req.raw, deps.config.dashboard.publicUrl) };
    return await serveRpc(
      c,
      (message, say) => answer(deps, { token, client, how: say ? { ...how, say } : how, connects, untilStopped }, message),
      (message, err) => log.warn("mcp call failed", { method: message.method, token_id: token.id, error: String(err) }),
      (message, run) => {
        const progress = message.method === "tools/call" && readsStreams(c) ? progressTokenOf(message.params) : null;
        return progress === null ? null : heardWhileItRuns(progress, signal, run, deps.everyMs?.progress);
      },
    );
  });
}

/**
 * The refusal of a client that says it negotiated a version this server does not speak, as it says on every request after
 * `initialize` (2025-06-18). One that says none is from before the header, and is answered as ever.
 */
function unspoken(c: Context): Response | null {
  const version = c.req.header("mcp-protocol-version");
  if (version === undefined || MCP_PROTOCOL_VERSIONS.includes(version)) return null;
  return c.json(fail(null, -32600, `unsupported MCP-Protocol-Version "${version}": this server speaks ${MCP_PROTOCOL_VERSIONS.join(", ")}`), 400);
}

/**
 * One POST of JSON-RPC, a message or a batch, each answered by `answer`. Shared by `/mcp` and an external agent's
 * `/mcp/agent` (`agent.ts`), so the two cannot come to differ. `heard`: the answer of one that is told how it goes
 * meanwhile, and null for every other, which is answered whole, as JSON.
 */
export async function serveRpc(
  c: Context,
  answer: (message: Message, say?: Say) => Promise<Reply | null>,
  failed: (message: Message, err: unknown) => void,
  heard?: (message: Message, run: (say: Say) => Promise<Reply | null>) => Response | null,
): Promise<Response> {
  const refused = unspoken(c);
  if (refused) return refused;

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(fail(null, -32700, "parse error"), 400);
  }
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as Message[];
  if (messages.length === 0 || messages.some((m) => !m || typeof m !== "object" || m.jsonrpc !== "2.0")) {
    return c.json(fail(null, -32600, "invalid request"), 400);
  }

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
  return c.json(batch ? replies : replies[0]);
}
