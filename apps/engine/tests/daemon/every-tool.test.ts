/**
 * `[tools] enabled = ["*"]` — every tool, now and in any later release.
 *
 * The setup wizard's first agent is written with it. A list spelled out at setup froze that agent at
 * the release it was made on: a box set up before `skill_search` existed never had it, and nothing said
 * so. The star is read as the whole list, so nothing else that reads `enabled` has to know about it. The page's Every
 * tool box saves it; unticked, the boxes ticked are saved as a list, every one of today's included.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { AgentRegistry, BUILTIN_TOOLS, parseAgentConfig } from "@nouride/persona";
import type { DaemonContext } from "@/commons/context.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { setAgentTools } from "@/modules/setup/agent-access.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";

const parse = (enabled: unknown) => parseAgentConfig("nouva", { tools: { enabled } } as never, { defaults: DEFAULT_CONFIG.llm.defaults });

describe("reading the star", () => {
  test("is every built-in tool, and says so", () => {
    const tools = parse(["*"]).tools;
    expect(tools.everyTool).toBe(true);
    expect(tools.enabled).toEqual([...BUILTIN_TOOLS]);
  });

  test("keeps any other name beside it — an MCP tool, say", () => {
    expect(parse(["*", "my_mcp_tool"]).tools.enabled).toContain("my_mcp_tool");
  });

  test("a list without it is the list, and not every tool", () => {
    const tools = parse(["read", "exec"]).tools;
    expect(tools.enabled).toEqual(["read", "exec"]);
    expect(tools.everyTool).toBeUndefined();
  });
});

describe("saving the tool switches", () => {
  let agentsDir: string;
  beforeEach(() => {
    agentsDir = mkdtempSync(join(tmpdir(), "nouride-every-tool-"));
    mkdirSync(join(agentsDir, "nouva"));
    writeFileSync(join(agentsDir, "nouva", "IDENTITY.md"), "# IDENTITY\n- Name: Nouva\n");
    writeFileSync(join(agentsDir, "nouva", "config.toml"), '[tools]\nenabled = ["*"]\n');
  });
  afterEach(() => rmSync(agentsDir, { recursive: true, force: true }));

  async function save(tools: readonly string[]) {
    const registry = await AgentRegistry.create({ agentsDir, llmDefaults: DEFAULT_CONFIG.llm.defaults });
    const available = BUILTIN_TOOLS.filter((name) => name !== "attachment_read");
    const result = await setAgentTools({ registry }, { agentId: "nouva", tools, available, actor: "t" });
    return { result, file: readFileSync(join(agentsDir, "nouva", "config.toml"), "utf8"), registry };
  }

  test("Every tool ticked sends the star, and the star is written", async () => {
    writeFileSync(join(agentsDir, "nouva", "config.toml"), '[tools]\nenabled = ["read"]\n');
    const { result, file, registry } = await save(["*"]);
    expect(result.ok).toBe(true);
    expect(file).toContain('enabled = ["*"]');
    expect(registry.get("nouva")?.config.tools.everyTool).toBe(true);
  });

  test("Every tool unticked with every box still ticked is the list of today's tools, not the star", async () => {
    const { result, file, registry } = await save(BUILTIN_TOOLS.filter((name) => name !== "attachment_read"));
    expect(result.ok).toBe(true);
    expect(file).not.toContain('"*"');
    expect(registry.get("nouva")?.config.tools.everyTool).toBeUndefined();
  });

  test("one box off, and it is a list without that tool", async () => {
    const { file, registry } = await save(BUILTIN_TOOLS.filter((name) => name !== "attachment_read" && name !== "exec"));
    expect(file).not.toContain('"*"');
    expect(registry.get("nouva")?.config.tools.enabled).not.toContain("exec");
    expect(registry.get("nouva")?.config.tools.everyTool).toBeUndefined();
  });

  test("the star with other names beside it is refused, and the file kept", async () => {
    const { result, file } = await save(["*", "read"]);
    expect(result.ok).toBe(false);
    expect(file).toBe('[tools]\nenabled = ["*"]\n');
  });
});

describe("the star on the agent's row of /status", () => {
  // The dashboard is handed the list spelled out, which reads the same for the star and for this release's every tool;
  // only the star brings a later release's on, and the Tools tab says so.
  async function rowOf(enabled: string[]) {
    const anything: unknown = new Proxy(function () {}, { get: (_target, key) => (key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : anything), apply: () => anything });
    const tools = parse(enabled).tools;
    const config = new Proxy({}, { get: (_target, key) => (key === "tools" ? tools : key === "id" ? "nouva" : anything) });
    const agent = new Proxy({}, { get: (_target, key) => (key === "config" ? config : anything) });
    const app = new Hono();
    const token = "control-token-for-tests-0000000000";
    mountControlRoutes(app, {
      ctx: { config: { daemon: { workspaceDir: "/w" }, dashboard: { publicUrl: "" }, gateways: [], llm: { defaults: {} }, security: { modelGuard: "" }, delegate: {}, missions: { perAgent: 1 } }, gateways: new Map(), startedAt: Date.now(), status: "ready", providerErrors: new Map() } as unknown as DaemonContext,
      token,
      registry: { all: () => [agent], pins: () => [], status: () => "running", loadFailures: () => [], enabled: () => [] } as unknown as AgentRegistry,
      pipeline: anything,
      providers: anything,
      approvals: anything,
    } as unknown as ControlDeps);
    const response = await app.request("/api/control/status", { headers: { "x-nouride-token": token } }, { clientAddress: "203.0.113.10" });
    return ((await response.json()) as { agents: { everyTool?: unknown; tools: string[] }[] }).agents[0]!;
  }

  test("an agent on the star says so, beside its tools spelled out", async () => {
    const row = await rowOf(["*"]);
    expect(row.everyTool).toBe(true);
    expect(row.tools).toEqual([...BUILTIN_TOOLS]);
  });

  test("an agent with every tool listed by name is not on it", async () => {
    expect((await rowOf([...BUILTIN_TOOLS])).everyTool).toBe(false);
  });
});
