/**
 * Nouride as an MCP server (`/mcp`): switched on and off, and its tokens. Split out of `api.ts`, and
 * spread into `api` like the others. The payload types are `@nouride/wire`'s.
 */

import { control, post, request } from "./api.client";
import type { McpKeyMade, McpScope, McpServerView, McpSessionKeyMade, McpSignInAsked, McpTokenView } from "@nouride/wire";

/** What a connection is given: `ttl_days` 0 never ends. */
interface McpAccess {
  person: string;
  agents: string[];
  scopes: McpScope[];
  ttl_days: number;
}

export const mcpServerApi = {
  mcpServer: () => request<McpServerView>(`${control}/mcp-server`),
  setMcpServerEnabled: (enabled: boolean) =>
    request<{ enabled: boolean }>(`${control}/mcp-server`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) }),
  /** Without a `name`, it takes the one its app gives at its first call. `signs_in`: its app signs in by itself, and gets no key here. */
  createMcpToken: (input: McpAccess & { app: string; name?: string; signs_in?: true }) => post<McpKeyMade>(`${control}/mcp-server/tokens`, input),
  changeMcpToken: (id: string, to: Partial<McpAccess>) =>
    request<{ token: McpTokenView }>(`${control}/mcp-server/tokens/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(to) }),
  /** What an app asks that signs in by itself, and the answer: `to` is where the browser takes it. */
  mcpSignIn: (id: string) => request<McpSignInAsked>(`${control}/mcp-server/sign-ins/${encodeURIComponent(id)}`),
  answerMcpSignIn: (id: string, answer: { allow: false } | (McpAccess & { allow: true; app: string; name?: string; connection?: string })) =>
    post<{ to: string }>(`${control}/mcp-server/sign-ins/${encodeURIComponent(id)}`, answer),
  /** Set up again, with a new key where it has one. The one before works until this one is first used. */
  renewMcpToken: (id: string) => post<McpKeyMade>(`${control}/mcp-server/tokens/${encodeURIComponent(id)}/key`, {}),
  /** A key for the command that has one more computer save its app's sessions. One made before that nobody used is over. */
  makeMcpSessionKey: (id: string) => post<McpSessionKeyMade>(`${control}/mcp-server/tokens/${encodeURIComponent(id)}/session-key`, {}),
  revokeMcpToken: (id: string) => request<{ id: string; revoked: boolean }>(`${control}/mcp-server/tokens/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
