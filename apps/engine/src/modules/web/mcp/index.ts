/**
 * `POST /mcp` — Nouride as an MCP server, for other tools (`docs/SPEC.md` §7.7).
 *
 * The protocol only: JSON-RPC over HTTP, answered as JSON (MCP's Streamable HTTP without a stream:
 * nothing here pushes), in MCP 2025-06-18, 2025-03-26 or 2024-11-05 — whichever of them the client asks for, and the
 * newest for a client that asks for another. Outside `/api/control` on purpose, like `/hooks`: it does not take the
 * dashboard's session, only a token of its own — `Authorization: Bearer nmcp_…`, made with
 * `nouride mcp-server token create`, belonging to a person and naming its agents and scopes.
 *
 * Off (404, as if absent) until `[mcp_server] enabled`. What a token reaches is `modules/mcp-server`'s. Every call of a
 * tool is in the audit log under the connection that made it, refused ones too: by its name, never what was in it.
 *
 * `GET /mcp?file=…` is one file an agent sent an app, by the link its answer gave (`mcp-server/file-links.ts`): at this
 * address and no other, so whoever puts a proxy in front lets one path through. It takes no token: the link is one.
 */

import type { Context, Hono } from "hono";
import { APP_GATEWAY_ID, createLogger, type GlobalConfig } from "@nouride/shared";
import { MCP_PROTOCOL_VERSIONS, negotiateVersion } from "@nouride/mcp";
import type { AuditPort } from "@/commons/audit.store.ts";
import { labelOf, nameGiven } from "@/modules/mcp-server/app-name.ts";
import type { McpSurface } from "@/modules/mcp-server/surface.ts";
import type { CallHow } from "@/modules/mcp-server/tool-group.ts";
import type { McpToken, McpTokenPort } from "@/modules/mcp-server/tokens.store.ts";
import { askedAt } from "../asked-at.ts";
import { asciiName, fileResponse } from "../control/file-response.ts";

const log = createLogger("web.mcp");

export interface McpDeps {
  config: Pick<GlobalConfig, "mcpServer" | "dashboard">;
  tokens: Pick<McpTokenPort, "use" | "named" | "working">;
  surface: McpSurface;
  audit: Pick<AuditPort, "record">;
  version: string;
  now?: () => number;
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

async function answer(deps: McpDeps, token: McpToken, message: Message, how: CallHow): Promise<Reply | null> {
  const { id, method } = message;
  const params = message.params ?? {};
  // A notification wants no answer — `notifications/initialized` is the one every client sends.
  if (id === undefined || id === null) return null;
  switch (method) {
    case "initialize": {
      // One connected as "another app" is listed by what it says it is, the first time it says so (`named`).
      const name = nameGiven(params.clientInfo);
      if (name) deps.tokens.named(token.id, name, labelOf(name));
      return ok(id, {
        // The client's version when it is one spoken here, else the newest (`negotiateVersion`). Until 0.7.13 any
        // string a client sent came back as though agreed — `2099-01-01` included — and a client sending none got 2024-11-05.
        protocolVersion: negotiateVersion(params.protocolVersion),
        // Nothing is ever pushed from here, so no `listChanged`: a client has no stream to open for it (GET is 405).
        capabilities: { tools: {}, prompts: {}, resources: {} },
        serverInfo: { name: "nouride", version: deps.version },
        instructions: deps.surface.instructions(token),
      });
    }
    case "ping":
      return ok(id, {});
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
      const result = await deps.surface.call(token, name, args, how);
      const chatId = result.structured?.conversation;
      deps.audit.record({
        action: "mcp_call",
        actor: `mcp:${token.label}`,
        ...(typeof chatId === "string" ? { gatewayId: APP_GATEWAY_ID, chatId } : {}),
        details: { connection: token.id, person: token.person, tool: name.slice(0, 64), ...(result.isError ? { refused: true } : {}) },
      });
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
  return fileResponse(file.path, file.size, c.req.header("range"), { "content-type": file.type, "content-disposition": `attachment; filename="${asciiName(file.name)}"`, "cache-control": "no-store" });
}

export function mountMcp(app: Hono, deps: McpDeps): void {
  app.all("/mcp", async (c) => {
    if (!deps.config.mcpServer.enabled) return c.json({ error: "not_found", path: "/mcp" }, 404);
    const now = (deps.now ?? Date.now)();
    const ticket = c.req.method === "GET" || c.req.method === "HEAD" ? c.req.query("file") : undefined;
    if (ticket !== undefined) return linkedFile(c, deps, ticket, now);
    if (c.req.method !== "POST") return c.body(null, 405, { allow: "POST" });

    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    const token = bearer ? deps.tokens.use(bearer, now) : null;
    if (!token) return c.json({ error: "a Nouride MCP token is required. Create one with nouride mcp-server token create" }, 401, { "www-authenticate": 'Bearer realm="nouride"' });
    // A call may wait for an agent's answer longer than an idle connection is kept (`[mcp_server] max_wait_seconds`).
    (c.env as { keepOpen?: (seconds: number) => void } | undefined)?.keepOpen?.(0);
    const how = { signal: c.req.raw.signal, address: askedAt(c.req.raw, deps.config.dashboard.publicUrl) };
    return await serveRpc(c, (message) => answer(deps, token, message, how), (message, err) => log.warn("mcp call failed", { method: message.method, token_id: token.id, error: String(err) }));
  });
}

/**
 * One POST of JSON-RPC — a message or a batch — each answered by `answer`, as MCP's Streamable HTTP without a stream
 * has it. Shared by `/mcp` and an external agent's `/mcp/agent` (`agent.ts`), so the two cannot come to differ.
 */
export async function serveRpc(c: Context, answer: (message: Message) => Promise<Reply | null>, failed: (message: Message, err: unknown) => void): Promise<Response> {
  // What a client says it negotiated, on every request after `initialize` (2025-06-18). One this server does not speak
  // is refused with 400, as the spec has it; none at all is a client from before the header, and is answered as ever.
  const version = c.req.header("mcp-protocol-version");
  if (version !== undefined && !MCP_PROTOCOL_VERSIONS.includes(version)) {
    return c.json(fail(null, -32600, `unsupported MCP-Protocol-Version "${version}": this server speaks ${MCP_PROTOCOL_VERSIONS.join(", ")}`), 400);
  }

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

  const replies: Reply[] = [];
  for (const message of messages) {
    try {
      const reply = await answer(message);
      if (reply) replies.push(reply);
    } catch (err) {
      failed(message, err);
      replies.push(fail(message.id, -32603, "internal error"));
    }
  }
  if (replies.length === 0) return c.body(null, 202);
  return c.json(batch ? replies : replies[0]);
}
