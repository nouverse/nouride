/**
 * An agent on a coding CLI may be the orchestrator. The orchestrator is the agent anyone in a room reaches, and
 * Nouride's approval level and fixed list do not read a coding CLI's own commands: what its CLI asks is an admin's to
 * answer.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adminOnly, adminOnlyNotice } from "@nouride/shared";
import { skipsApproval } from "@nouride/policy";
import { setOrchestrator } from "@/modules/setup/agent-access.ts";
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
  test("it is made the orchestrator, written and live", async () => {
    for (const cli of ["claude-code", "codex", "antigravity"]) {
      const { deps, config, file } = install(cli);
      expect(await setOrchestrator(deps, { agentId: "coder", actor: "t" })).toEqual({ ok: true });
      expect(file()).toContain('orchestrator = "coder"');
      expect(config.daemon.orchestrator).toBe("coder");
    }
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
