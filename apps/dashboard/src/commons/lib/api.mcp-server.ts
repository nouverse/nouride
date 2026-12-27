/**
 * Nouride as an MCP server (`/mcp`): switched on and off, and its tokens. Split out of `api.ts`, and
 * spread into `api` like the others. The payload types are `@nouride/wire`'s.
 */

import { control, post, request } from "./api.client";
import type { McpScope, McpTokenView } from "@nouride/wire";

/** What a connection is given: `ttl_days` 0 never ends. */
interface McpAccess {
  person: string;
  agents: string[];
  scopes: McpScope[];
  ttl_days: number;
}
/** A connection with a key made for it, whose value is in this answer and nowhere after it. */
type MadeKey = { token: McpTokenView; value: string; enabled: boolean };
const one = (id: string) => `${control}/mcp-server/tokens/${encodeURIComponent(id)}`;

export const mcpServerApi = {
  mcpServer: () => request<{ enabled: boolean; tokens: McpTokenView[] }>(`${control}/mcp-server`),
  setMcpServerEnabled: (enabled: boolean) =>
    request<{ enabled: boolean }>(`${control}/mcp-server`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) }),
  /** Without a `name`, it takes the one its app gives at its first call. */
  createMcpToken: (input: McpAccess & { app: string; name?: string }) => post<MadeKey>(`${control}/mcp-server/tokens`, input),
  changeMcpToken: (id: string, to: Partial<McpAccess>) =>
    request<{ token: McpTokenView }>(one(id), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(to) }),
  /** A new key for it. The one before works until this one is first used. */
  renewMcpToken: (id: string) => post<MadeKey>(`${one(id)}/key`, {}),
  revokeMcpToken: (id: string) => request<{ id: string; revoked: boolean }>(one(id), { method: "DELETE" }),
};
