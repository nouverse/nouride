/**
 * A server that is on and did not connect, for a reason a login would not fix (issue #43): the agent's MCP tab and the
 * library's card say what the server answered, its code with it, and never "needs login" for it. The library's card
 * says a server whose key is a header by that header, not "logs in".
 */

import { describe, expect, test } from "bun:test";
import { createElement, type FunctionComponent, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { McpLibraryServer, McpServer, Principal } from "@nouride/wire";
import { AgentMcpRow } from "@/modules/agents/components/AgentMcpRow";
import { LibraryServerCard } from "@/modules/mcp/components/LibraryServerCard";
import { ToastProvider } from "@/commons/components/ui/toast";

const ANSWER = "HTTP 401 (the server rejected the credential): sender_required";

function rendered<P extends object>(element: (props: P) => ReactElement, props: P): string {
  const client = new QueryClient();
  client.setQueryData(["me"], { kind: "user", role: "admin", actor: "gading", user: null } satisfies Principal);
  return renderToString(createElement(QueryClientProvider, { client }, createElement(ToastProvider, null, createElement(element as FunctionComponent<P>, props))));
}

/** The text a person reads, without markup: React splits a line into spans and comments. */
const text = (html: string) => html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"');

describe("an agent's MCP tab", () => {
  const row = (over: Partial<McpServer>) =>
    text(rendered(AgentMcpRow, { agentId: "nouva", admin: true, onChanged: () => {}, server: { name: "crm", transport: "streamable-http", url: "https://crm.example/mcp", hasCredential: false, envSecrets: [], connected: false, running: true, tools: 0, on: true, credential: "library", loginAs: "library", ...over } }));

  test("on and failed: what the server answered, with its code, and no login", () => {
    const shown = row({ error: ANSWER });
    expect(shown).toContain(`Not connected: ${ANSWER}`);
    expect(shown).not.toContain("needs login");
  });

  test("waiting for a login says that, and no failure beside it; connected or off says neither", () => {
    expect(row({ needsLogin: true, error: ANSWER })).toContain("needs login");
    expect(row({ needsLogin: true, error: ANSWER })).not.toContain("Not connected");
    expect(row({ connected: true, tools: 2 })).not.toContain("Not connected");
    expect(row({ on: false, error: ANSWER })).not.toContain("Not connected");
  });
});

describe("the library's card", () => {
  const card = (over: Partial<McpLibraryServer>) =>
    text(rendered(LibraryServerCard, { admin: true, onChanged: () => {}, server: { name: "crm", transport: "streamable-http", url: "https://crm.example/mcp", hasCredential: false, envSecrets: [], needsLogin: false, agents: [], ...over } }));

  test("an agent it failed for: named, with the server's answer", () => {
    const shown = card({ agents: [{ id: "nouva", on: true, own: false, connected: false, tools: 0, needsLogin: false, error: ANSWER }, { id: "nox", on: true, own: false, connected: true, tools: 3 }] });
    expect(shown).toContain(`Not connected for nouva: ${ANSWER}`);
    expect(shown).not.toContain("Not connected for nox");
    expect(shown).not.toContain("Needs a login");
  });

  test("a key in a header is said by its header, whether it is stored, and never as a login", () => {
    expect(card({ headerSecrets: [{ name: "x-app-key", set: false }] })).toContain("x-app-key (not set)");
    expect(card({ headerSecrets: [{ name: "x-app-key", set: true }] })).not.toContain("logs in");
    expect(card({ authHeader: "x-api-key" })).toContain("x-api-key: no key saved");
    expect(card({})).toContain("None: logs in, or is called without one");
  });
});
