/**
 * An agent and the settings by their key, through its own `nouride` tool: it reads the install's and its own, and only
 * the orchestrator reads another agent's. What it may not have is refused before anything runs.
 *
 * Wired as the daemon wires it: the tool over `exec`'s gate, the settings over an install on disk.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { settingsBench, type SettingsBench } from "../config/settings-bench.ts";

let bench: SettingsBench;
beforeEach(async () => {
  bench = await settingsBench();
});

/** The tool of one agent over a stand-in CLI that leaves a mark when it runs. */
function toolOf(agentId: string) {
  const binary = join(bench.dir, "nouride");
  const mark = join(bench.dir, "ran");
  writeFileSync(binary, `#!/bin/sh\necho "$*" > "${mark}"\n`);
  chmodSync(binary, 0o755);
  const exec = createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } });
  const tool = createNourideCliTool({ exec, installDir: bench.dir, command: binary, settings: bench.keys });
  const ctx = { agentId, chatId: "555", gatewayId: `telegram:${agentId}`, workspaceRoots: [bench.dir] } as unknown as ToolContext;
  return {
    gate: (...args: string[]) => tool.gate!({ args }, ctx),
    run: async (...args: string[]) => ({ ...(await tool.execute({ args }, ctx)), ran: existsSync(mark) }),
  };
}

describe("whose settings an agent reads", () => {
  test("the install's, any agent; its own, itself", () => {
    expect(toolOf("nix").gate("config", "get", "missions.per_agent").action).not.toBe("refuse");
    expect(toolOf("nix").gate("config", "get", "llm", "--agent", "nix").action).not.toBe("refuse");
  });

  test("another agent's: the orchestrator alone, and the refusal names it, in the gate and in the run", async () => {
    const decision = toolOf("nix").gate("config", "get", "llm.model", "--agent", "nouva");
    expect(decision.action).toBe("refuse");
    expect(decision.action === "refuse" && decision.reason).toContain("nouva's settings are not yours to read: ask nouva, the orchestrator");
    const run = await toolOf("nix").run("config", "get", "llm.model", "--agent=nouva");
    expect(run).toMatchObject({ isError: true, ran: false });
    expect(toolOf("nouva").gate("config", "get", "llm.model", "--agent", "nix").action).not.toBe("refuse");
  });

  test("with no orchestrator, no agent reads another's", () => {
    delete bench.config.daemon.orchestrator;
    const decision = toolOf("nouva").gate("config", "get", "llm.model", "--agent", "nix");
    expect(decision.action === "refuse" && decision.reason).toContain("this install has no orchestrator");
  });

  test("a command that is not whole is refused as it is, with how to ask", () => {
    const decision = toolOf("nouva").gate("config", "get", "llm.model", "--agent", "nix", "--agent", "nouva");
    expect(decision.action === "refuse" && decision.reason).toContain("--agent is given twice");
  });
});
