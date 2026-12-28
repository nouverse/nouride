/**
 * What Nouride's MCP server offers external clients — Claude Code, Zed — is an API: a parameter renamed or a
 * description reworded for the agents' prompt changes it for every client calling it, with no version to say so. Two
 * drifts shipped that way: `persona_read` said `user` after USER.md had left the persona, and the read of a conversation offered
 * `earlier` and `query`, which read back the calling chat's archive and mean nothing to a client.
 *
 * So the surface is pinned in `docs/contracts/mcp-surface.json`: built the way the daemon builds it
 * (`boot/control-plane.ts` hands the surface `createBuiltinTools`' map, `memory` made with the turn log), for each
 * scope alone and all of them. A change is made on purpose —
 *
 *   NOURIDE_WRITE_CONTRACTS=1 bun test apps/engine/tests/contracts/mcp-surface.test.ts
 *
 * rewrites the file, and its diff is what a reviewer reads.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedAgent } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import type { Memory } from "@/modules/memory/index.ts";
import type { AppApprovals } from "@/modules/mcp-server/approval-tools.ts";
import type { AppConversations } from "@/modules/mcp-server/conversations.ts";
import type { AppCalls } from "@/modules/mcp-server/direct-tools.ts";
import type { AppMissions } from "@/modules/mcp-server/mission-tools.ts";
import type { AppSchedules } from "@/modules/mcp-server/schedule-tools.ts";
import { SCOPES, type Scope } from "@/modules/mcp-server/scopes.ts";
import { createSurface } from "@/modules/mcp-server/surface.ts";
import type { McpToken } from "@/modules/mcp-server/tokens.store.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";

const REPO = join(import.meta.dir, "../../../..");
const CONTRACT = join(REPO, "docs/contracts/mcp-surface.json");

function surfaceAsServed() {
  const memory = {} as Memory;
  const tools = createBuiltinTools({
    security: structuredClone(DEFAULT_CONFIG).security,
    memory,
    earlierTurns: { between: () => [], timezone: "UTC" },
  });
  const agents = new Map(["nouva", "nix"].map((id) => [id, { config: { id }, dir: `/tmp/${id}`, persona: {} } as unknown as LoadedAgent]));
  return createSurface({
    memory,
    tools,
    agents: { get: (id) => agents.get(id) },
    people: () => [],
    conversations: {} as AppConversations,
    missions: {} as AppMissions,
    schedules: {} as AppSchedules,
    approvals: {} as AppApprovals,
    calls: { has: () => true, maxWaitSeconds: structuredClone(DEFAULT_CONFIG).mcpServer.maxWaitSeconds } as unknown as AppCalls,
    happenings: () => () => {},
    standing: () => "acts",
    isAdmin: () => true,
    mask: (value) => value,
  });
}

const token = (scopes: Scope[]): McpToken => ({ id: "tok", person: "gading", account: null, agents: ["nouva", "nix"], scopes, label: "zed", app: null, name: "Zed", createdAt: 1, lastUsedAt: null, expiresAt: null, lastsDays: null, renewing: false, signsIn: false });

/** What each set of scopes is offered: every scope alone, then all of them. */
function served(): Record<string, unknown> {
  const surface = surfaceAsServed();
  const sets: Scope[][] = [...SCOPES.map((scope) => [scope]), [...SCOPES]];
  return Object.fromEntries(sets.map((scopes) => [scopes.join(" "), { instructions: surface.instructions(token(scopes)), ...surface.offered(token(scopes)) }]));
}

describe("the MCP server's surface", () => {
  test("is what docs/contracts/mcp-surface.json says — changed only on purpose", () => {
    const now = `${JSON.stringify(served(), null, 2)}\n`;
    if (process.env.NOURIDE_WRITE_CONTRACTS === "1") writeFileSync(CONTRACT, now);
    expect(now).toBe(readFileSync(CONTRACT, "utf8"));
  });

  test("is told whole: each scope with its tools in the spec's table, and each scope in the CLI's page and its help", () => {
    const words = (file: string, from = "", to = "\0") => readFileSync(join(REPO, file), "utf8").split(from || "\0", 2).at(-1)!.split(to)[0]!.replace(/[ \n]+/g, " ");
    const table = words("docs/SPEC.md", "| Scope | What it lets the app do |", "A key made without naming scopes");
    const rows = new Map(table.split("| `").slice(1).map((row) => [row.slice(0, row.indexOf("`")), row] as const));
    expect([...rows.keys()]).toEqual([...SCOPES]);
    for (const [scope, row] of rows) {
      const named = [...row.matchAll(/`([a-z]+_[a-z_]+)`/g)].map((match) => match[1]!);
      const { tools } = served()[scope] as { tools: { name: string }[] };
      // What the memory and persona tools are is told in a chapter of its own.
      if (named.length > 0) expect({ scope, named }).toEqual({ scope, named: tools.map((tool) => tool.name) });
    }
    const page = words("docs/CLI.md", "### `nouride mcp-server`", "### `nouride sessions`");
    expect(SCOPES.filter((scope) => !page.includes(`\`${scope}\` (`))).toEqual([]);
    for (const help of ["packages/cli-kit/src/usage.ts", "apps/cli/src/commands/mcp-server.ts"]) expect(words(help).toLowerCase()).toContain(`scopes: ${SCOPES.join(", ")}`);
  });

  test("offers no parameter that reads the calling chat's own archive", () => {
    const read = (served()["memory"] as { tools: { name: string; parameters: { properties: Record<string, unknown> } }[] }).tools.find((tool) => tool.name === "memory")!;
    // `id` opens a conversation or a knowledge section, and `page` is a page of that conversation, read through the
    // same rule as the whole of it: neither is the calling chat's archive, which `earlier` is.
    expect(Object.keys(read.parameters.properties).sort()).toEqual(["agent", "agents", "id", "kind", "limit", "page", "people", "query", "related", "since", "until"]);
  });

  test("names in persona_read's description exactly the files it can read", () => {
    const persona = (served()["personas"] as { tools: { name: string; description: string; parameters: { properties: { file: { enum: string[] } } } }[] }).tools.find((tool) => tool.name === "persona_read")!;
    expect(persona.description).toBe(`Read one of an agent's persona files: identity, soul, agents or memory.`);
    expect(persona.parameters.properties.file.enum).toEqual(["identity", "soul", "agents", "memory"]);
  });
});
