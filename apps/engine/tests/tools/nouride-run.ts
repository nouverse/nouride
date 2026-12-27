/**
 * `nova`'s call of the `nouride` tool as the daemon wires it: the tool over `exec`'s own gate, through the executor's own
 * caller, with a stand-in for the CLI that keeps the words it was given.
 */

import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Tool, ToolContext } from "@nouride/shared";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool, type NourideCliOptions } from "@/modules/tools/builtins/nouride-cli.ts";
import { fakeAgent } from "../helpers.ts";

export type Level = "careful" | "balanced" | "trusted";

/** The tool in `dir`, and the file its stand-in leaves its words in. */
export function nourideIn(dir: string, options: Partial<NourideCliOptions> = {}): { tool: Tool; ranIn: string } {
  const [binary, ranIn] = [join(dir, "nouride"), join(dir, "ran")];
  writeFileSync(binary, `#!/bin/sh\nprintf '%s\\0' "$@" > "${ranIn}"\n`);
  chmodSync(binary, 0o755);
  const exec = createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } });
  return { tool: createNourideCliTool({ exec, installDir: dir, command: binary, ...options }), ranIn };
}

/** What came of the call at `level`, every question answered `answer`: what was asked, the result, and the words the CLI ran with, null where it did not run. */
export async function novaRuns(dir: string, args: string[], how: { level?: Level; answer?: "approved" | "denied"; options?: Partial<NourideCliOptions> } = {}) {
  const { tool, ranIn } = nourideIn(dir, how.options);
  rmSync(ranIn, { force: true });
  const asks: ApprovalAsk[] = [];
  const toolset = {
    definitions: [tool.definition],
    get: (name: string): Tool | undefined => (name === "nouride" ? tool : undefined),
    requiresApproval: () => true,
    parallelSafe: () => false,
    gate: (_name: string, callArgs: Record<string, unknown>, callCtx: ToolContext) => tool.gate!(callArgs, callCtx),
  };
  const approvals = {
    available: true,
    request: async (ask: ApprovalAsk) => {
      asks.push(ask);
      return how.answer === "approved" ? { status: "approved", by: "sam", decision: "allow-once" } : { status: "denied" };
    },
  };
  const caller = new ToolCaller({ approvalLevel: () => how.level ?? "balanced", approvals } as unknown as ExecutorDeps);
  const req = {
    toolset,
    agent: fakeAgent({ config: { id: "nova" } as never, dir: join(dir, "workspace") }),
    sessionId: "ses_1",
    chatId: "555",
    gateway: "telegram",
    gatewayId: "telegram:nova",
    senderId: "555",
    chatType: "dm",
    workspaceRoots: [dir],
  } as unknown as TurnRequest;
  const result = await caller.run(req, { id: "c1", name: "nouride", arguments: { args } }, 8_000);
  const ran = existsSync(ranIn) ? readFileSync(ranIn, "utf8").split("\0").slice(0, -1) : null;
  return { asks, result, ran };
}
