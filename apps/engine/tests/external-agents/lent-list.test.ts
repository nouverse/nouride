/**
 * What a coding CLI is lent of Nouride's own tools (`external-agents/lent-tools.ts`): its own reach, and Nouride's shell,
 * files and web beside the CLI's own. `agent_configure` since 0.8.7: asked to think harder, a CLI agent had no way to set its effort — its
 * config.toml is not its user's to write, and no tool reached it.
 */

import { describe, expect, test } from "bun:test";
import type { LoadedAgent } from "@nouride/shared";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { LentTools, lends } from "@/modules/external-agents/lent-tools.ts";
import { fakeAgent } from "../helpers.ts";

describe("what a coding CLI is lent", () => {
  test("its own missions, work, memory and its effort", () => {
    for (const name of ["mission", "work", "memory_search", "ask_agent", "agent_configure"]) expect(lends(name)).toBe(true);
  });

  test("Nouride's own files, shell and web too, beside the ones it has itself", () => {
    for (const name of ["read", "write", "exec", "web_fetch"]) expect(lends(name)).toBe(true);
  });

  test("not what stays a Nouride agent's: its own update, and its model's session", () => {
    for (const name of ["update", "session_status"]) expect(lends(name)).toBe(false);
  });
});

describe("`delegate`", () => {
  test("is lent to an agent whatever its pack says of a model: with none, its helper runs through its own coding CLI", () => {
    const definitions = ["delegate", "notes"].map((name) => ({ name, description: name, parameters: { type: "object", properties: {} } }));
    for (const provider of ["test", ""]) {
      const base = fakeAgent().config;
      const agent = { ...fakeAgent(), config: { ...base, id: "coder", external: { cli: "claude-code" }, llm: { ...base.llm, provider } } } as unknown as LoadedAgent;
      const lent = new LentTools();
      lent.begin("coder", "c1", { agent, toolset: { definitions } } as unknown as TurnRequest, {} as ExecutorDeps);
      expect(lent.definitions({ agentId: "coder", key: "c1" }).map((definition) => definition.name)).toEqual(["delegate", "notes"]);
    }
  });
});
