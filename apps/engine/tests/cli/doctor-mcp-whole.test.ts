/**
 * `doctor`'s warning about an MCP server's tools counts the ones sent whole (marked `core` in the library), because only
 * those ride on every request. A server with a large schema behind `use_tool` is not a cost of any request.
 */

import { expect, test } from "bun:test";
import { MCP_SCHEMA_WARN_BYTES } from "@nouride/shared";
import { mcpWholeChecks } from "@/cli/commands/doctor-checks.ts";

const big = MCP_SCHEMA_WARN_BYTES + 1000;

test("a large server whose tools are all behind use_tool is not said", () => {
  expect(mcpWholeChecks([{ agentId: "nox", server: "notion", connected: true, tools: 65, schemaBytes: 250_000 }])).toEqual([]);
});

test("tools sent whole past the limit are said with their count and size, and the way out that exists", () => {
  const [check] = mcpWholeChecks([{ agentId: "nox", server: "notion", connected: true, tools: 65, schemaBytes: 250_000, wholeTools: 9, wholeBytes: big }]);
  expect(check?.level).toBe("warn");
  expect(check?.message).toContain("9 of its 65 tools are sent whole");
  expect(check?.message).toContain("with every request that agent makes");
  expect(check?.hint).toContain("`core`");
  expect(check?.hint).toContain("`core_tools`");
  expect(check?.hint).toContain("--only");
  const [one] = mcpWholeChecks([{ agentId: "nox", server: "notion", connected: true, tools: 1, schemaBytes: big, wholeTools: 1, wholeBytes: big }]);
  expect(one?.message).toContain("(nox): its one tool is sent whole, ");
});

test("tools sent whole under the limit are not said", () => {
  expect(mcpWholeChecks([{ agentId: "nox", server: "notion", connected: true, tools: 3, schemaBytes: 90_000, wholeTools: 3, wholeBytes: 900 }])).toEqual([]);
});
