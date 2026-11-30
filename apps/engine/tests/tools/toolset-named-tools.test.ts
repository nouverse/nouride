/**
 * A pack that names a tool the daemon hands out itself is not told the tool does not exist.
 *
 * `mission`, `work`, `schedule`, `persona`, `skill_root` and the like are given to an agent by the turn, so the
 * registry does not hold them. An agent reads of them in its prompt, and a person writes one into a pack's list: each
 * turn then logged "agent enables tools that do not exist" for a tool the agent was holding.
 */

import { describe, expect, test } from "bun:test";
import { addLogSink, type LogEntry, type Tool } from "@nouride/shared";
import { resolveToolset } from "@/modules/tools/registry.ts";
import { fakeAgent } from "../helpers.ts";

const security = { toolTimeoutMs: 1000, toolMaxOutputBytes: 1024 } as never;
const said: LogEntry[] = [];
addLogSink((entry) => void (entry.message === "agent enables tools that do not exist" && said.push(entry)));

function resolve(enabled: string[]): void {
  said.length = 0;
  resolveToolset(fakeAgent({ config: { tools: { enabled, approvalRequired: [], blocked: [] } } as never }), new Map<string, Tool>(), security);
}

describe("a pack's own list of tools", () => {
  test("naming a tool the daemon hands out itself is no mistake: nothing is said of it", () => {
    resolve(["mission", "work", "schedule", "persona", "skill_root", "ask_agent", "notes", "attachment_read"]);
    expect(said).toEqual([]);
  });

  test("a name no tool has is still said, and only that name", () => {
    resolve(["mission", "misson"]);
    expect(said.map((entry) => entry.data)).toEqual([{ unknown: ["misson"] }]);
  });
});
