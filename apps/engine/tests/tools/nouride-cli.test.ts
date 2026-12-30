/**
 * The `nouride` tool — the daemon's own CLI as one tool instead of a copy of `nouride help` in the
 * prompt.
 *
 * Two things are worth testing and they are not the happy path. First, that it really is an adapter:
 * the gate has to be `exec`'s, so the hardline classes, the grants and the ask policy apply without a
 * second implementation to keep in step. Second, that it can reach the install directory at all —
 * `resolveCwd` bounds `cwd` to the workspace roots, which is why the prompt's old "run it from
 * <installDir>" was refused by the sandbox it was telling the agent to use.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import type { ToolContext } from "@nouride/shared";

const install = mkdtempSync(join(tmpdir(), "nouride-install-"));
const binary = join(install, "nouride");
// A stand-in that reports what it was given, so the argv and cwd the adapter builds are observable.
writeFileSync(
  binary,
  // `env-probe` prints the three variables the CLI falls back to, so a test can assert on the
  // environment the child actually received rather than on what was meant to be passed.
  '#!/bin/sh\necho "argv: $*"\necho "cwd: $(pwd)"\n'
    + 'echo "NOURIDE_AGENT_ID=${NOURIDE_AGENT_ID}"\necho "NOURIDE_GATEWAY_ID=${NOURIDE_GATEWAY_ID}"\n'
    + 'echo "NOURIDE_CHAT_ID=${NOURIDE_CHAT_ID}"\necho "PATH=${PATH}"\n',
);
chmodSync(binary, 0o755);

const workspace = mkdtempSync(join(tmpdir(), "nouride-ws-"));
const ctx = {
  agentId: "nouva", sessionId: "s", chatId: "c", gateway: "web", gatewayId: "web:dashboard", senderId: "dev",
  workspaceDir: workspace, workspaceRoots: [workspace], signal: new AbortController().signal,
} as ToolContext;

function build(blocked: string[] = []) {
  const exec = createExecTool({
    timeoutMs: 15_000,
    maxOutputBytes: 200_000,
    blocked: [],
    policy: { blocked },
  });
  return createNourideCliTool({ exec, installDir: install, command: binary });
}

describe("reaching the install directory", () => {
  test("runs the binary from the install, which the workspace sandbox would otherwise refuse", async () => {
    /**
     * The bug this closes. `resolveCwd` allows only the agent's workspace roots, and the install is
     * not one — so `exec` with `cwd: <installDir>` was refused, and the prompt spent ~1,500 tokens
     * telling the agent to do exactly that. Running from there is what lets the CLI's client find
     * `data/.control-token` by itself, which is why the agent never needs to read it.
     */
    const result = await build().execute({ args: ["agents"] }, ctx);

    expect(result.isError).toBe(false);
    expect(result.content).toContain("argv: agents");
    // Compared on the basename: macOS resolves /var to /private/var, so the sandbox reports a
    // realpath'd cwd and an equality check here would fail on the platform and not the behaviour.
    // Read off its own line rather than off the end of the output — the stub prints more after it,
    // and a test that depends on line order fails the next time the stub grows.
    const cwd = result.content.split("\n").find((line) => line.startsWith("cwd: "));
    expect(cwd?.endsWith(install.split("/").pop()!)).toBe(true);
  });

  test("the widening is this tool's alone — plain exec still cannot cd there", () => {
    // Granting the cwd through the forwarded context, not through `ExecToolOptions`, is what keeps
    // every other command out of the install directory.
    const exec = createExecTool({
      timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [],
      policy: { blocked: [] },
    });
    const decision = exec.gate!({ command: ["ls"], cwd: install }, ctx);
    expect(decision.action).toBe("refuse");
  });
});

describe("it is an adapter, not a second implementation", () => {
  test("a fixed-list command keeps its class through it — and scheduling is refused before anyone is asked (0.8.0)", () => {
    /**
     * A hand-written gate here would have dropped the hardline flags — the exact bug `exec.gate` has a forty-line comment
     * about, twice. `cron add --command` was the example until 0.8.0, when an agent began proposing scheduled work with
     * `schedule` instead: the command that would make one is refused, not put to a person (`scheduler/proposals.test.ts`).
     */
    const update = build().gate!({ args: ["update", "--start"] }, ctx);
    expect(update).toMatchObject({ action: "ask", hardline: true, hardlineClass: "replace" });
    const job = build().gate!({ args: ["cron", "add", "--name", "x", "--every", "1h", "--command", "whoami"] }, ctx);
    expect(job).toMatchObject({ action: "refuse", reason: expect.stringContaining("propose one with `schedule`") });
  });

  test("answering an approval asks a person through it, and listing them does not", () => {
    // An agent could once answer the queue — its own request included. Listing what is waiting is how an agent tells
    // somebody, and stays free of the list.
    // Another agent's ordinary question: one of its own, or one only an admin answers, is refused before the gate.
    const another = (id: string) => (id === "apr_1" ? ({ agentId: "rex", status: "pending", tool: "exec", hardlineClass: "config" } as never) : null);
    const answer = createNourideCliTool({ exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } }), installDir: install, command: binary, approval: another }).gate!({ args: ["approvals", "allow-always", "apr_1"] }, ctx);
    expect(answer).toMatchObject({ action: "ask", grantable: false, hardlineClass: "access" });
    expect(build().gate!({ args: ["approvals"] }, ctx)).not.toHaveProperty("hardlineClass");
  });

  test("what a person says to a mission is refused through it, before anyone is asked, and reading or stopping one is not", async () => {
    // Said by the CLI as the operator: an agent started its own draft, took its own result and raised its own limit.
    for (const args of [["mission", "accept", "msn_1"], ["mission", "answer", "msn_1", "yes"], ["mission", "continue", "msn_1"], ["mission", "tell", "msn_1", "go on"], ["--json", "mission", "accept", "msn_1"], ["mission", "accept", "msn_1", "--outside", "merged by hand"]]) {
      expect({ args, gate: build().gate!({ args }, ctx) }).toMatchObject({ args, gate: { action: "refuse", reason: expect.stringContaining("What is said to a mission is its person's") } });
      expect({ args, ran: await build().execute({ args }, ctx) }).toMatchObject({ args, ran: { isError: true, content: expect.stringContaining("through your `mission` tool") } });
    }
    for (const args of [["mission"], ["mission", "show", "msn_1"], ["mission", "stop", "msn_1"], ["mission", "pause", "msn_1"]]) {
      expect({ args, gate: build().gate!({ args }, ctx).action }).not.toEqual({ args, gate: "refuse" });
      expect({ args, gate: build().gate!({ args }, ctx) }).not.toHaveProperty("gate.hardlineClass");
    }
  });

  test("an agent deleted, a skill or a fact that waits answered, and a person forgotten are asked of an admin through it, whatever it types for the terminal's own question", () => {
    // `agent delete` asks for the id to be typed, and the tool's `stdin` types it: nobody was asked.
    for (const [args, cls] of [[["agent", "delete", "nox"], "persona"], [["skills", "approve", "d_1"], "persona"], [["memory", "approve", "p_1"], "people"], [["memory", "forget", "sam"], "people"]] as [string[], string][]) {
      const gate = build().gate!({ args, stdin: "nox\n" }, ctx);
      expect({ args, gate }).toMatchObject({ args, gate: { action: "ask", grantable: false, hardline: true, hardlineClass: cls } });
    }
  });

  test("a system package change asks every time, and is never remembered (0.8.15)", () => {
    // On the fixed list: `allow-always` writes no grant, and `balanced` asks it too. The 0.8.0 list had left it out.
    const install = build().gate!({ args: ["pkg", "install", "poppler-utils"] }, ctx);
    expect(install).toMatchObject({ action: "ask", grantable: false, hardline: true, hardlineClass: "system-packages" });
  });

  test("the operator's veto reaches it too, since the decision is exec's", () => {
    expect(build(["nouride status"]).gate!({ args: ["status"] }, ctx).action).toBe("refuse");
  });
});

describe("it covers what exec covers", () => {
  /**
   * The redirect made this load-bearing. `exec nouride …` is now refused for an agent that holds
   * both, so anything `exec` can do with the CLI and this tool cannot is not a preference any more —
   * it is a capability the agent lost. A long `db backup` is the case: a foreground command dies at the
   * turn deadline.
   */
  test("background and on_complete reach exec, which is what makes a long command possible", async () => {
    const seen: Record<string, unknown>[] = [];
    const spy = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } },
      execute: async (args: Record<string, unknown>) => { seen.push(args); return { content: "", isError: false }; } };

    await createNourideCliTool({ exec: spy as never, installDir: install, command: binary }).execute(
      { args: ["db", "backup"], background: true, on_complete: "summarise any errors" },
      ctx,
    );

    expect(seen[0]?.background).toBe(true);
    expect(seen[0]?.on_complete).toBe("summarise any errors");
    expect(seen[0]?.command).toEqual([binary, "db", "backup"]);
  });

  test("a follower is not what it offers background for — it never ends, and held a job slot for an hour", () => {
    // `exec-timeout.ts` tells the agent a streaming command will not finish in the background either; this
    // description used to recommend exactly that, with `logs --follow` as its example.
    const tool = createNourideCliTool({ exec: { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } }, execute: async () => ({ content: "" }) } as never, installDir: install, command: binary });
    expect(JSON.stringify(tool!.definition.parameters)).not.toContain("--follow");
  });

  test("and they are omitted rather than sent as undefined when not asked for", async () => {
    // `exec` decides to background an obviously-long command on its own when the field is absent;
    // sending `background: undefined` would not be the same thing as not sending it.
    const seen: Record<string, unknown>[] = [];
    const spy = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } },
      execute: async (args: Record<string, unknown>) => { seen.push(args); return { content: "", isError: false }; } };

    await createNourideCliTool({ exec: spy as never, installDir: install, command: binary }).execute({ args: ["status"] }, ctx);

    expect("background" in (seen[0] ?? {})).toBe(false);
    expect("on_complete" in (seen[0] ?? {})).toBe(false);
  });

  test("an install for every agent gets the longest a foreground command may have, unless it says otherwise (0.8.1)", async () => {
    // `npm i -g` of a coding CLI was cut off at the 30 seconds every command has, on the live box — reported as failed,
    // and finished all the same.
    const seen: Record<string, unknown>[] = [];
    const spy = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } },
      execute: async (args: Record<string, unknown>) => { seen.push(args); return { content: "", isError: false }; } };
    const tool = createNourideCliTool({ exec: spy as never, installDir: install, command: binary, changesSharedTools: () => true });
    await tool.execute({ args: ["tools", "run", "--", "npm", "i", "-g", "x"] }, ctx);
    await tool.execute({ args: ["tools", "run", "--", "npm", "i", "-g", "x"], timeout_ms: 60_000 }, ctx);
    await tool.execute({ args: ["status"] }, ctx);
    // Read as the CLI reads it, `--json` and all.
    await tool.execute({ args: ["--json", "tools", "run", "--", "npm", "i", "-g", "x"] }, ctx);
    // A model that fills in every field says nothing with a 0.
    await tool.execute({ args: ["tools", "run", "--", "npm", "i", "-g", "x"], timeout_ms: 0 }, ctx);
    expect(seen.map((args) => args.timeout_ms)).toEqual([240_000, 60_000, undefined, 240_000, 240_000]);
  });

  test("a coding CLI's update runs in the background unless asked otherwise: cut off at 30 seconds it left the CLI held (2026-11-08)", async () => {
    const seen: Record<string, unknown>[] = [];
    const spy = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } },
      execute: async (args: Record<string, unknown>) => { seen.push(args); return { content: "", isError: false }; } };
    const tool = createNourideCliTool({ exec: spy as never, installDir: install, command: binary, changesSharedTools: () => true });
    await tool.execute({ args: ["agents", "update", "claude-code"] }, ctx);
    await tool.execute({ args: ["--json", "agents", "update", "codex", "2.5.0"] }, ctx);
    await tool.execute({ args: ["agents", "update", "codex"], background: false }, ctx);
    await tool.execute({ args: ["agents", "scan"] }, ctx);
    // An install by its maker's script downloads the CLI: Cursor's is some hundred megabytes.
    await tool.execute({ args: ["agents", "install", "cursor"] }, ctx);
    // An uninstall waits for a turn as an update does.
    await tool.execute({ args: ["agents", "uninstall", "cursor"] }, ctx);
    expect(seen.map((args) => args.background)).toEqual([true, true, false, undefined, true, true]);
  });

  test("it tells `exec` the call is the tool, on the context and not in the arguments", async () => {
    /**
     * `exec` refuses this daemon's own CLI and points here, and this is what stops the redirect
     * being a circle — the argv forwarded below is exactly what that rule looks for.
     *
     * Asserted on the contract between the two halves rather than on the outcome, because the
     * outcome hides it: the install directory is added to `workspaceRoots` for the cwd, and the
     * binary lives inside it, so the rule would let this through even with the flag gone. That
     * coincidence is not the mechanism and must not be what the suite is resting on — a tool that
     * one day widens a different directory would turn the redirect into a loop with every test
     * still green.
     *
     * And it has to be the context: arguments are written by the model, so a flag there is a flag
     * the model can set to take the closed door back.
     */
    const seen: ToolContext[] = [];
    const spy = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } },
      execute: async (_args: Record<string, unknown>, c: ToolContext) => { seen.push(c); return { content: "", isError: false }; } };

    await createNourideCliTool({ exec: spy as never, installDir: install, command: binary }).execute({ args: ["status"] }, ctx);

    expect(seen[0]?.ownCliTool).toBe(true);
  });
});

describe("it says who is calling", () => {
  /**
   * The escalation behind three approvals for one update.
   *
   * `nouride update --start --then "…"` needs an agent, a gateway and a chat to aim its follow-up
   * turn at. The CLI reads them from the environment when the flags are absent — and nothing ever
   * set them, so the run failed *after* its approval was granted, and the agent retried with the
   * flags spelled out and paid a second interruption.
   */
  test("the three the CLI falls back to reach the command", async () => {
    const result = await build().execute({ args: ["env-probe"] }, ctx);

    // The stand-in binary prints its own environment, so this asserts what the child actually got.
    expect(result.content).toContain("NOURIDE_AGENT_ID=nouva");
    expect(result.content).toContain("NOURIDE_GATEWAY_ID=web:dashboard");
    expect(result.content).toContain("NOURIDE_CHAT_ID=c");
  });

  test("and nothing else — a tool cannot set a child's PATH", async () => {
    /**
     * `caller_env` is a passthrough handed over by a tool, so `exec` filters it to three names
     * rather than spreading it. Without that filter this is a way to set `PATH` or `LD_PRELOAD` on
     * every command the daemon runs, from inside a tool call.
     */
    const exec = createExecTool({
      timeoutMs: 15_000,
      maxOutputBytes: 200_000,
      blocked: [],
      policy: { mode: "full", ask: "off", askFallback: "deny", allowlist: [], blocked: [] } as never,
    });
    /**
     * Through the context the real caller uses, `ownCliTool` included.
     *
     * `caller_env` is set by exactly one thing in this daemon — the tool above — and `exec` now
     * refuses this install's own CLI from anyone else. Calling it here with a bare `ctx` would be
     * testing the filter through a door production never uses, and would start failing for a reason
     * that has nothing to do with the filter. Which it did.
     */
    const result = await exec.execute(
      { command: [binary, "env-probe"], caller_env: { PATH: "/evil", NOURIDE_AGENT_ID: "nouva" } },
      { ...ctx, ownCliTool: true },
    );

    expect(result.content).toContain("NOURIDE_AGENT_ID=nouva");
    expect(result.content).not.toContain("/evil");
  });

  test("and only from the tool: a model's own exec call cannot say which chat it calls from (S16)", async () => {
    const exec = createExecTool({
      timeoutMs: 15_000,
      maxOutputBytes: 200_000,
      blocked: [],
      policy: { mode: "full", ask: "off", askFallback: "deny", allowlist: [], blocked: [] } as never,
    });
    const result = await exec.execute({ command: ["sh", "-c", "echo chat=${NOURIDE_CHAT_ID:-none}"], caller_env: { NOURIDE_CHAT_ID: "elsewhere" } }, ctx);
    expect(result.content).toContain("chat=none");
  });
});

describe("what it refuses", () => {
  test("empty args, rather than running bare `nouride` and printing usage", async () => {
    // Usage text reads like a successful call. The model would report the command as done.
    const result = await build().execute({ args: [] }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("non-empty array");
  });

  test("arguments are an argv array, so shell syntax is data and not syntax", async () => {
    // No shell is involved, so a metacharacter reaches the CLI as one literal argument.
    const result = await build().execute({ args: ["agents", "; rm -rf /"] }, ctx);
    expect(result.content).toContain("argv: agents ; rm -rf /");
  });
});

describe("removing an automation", () => {
  // Changing one waits for a person's yes; removing it ended it with none, and an agent once removed the job a change
  // of its own was waiting to replace.
  const kept: Record<string, { proposal?: { by: string } }> = { cron_on: {}, cron_mine: { proposal: { by: "nouva" } }, cron_theirs: { proposal: { by: "rex" } } };
  const tool = () =>
    createNourideCliTool({ exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } }), installDir: install, command: binary, cronJob: (id) => kept[id] ?? null });

  test("one a person turned on, or another agent's proposal, is a person's to remove", () => {
    for (const args of [["cron", "rm", "cron_on"], ["--json", "cron", "remove", "cron_on"]]) {
      expect({ args, gate: tool().gate!({ args }, ctx) }).toMatchObject({ args, gate: { action: "refuse", reason: expect.stringContaining("does not remove an automation a person turned on") } });
    }
    expect(tool().gate!({ args: ["cron", "rm", "cron_theirs"] }, ctx)).toMatchObject({ action: "refuse", reason: expect.stringContaining("rex's proposal") });
  });

  test("its own waiting proposal, or a job not there, goes on as before", () => {
    for (const args of [["cron", "rm", "cron_mine"], ["cron", "rm", "cron_gone"], ["cron", "disable", "cron_on"]]) {
      expect({ args, gate: tool().gate!({ args }, ctx) }).not.toMatchObject({ args, gate: { action: "refuse" } });
    }
  });
});

describe("an answer to a question put to a person", () => {
  // At `trusted` an answer is never put to a person, and the CLI's own check is read from the environment: an agent
  // could answer its own folder question with `approvals allow-once` and take the folder.
  const kept: Record<string, { agentId: string; status: "pending"; tool: string; hardlineClass?: "folder" | "persona" | "people" | "config" | "unwatched" }> = {
    apr_own: { agentId: "nouva", status: "pending", tool: "read", hardlineClass: "folder" },
    apr_folder: { agentId: "rex", status: "pending", tool: "read", hardlineClass: "folder" },
    apr_persona: { agentId: "rex", status: "pending", tool: "persona", hardlineClass: "persona" },
    apr_plain: { agentId: "rex", status: "pending", tool: "exec", hardlineClass: "config" },
    apr_held: { agentId: "rex", status: "pending", tool: "exec", hardlineClass: "unwatched" },
  };
  const tool = () =>
    createNourideCliTool({ exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } }), installDir: install, command: binary, approval: (id) => (kept[id] as never) ?? null });
  const refusal = async (args: string[]) => {
    const t = tool();
    const gated = t.gate?.({ args }, ctx);
    const ran = await t.execute({ args }, ctx);
    return { gate: gated && "action" in gated ? gated.action : null, ran: ran.isError === true ? String(ran.content) : null };
  };

  test("its own, one only an admin answers, or one it does not name: refused before anyone is asked, at every level", async () => {
    for (const args of [["approvals", "allow-once", "apr_own"], ["approvals", "deny", "apr_own"], ["approvals", "allow-always", "apr_folder"], ["approvals", "always", "apr_persona"], ["approvals", "allow-once"], ["approvals", "allow-once", "apr_gone"]]) {
      const { gate, ran } = await refusal(args);
      expect({ args, gate }).toEqual({ args, gate: "refuse" });
      expect(ran, args.join(" ")).not.toBeNull();
      expect(ran, args.join(" ")).not.toContain("argv:");
    }
    expect((await refusal(["approvals", "allow-once", "apr_own"])).ran).toContain("That question is your own, and it was put to a person");
    expect((await refusal(["approvals", "allow-once", "apr_folder"])).ran).toContain("Only an admin answers that question, in its chat or on the dashboard: never an agent");
  });

  test("another agent's question asked at every level (the second look's, in work nobody watches): refused, though no admin's", async () => {
    // At `trusted` the `access` class asks nobody: another agent's `allow-once` answered what a person had to see.
    const { gate, ran } = await refusal(["approvals", "allow-once", "apr_held"]);
    expect(gate).toBe("refuse");
    expect(ran).toContain("That question is put to a person at every level, so a person answers it");
  });

  test("another agent's question that is not an admin's goes on to the gate, as before; listing them is not an answer", async () => {
    expect((await refusal(["approvals", "allow-once", "apr_plain"])).ran).toBeNull();
    expect((await refusal(["approvals", "list"])).ran).toBeNull();
  });
});

describe("what the model reads", () => {
  test("the CLI's terminal colours are taken out — they are tokens that say nothing to a model", async () => {
    // Live (2026-10-20): `nouride provider` reached the model as `\x1b[32m●\x1b[0m \x1b[1mnougate\x1b[0m …`.
    const coloured = "\x1b[32m●\x1b[0m \x1b[1mnougate\x1b[0m \x1b[90mopenai · http://gateway.example:3000\x1b[0m";
    const spy = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } },
      execute: async () => ({ content: coloured, isError: false }) };
    const result = await createNourideCliTool({ exec: spy as never, installDir: install, command: binary }).execute({ args: ["provider"] }, ctx);
    expect(result.content).toBe("● nougate openai · http://gateway.example:3000");
    expect(result.isError).toBe(false);
  });
});

describe("called by an agent a coding CLI answers as: the orchestrator on one", () => {
  // Nouva answers through Claude Code; Nox through a model.
  const ownCli = (agentId: string) => (agentId === "nouva" ? "claude-code" : undefined);
  const spied = () => {
    const seen: Record<string, unknown>[] = [];
    const spy = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } }, execute: async (args: Record<string, unknown>) => (seen.push(args), { content: "started job_7", isError: false }) };
    return { seen, tool: createNourideCliTool({ exec: spy as never, installDir: install, command: binary, changesSharedTools: () => true, ownCli }) };
  };
  const real = () => createNourideCliTool({ exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { mode: "full", ask: "off", askFallback: "deny", allowlist: [], blocked: [] } as never }), installDir: install, command: binary, changesSharedTools: () => true, ownCli });

  test("a restart or an update of Nouride at once is refused before anyone is asked: it would stop its own CLI under the turn that asked; without the flag it runs", async () => {
    const tool = real();
    for (const args of [["restart", "--now", "--then", "say it is back"], ["update", "--start", "--now"], ["--json", "restart", "--now"]]) {
      expect(tool.gate!({ args }, ctx)).toMatchObject({ action: "refuse", reason: expect.stringContaining("`--now` would stop your own coding CLI in the middle of this turn") });
      const refused = await tool.execute({ args }, ctx);
      expect([refused.isError, refused.content.includes("Without it the daemon restarts once this turn has ended"), refused.content.includes("argv:")]).toEqual([true, true, false]);
    }
    expect((await tool.execute({ args: ["restart", "--then", "say it is back"] }, ctx)).content).toContain("argv: restart --then say it is back");
    // An agent a model answers as is not on a CLI: its own `--now` is as it was.
    expect((await tool.execute({ args: ["restart", "--now", "--then", "x"] }, { ...ctx, agentId: "nox" })).content).toContain("argv: restart --now --then x");
    // A word after the flag's verb that only looks like it is not the flag: `agents` is not `restart`.
    expect((await tool.execute({ args: ["logs", "--now"] }, ctx)).content).toContain("argv: logs --now");
  });

  test("an update, install or uninstall of the CLI it answers through is never in the foreground, where it waited on its own turn, and says the turn must end", async () => {
    const { seen, tool } = spied();
    const own = await tool.execute({ args: ["agents", "update", "claude-code"], background: false }, ctx);
    expect(own.content).toBe("started job_7\n\nThis is the coding CLI you answer through, so it waits for this turn to end: tell the person and end the turn now. You are told how it went.");
    await tool.execute({ args: ["agents", "uninstall", "claude-code"], background: false }, ctx);
    // Another CLI's is as it was: in the foreground where asked, and nothing said of a turn.
    const other = await tool.execute({ args: ["agents", "update", "codex"], background: false }, ctx);
    expect(other.content).toBe("started job_7");
    // Called by an agent on a model: the same CLI is not its own.
    expect((await tool.execute({ args: ["agents", "update", "claude-code"], background: false }, { ...ctx, agentId: "nox" })).content).toBe("started job_7");
    expect(seen.map((args) => args.background)).toEqual([true, true, false, false]);
  });

  test("a failure is said as it was, with nothing of a turn to end", async () => {
    const failing = { requiresApproval: false, definition: { name: "exec", description: "", parameters: { type: "object" } }, execute: async () => ({ content: "refused: codex is not installed", isError: true }) };
    const tool = createNourideCliTool({ exec: failing as never, installDir: install, command: binary, changesSharedTools: () => true, ownCli });
    expect(await tool.execute({ args: ["agents", "update", "claude-code"] }, ctx)).toEqual({ content: "refused: codex is not installed", isError: true });
  });
});

describe("the programs every agent runs (0.8.0)", () => {
  const tool = (orchestrator: string | null) => {
    const exec = createExecTool({
      timeoutMs: 15_000,
      maxOutputBytes: 200_000,
      blocked: [],
      policy: { mode: "full", ask: "off", askFallback: "deny", allowlist: [], blocked: [] } as never,
    });
    const another = (id: string) => (id === "apr_1" ? ({ agentId: "rex", status: "pending", tool: "exec", hardlineClass: "config" } as never) : null);
    return createNourideCliTool({ exec, installDir: install, command: binary, changesSharedTools: (agentId) => agentId === orchestrator, approval: another });
  };

  test("are the orchestrator's to install and update — refused to any other agent before anything is asked", async () => {
    const run = { args: ["tools", "run", "--", "npm", "i", "-g", "x"] };
    expect(tool("nox").gate!(run, ctx)).toMatchObject({ action: "refuse", reason: expect.stringContaining("Only the orchestrator installs") });
    const refused = await tool("nox").execute(run, ctx);
    expect({ isError: refused.isError, ownHome: refused.content.includes("lands in your own HOME") }).toEqual({ isError: true, ownHome: true });
    const ran = await tool("nouva").execute(run, ctx);
    expect(ran.content).toContain("argv: tools run -- npm i -g x");
  });

  test("the orchestrator's call the command would refuse is refused before anyone is asked, not approved first (0.8.1)", () => {
    // On the live box an admin said yes to an `ln -s` through `tools run`, and the command then refused it.
    const link = { args: ["tools", "run", "--", "ln", "-s", "/a", "/b"] };
    expect(tool("nouva").gate!(link, ctx)).toMatchObject({ action: "refuse", reason: expect.stringContaining("runs an installer") });
    expect(tool("nouva").gate!({ args: ["tools", "run", "--", "npm", "i", "-g", "x"] }, ctx)).not.toMatchObject({ action: "refuse" });
  });

  test("a `--json` anywhere before `--` is read as the CLI reads it — taken off, never taken for the verb", async () => {
    // The CLI takes `--json` off wherever it stands (`dispatchedArgv`); read at fixed positions, it stood where `tools`
    // was looked for, so any agent installed for every agent as the daemon's user, and scheduled a shell job, unasked.
    for (const args of [
      ["--json", "tools", "run", "--", "npm", "i", "-g", "x"],
      ["tools", "--json", "run", "--", "npm", "i", "-g", "x"],
      ["--json=tools", "run", "--", "npm", "i", "-g", "x"],
    ]) {
      expect({ args, gate: tool("nox").gate!({ args }, ctx) }).toMatchObject({ args, gate: { action: "refuse", reason: expect.stringContaining("Only the orchestrator installs") } });
      expect({ args, ran: (await tool("nox").execute({ args }, ctx)).isError }).toEqual({ args, ran: true });
    }
    for (const args of [["--json", "cron", "add", "--command", "id"], ["cron", "--json", "add", "--command", "id"], ["--json", "webhook", "add", "--name", "x"]]) {
      expect({ args, gate: tool("nox").gate!({ args }, ctx) }).toMatchObject({ args, gate: { action: "refuse", reason: expect.stringContaining("propose one with `schedule`") } });
    }
    // The orchestrator's: what `tools run` would refuse is refused as before.
    expect(tool("nouva").gate!({ args: ["--json", "tools", "run", "--", "ln", "-s", "/a", "/b"] }, ctx)).toMatchObject({ action: "refuse", reason: expect.stringContaining("runs an installer") });
    // And what the policy decides is decided on the same words: asked, never answered by `balanced` itself.
    expect(tool("nouva").gate!({ args: ["--json", "approvals", "allow-always", "apr_1"] }, ctx)).toMatchObject({ action: "ask", hardlineClass: "access" });
    expect(tool("nouva").gate!({ args: ["--json", "agent", "external", "kuro", "claude-code"] }, ctx)).toMatchObject({ action: "ask", hardlineClass: "config" });
  });

  test("a coding CLI installed by its maker's script is the orchestrator's to install, as `tools run` is (0.8.49)", async () => {
    const install = { args: ["agents", "install", "antigravity"] };
    expect(tool("nox").gate!(install, ctx)).toMatchObject({ action: "refuse", reason: expect.stringContaining("Only the orchestrator installs") });
    expect(tool("nox").gate!({ args: ["--json", "agents", "install", "grok"] }, ctx)).toMatchObject({ action: "refuse" });
    expect(tool("nouva").gate!(install, ctx)).not.toMatchObject({ action: "refuse" });
    expect((await tool("nouva").execute({ ...install, background: false }, ctx)).content).toContain("argv: agents install antigravity");
    // Taking one off is the orchestrator's too, and a person's to answer whatever its level.
    expect(tool("nox").gate!({ args: ["agents", "uninstall", "codex"] }, ctx)).toMatchObject({ action: "refuse", reason: expect.stringContaining("Only the orchestrator installs") });
    expect(tool("nouva").gate!({ args: ["agents", "uninstall", "codex"] }, ctx)).toMatchObject({ action: "ask", hardlineClass: "shared-tools" });
    expect(tool("nouva").gate!(install, ctx)).toMatchObject({ action: "ask", hardlineClass: "shared-tools" });
    // The rest of `agents` stays everyone's.
    expect(tool("nox").gate!({ args: ["agents", "scan"] }, ctx)).not.toMatchObject({ action: "refuse" });
  });

  test("and every other command is everyone's, as before", async () => {
    expect((await tool(null).execute({ args: ["agents"] }, ctx)).content).toContain("argv: agents");
  });
});
