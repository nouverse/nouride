/**
 * Making an external agent and changing its CLI settings from the dashboard (0.8.1), through the setup service and the
 * loader as they run: the pack is written with `[external]`, loads as an external agent on the install's default model,
 * and is never made the orchestrator; its settings are `[external]` keys the loader reads back, an emptied one is
 * removed, and one the loader refuses leaves the file as it was.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SecretStore } from "@nouride/secrets";
import { readTextFileIfExists } from "@nouride/runtime";
import { AgentRegistry } from "@nouride/persona";
import { BUILT_IN_CLIS } from "@nouride/acp";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { SetupService } from "@/modules/setup/service.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";

let root = "";

beforeEach(() => {
  root = join(tmpdir(), `nouride-external-setup-${Math.floor(performance.now() * 1000)}`);
  mkdirSync(join(root, "data"), { recursive: true });
  mkdirSync(join(root, "agents"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** `provider: false`: an install with no model provider at all, and no default model: a person with a subscription and no API key. */
async function service(options: { provider?: boolean } = {}) {
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = join(root, "data");
  config.daemon.agentsDir = join(root, "agents");
  config.daemon.orchestrator = "";
  config.providers = {};
  config.llm.defaults.model = options.provider === false ? "" : "gpt-4o";
  const secrets = await SecretStore.open(config.daemon.dataDir, {});
  const providers = new ProviderRegistry(config.providers, secrets);
  const registry = await AgentRegistry.create({
    agentsDir: config.daemon.agentsDir,
    llmDefaults: config.llm.defaults,
    knownProviders: () => providers.names(),
    knownClis: () => BUILT_IN_CLIS.map((row) => row.id),
  });
  const fetchImpl = (async () => new Response(JSON.stringify({ data: [{ id: "gpt-4o" }] }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
  const setup = new SetupService({ config, configPath: join(root, "config.toml"), dataDir: config.daemon.dataDir, agentsDir: config.daemon.agentsDir, secrets, providers, registry, userCount: () => 1, fetchImpl });
  if (options.provider !== false) await setup.saveProvider({ kind: "openai", baseUrl: "https://x/v1", apiKey: "sk-test-not-a-real-key", actor: "t" });
  return { config, registry, setup, secrets };
}

describe("an install with no model provider", () => {
  test("an agent a coding CLI answers is made with no model of Nouride's, loads, is the orchestrator, and the install is set up", async () => {
    // The setup sent such an install back to its first step for good: a provider was the only way in.
    const { config, registry, setup } = await service({ provider: false });
    expect(setup.state()).toEqual({ hasUser: true, hasProvider: false, hasAgent: false, complete: false });
    expect(await setup.createAgent({ id: "nourider", displayName: "Nourider", systemPrompt: "", model: "", actor: "t", external: { cli: "claude-code" } })).toEqual({ ok: true, id: "nourider", provider: "" });
    const pack = (await readTextFileIfExists(join(root, "agents", "nourider", "config.toml"))) ?? "";
    expect([pack.includes('[external]\ncli = "claude-code"'), pack.includes("[llm]")]).toEqual([true, false]);
    expect(registry.get("nourider")?.config).toMatchObject({ external: { cli: "claude-code" }, llm: { provider: "", model: "" } });
    expect(config.daemon.orchestrator).toBe("nourider");
    expect(setup.state()).toEqual({ hasUser: true, hasProvider: false, hasAgent: true, complete: true, nightlyOnCli: true });
    // It still loads after a reload, and after a provider is added beside it.
    await registry.reload("nourider");
    await setup.saveProvider({ kind: "openai", baseUrl: "https://x/v1", apiKey: "sk-test-not-a-real-key", actor: "t" });
    await registry.reload("nourider");
    expect(registry.get("nourider")?.config.external).toEqual({ cli: "claude-code" });
  });

  test("an agent a model answers is still refused there, with nothing written; and an install with only such a pack is not set up", async () => {
    const { registry, setup } = await service({ provider: false });
    expect(await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "", actor: "t" })).toEqual({ ok: false, error: "A model is required.", why: "model" });
    expect(await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "gpt-4o", actor: "t" })).toEqual({ ok: false, error: "No provider profile has a usable credential yet. Configure one first." });
    expect(registry.get("nouva")).toBeUndefined();
    expect(setup.state().complete).toBe(false);
  });

  test("an install whose provider lost its key, with an agent a model answers, is still not set up: only an agent on a coding CLI stands in for a provider", async () => {
    // A profile with a missing key is what a half-finished setup leaves: counted as done, it sent the person to a chat
    // that failed at its first message.
    const { setup, secrets } = await service();
    expect(await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "gpt-4o", actor: "t" })).toMatchObject({ ok: true });
    expect(setup.state().complete).toBe(true);
    await secrets.delete("default_api_key");
    expect(setup.state()).toEqual({ hasUser: true, hasProvider: false, hasAgent: true, complete: false });
    // One on a coding CLI beside it: something answers, and the install is set up.
    expect(await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "gpt-4o", provider: "default", actor: "t", external: { cli: "claude-code" } })).toMatchObject({ ok: true });
    expect(setup.state().complete).toBe(true);
  });

  test("where the install has a provider and no model to give, one on a coding CLI is made all the same, with no model of Nouride's", async () => {
    // It was refused: "A model is required: the install has no default model". A person who picked a coding app is not
    // held to what a provider there has or has not.
    const { config, registry, setup } = await service();
    config.llm.defaults.model = "";
    expect(await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "claude-code" } })).toEqual({ ok: true, id: "coder", provider: "" });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "claude-code" });
    expect(registry.get("coder")?.config.llm.model ?? "").toBe("");
  });
});

describe("an external agent from the dashboard", () => {
  test("is a pack with [external], on the install's default model; the first one made is the orchestrator, on a CLI that asks", async () => {
    const { config, registry, setup } = await service();
    expect(await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "claude-code", profile: "work" } })).toMatchObject({ ok: true, id: "coder" });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "claude-code", profile: "work" });
    expect(registry.get("coder")?.config.llm.model).toBe("gpt-4o");
    // It names a model: the nightly look is asked of that, not of its CLI.
    expect(setup.state().nightlyOnCli).toBeUndefined();
    // A person with a subscription and no key starts here: a message that names nobody reaches it.
    expect(config.daemon.orchestrator).toBe("coder");
    expect(await readTextFileIfExists(join(root, "config.toml"))).toContain('orchestrator = "coder"');
  });

  test("the first one made on a CLI Nouride cannot set to ask is not the orchestrator: the install has none until another is made", async () => {
    const { config, registry, setup } = await service();
    expect(await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "cursor" } })).toMatchObject({ ok: true, id: "coder" });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "cursor" });
    expect(config.daemon.orchestrator).toBe("");
    expect(await readTextFileIfExists(join(root, "config.toml"))).not.toContain("orchestrator");
  });

  test("on an install with no default model, Nouride's own for it is the orchestrator's — the live box refused it (0.8.1)", async () => {
    // "A model is required": New Agent sends none for an external agent, and the live box has no default model.
    const { config, registry, setup } = await service();
    await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "gpt-4o-mini", actor: "t" });
    expect(config.daemon.orchestrator).toBe("nouva");
    config.llm.defaults.model = "";
    expect(await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "codex" } })).toMatchObject({ ok: true, id: "coder" });
    expect(registry.get("coder")?.config.llm).toMatchObject({ provider: registry.get("nouva")!.config.llm.provider, model: "gpt-4o-mini" });
  });

  test("its settings are [external] keys the loader reads; emptied ones go; one it refuses changes nothing", async () => {
    const { registry, setup } = await service();
    await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "codex" } });
    expect(await setup.setExternal({ agentId: "coder", settings: { permissions: "all", model: "gpt-5" }, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", permissions: "all", model: "gpt-5" });

    expect(await setup.setExternal({ agentId: "coder", settings: { model: "" }, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", permissions: "all" });

    const before = await readTextFileIfExists(join(root, "agents", "coder", "config.toml"));
    const refused = await setup.setExternal({ agentId: "coder", settings: { profile: "Not A Profile" }, actor: "t" });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("Saved nothing") });
    expect(await readTextFileIfExists(join(root, "agents", "coder", "config.toml"))).toBe(before);
  });

  test("its lighter and stronger models are `small_model` and `high_model` in its pack; emptied they go; a tier's name is refused with nothing written", async () => {
    const { registry, setup } = await service();
    await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "codex" } });
    expect(await setup.setExternal({ agentId: "coder", settings: { model: "gpt-5", smallModel: "gpt-5-mini", highModel: "gpt-5-pro" }, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", model: "gpt-5", smallModel: "gpt-5-mini", highModel: "gpt-5-pro" });
    // By the names the loader reads, in the one table.
    const written = (await readTextFileIfExists(join(root, "agents", "coder", "config.toml"))) ?? "";
    expect(written).toContain('small_model = "gpt-5-mini"');
    expect(written).toContain('high_model = "gpt-5-pro"');
    expect(written).not.toContain("smallModel");

    // One emptied is taken out, the other and the model left as they were.
    expect(await setup.setExternal({ agentId: "coder", settings: { smallModel: " " }, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", model: "gpt-5", highModel: "gpt-5-pro" });

    const before = await readTextFileIfExists(join(root, "agents", "coder", "config.toml"));
    const refused = await setup.setExternal({ agentId: "coder", settings: { smallModel: "small" }, actor: "t" });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("names a tier, where a model belongs") });
    expect(await readTextFileIfExists(join(root, "agents", "coder", "config.toml"))).toBe(before);
  });

  test("its accounts to move through are the one field, written as a list; a list of one is that account's name", async () => {
    const { registry, setup } = await service();
    await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "codex" } });
    expect(await setup.setExternal({ agentId: "coder", settings: { profile: ["rina", "work"] }, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", profile: "rina", accounts: ["rina", "work"] });
    expect(await readTextFileIfExists(join(root, "agents", "coder", "config.toml"))).toContain('profile = ["rina", "work"]');
    // Back to the one: the name alone, and no list left behind it.
    expect(await setup.setExternal({ agentId: "coder", settings: { profile: ["work"] }, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", profile: "work" });
    expect(await readTextFileIfExists(join(root, "agents", "coder", "config.toml"))).toContain('profile = "work"');
    // One the loader refuses changes nothing.
    const refused = await setup.setExternal({ agentId: "coder", settings: { profile: ["work", "work"] }, actor: "t" });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("Saved nothing") });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", profile: "work" });
  });

  test("its mark for moving on early is a number in its pack, changed in place, and taken out when turned off", async () => {
    const { registry, setup } = await service();
    await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "codex" } });
    const pack = () => readTextFileIfExists(join(root, "agents", "coder", "config.toml"));
    expect(await setup.setExternal({ agentId: "coder", settings: { profile: ["rina", "work"], moveAt: 90 }, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", profile: "rina", accounts: ["rina", "work"], moveAt: 90 });
    expect(await pack()).toContain("move_at = 90");
    expect(await setup.setExternal({ agentId: "coder", settings: { moveAt: 75 }, actor: "t" })).toEqual({ ok: true });
    expect(await pack()).toContain("move_at = 75");
    expect(await pack()).not.toContain("move_at = 90");
    // Turned off: the key is gone, and its accounts stay as they were.
    expect(await setup.setExternal({ agentId: "coder", settings: { moveAt: null }, actor: "t" })).toEqual({ ok: true });
    expect(await pack()).not.toContain("move_at");
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", profile: "rina", accounts: ["rina", "work"] });
    // One the loader refuses saves nothing.
    expect(await setup.setExternal({ agentId: "coder", settings: { moveAt: 100 }, actor: "t" })).toMatchObject({ ok: false, error: expect.stringContaining("Saved nothing") });
    expect(await pack()).not.toContain("move_at");
  });

  test("an agent that is not external has no CLI settings to change", async () => {
    const { setup } = await service();
    await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "gpt-4o", actor: "t" });
    expect(await setup.setExternal({ agentId: "nouva", settings: { model: "x" }, actor: "t" })).toEqual({ ok: false, error: "nouva is not an external agent" });
  });
});

describe("an agent that exists, answered by a coding CLI or by its model again (0.8.1)", () => {
  test("one made on a coding CLI alone is not left with nothing to answer it: its model again is refused until it has one", async () => {
    // No provider on the install: the agent's pack names no model. Taking its CLI away wrote a pack that no longer
    // loaded, put back with "the agent no longer loads"; it is refused before anything is written, in words.
    const { registry, setup } = await service();
    expect(await setup.createAgent({ id: "solo", displayName: "Solo", systemPrompt: "", model: "", external: { cli: "claude-code" }, actor: "t" })).toMatchObject({ ok: true });
    // As it loads on an install with no provider: no model of Nouride's named (`persona/config.ts`).
    const path = join(root, "agents", "solo", "config.toml");
    Object.assign(registry.get("solo")!.config.llm, { provider: "", model: "" });
    const pack = await readTextFileIfExists(path);
    expect(await setup.setAnsweredBy({ agentId: "solo", cli: null, actor: "t" })).toEqual({ ok: false, field: "cli", error: "Solo has no model of its own to answer with. Choose a provider and a model for it first." });
    expect(await readTextFileIfExists(path)).toBe(pack);
    expect(registry.get("solo")?.config.external?.cli).toBe("claude-code");
    // To another coding CLI it goes as before, and with a model of its own, to that model.
    expect(await setup.setAnsweredBy({ agentId: "solo", cli: "codex", actor: "t" })).toEqual({ ok: true });
    expect(registry.get("solo")?.config.external?.cli).toBe("codex");
    expect(registry.get("solo")?.config.llm.model).toBe("gpt-4o");
    expect(await setup.setAnsweredBy({ agentId: "solo", cli: null, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("solo")?.config.external).toBeUndefined();
  });

  test("is given [external] through the loader, and has it taken out again, its pack's other keys kept", async () => {
    const { registry, setup } = await service();
    // The first agent made is the orchestrator, which is never made external: Nouva first, then Nix.
    await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "gpt-4o", actor: "t" });
    expect(await setup.createAgent({ id: "nix", displayName: "Nix", systemPrompt: "Write code.", model: "gpt-4o", actor: "t" })).toMatchObject({ ok: true });
    expect(registry.get("nix")?.config.external).toBeUndefined();
    expect(await setup.setAnsweredBy({ agentId: "nix", cli: "claude-code", profile: "work", actor: "t" })).toEqual({ ok: true });
    expect(registry.get("nix")?.config.external).toEqual({ cli: "claude-code", profile: "work" });
    expect(registry.get("nix")?.config.displayName).toBe("Nix");
    expect(await setup.setAnsweredBy({ agentId: "nix", cli: null, actor: "t" })).toEqual({ ok: true });
    expect(registry.get("nix")?.config.external).toBeUndefined();
    expect(await readTextFileIfExists(join(root, "agents", "nix", "config.toml"))).not.toContain("[external]");
  });

  test("switched to another CLI, it is not asked for the model named for the one before — kept on the same one (0.8.1)", async () => {
    // The key was kept: an agent moved from Codex to Claude Code asked Claude Code for `gpt-5`.
    const { registry, setup } = await service();
    await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "gpt-4o", actor: "t" });
    await setup.createAgent({ id: "coder", displayName: "Coder", systemPrompt: "", model: "", actor: "t", external: { cli: "codex" } });
    expect(await setup.setExternal({ agentId: "coder", settings: { model: "gpt-5", permissions: "all" }, actor: "t" })).toEqual({ ok: true });
    expect(await setup.setAnsweredBy({ agentId: "coder", cli: "codex", profile: "work", actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", profile: "work", permissions: "all", model: "gpt-5" });
    expect(await setup.setAnsweredBy({ agentId: "coder", cli: "claude-code", actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "claude-code", profile: "work", permissions: "all" });
    // Its lighter and stronger models are models of the one before too: gone with it, and kept on the same one.
    expect(await setup.setExternal({ agentId: "coder", settings: { model: "opus", smallModel: "haiku", highModel: "opus-max" }, actor: "t" })).toEqual({ ok: true });
    expect(await setup.setAnsweredBy({ agentId: "coder", cli: "claude-code", profile: "home", actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "claude-code", profile: "home", permissions: "all", model: "opus", smallModel: "haiku", highModel: "opus-max" });
    expect(await setup.setAnsweredBy({ agentId: "coder", cli: "codex", actor: "t" })).toEqual({ ok: true });
    expect(registry.get("coder")?.config.external).toEqual({ cli: "codex", profile: "home", permissions: "all" });
  });

  test("a CLI the install does not know changes nothing; the orchestrator is put on one that asks, never on one that cannot be set to", async () => {
    const { config, registry, setup } = await service();
    // Nouva first, so it is the orchestrator: made first, Nix was, and the refusal below was the orchestrator's, the
    // unknown CLI's never reached.
    await setup.createAgent({ id: "nouva", displayName: "Nouva", systemPrompt: "", model: "gpt-4o", actor: "t" });
    expect(await setup.createAgent({ id: "nix", displayName: "Nix", systemPrompt: "", model: "gpt-4o", actor: "t" })).toMatchObject({ ok: true });
    expect(config.daemon.orchestrator).toBe("nouva");
    const before = await readTextFileIfExists(join(root, "agents", "nix", "config.toml"));
    // Refused by the pack's own load: no one field of the page to name.
    const unknown = await setup.setAnsweredBy({ agentId: "nix", cli: "no-such-cli", actor: "t" });
    expect(unknown).toMatchObject({ ok: false });
    expect(unknown).not.toHaveProperty("field");
    expect(await readTextFileIfExists(join(root, "agents", "nix", "config.toml"))).toBe(before);
    config.daemon.orchestrator = "nix";
    // The choice itself, refused for the orchestrator, names its field (0.8.23).
    expect(await setup.setAnsweredBy({ agentId: "nix", cli: "cursor", actor: "t" })).toMatchObject({ ok: false, field: "cli", error: expect.stringContaining("nix works through Cursor CLI, which Nouride cannot set to ask before it runs a command") });
    expect(registry.get("nix")?.config.external).toBeUndefined();
    expect(await setup.setAnsweredBy({ agentId: "nix", cli: "claude-code", actor: "t" })).toEqual({ ok: true });
    expect(registry.get("nix")?.config.external).toEqual({ cli: "claude-code" });
  });
});

