/**
 * Nouride as an MCP server (`routes/mcp-server.ts`): switched on and off, and its tokens.
 */

/** What a token may do: ask agents, read memory, save conversations to it, read personas. */
export type McpScope = "agents" | "memory" | "memory:write" | "personas";

export interface McpTokenView {
  id: string;
  /** The `[[people]]` key it belongs to. */
  person: string;
  agents: string[];
  scopes: McpScope[];
  /** The client it was made for — `claude_code`, `zed`. */
  label: string;
  /** Which app's card it was connected from; null for one made on the command line. */
  app: string | null;
  /** What it is listed as; null until the app's first call says what it is called. */
  name: string | null;
  createdAt: number;
  lastUsedAt: number | null;
  /** When it stops working — null never does, absent from a daemon before 0.7.9. */
  expiresAt?: number | null;
}
