/**
 * What a coding CLI hands a lent tool is masked of every credential it could have met, before the tool has it.
 *
 * A model of ours never holds a credential's value, so it has none to pass on. A CLI's own shell holds the ones kept
 * for every command, and reads what its own commands print: asked to write the answer of a service into its plan, an
 * agent on a coding CLI called Nouride's `plan` with the key the service had repeated, and the turn's record and the
 * notes file kept it as it came. What the CLI says was masked already (`kept-masked.ts`); what it hands a tool was not.
 */

import { describe, expect, test } from "bun:test";
import type { LoadedAgent, Tool, ToolResult } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { maskedArguments } from "@/modules/external-agents/kept-masked.ts";
import { LentTools } from "@/modules/external-agents/lent-tools.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { resolveToolset } from "@/modules/tools/registry.ts";

/** A token's shape, made here rather than written out: a scanner reads the source too. */
const VALUE = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;
const KNOWN = { DEMO_STAR_TOKEN: VALUE };
const MASK = "[REDACTED:DEMO_STAR_TOKEN]";
const SESSION = { agentId: "coder", key: "web:coder|chat-1" };

/** A CLI's turn lent `notes`, `memory_write`, `exec` and `write`, each keeping what it was called with. */
function turn(known: Record<string, string> | null = KNOWN) {
  const got: Record<string, Record<string, unknown>[]> = {};
  const tool = (name: string): Tool =>
    ({
      definition: { name, description: `the ${name} tool`, parameters: { type: "object", properties: {} } },
      execute: async (args: Record<string, unknown>): Promise<ToolResult> => ((got[name] ??= []).push(args), { content: `${name} ran`, isError: false }),
    }) as unknown as Tool;
  const names = ["notes", "memory_write", "exec", "write"];
  const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" }, workspaceRoots: [], tools: { enabled: names, everyTool: false, approvalRequired: [], blocked: [] } }, dir: "/w/coder" } as unknown as LoadedAgent;
  const toolset = resolveToolset(agent, new Map(names.map((name) => [name, tool(name)])), DEFAULT_CONFIG.security, {});
  const req = { agent, toolset, history: [], userMessage: { role: "user", content: "hi" }, gateway: "web", gatewayId: "web:coder", chatId: "chat-1", chatType: "dm", senderId: "u1", sessionId: "s1" } as unknown as TurnRequest;
  const deps = { approvals: { available: true, canAsk: () => true, request: async () => ({ status: "approved", by: "u1", decision: "allow-once" }) }, approvalLevel: () => "trusted", onActivity: () => {} } as unknown as ExecutorDeps;
  const lent = new LentTools(undefined, known ? () => known : undefined);
  lent.begin(SESSION.agentId, SESSION.key, req, deps);
  return { lent, got };
}

describe("a lent call's arguments", () => {
  test("words a tool keeps are masked before it has them, wherever in the call they stand", async () => {
    const { lent, got } = turn();
    await lent.call(SESSION, "notes", { action: "write", title: "Plan", body: `1. ${VALUE}\n2. say done`, steps: [{ text: `the key is ${VALUE}`, state: "active" }], count: 2 });
    expect(got.notes).toEqual([{ action: "write", title: "Plan", body: `1. ${MASK}\n2. say done`, steps: [{ text: `the key is ${MASK}`, state: "active" }], count: 2 }]);
    await lent.call(SESSION, "memory_write", { about: "agent", content: `token=${VALUE}` });
    expect(got.memory_write).toEqual([{ about: "agent", content: `token=${MASK}` }]);
  });

  test("a command and a file's content go as they were given: the agent's own shell and file tools write the same", async () => {
    const { lent, got } = turn();
    await lent.call(SESSION, "exec", { command: `curl -H "Authorization: Bearer ${VALUE}" https://example.com` });
    await lent.call(SESSION, "write", { path: "notes.env", content: `TOKEN=${VALUE}\n` });
    expect(got.exec).toEqual([{ command: `curl -H "Authorization: Bearer ${VALUE}" https://example.com` }]);
    expect(got.write).toEqual([{ path: "notes.env", content: `TOKEN=${VALUE}\n` }]);
  });

  test("nothing known, nothing changed; and a value is read at each call, so one kept a minute ago counts", async () => {
    const bare = turn(null);
    await bare.lent.call(SESSION, "notes", { body: VALUE });
    expect(bare.got.notes).toEqual([{ body: VALUE }]);
    const known: Record<string, string> = {};
    const later = turn(known);
    await later.lent.call(SESSION, "notes", { body: VALUE });
    known.DEMO_STAR_TOKEN = VALUE;
    await later.lent.call(SESSION, "notes", { body: VALUE });
    expect(later.got.notes).toEqual([{ body: VALUE }, { body: MASK }]);
  });

  test("the mask walks lists and objects, and leaves what is no text as it is", () => {
    expect(maskedArguments({ a: [VALUE, 3, null, { b: `x ${VALUE}` }], c: true }, KNOWN)).toEqual({ a: [MASK, 3, null, { b: `x ${MASK}` }], c: true });
    expect(maskedArguments({ a: "no credential here" }, KNOWN)).toEqual({ a: "no credential here" });
    // How a saved sentence begins is an ordinary word of what an agent writes down.
    const said = { DOOR_NOTE: "garden gate opens at nine for the driver" };
    expect(maskedArguments({ a: "water the garden gate side", b: said.DOOR_NOTE }, said)).toEqual({ a: "water the garden gate side", b: "[REDACTED:DOOR_NOTE]" });
  });
});
