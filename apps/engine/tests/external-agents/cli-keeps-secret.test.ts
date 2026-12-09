/**
 * An agent on a coding CLI keeps a credential sent in chat, whatever its `[tools] enabled` names. A pasted password
 * reaches it as a handle its CLI's own shell is never handed, so `secret_save` is how its commands come to have it.
 * Held only where the pack named it, or `exec`, an agent without it could only ask the person to send the password
 * again as a `/secret set` line.
 *
 * The registry is the daemon's own, built with the store that keeps a secret, as boot builds it; the toolset is resolved
 * from it; and the call goes the way a CLI's call goes: `LentTools`, then the executor's `ToolCaller`, its gate and its
 * approval. An agent on a model holds the tool as before, by name or with `exec`, and an agent open to everyone never.
 */

import { describe, expect, test } from "bun:test";
import { TransientSecrets } from "@nouride/secrets";
import type { LoadedAgent, Tool } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { LentTools } from "@/modules/external-agents/lent-tools.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { secretScope } from "@/modules/tools/held-secrets.ts";
import { OPEN_AGENT_TOOLS } from "@/modules/tools/open-agent.ts";
import { createBuiltinTools, resolveToolset, type ToolsetDeps } from "@/modules/tools/registry.ts";
import { fakeAgent } from "../helpers.ts";

const security = DEFAULT_CONFIG.security;
const VALUE = "s3cr3t-Zq9xW2vB7nM4kL8p";
const WHERE = { gatewayId: "telegram:coder", chatId: "555" };

const held = new TransientSecrets();
const handle = held.hold(VALUE, { scope: secretScope(WHERE), label: "a password or key", from: "555" });
/** What the store was asked to keep, and which agent's commands each name was handed to. */
const kept = new Map<string, string>();
const bound: [string, string][] = [];

const builtWith = (keeps: boolean) =>
  createBuiltinTools({
    security,
    web: {} as never,
    sessionStatus: (() => undefined) as never,
    memory: {} as never,
    ...(keeps
      ? {
          heldSecrets: held,
          secretKeeping: {
            has: (name) => kept.has(name),
            keep: async ({ name, value }) => (kept.set(name, value), { ok: true, restartRequired: false }),
            changeFields: async () => ({ ok: true, restartRequired: false }),
            bind: async (agentId, name) => (bound.push([agentId, name]), { ok: true, changed: true }),
          },
        }
      : {}),
  });
/** A daemon that keeps secrets, as every running one does, and one whose tools were built without the store. */
const tools = builtWith(true);
const keepsNone = builtWith(false);

/** An agent whose pack names `enabled`: on a coding CLI, on a model, or open to everyone. */
function agentWith(enabled: string[], over: Partial<LoadedAgent["config"]> = {}): LoadedAgent {
  return fakeAgent({ config: { ...fakeAgent().config, id: "coder", tools: { enabled, approvalRequired: [], blocked: [] }, ...over } });
}
const onCli = (enabled: string[], over: Partial<LoadedAgent["config"]> = {}) => agentWith(enabled, { external: { cli: "fake" }, ...over });
const names = (agent: LoadedAgent, registry: Map<string, Tool> = tools, deps: ToolsetDeps = { heldSecrets: held }) =>
  resolveToolset(agent, registry, security, deps).definitions.map((definition) => definition.name);

/** The agent's turn as its CLI's calls are answered in it: its own toolset, and a person who answers yes. */
function lentTo(agent: LoadedAgent) {
  const asked: string[] = [];
  const toolset = resolveToolset(agent, tools, security, { heldSecrets: held });
  const req = { agent, toolset, history: [], userMessage: { role: "user", content: "hi" }, gateway: "telegram", ...WHERE, chatType: "dm", senderId: "555", sessionId: "s1" } as unknown as TurnRequest;
  const deps = {
    approvals: { available: true, canAsk: () => true, request: async (ask: { tool: string }) => (asked.push(ask.tool), { status: "approved", by: "555", decision: "allow-once" }) },
    approvalLevel: () => "careful",
    onActivity: () => {},
  } as unknown as ExecutorDeps;
  const lent = new LentTools();
  const session = { agentId: agent.config.id, key: "telegram:coder|555" };
  lent.begin(session.agentId, session.key, req, deps);
  return { lent, session, asked, listed: () => lent.definitions(session).map((definition) => definition.name) };
}

describe("an agent on a coding CLI whose pack names neither `secret_save` nor `exec`", () => {
  test("holds `secret_save` in its toolset, and its CLI is lent it", () => {
    const agent = onCli(["read"]);
    expect(names(agent)).toContain("secret_save");
    expect(names(agent)).not.toContain("exec");
    const { listed } = lentTo(agent);
    expect(listed()).toContain("secret_save");
    expect(listed()).not.toContain("exec");
  });

  test("its CLI's call keeps the value under the name, asked of a person first, and says when its shell has it", async () => {
    const { lent, session, asked } = lentTo(onCli(["read"]));
    const result = await lent.call(session, "secret_save", { name: "shop_pass", from: handle });
    expect(asked).toEqual(["secret_save"]);
    expect(result.isError).toBe(false);
    expect(kept.get("shop_pass")).toBe(VALUE);
    expect(bound).toContainEqual(["coder", "shop_pass"]);
    expect(result.content).toStartWith(`Kept ${handle} as \`shop_pass\`.`);
    expect(result.content).toContain("Your commands get it as $SHOP_PASS from your next turn, when your CLI starts again with it.");
    expect(result.content).not.toContain(VALUE);
  });

  test("an agent on a model with the same pack holds none, and with `exec` holds it as before", async () => {
    expect(names(agentWith(["read"]))).not.toContain("secret_save");
    expect(names(agentWith(["read", "exec"]))).toContain("secret_save");
    // Nor does a call made anyway reach the tool: it is not in that agent's toolset.
    const { lent, session, asked } = lentTo(agentWith(["read"]));
    const call = await lent.call(session, "secret_save", { name: "not_kept", from: handle });
    expect([call.isError, call.content.startsWith('Unknown tool "secret_save".')]).toEqual([true, true]);
    expect(asked).toEqual([]);
    expect(kept.has("not_kept")).toBe(false);
  });
});

describe("what it does not bring", () => {
  const stub = (name: string) => ({ definition: { name, description: name, parameters: { type: "object", properties: {} } }, requiresApproval: false, execute: async () => ({ content: "", isError: false }) }) as unknown as Tool;
  /** What the turn has to give an agent whose list names them. */
  const daemon: ToolsetDeps = { heldSecrets: held, missionTool: stub("mission"), workTool: stub("work"), personaTool: stub("persona") };

  test("a pack that names no tool holds `secret_save` alone, and one that names others holds those beside it", () => {
    expect(names(onCli([]), tools, daemon)).toEqual(["secret_save"]);
    // The turn has them to give, so their absence above is the list's: named, they are held; a list without them holds none.
    expect(names(onCli(["read", "mission", "work", "persona"]), tools, daemon)).toEqual(["mission", "persona", "read", "secret_save", "work"]);
    expect(names(onCli(["read"]), tools, daemon)).toEqual(["read", "secret_save"]);
  });

  test("a daemon that built no `secret_save` hands it none: there is nothing to keep one with", () => {
    expect(keepsNone.has("secret_save")).toBe(false);
    const toolset = resolveToolset(onCli(["read"]), keepsNone, security);
    expect(toolset.definitions.map((definition) => definition.name)).toEqual(["read"]);
    expect(toolset.get("secret_save")).toBeUndefined();
  });

  test("an agent open to everyone holds the daemon's own list and no `secret_save`, were its pack on a coding CLI too", () => {
    // The loader refuses such a pack. The toolset does not rest on that: open is asked first.
    for (const open of [agentWith(["read", "exec", "secret_save"], { access: "open" }), onCli(["read", "exec", "secret_save"], { access: "open" })]) {
      const toolset = resolveToolset(open, tools, security, { heldSecrets: held });
      const offered = toolset.definitions.map((definition) => definition.name);
      expect(offered.filter((name) => !OPEN_AGENT_TOOLS.includes(name))).toEqual([]);
      expect(offered).toContain("memory_search");
      expect(toolset.get("secret_save")).toBeUndefined();
      expect(toolset.gate("secret_save", { name: "x", from: handle }, {} as never)).toEqual({ action: "refuse", reason: "this agent is open to everyone, and holds only the tools that answer from what was opened to everyone" });
    }
  });
});
