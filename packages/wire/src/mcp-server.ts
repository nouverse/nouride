/**
 * Nouride as an MCP server (`routes/mcp-server.ts`): switched on and off, and its tokens.
 */

/**
 * What a token may do: ask agents, see missions and draft one, start one, see automations, answer approvals, read
 * memory, save conversations to it, read personas; run commands as its agents, change this install's settings, use saved
 * secrets by name. The last two only where it acts for an admin.
 */
export type McpScope = "agents" | "missions" | "missions:start" | "schedules" | "approvals" | "memory" | "memory:write" | "personas" | "exec" | "admin" | "secrets";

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
  /** When it stops working, and how many days it was given: both null for one that never does. */
  expiresAt: number | null;
  lastsDays: number | null;
  /** It was given a new key that no call has carried yet. The key before it works until one does. */
  renewing: boolean;
}

/** A connection with a key made for it, whose `value` is in this answer and in none after it. `enabled`: whether any app is let in now. */
export interface McpKeyMade {
  token: McpTokenView;
  value: string;
  enabled: boolean;
}
