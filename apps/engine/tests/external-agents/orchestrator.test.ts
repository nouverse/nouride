/**
 * An agent on a coding CLI may be the orchestrator, on a CLI Nouride can set to ask before a command. The
 * orchestrator is the agent anyone in a room reaches, and Nouride's approval level and fixed list do not read a coding
 * CLI's own commands: what stands in for them is the CLI's own asking mode, set by Nouride whatever the pack says, its
 * questions an admin's to answer. A CLI with no such mode is refused, saying which would do. Every CLI was refused
 * until then, and a person with a subscription and no API key could not start at all.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILT_IN_CLIS } from "@nouride/acp";
import { adminOnly, adminOnlyNotice } from "@nouride/shared";
import { skipsApproval } from "@nouride/policy";
import { orchestratorOnCliRefusal, setOrchestrator } from "@/modules/setup/agent-access.ts";
import { mayAnswer } from "@/modules/tools/approval-answerers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function install(cli: string) {
  const dir = mkdtempSync(join(tmpdir(), "nouride-cli-orchestrator-"));
  dirs.push(dir);
  const configPath = join(dir, "config.toml");
  writeFileSync(configPath, "[daemon]\n");
  const config = { daemon: {}, externalClis: [] } as never;
  const deps = { registry: { get: () => ({ config: { id: "coder", external: { cli } } }) }, config, configPath } as never;
  return { deps, config: config as { daemon: { orchestrator?: string } }, file: () => readFileSync(configPath, "utf8") };
}

describe("an agent on a coding CLI as the orchestrator", () => {
  test("on a CLI Nouride can set to ask, it is made the orchestrator, written and live", async () => {
    for (const cli of ["claude-code", "codex", "antigravity"]) {
      const { deps, config, file } = install(cli);
      expect(await setOrchestrator(deps, { agentId: "coder", actor: "t" })).toEqual({ ok: true });
      expect(file()).toContain('orchestrator = "coder"');
      expect(config.daemon.orchestrator).toBe("coder");
    }
  });

  test("on a CLI with no mode Nouride can set, it is refused, saying which would do, and nothing is written", async () => {
    const { deps, file } = install("grok");
    const refusal = "coder works through Grok Build, which Nouride cannot set to ask before it runs a command, and the orchestrator is the agent anyone in a room reaches. Make an agent on a model the orchestrator, or one on a coding CLI that asks (Claude Code, Codex, Antigravity).";
    expect(await setOrchestrator(deps, { agentId: "coder", actor: "t" })).toEqual({ ok: false, error: refusal, field: "cli" });
    expect(file()).toBe("[daemon]\n");
    // A CLI this install does not know is named as written; with no CLI that asks, none is offered.
    expect(orchestratorOnCliRefusal("coder", "mine", BUILT_IN_CLIS)).toStartWith("coder works through mine, which Nouride cannot set to ask");
    expect(orchestratorOnCliRefusal("coder", "mine", [])).toEndWith("Make an agent on a model the orchestrator.");
    expect(BUILT_IN_CLIS.filter((row) => orchestratorOnCliRefusal("coder", row.id, BUILT_IN_CLIS) === null).map((row) => row.id)).toEqual(["claude-code", "codex", "antigravity"]);
  });
});

describe("what the orchestrator's coding CLI asks", () => {
  const asked = { hardlineClass: "orchestrator-cli" as const };

  test("is an admin's alone to answer, in a one-to-one chat too, and said so to anyone else", () => {
    expect(adminOnly(asked)).toBe(true);
    expect(adminOnlyNotice(asked)).toBe("Only an admin can answer this one: it changes this server, by a command of the orchestrator's coding CLI.");
    const paired = { chatType: "dm" as const, senderId: "42", isAdmin: () => false };
    expect(mayAnswer(paired, { ...asked, requestedBy: "42" })).toBe(false);
    expect(mayAnswer({ ...paired, isAdmin: () => true }, { ...asked, requestedBy: "42" })).toBe(true);
    // Any other agent's CLI question is its chat's to answer, as before.
    expect(mayAnswer(paired, { requestedBy: "42" })).toBe(true);
  });

  test("no approval level answers it for an admin", () => {
    expect((["careful", "balanced", "trusted"] as const).map((level) => skipsApproval(level, "orchestrator-cli"))).toEqual([false, false, false]);
  });
});
