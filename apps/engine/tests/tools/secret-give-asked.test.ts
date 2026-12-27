/**
 * What a person reads when an agent asks for a saved secret with `nouride secret give|take` (`secret-give-asked.ts`):
 * one sentence made from the call, for each case it differs in. The command line alone left the person to work out
 * what it hands to whom, and where; and the `nouride` tool's gate says it in place of the fixed list's reason, still
 * asked, still never granted for good.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { secretGiveAsked } from "@/modules/tools/builtins/secret-give-asked.ts";

/** Nix answers through Claude Code; Nouva is on a model. `nougate_nix` is Nix's now. */
const facts = { cli: (agent: string) => (agent === "nix" ? "claude-code" : undefined), holders: (name: string) => (name === "nougate_nix" ? ["nix"] : []) };
const asked = (argv: string[], asker = "nouva") => secretGiveAsked(argv, asker, facts);

describe("the sentence a person answers", () => {
  test("every command of an agent on a model: its own shell gets it, by its variable", () => {
    expect(asked(["secret", "give", "nougate_sandbox", "--to", "nouva"])).toBe("nouva asks for `nougate_sandbox` in its commands: every command in its own shell gets it as `$NOUGATE_SANDBOX`, and its first run here is not asked again");
  });

  test("some programs of an agent on a model: only those get it", () => {
    expect(asked(["secrets", "give", "--to", "nouva", "gh_token", "--only", "gh, git,gh"])).toBe("nouva asks for `gh_token` in its commands: only gh and git get it, as `$GH_TOKEN`, and its first run here is not asked again");
  });

  test("some programs of an agent on a coding CLI: through Nouride's terminal only, never its own shell", () => {
    expect(asked(["secret", "give", "pypi_token", "--to", "nix", "--only", "twine"])).toBe(
      "nouva asks for `pypi_token` in nix's commands: only through Nouride's terminal, for twine; nix's own shell does not get it",
    );
  });

  test("every command of an agent on a coding CLI: its own shell, as for any agent", () => {
    expect(asked(["secret", "give", "pypi_token", "--to", "nix"], "nix")).toBe("nix asks for `pypi_token` in its commands: every command in its own shell gets it as `$PYPI_TOKEN`, and its first run here is not asked again");
  });

  test("a secret other agents' commands hold is named as theirs", () => {
    expect(asked(["secret", "give", "nougate_nix", "--to", "nouva"])).toBe(
      "nouva asks for `nougate_nix` in its commands: every command in its own shell gets it as `$NOUGATE_NIX`, and its first run here is not asked again. It is nix's now; nix keeps it too",
    );
    expect(secretGiveAsked(["secret", "give", "k", "--to", "nouva"], "nouva", { ...facts, holders: () => ["nix", "nero", "nouva"] })).toEndWith("It is nix and nero's now; they keep it too");
  });

  test("taken: whose commands no longer get it, and who asked where it is another's", () => {
    expect(asked(["secret", "take", "nougate_nix", "--from", "nouva"])).toBe("nouva's commands no longer get `nougate_nix`");
    expect(asked(["secret", "take", "nougate_nix", "--from", "nix"])).toBe("nouva asks: nix's commands no longer get `nougate_nix`");
  });

  test("with no full stop of its own, which the approval adds after a reason", () => {
    for (const argv of [["secret", "give", "nougate_nix", "--to", "nouva"], ["secret", "give", "x", "--to", "nix", "--only", "gh"], ["secret", "take", "x", "--from", "nouva"]]) {
      expect({ argv, ends: asked(argv)!.endsWith(".") }).toEqual({ argv, ends: false });
    }
  });

  test("none for any other command, one that names no agent or no secret, or one a person could read two ways", () => {
    const twice = [["secret", "give", "x", "--to", "nouva", "--to", "nix"], ["secret", "give", "x", "y", "--to", "nouva"]];
    for (const argv of [["secret", "list"], ["secret", "set", "x", "--stdin"], ["secret", "give", "x"], ["secret", "give", "--to", "nouva"], ["secret", "take", "x"], ["agents"], ...twice]) {
      expect({ argv, said: asked(argv) }).toEqual({ argv, said: null });
    }
  });
});

describe("in the `nouride` tool's gate", () => {
  const install = mkdtempSync(join(tmpdir(), "nouride-install-"));
  writeFileSync(join(install, "nouride"), "#!/bin/sh\n");
  const workspace = mkdtempSync(join(tmpdir(), "nouride-ws-"));
  const ctx = {
    agentId: "nouva", sessionId: "s", chatId: "c", gateway: "web", gatewayId: "web:dashboard", senderId: "dev",
    workspaceRoots: [workspace], workspaceDir: workspace, privateDir: join(workspace, "private", "nouva"), agentDir: workspace,
  } as unknown as ToolContext;
  const tool = createNourideCliTool({
    exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } }),
    installDir: install,
    command: join(install, "nouride"),
    ownCli: facts.cli,
    secretHolders: facts.holders,
  });

  test("asked of an admin, never granted for good, in the call's own sentence", () => {
    const decision = tool.gate!({ args: ["secret", "give", "nougate_nix", "--to", "nouva", "--only", "curl"] }, ctx) as { action: string; reason: string; grantable: boolean; hardlineClass: string };
    expect({ action: decision.action, grantable: decision.grantable, cls: decision.hardlineClass }).toEqual({ action: "ask", grantable: false, cls: "admin-setting" });
    expect(decision.reason).toBe("nouva asks for `nougate_nix` in its commands: only curl gets it, as `$NOUGATE_NIX`, and its first run here is not asked again. It is nix's now; nix keeps it too");
  });

  test("another command keeps the fixed list's own reason", () => {
    const decision = tool.gate!({ args: ["secret", "rm", "nougate_nix"] }, ctx) as { action: string; reason: string };
    expect(decision.action).toBe("ask");
    expect(decision.reason).not.toContain("asks for");
  });
});
