/**
 * `exec` called by a coding CLI over MCP (`ToolContext.lent`).
 *
 * A CLI gives one call to a lent tool a minute by default. A command given longer than the 45 seconds a lent call
 * waits runs as a job from the start, whose end wakes the agent; one that must stay in the foreground is waited on no
 * longer than that. Through the tool, with the job store's start faked: what matters is which commands are started
 * as jobs and how long the others are given.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { LENT_CALL_MS, lentLeft, lentWait } from "@/modules/tools/builtins/exec-timeout.ts";
import { resolveToolset } from "@/modules/tools/registry.ts";
import { fakeAgent } from "../helpers.ts";

describe("how long a lent call waits", () => {
  test("a command given no more than the CLI waits is waited on as it was given", () => {
    expect(lentWait(30_000, 45_000)).toEqual({ wait: 30_000, asJob: false });
    expect(lentWait(45_000, 45_000)).toEqual({ wait: 45_000, asJob: false });
  });

  test("one given longer is a job, and in the foreground it is waited on no longer than the CLI waits", () => {
    expect(lentWait(45_001, 45_000)).toEqual({ wait: 45_000, asJob: true });
    expect(lentWait(180_000, 45_000)).toEqual({ wait: 45_000, asJob: true });
  });

  test("a person's answer waited on first leaves the command what the call has left, and never no time at all", () => {
    // A CLI counts the whole call. The answer was waited on for up to 45 seconds and the command for 45 more: at a
    // minute the CLI said the call timed out while the command ran on, to be run a second time.
    const since = 1_000_000;
    expect(LENT_CALL_MS).toBeLessThan(60_000);
    // No answer waited on, or a quick one: what a lent call waits, as before.
    expect(lentLeft(undefined, 45_000, since)).toBe(45_000);
    expect(lentLeft(since, 45_000, since)).toBe(45_000);
    expect(lentLeft(since, 45_000, since + 10_000)).toBe(45_000);
    // A slow one: the rest of the call.
    expect(lentLeft(since, 45_000, since + 30_000)).toBe(25_000);
    expect(lentLeft(since, 45_000, since + 45_000)).toBe(10_000);
    // Gone: one short wait, since a wait of nothing is read as a wait with no end.
    expect(lentLeft(since, 45_000, since + 70_000)).toBe(1_000);
    // A shorter wait of the tool's own is kept.
    expect(lentLeft(since, 300, since + 10_000)).toBe(300);
  });
});

describe("through the tool", () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-exec-lent-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const own: ToolContext = {
    agentId: "nouva",
    sessionId: "ses_1",
    chatId: "chat-1",
    gateway: "web",
    gatewayId: "web:dashboard",
    senderId: "dev",
    chatType: "dm",
    workspaceDir: dir,
    agentDir: dir,
    workspaceRoots: [dir],
    signal: new AbortController().signal,
  };
  const lent: ToolContext = { ...own, lent: true };

  function tool(lentWaitMs?: number) {
    const started: string[][] = [];
    const exec = createExecTool({
      timeoutMs: 5000,
      maxOutputBytes: 64 * 1024,
      blocked: [],
      policy: { mode: "full", ask: "off", askFallback: "deny", sensitivePaths: "ask", allowlist: [], blocked: [] },
      startJob: (job: { argv: string[] }) => {
        started.push(job.argv);
        return { id: "job_1", logPath: "/dev/null" };
      },
      ...(lentWaitMs === undefined ? {} : { lentWaitMs }),
    } as Parameters<typeof createExecTool>[0]);
    return { exec, started };
  }

  test("a lent call that asks for longer than the CLI waits is started as a job, and says so", async () => {
    const t = tool();
    const result = await t.exec.execute({ command: "echo built", timeout_ms: 60_000 }, lent);
    expect(t.started).toEqual([["echo", "built"]]);
    expect(result.isError).toBe(false);
    expect(result.content).toContain("Started in the background as job_1 (chosen automatically for this long-running command).");
  });

  test("the same call by an agent on a model runs in the foreground, as it did", async () => {
    const t = tool();
    const result = await t.exec.execute({ command: "echo built", timeout_ms: 60_000 }, own);
    expect(t.started).toEqual([]);
    expect(result.content).toContain("built");
  });

  test("a command given longer for what it is (a push) is a job for a lent call, and not for a model's", async () => {
    const t = tool();
    await t.exec.execute({ command: "git push origin main" }, lent);
    expect(t.started).toEqual([["git", "push", "origin", "main"]]);
    const model = tool();
    await model.exec.execute({ command: "git push origin main" }, own);
    expect(model.started).toEqual([]);
  });

  test("a short lent command runs in the foreground", async () => {
    const t = tool();
    const result = await t.exec.execute({ command: "echo quick" }, lent);
    expect(t.started).toEqual([]);
    expect(result.content).toContain("quick");
  });

  test("held in the foreground by the call, a lent command is waited on no longer than the CLI waits", async () => {
    const t = tool(300);
    const result = await t.exec.execute({ command: "sleep 3", background: false, timeout_ms: 4000 }, lent);
    expect(t.started).toEqual([]);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("[killed after 300ms");
  });

  test("a command given input is run in the foreground with it, whatever it was given to take, never as a job", async () => {
    const t = tool();
    for (const call of [{ command: "cat", stdin: "the value", timeout_ms: 60_000 }, { command: "cat", stdin: "the value" }]) {
      const result = await t.exec.execute(call, { ...lent, lentSince: Date.now() - (LENT_CALL_MS - 3_000) });
      expect(result.content).toContain("the value");
    }
    // What would be a job or a service for what it is, too.
    for (const command of ["git push origin main", "python3 -m http.server 0"]) {
      await t.exec.execute({ command, stdin: "y", timeout_ms: 1000 }, lent);
    }
    expect(t.started).toEqual([]);
  });

  test("input with `background` or `service` is refused before anyone is asked, and an empty one is none", async () => {
    const t = tool();
    for (const more of [{ background: true }, { service: true }]) {
      const call = { command: "cat", stdin: "the value", ...more };
      expect(t.exec.gate!(call, lent)).toMatchObject({ action: "refuse", reason: expect.stringContaining("leave out `background` and `service`") });
      expect(await t.exec.execute(call, lent)).toMatchObject({ isError: true, content: expect.stringContaining("a background job is given no input") });
    }
    expect(t.started).toEqual([]);
    await t.exec.execute({ command: "echo built", stdin: "", background: true }, lent);
    expect(t.started).toEqual([["echo", "built"]]);
  });

  test("killed with its input, a command is not told to run again as a job", async () => {
    const t = tool(300);
    const result = await t.exec.execute({ command: "sleep 3", stdin: "the value", timeout_ms: 4000 }, lent);
    expect(t.started).toEqual([]);
    expect(result.content).toContain("[killed after 300ms. It was given `stdin`");
    expect(result.content).not.toContain("`background: true`");
  });

  test("after a slow answer, a command given longer than the call has left is a job, and says why", async () => {
    const t = tool();
    // Given five seconds, the default here, and three of the call's are left.
    const result = await t.exec.execute({ command: "echo built" }, { ...lent, lentSince: Date.now() - (LENT_CALL_MS - 3_000) });
    expect(t.started).toEqual([["echo", "built"]]);
    expect(result.content).toContain("Started in the background as job_1 (chosen automatically: a person's answer was waited on first, and this call had less time left than the command was given).");
    // The same command with the call's time ahead of it: in the foreground, as any short one.
    const fresh = tool();
    expect((await fresh.exec.execute({ command: "echo built" }, { ...lent, lentSince: Date.now() })).content).toContain("built");
    expect(fresh.started).toEqual([]);
    // One made a job for what it asked says that, not the answer's wait.
    const long = tool();
    expect((await long.exec.execute({ command: "echo built", timeout_ms: 60_000 }, { ...lent, lentSince: Date.now() })).content).toContain("(chosen automatically for this long-running command)");
  });

  test("where no job can start, a command after a slow answer is waited on for what the call has left", async () => {
    const t = tool();
    const began = Date.now();
    const result = await t.exec.execute({ command: "sleep 4", timeout_ms: 5000 }, { ...lent, askedBy: "nix", lentSince: Date.now() - LENT_CALL_MS - 10_000 });
    expect(t.started).toEqual([]);
    expect(result.content).toContain("[killed after 1000ms");
    expect(Date.now() - began).toBeLessThan(3_500);
  });

  test("in a turn another agent asked for, a lent command is not made a job: its end would go to the asker", async () => {
    const t = tool(300);
    const result = await t.exec.execute({ command: "sleep 3", timeout_ms: 4000 }, { ...lent, askedBy: "nix" });
    expect(t.started).toEqual([]);
    expect(result.content).toContain("[killed after 300ms");
  });

  test("a pack's `blocked` pattern holds a lent command as it holds a model's: an agent on a coding CLI gets the same `exec`", async () => {
    // What a start says of such a pack (`warnAboutBlockedOnACli`) is that the patterns hold Nouride's `exec`: they do.
    const policy = { mode: "full", ask: "off", askFallback: "deny", sensitivePaths: "ask", allowlist: [], blocked: [] };
    const agent = fakeAgent({ config: { external: { cli: "grok" }, tools: { enabled: ["exec"], approvalRequired: [], blocked: ["rm -rf"] } } as never });
    const toolset = resolveToolset(agent, new Map([["exec", tool().exec]]), { toolTimeoutMs: 5000, toolMaxOutputBytes: 64 * 1024, exec: policy } as never);
    const refused = await toolset.get("exec")!.execute({ command: `rm -rf ${join(dir, "gone")}` }, lent);
    expect(refused).toMatchObject({ isError: true, content: 'Command blocked by this agent\'s configuration: "rm -rf".' });
    expect((await toolset.get("exec")!.execute({ command: "echo kept" }, lent)).content).toContain("kept");
  });
});
