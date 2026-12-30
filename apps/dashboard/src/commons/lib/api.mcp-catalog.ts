/**
 * The MCP catalog, as the daemon serves it (`routes/mcp-catalog.ts`, 0.7.19): Nouverse's mirror of the official MCP
 * registry, searched — or, without words, its own list — and one entry with the form adding it would fill in.
 */

import { control, request } from "./api.client";
import type { CatalogDraft, McpCatalogCard, McpCatalogPage } from "@nouride/wire";

export const mcpCatalogApi = {
  /** The catalog is given 15 seconds to answer, and the page is told when it does not: waited for past that. */
  mcpCatalog: (query: string) => request<McpCatalogPage>(`${control}/mcp/catalog?q=${encodeURIComponent(query)}`, { timeoutMs: 30_000 }),
  mcpCatalogEntry: (name: string) =>
    request<McpCatalogCard & { result?: { draft: CatalogDraft } | { unsupported: string } }>(`${control}/mcp/catalog/entry?name=${encodeURIComponent(name)}`, { timeoutMs: 30_000 }),
};
