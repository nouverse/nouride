/**
 * An agent's change of a setting from its tool to the file: the question, a person's yes, the CLI it then runs and the
 * route that answers it, which is told whose yes it is. And the same command run by an agent any other way, which
 * nobody was asked about.
 *
 * The CLI and the control routes are the real ones, in this process; the program between them is not started.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { Hono } from "hono";
import type { Client } from "@nouride/cli-kit";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { AGENT_COMMAND, type ApprovalRequest, type Tool, type ToolContext } from "@nouride/shared";
import { AuditLog } from "@/commons/audit.store.ts";
import { migrate } from "@/db/index.ts";
import { launchFor } from "@/modules/external-agents/launch.ts";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { configKeys } from "../../../cli/src/commands/config-keys.ts";
import { refuseUnread } from "../../../cli/src/grammar.ts";
import { NIX, settingsBench, type SettingsBench } from "../config/settings-bench.ts";

const TOKEN = "control-token-for-tests-0000000000";
const HANDED = ["NOURIDE_AGENT_ID", "NOURIDE_GATEWAY_ID", "NOURIDE_CHAT_ID", "NOURIDE_APPROVAL_ID", AGENT_COMMAND];

let db: SqliteDb;
let audit: AuditLog;
let bench: SettingsBench;
let app: Hono;
let kept: Map<string, ApprovalRequest>;
let sent: { path: string; body: unknown }[];
let environment: Record<string, string | undefined>;

beforeEach(async () => {
  environment = Object.fromEntries(HANDED.map((name) => [name, process.env[name]]));
  bench = await settingsBench({ audit: (dir) => {
    db = openDatabase(join(dir, "t.db"));
    return (audit = new AuditLog(db));
  } });
  await migrate(db);
  kept = new Map();
  sent = [];
  app = new Hono();
  mountControlRoutes(app, {
    ctx: { config: bench.config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 2, providerErrors: new Map() },
    token: TOKEN,
    audit,
    registry: bench.registry,
    settingKeys: bench.keys,
    approvals: { get: (id: string) => kept.get(id) ?? null, pending: () => [], settled: () => [] },
  } as unknown as ControlDeps);
});
afterEach(() => {
  for (const [name, value] of Object.entries(environment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  db.close();
});

/** The CLI as it is run with this environment: what it printed, or what it was refused with. */
async function cli(words: string[], env: Record<string, string>): Promise<{ content: string; isError: boolean }> {
  const lines: string[] = [];
  // Without its colours, and without the daemon's own log, which prints in this process too.
  const printed = () => stripVTControlCharacters(lines.filter((line) => !line.startsWith('{"timestamp"')).join("\n"));
  const shown = { log: console.log, error: console.error, exit: process.exit };
  for (const name of HANDED) delete process.env[name];
  Object.assign(process.env, env);
  console.log = console.error = (...parts: unknown[]) => void lines.push(parts.join(" "));
  process.exit = ((code?: number) => {
    throw new Error(`exit ${code}`);
  }) as typeof process.exit;
  const ask = async (method: string, path: string, body?: unknown) => {
    if (body !== undefined) sent.push({ path, body });
    const answer = await app.request(`/api/control${path}`, { method, headers: { "x-nouride-token": TOKEN, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, { clientAddress: "127.0.0.1" });
    const said = (await answer.json()) as { error?: string };
    if (answer.ok) return said;
    lines.push(said.error ?? "");
    return process.exit(1);
  };
  try {
    // What the CLI refuses for every command before one runs.
    refuseUnread("config", words, null);
    await configKeys({ get: (path: string) => ask("GET", path), post: (path: string, body?: unknown) => ask("POST", path, body ?? {}) } as unknown as Client, words);
    return { content: printed(), isError: false };
  } catch (err) {
    if (!/^Error: exit \d/.test(String(err))) throw err;
    return { content: printed(), isError: true };
  } finally {
    Object.assign(console, { log: shown.log, error: shown.error });
    process.exit = shown.exit;
  }
}

/** The agent's `nouride` tool, whose `exec` hands the CLI above exactly the environment the real one would. */
function tool(): Tool {
  const exec = createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } });
  const program = join(bench.dir, "nouride");
  const run: Tool = {
    ...exec,
    execute: async (args) => {
      const [, verb, ...words] = args.command as string[];
      return verb === "config" ? await cli(words, { [AGENT_COMMAND]: "1", ...(args.caller_env as Record<string, string>) }) : { content: "", isError: true };
    },
  };
  return createNourideCliTool({ exec: run, installDir: bench.dir, command: program, settings: bench.keys, approval: (id) => kept.get(id) ?? null });
}

const ctx = (agentId: string, approved?: string): ToolContext =>
  ({ agentId, gatewayId: `telegram:${agentId}`, chatId: "42", senderId: "5550001111", workspaceDir: bench.dir, workspaceRoots: [bench.dir], turnStartedAt: 0, ...(approved ? { approved: { id: approved } } : {}) }) as unknown as ToolContext;

/** The call asked, answered yes by a person, and run, as the executor runs one. */
async function askedAndRun(args: string[], agentId = "nouva") {
  const nouride = tool();
  const asked = await nouride.gate!({ args }, ctx(agentId));
  if (asked.action !== "ask") throw new Error(`not asked: ${JSON.stringify(asked)}`);
  kept.set("apr_1", { id: "apr_1", agentId, chatId: "42", gateway: `telegram:${agentId}` as ApprovalRequest["gateway"], tool: "nouride", params: { args }, status: "approved", requestedAt: 1, timeoutMs: 1000, resolvedBy: "5550001111", reason: asked.reason!, hardlineClass: asked.hardlineClass! } as ApprovalRequest);
  return await nouride.execute({ args }, ctx(agentId, "apr_1"));
}

describe("an agent's change, whole", () => {
  test("asked, answered yes, run: the file says it, the agent is told what it was and is, and the audit log who said yes", async () => {
    const result = await askedAndRun(["config", "set", "missions.per_agent", "4", "--agent", "nix"]);
    expect(result.content).toContain("missions.per_agent of nix is 4 now. It was 2.");
    expect(result.isError).toBe(false);
    expect(bench.pack()).toBe(NIX.replace("per_agent = 2", "per_agent = 4"));
    expect(sent).toEqual([{ path: "/config/settings", body: { action: "set", key: "missions.per_agent", value: "4", agent: "nix", asker: "nouva", approval: "apr_1" } }]);
    expect(audit.recent(5).find((row) => row.action === "setting_changed")).toMatchObject({ actor: "5550001111", agentId: "nix", details: { from: 2, to: 4, asked_by: "nouva", approval: "apr_1" } });
  });

  test("one that waits for a restart says so, and what to run", async () => {
    const result = await askedAndRun(["config", "set", "cron.max_jobs", "7"]);
    expect(result.content).toMatch(/cron\.max_jobs is saved as 7, and waits for a restart: it is \d+ until then\. `nouride restart` restarts Nouride\./);
  });

  test("a yes is used once, however many changes came after it", async () => {
    await askedAndRun(["config", "set", "missions.per_agent", "4", "--agent", "nix"]);
    for (let at = 0; at < 250; at += 1) audit.record({ action: "setting_changed", actor: "sam", details: { key: "x.y", whose: "install" } });
    await cli(["set", "missions.per_agent", "2", "--agent", "nix"], {});
    const again = await tool().execute({ args: ["config", "set", "missions.per_agent", "4", "--agent", "nix"] }, ctx("nouva", "apr_1"));
    expect(again.content).toContain("That yes was to one change, which has been made");
    expect(bench.pack()).toBe(NIX);
  });

  test("the program it starts is told which agent asks and on which yes, by the tool alone", async () => {
    const program = join(bench.dir, "nouride");
    writeFileSync(program, `#!/bin/sh\necho "$NOURIDE_AGENT_ID|$NOURIDE_APPROVAL_ID|$${AGENT_COMMAND}"\n`, { mode: 0o755 });
    const exec = createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } });
    const settings = { ...bench.keys, verdict: bench.keys.verdict.bind(bench.keys), notThisYes: () => null, unrecordable: () => new Set<string>() } as unknown as SettingsBench["keys"];
    const nouride = createNourideCliTool({ exec, installDir: bench.dir, command: program, settings, approval: () => null });
    expect((await nouride.execute({ args: ["config", "set", "missions.per_agent", "4", "--agent", "nix"] }, ctx("nouva", "apr_1"))).content).toContain("nouva|apr_1|1");
    const byHand = await exec.execute({ command: ["sh", "-c", program], cwd: bench.dir, caller_env: { NOURIDE_AGENT_ID: "nouva", NOURIDE_APPROVAL_ID: "apr_1" } }, ctx("nouva"));
    expect(byHand.content).toContain("||1");
  });

  test("the yes goes with a change of a setting, and with no other command", async () => {
    const handed: unknown[] = [];
    const exec = createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } });
    const nouride = createNourideCliTool({ exec: { ...exec, execute: async (args) => (handed.push(args.caller_env), { content: "", isError: false }) }, installDir: bench.dir, command: "/srv/x/nouride", settings: bench.keys });
    for (const args of [["status"], ["config", "get", "missions"], ["tools", "run", "--", "npm", "i", "-g", "x"]]) await nouride.execute({ args }, ctx("nouva", "apr_1"));
    expect(handed.map((env) => Object.keys(env as object).includes("NOURIDE_APPROVAL_ID"))).toEqual(handed.map(() => false));
  });
});

describe("the same command an agent runs another way", () => {
  const WORDS = ["set", "missions.per_agent", "4", "--agent", "nix"];

  test("from its shell, a script or a job: the CLI does not ask the daemon for it", async () => {
    const run = await cli(WORDS, { [AGENT_COMMAND]: "1" });
    expect(run).toMatchObject({ isError: true, content: expect.stringContaining("An agent changes a setting with its `nouride` tool, which asks a person first") });
    expect([sent, bench.pack()]).toEqual([[], NIX]);
  });

  test("its coding CLI's shell is marked as its own shell is, and no secret of that name takes the mark off", () => {
    const row = { id: "x", command: "x-cli", args: [], env: {} } as unknown as Parameters<typeof launchFor>[0]["row"];
    expect(launchFor({ row, profile: "default", privateDir: bench.dir, secrets: { OTHER: "x" } }).env).toMatchObject({ [AGENT_COMMAND]: "1", OTHER: "x" });
    expect(launchFor({ row, profile: "default", privateDir: bench.dir, secrets: { [AGENT_COMMAND]: "no" } }).env[AGENT_COMMAND]).toBe("1");
  });

  test("saying which agent it is and bringing no yes, or one to something else: the daemon refuses", async () => {
    expect((await cli(WORDS, { [AGENT_COMMAND]: "1", NOURIDE_AGENT_ID: "nouva" })).content).toContain("nobody has said yes to this one");
    expect((await cli(WORDS, { [AGENT_COMMAND]: "1", NOURIDE_AGENT_ID: "nouva", NOURIDE_APPROVAL_ID: "apr_9" })).isError).toBe(true);
    expect(bench.pack()).toBe(NIX);
  });

  test("a person in a terminal is asked nothing: the change is made, and theirs in the audit log", async () => {
    expect(await cli(WORDS, {})).toMatchObject({ isError: false, content: expect.stringContaining("missions.per_agent of nix is 4 now. It was 2.") });
    expect(audit.recent(5).find((row) => row.action === "setting_changed")?.details).toEqual({ key: "missions.per_agent", whose: "nix", from: 2, to: 4 });
  });
});
