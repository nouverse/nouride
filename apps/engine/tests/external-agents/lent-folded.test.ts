/**
 * Nouride's tools lent to a coding CLI that sends every lent schema with each of its requests
 * (`CliRow.mcpEverySchema`, `LentTools.listed`).
 *
 * Measured in the dev sandbox on one short turn: Antigravity sent 30,273 input tokens with the 34 tools an agent that
 * holds every one is lent, and 13,098 with none, where Claude Code and Codex, which load a schema when it is needed,
 * paid 3,421 and 2,294 for the same tools. Such a CLI is listed the tools a coding CLI calls most by name and every
 * other behind one entry; a call through the entry is the tool's own call, gated and recorded as it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILT_IN_CLIS } from "@nouride/acp";
import type { LoadedAgent, Tool, ToolContext } from "@nouride/shared";
import type { CliConnection } from "@/modules/external-agents/connection.ts";
import { BEHIND_ENTRY, writeInstruction } from "@/modules/external-agents/instruction.ts";
import { LentTools } from "@/modules/external-agents/lent-tools.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import type { AgentToolset } from "@/modules/tools/registry.ts";
import { clockDeps } from "./fixtures/clock.ts";

const HELD = ["ask_agent", "exec", "memory_search", "memory_write", "mission", "notes", "plan", "read", "schedule", "send_message", "session", "skill_create", "skill_toggle", "update"];

function lentTo(folded: boolean) {
  const ran: { name: string; args: Record<string, unknown> }[] = [];
  const tools = new Map<string, Tool>(
    HELD.map((name) => [
      name,
      {
        definition: { name, description: `What ${name} does. And how it is used.`, parameters: { type: "object", properties: { text: { type: "string" } } } },
        requiresApproval: false,
        execute: async (args: Record<string, unknown>, _ctx: ToolContext) => (ran.push({ name, args }), { content: `${name} ran`, isError: false }),
      } as unknown as Tool,
    ]),
  );
  const toolset = { definitions: [...tools.values()].map((tool) => tool.definition), get: (name: string) => tools.get(name), requiresApproval: () => false, parallelSafe: () => false, gate: () => ({ action: "run", via: "allowlist" }), blockedPatterns: [] } as unknown as AgentToolset;
  const agent = { config: { id: "coder", displayName: "Coder", workspaceRoots: [], external: { cli: "antigravity" } }, dir: "/tmp" } as unknown as LoadedAgent;
  const deps = { ...clockDeps, approvals: { available: true, canAsk: () => true, request: async () => ({ status: "approved", by: "555", decision: "allow-once" }) }, approvalLevel: () => "trusted", onActivity: () => {} } as unknown as ExecutorDeps;
  const req = { agent, toolset, history: [], userMessage: { role: "user", content: "hello" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", sessionId: "session-1" } as unknown as TurnRequest;
  const lent = new LentTools();
  const session = { agentId: "coder", key: "c1" };
  lent.begin("coder", "c1", req, deps, folded);
  return { lent, session, ran };
}

const names = (definitions: { name: string }[]) => definitions.map((definition) => definition.name);

describe("a coding CLI that sends every lent schema with each request", () => {
  test("Antigravity is one, by its row; the CLIs that load a schema when they need it are not", () => {
    expect(BUILT_IN_CLIS.filter((row) => row.mcpEverySchema === true).map((row) => row.id)).toEqual(["antigravity"]);
  });

  test("is listed the tools a coding CLI calls most by name, and one entry for every other it is lent", () => {
    const { lent, session } = lentTo(true);
    const listed = lent.listed(session);
    expect(names(listed)).toEqual(["ask_agent", "memory_search", "memory_write", "mission", "notes", "plan", "skill", "use_tool"]);
    const entry = listed.find((definition) => definition.name === "use_tool")!;
    // Nouride's own shell and files among them, which a CLI has of its own; and never a tool that is not lent.
    expect((entry.parameters as { properties: { tool: { enum: string[] } } }).properties.tool.enum).toEqual(["schedule", "exec", "read", "send_message", "session"]);
    expect(entry.description).toContain("- exec: What exec does.");
    expect(JSON.stringify(listed)).not.toContain("update");
    // What the daemon answers "is this tool lent here" from is the tools themselves, not the list a CLI is shown.
    expect(names(lent.definitions(session))).toEqual(HELD.filter((name) => name !== "update"));
  });

  test("a CLI that loads a schema when it needs it is listed every lent tool by name, as before", () => {
    const { lent, session } = lentTo(false);
    expect(names(lent.listed(session))).toEqual(HELD.filter((name) => name !== "update"));
  });

  test("the entry called with a tool alone answers what that tool takes, and nothing runs", async () => {
    const { lent, session, ran } = lentTo(true);
    const opened = await lent.call(session, "use_tool", { tool: "exec" });
    expect(opened.isError).toBe(false);
    expect(opened.content).toContain("`use_tool` with tool `exec`. Nothing was done yet: call it again with `args`.");
    expect(opened.content).toContain("And how it is used.");
    expect(ran).toEqual([]);
  });

  test("called with the tool's arguments it is that tool's own call; a tool listed by name is called as ever", async () => {
    const { lent, session, ran } = lentTo(true);
    expect((await lent.call(session, "use_tool", { tool: "exec", args: { text: "date" } })).content).toContain("exec ran");
    expect((await lent.call(session, "notes", { text: "kept" })).content).toContain("notes ran");
    // And by its own name still, as a session that listed the tools before they were folded calls it.
    expect((await lent.call(session, "exec", { text: "id" })).content).toContain("exec ran");
    expect(ran).toEqual([{ name: "exec", args: { text: "date" } }, { name: "notes", args: { text: "kept" } }, { name: "exec", args: { text: "id" } }]);
  });

  test("a tool Nouride does not lend is no more reached through the entry than by its name", async () => {
    const { lent, session, ran } = lentTo(true);
    const refused = await lent.call(session, "use_tool", { tool: "update", args: { text: "apply" } });
    expect(refused.isError).toBe(true);
    expect(ran).toEqual([]);
    expect((await lent.call(session, "update", { text: "apply" })).content).toBe("update is not one of the tools Nouride lends");
  });

  test("where the tools are not folded, a call named `use_tool` is no tool of Nouride's", async () => {
    const { lent, session, ran } = lentTo(false);
    expect((await lent.call(session, "use_tool", { tool: "exec", args: { text: "date" } })).isError).toBe(true);
    expect(ran).toEqual([]);
  });
});

describe("its instructions", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  const written = async (row: Record<string, unknown>) => {
    const folder = mkdtempSync(join(tmpdir(), "lent-folded-"));
    dirs.push(folder);
    const agent = { config: { displayName: "Coder" }, persona: { identity: "# IDENTITY" } } as unknown as LoadedAgent;
    await writeInstruction(agent, { row: { instructionFile: "AGENTS.md", ...row }, launch: {} } as unknown as CliConnection, folder);
    return readFileSync(join(folder, "AGENTS.md"), "utf8");
  };

  test("say where a tool its list does not show by name is, right after the line that names such tools", async () => {
    const said = await written({ name: "Antigravity", mcpEverySchema: true });
    expect(said).toContain(BEHIND_ENTRY);
    expect(BEHIND_ENTRY).toContain("is behind that server's `use_tool`");
    expect(said.indexOf(BEHIND_ENTRY)).toBeGreaterThan(said.indexOf("Nouride's own tools are the `nouride` MCP server's"));
  });

  test("and say nothing of it to a CLI that is listed every tool by name", async () => {
    expect(await written({ name: "Claude Code" })).not.toContain("use_tool");
  });
});
