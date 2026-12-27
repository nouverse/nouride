/**
 * The `nouride` tool's rules, said with its answers (`modules/tools/builtins/nouride-rules.ts`).
 *
 * They were sections of the harness, on every request of every agent with the tool. Each is a mistake that was made
 * once: a webhook URL invented before the hook was made, a token put where it is recorded for good, a daemon
 * restarted with nobody coming back to check, a gateway wired up by an agent that then could not boot. Moved to the
 * tool's answer, a rule can go missing three ways: not said when the tool is used, said on every answer of a turn,
 * or said to a coding CLI, whose own tools these are not.
 */

import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { renderCli } from "@/modules/llm/prompt/harness-cli.ts";
import { renderMemory } from "@/modules/llm/prompt/harness-memory.ts";
import type { HarnessView } from "@/modules/llm/prompt/types.ts";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { rulesWith } from "@/modules/tools/builtins/nouride-rules.ts";

let turns = 0;
/** A turn of its own for each test: the rules are counted by turn. */
const turn = (): { turnId: string } => ({ turnId: `turn_rules_${(turns += 1)}` });

describe("how the CLI is used, with its first answer in a turn", () => {
  test("every rule the harness carried is in it, each for the mistake it was written after", () => {
    const said = rulesWith(["help"], turn());
    expect(said).toStartWith("[How this CLI is used. Said once a turn, with this tool's answer:\n- ");
    expect(said.endsWith("]")).toBe(true);
    for (const rule of [
      // It read `data/.control-token` to build a command, and retried a failed command four ways.
      "It authenticates by itself. Do not look for a token and do not read `data/.control-token`",
      // It invented `/api/v1/webhooks/<token>`, plausible and wrong, pasted into GitHub before anyone checked.
      "Never describe or predict a webhook URL you have not created.",
      // The exec grant and the audit log keep the full command text, permanently.
      "A credential goes in the `stdin` field of this tool, never in `args`.",
      "`secret set <name> --stdin`, `provider add <name> --stdin`, `gateway add … --stdin` and `mcp add --stdin`",
      "the audit log",
      // The three verbs that used to be the dashboard's alone, and their brake.
      "You can finish a setup you start: `secret set` stores a token, `provider add` creates a model profile, `gateway add` creates a connection.",
      "Those change what this daemon *is*, not what it is doing",
      "say what you are about to create before you create it",
      // A restart ends the conversation: the wake-up is made before it, and it fires whether the restart worked or not.
      "`restart` (the whole daemon) and `gateway restart` end this conversation.",
      "Both REQUIRE `--then",
      "verify rather than assume",
      // The shell route, and the exception for a binary the agent built.
      "Not through `exec`, which refuses it",
      "A `nouride` binary you built yourself, in your own directories, is not this and runs normally.",
    ]) expect({ rule, said: said.includes(rule) }).toEqual({ rule, said: true });
    // One name for a credential's flag, `--stdin`: the old per-command names are not what an agent is taught.
    expect(said).not.toMatch(/--(?:token|key|value)-stdin/);
    expect(said).not.toContain("Never run `stop`");
  });

  test("once a turn: the second answer of the turn carries nothing, and the next turn's first carries it again", () => {
    const one = turn();
    expect(rulesWith(["status"], one)).toContain("How this CLI is used");
    expect(rulesWith(["logs"], one)).toBe("");
    expect(rulesWith(["status"], one)).toBe("");
    expect(rulesWith(["status"], turn())).toContain("How this CLI is used");
  });

  test("not to a coding CLI, whose instructions are its own, and not where there is no turn to count by", () => {
    expect(rulesWith(["help"], { ...turn(), lent: true })).toBe("");
    expect(rulesWith(["help"], {})).toBe("");
  });
});

describe("what holds for editing config, with the first config answer in a turn", () => {
  test("a `config` command's answer carries the rules for editing, and who may write to the agents", () => {
    const one = turn();
    rulesWith(["help"], one);
    const said = rulesWith(["config", "explain", "security.web.allow_private_urls"], one);
    expect(said).toStartWith("[Before you change a setting. Said once a turn, with this tool's answer:\n- ");
    for (const rule of [
      // Pasting the key is the costly mistake: it puts it in a file the person may share.
      "holds the **name** of a credential, never the credential",
      "**Always run `config check` after editing any config, before anything restarts.**",
      "`doctor` is the other half",
      "Restart only after `config check` passes, and only with `restart --then",
      // An agent wired up its own gateway; the person was then asked to pair with their own bot.
      "[Who may write to the agents. Said once a turn, with this tool's answer:",
      "`pair` (the default: a stranger gets a code an admin approves) or `allowlist`",
      "ask the person for their account id on that platform to put in `[security.access] allowlist`",
    ]) expect({ rule, said: said.includes(rule) }).toEqual({ rule, said: true });
    expect(said).not.toContain("How this CLI is used");
    expect(rulesWith(["config", "check"], one)).toBe("");
  });

  test("as the turn's first command it comes after how the CLI is used; `doctor` carries it too", () => {
    const first = rulesWith(["config", "schema", "llm"], turn());
    expect(first.indexOf("How this CLI is used")).toBe(1);
    expect(first.indexOf("Before you change a setting")).toBeGreaterThan(first.indexOf("verify rather than assume"));
    expect(rulesWith(["doctor"], turn())).toContain("Before you change a setting");
  });

  test("a `config` command's answer says to look a field up before writing it, from the running binary", () => {
    const said = rulesWith(["config", "explain", "llm.provider"], turn());
    expect(said).toContain("**Look a field up before writing it into a file yourself: `config explain <path>` for one key, `config schema [section]` for a whole section.**");
    expect(said).toContain("`explain` names the companion setting a field needs, like an endpoint that does nothing until `allow_private_urls = true`");
    // Where the lines are said, no other: `status` is not about config.
    expect(rulesWith(["status"], turn())).not.toContain("Look a field up");
  });

  test("a command about a connection carries who may write, and not the rules for editing a file", () => {
    const said = rulesWith(["gateway", "add", "--platform", "telegram"], turn());
    expect(said).toContain("Who may write to the agents");
    expect(said).not.toContain("Before you change a setting");
    expect(rulesWith(["status"], turn())).not.toContain("Who may write to the agents");
  });
});

describe("what an agent may do about the other agents, with the first `agent` answer in a turn", () => {
  test("it cannot edit another agent's persona or memory, and turning one on is `agent enable`, not `resume` or `/start`", () => {
    const said = rulesWith(["agents", "list"], turn());
    expect(said).toContain("[The other agents. Said once a turn, with this tool's answer:");
    expect(said).toContain("You cannot edit another agent's persona or memory. Those are the operator's; say so and describe what they would need to do.");
    expect(said).toContain("To turn another agent on, run `agent enable <id>`, which writes it to the agent's config.toml. `agent resume <id>` only lifts a pause. `/start` does neither.");
    expect(rulesWith(["agent", "enable", "nox"], turn())).toContain("The other agents");
  });

  test("once a turn, and not with a command about anything else", () => {
    const one = turn();
    rulesWith(["agents"], one);
    expect(rulesWith(["agent", "enable", "nox"], one)).toBe("");
    expect(rulesWith(["status"], turn())).not.toContain("The other agents");
    expect(rulesWith(["agents", "list"], { ...turn(), lent: true })).toBe("");
  });
});

describe("through the tool", () => {
  const install = mkdtempSync(join(tmpdir(), "nouride-install-"));
  const binary = join(install, "nouride");
  writeFileSync(binary, '#!/bin/sh\necho "argv: $*"\n');
  chmodSync(binary, 0o755);
  const workspace = mkdtempSync(join(tmpdir(), "nouride-ws-"));
  const ctx = (more: Partial<ToolContext>) => ({ agentId: "nouva", sessionId: "s", chatId: "c", gateway: "web", gatewayId: "web:dashboard", senderId: "dev", workspaceDir: workspace, workspaceRoots: [workspace], signal: new AbortController().signal, ...more }) as ToolContext;
  const tool = createNourideCliTool({ exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } }), installDir: install, command: binary });

  test("the command's own answer comes first, the rules after it, and the next answer of the turn is the command's alone", async () => {
    const one = turn();
    const first = await tool.execute({ args: ["status"] }, ctx(one));
    expect(first.isError).toBe(false);
    expect(first.content).toStartWith("argv: status");
    expect(first.content).toContain("\n\n[How this CLI is used. Said once a turn, with this tool's answer:\n- ");
    const second = await tool.execute({ args: ["config", "check"] }, ctx(one));
    expect(second.content).toStartWith("argv: config check");
    expect(second.content).toContain("[Before you change a setting.");
    expect(second.content).not.toContain("How this CLI is used");
    const third = await tool.execute({ args: ["logs"] }, ctx(one));
    expect(third.content.trim()).toBe("argv: logs");
  });

  test("a coding CLI's call is answered with the command's answer alone", async () => {
    const lent = await tool.execute({ args: ["status"] }, ctx({ ...turn(), lent: true }));
    expect(lent.content.trim()).toBe("argv: status");
  });
});

describe("what stays in the harness", () => {
  const view = (toolNames: string[]): HarnessView =>
    ({ ctx: { agent: { config: { id: "nouva" } }, harness: { approvalAvailable: true, approvalRequired: [], installDir: "/srv/nouride", commands: [], workspace: { dir: "/w", roots: ["/w"] } }, tools: toolNames.map((name) => ({ name })) }, toolNames, gated: [], free: toolNames }) as unknown as HarnessView;

  test("what the tool is for, `help` before a guess, and where the rest is said: nothing of the rest", () => {
    const text = renderCli(view(["nouride", "exec"])).join("\n");
    expect(text).toContain("the `nouride` tool is how you ask it the things nothing else can answer");
    expect(text).toContain("Never through `exec`, which refuses it.");
    expect(text).toContain("- Run `help` first when you need a command you do not already know");
    expect(text).toContain("- How it is used (credentials, restarts, what a setup changes) comes with its first answer in a turn: read it before the next command.");
    for (const moved of ["It authenticates by itself", "webhook URL", "`stdin` field", "--then", "change what this daemon *is*"]) expect({ moved, inHarness: text.includes(moved) }).toEqual({ moved, inHarness: false });
  });

  test("for config, nothing: the section is gone for an agent with the tool, and the two things to do come with the answers", () => {
    const text = renderMemory(view(["nouride", "exec"])).join("\n");
    expect(text).not.toContain("CHANGING YOUR OWN CONFIGURATION");
    for (const moved of ["config explain", "config schema", "config check", "holds the **name** of a credential", "doctor", "[security.access] mode"]) expect({ moved, inHarness: text.includes(moved) }).toEqual({ moved, inHarness: false });
  });

  test("nor the other agents: no OPERATING THE HARNESS where the tool is held, whatever else the agent holds", () => {
    const text = renderMemory(view(["nouride", "exec", "agent_create", "agent_configure", "skill_write", "skill_toggle"])).join("\n");
    expect(text).not.toContain("OPERATING THE HARNESS");
    for (const moved of ["agent_create", "agent_configure", "skill_write", "skill_toggle", "agent enable", "persona or memory"]) expect({ moved, inHarness: text.includes(moved) }).toEqual({ moved, inHarness: false });
  });

  test("an agent without the tool keeps what it must be told, and names no tool its entry lists", () => {
    const text = renderMemory(view(["exec", "agent_create", "skill_write"])).join("\n");
    expect(text).toContain("OPERATING THE HARNESS");
    expect(text).toContain("You cannot edit another agent's persona or memory, and you cannot add a provider endpoint or a credential.");
    expect(text).toContain("Turning another agent on is `nouride agent enable <id>`, run by the operator (you do not have the `nouride` tool).");
    expect(text).not.toContain("`agent_create`");
    expect(text).not.toContain("`skill_write`");
  });

  test("an agent without the tool gets no answer to carry them, so its harness keeps what it had", () => {
    const text = renderMemory(view(["exec"])).join("\n");
    expect(text).toContain("holds the **name** of a credential");
    expect(text).toContain("`[security.access] mode`");
    expect(text).toContain("You cannot run `nouride config check` here, so do not edit config.toml yourself");
  });
});
