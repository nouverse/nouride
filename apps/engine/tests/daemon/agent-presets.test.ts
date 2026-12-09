/**
 * What a new agent starts as, and changing an existing one's tools or which one is the default.
 *
 * A preset decides the first `[tools] enabled` and a few lines in `AGENTS.md`, then is forgotten: the
 * pack is ordinary, and the dashboard switches edit the same line afterwards.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SecretStore } from "@nouride/secrets";
import { parseToml, readTextFile } from "@nouride/runtime";
import { AgentRegistry } from "@nouride/persona";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { PRESETS, presetOf, TOOL_GROUPS, TOOL_HINTS, toolsFor } from "@/modules/setup/presets.ts";
import { createBuiltinTools, TURN_GIVEN_TOOLS } from "@/modules/tools/registry.ts";
import { FALLBACK_TOOLS, SetupService } from "@/modules/setup/service.ts";

let root: string;
let agentsDir: string;
let configPath: string;

beforeEach(() => {
  root = join(tmpdir(), `nouride-presets-${Math.floor(performance.now() * 1000)}`);
  agentsDir = join(root, "agents");
  configPath = join(root, "config.toml");
  mkdirSync(join(root, "data"), { recursive: true });
  mkdirSync(agentsDir, { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

async function service() {
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = join(root, "data");
  config.daemon.agentsDir = agentsDir;
  config.daemon.orchestrator = "";
  config.providers = {};
  const secrets = await SecretStore.open(config.daemon.dataDir, {});
  const providers = new ProviderRegistry(config.providers, secrets);
  const registry = await AgentRegistry.create({ agentsDir, llmDefaults: config.llm.defaults, knownProviders: () => providers.names() });
  const fetchImpl = (async () => new Response(JSON.stringify({ data: [{ id: "gpt-4o" }] }), { headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
  const setup = new SetupService({ config, configPath, dataDir: config.daemon.dataDir, agentsDir, secrets, providers, registry, userCount: () => 1, fetchImpl });
  await setup.saveProvider({ kind: "openai", baseUrl: "https://x/v1", apiKey: "sk-test-key-value", actor: "t" });
  return { config, registry, setup };
}

const input = (id: string, extra: Record<string, unknown> = {}) => ({ id, displayName: id, systemPrompt: "Be brief.", model: "gpt-4o", actor: "t", ...extra });
const toolsOf = (registry: AgentRegistry, id: string) => registry.get(id)?.config.tools.enabled ?? [];

describe("presets", () => {
  test("five at most, Pilot first with everything, and Custom last with nothing picked for you", () => {
    expect(PRESETS.map((preset) => preset.label)).toEqual(["Nourider", "Researcher", "Assistant", "Developer", "Custom"]);
    expect(toolsFor("nourider", FALLBACK_TOOLS)).toEqual([...FALLBACK_TOOLS]);
    expect(toolsFor("custom", FALLBACK_TOOLS)).toEqual([]);
  });

  test("Researcher and Assistant have no shell and write no files; Developer has both", () => {
    for (const id of ["researcher", "assistant"] as const) {
      for (const tool of ["exec", "session", "write", "edit", "multi_edit"]) expect(toolsFor(id, FALLBACK_TOOLS)).not.toContain(tool);
    }
    expect(toolsFor("researcher", FALLBACK_TOOLS)).toEqual(expect.arrayContaining(["web_search", "web_fetch", "read"]));
    expect(toolsFor("assistant", FALLBACK_TOOLS)).toEqual(expect.arrayContaining(["memory_write", "nouride"]));
    expect(toolsFor("developer", FALLBACK_TOOLS)).toEqual(expect.arrayContaining(["exec", "write", "edit"]));
  });

  test("a preset names only tools the daemon has, in the daemon's order", () => {
    expect(toolsFor("researcher", ["web_fetch", "read"])).toEqual(["web_fetch", "read"]);
    expect(toolsFor("custom", ["read", "grep"], ["grep", "nonexistent"])).toEqual(["grep"]);
  });
});

describe("the Tools tab's switches", () => {
  const EIGHT = ["ask_agent", "attachment_read", "notes", "mission", "work", "schedule", "persona", "skill_root"];

  test("every tool an agent can hold has one: the registry's, the ones a turn is given, and the ones another brings", async () => {
    const { setup } = await service();
    // What this daemon offers with no registry to ask is every built-in by name; a registry adds nothing a list cannot name.
    const offered = new Set(setup.availableTools());
    const holdable = [...createBuiltinTools({ security: DEFAULT_CONFIG.security }).keys(), ...TURN_GIVEN_TOOLS, ...EIGHT, "secret_save", "skill_search", "skill_install", "send_message", "ask_choice"];
    expect(holdable.filter((name) => !offered.has(name))).toEqual([]);
    // And each of the eight sits in a group a person can read, not under Other.
    const grouped = new Set(TOOL_GROUPS.flatMap((group) => group.tools));
    expect(EIGHT.filter((name) => !grouped.has(name))).toEqual([]);
  });

  test("a preset with a list of its own starts with the eight, as every agent held them; Custom is the person's picks", () => {
    for (const id of ["researcher", "assistant", "developer"] as const) expect(EIGHT.filter((name) => !toolsFor(id, FALLBACK_TOOLS).includes(name)), id).toEqual([]);
    expect(toolsFor("custom", FALLBACK_TOOLS, ["read"])).toEqual(["read"]);
  });

  test("a switch that takes more with it, or comes with another, says so beside it", () => {
    expect(TOOL_HINTS.ask_agent).toBe("Off, this agent also stops handing work to another agent by tagging it in a group. On, it needs another agent, and agents allowed to reach each other.");
    expect(TOOL_HINTS.mission).toBe("Off, no mission can be started for this agent.");
    expect(TOOL_HINTS.secret_save).toBe("Comes with exec. An agent on a coding CLI always holds it.");
    // Each tool another brings names the one that brings it.
    const brought: Record<string, string> = { secret_save: "exec", skill_search: "skill_create", skill_install: "skill_create", send_message: "send_file", ask_choice: "send_file" };
    for (const [tool, by] of Object.entries(brought)) expect(TOOL_HINTS[tool], tool).toStartWith(`Comes with ${by}.`);
    // A hint is for a tool there is: none names one no list can hold.
    expect(Object.keys(TOOL_HINTS).filter((name) => !FALLBACK_TOOLS.includes(name))).toEqual([]);
  });
});

describe("creating an agent from a preset", () => {
  test("every new agent asks only before what is risky, for everyone, rather than following each person", async () => {
    const { setup, registry } = await service();
    await setup.createAgent(input("nouva"));
    await setup.createAgent(input("scout", { preset: "researcher" }));
    for (const id of ["nouva", "scout"]) {
      expect(parseToml<{ agent: { approvals: string } }>(await readTextFile(join(agentsDir, id, "config.toml"))).agent.approvals).toBe("balanced");
      expect(registry.get(id)?.config.approvals).toBe("balanced");
    }
  });

  /**
   * Setup's words above the level said `balanced` "asks only before what is destructive", and a run at `balanced`
   * removed a folder outside the workspace with `rm -rf`, asking nothing. They name what it asks now.
   */
  test("the words above its level say what balanced asks, a recursive delete where the agents share a user among it", async () => {
    const { setup } = await service();
    await setup.createAgent(input("nouva"));
    const said = (await readTextFile(join(agentsDir, "nouva", "config.toml"))).split("\n").filter((line) => line.startsWith("# ")).map((line) => line.slice(2)).join(" ");
    expect(said).toContain(
      "asks only before a config.toml changes, someone is given access, Nouride stops, a stored secret is replaced, a credential leaves this machine or its packages change, and, where the agents share this machine's user, before a recursive delete outside the workspace.",
    );
    expect(said).not.toContain("destructive");
  });

  test("absent is Pilot: every tool, and its lines under How you work", async () => {
    const { setup, registry } = await service();
    await setup.createAgent(input("nouva"));
    expect(toolsOf(registry, "nouva")).toEqual(expect.arrayContaining(setup.availableTools()));
    expect(registry.get("nouva")?.config.tools.everyTool).toBe(true);
    expect(await readTextFile(join(agentsDir, "nouva", "AGENTS.md"))).toContain("## How you work\n\nYou can work across files, commands, the web and Nouride itself");
  });

  test("Researcher gets its tools and its lines, and nothing that writes", async () => {
    const { setup, registry } = await service();
    await setup.createAgent(input("scout", { preset: "researcher" }));
    expect(toolsOf(registry, "scout")).toEqual(toolsFor("researcher", setup.availableTools()));
    expect(toolsOf(registry, "scout")).not.toContain("exec");
    expect(await readTextFile(join(agentsDir, "scout", "AGENTS.md"))).toContain("You research.");
  });

  test("each preset has a starting SOUL, written when the form sends none, and the person's own kept (0.8.1)", async () => {
    // Nobody should have to write a system prompt to make an agent.
    for (const preset of PRESETS) expect(preset.soul).toContain("Answer in the language you are spoken to in.");
    const { setup } = await service();
    await setup.createAgent(input("scout", { preset: "researcher", systemPrompt: "  " }));
    expect(await readTextFile(join(agentsDir, "scout", "SOUL.md"))).toBe(`# SOUL\n\n${presetOf("researcher").soul}\n`);
    await setup.createAgent(input("mine"));
    expect(await readTextFile(join(agentsDir, "mine", "SOUL.md"))).toBe("# SOUL\n\nBe brief.\n");
    // One that brings its own heading keeps it, rather than being read under `# SOUL` twice (0.8.6).
    await setup.createAgent(input("titled", { systemPrompt: "# SOUL.md - Titled\n\nBe brief." }));
    expect(await readTextFile(join(agentsDir, "titled", "SOUL.md"))).toBe("# SOUL.md - Titled\n\nBe brief.\n");
  });

  test("a Nourider is dressed as the mascot, in its pack and loaded; another preset keeps the look its id gives", async () => {
    const mascot = { fur: "grey", pattern: "tuxedo", outfit: "hoodie", outfitColor: "lilac", hat: "helmet", accessory: "photochromic", eyes: "round" };
    const { setup, registry } = await service();
    await setup.createAgent(input("nouva"));
    await setup.createAgent(input("scout", { preset: "researcher" }));
    expect(registry.get("nouva")?.config.look).toEqual(mascot as never);
    // Under the keys the Look tab writes, so it is changed there like any other.
    const written = parseToml<{ look: Record<string, string> }>(await readTextFile(join(agentsDir, "nouva", "config.toml"))).look;
    expect(written).toEqual({ fur: "grey", pattern: "tuxedo", outfit: "hoodie", outfit_color: "lilac", hat: "helmet", accessory: "photochromic", eyes: "round" });
    expect(await readTextFile(join(agentsDir, "scout", "config.toml"))).not.toContain("[look]");
    expect(registry.get("scout")?.config.look ?? {}).toEqual({});
  });

  test("Custom gets exactly what was picked, and no lines of its own", async () => {
    const { setup, registry } = await service();
    await setup.createAgent(input("mine", { preset: "custom", tools: ["web_search", "read"] }));
    expect(toolsOf(registry, "mine")).toEqual(["read", "web_search"]);
    expect(await readTextFile(join(agentsDir, "mine", "AGENTS.md"))).not.toContain("## How you work");
  });
});

describe("after it exists", () => {
  test("its tools are switched in its config.toml and live at once; a tool the daemon lacks is refused", async () => {
    const { setup, registry } = await service();
    await setup.createAgent(input("nouva"));
    expect(await setup.setAgentTools({ agentId: "nouva", tools: ["web_search", "read"], actor: "t" })).toEqual({ ok: true });
    expect(toolsOf(registry, "nouva")).toEqual(["read", "web_search"]);
    expect(parseToml<{ tools: { enabled: string[] } }>(await readTextFile(join(agentsDir, "nouva", "config.toml"))).tools.enabled).toEqual(["read", "web_search"]);
    expect(await setup.setAgentTools({ agentId: "nouva", tools: ["teleport"], actor: "t" })).toMatchObject({ ok: false });
    expect(await setup.setAgentTools({ agentId: "ghost", tools: [], actor: "t" })).toMatchObject({ ok: false });
  });

  test("one agent is the default: written to the daemon's config and applied without a restart", async () => {
    const { setup, config } = await service();
    await setup.createAgent(input("nouva"));
    await setup.createAgent(input("nix"));
    expect(config.daemon.orchestrator).toBe("nouva");
    expect(await setup.setOrchestrator({ agentId: "nix", actor: "t" })).toEqual({ ok: true });
    expect(config.daemon.orchestrator).toBe("nix");
    expect(parseToml<{ daemon: { orchestrator: string } }>(await readTextFile(configPath)).daemon.orchestrator).toBe("nix");
    expect(await setup.setOrchestrator({ agentId: "ghost", actor: "t" })).toMatchObject({ ok: false });
  });
});
