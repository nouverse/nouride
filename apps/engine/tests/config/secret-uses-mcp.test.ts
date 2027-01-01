/**
 * The keys an MCP server is reached with, on the Secrets page: they are named in `agents/mcp.toml` and in an agent's own
 * `mcp.toml`, not in the install's config, so the page said "Nothing in your settings uses this name" of a key that was
 * in use, and offered to delete it. The same for the login a server was logged in with, and for a second search
 * service's key. And a removed provider's key, where a server shares it, went with the provider.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { AgentRegistry } from "@nouride/persona";
import { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { whatNamesASecret } from "@/boot/pack-secrets.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { registerSecretRoutes } from "@/modules/web/control/routes/secrets.ts";
import { approve, challengeOf, loginBench } from "../mcp-oauth/fixture.ts";

let root: string;
let config: GlobalConfig;
let secrets: SecretStore;

const LIBRARY = `[[servers]]
name = "github"
transport = "streamable-http"
url = "https://mcp.example.test/github"
auth_secret = "github_key"

[[servers]]
name = "notes"
transport = "stdio"
command = "notes-mcp"
env_secrets = { NOTES_KEY = "notes_key" }

[[servers]]
name = "maps"
transport = "streamable-http"
url = "https://mcp.example.test/maps"
header_secrets = { "X-Api-Key" = "maps_key" }
`;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "nouride-secret-uses-mcp-"));
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = join(root, "data");
  config.daemon.agentsDir = join(root, "agents");
  config.providers = {};
  config.gateways = [];
  mkdirSync(config.daemon.dataDir, { recursive: true });
  mkdirSync(join(config.daemon.agentsDir, "nora"), { recursive: true });
  writeFileSync(join(config.daemon.agentsDir, "nora", "IDENTITY.md"), "nora\n");
  writeFileSync(join(config.daemon.agentsDir, "nora", "config.toml"), '[agent]\ndisplay_name = "Nora"\n');
  writeFileSync(join(config.daemon.agentsDir, "mcp.toml"), LIBRARY);
  secrets = await SecretStore.open(config.daemon.dataDir, {});
  writeFileSync(join(root, "config.toml"), `[daemon]\ndata_dir = "${config.daemon.dataDir}"\n`);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** The settings as the daemon builds them, over the packs and the library on disk. */
async function settings(): Promise<SettingsService> {
  const registry = await AgentRegistry.create({ agentsDir: config.daemon.agentsDir, llmDefaults: { ...DEFAULT_CONFIG.llm.defaults, provider: "p", model: "m" } });
  return new SettingsService({
    config,
    configPath: join(root, "config.toml"),
    secrets,
    providers: new ProviderRegistry(config.providers, secrets),
    gatewayStatus: () => new Map(),
    ...whatNamesASecret(registry, config),
  } as never);
}

const uses = (service: SettingsService) => Object.fromEntries(service.secretInventory().map((entry) => [entry.name, entry.usedBy]));

describe("what uses a secret, on the Secrets page", () => {
  test("an MCP server of the library names its keys, on for an agent or for none", async () => {
    for (const name of ["github_key", "notes_key", "maps_key", "spare"]) await secrets.set(name, "a-value");
    expect(uses(await settings())).toEqual({ github_key: ["MCP server github"], notes_key: ["MCP server notes"], maps_key: ["MCP server maps"], spare: [] });

    writeFileSync(join(config.daemon.agentsDir, "nora", "mcp.toml"), "[servers.github]\non = true\n");
    expect(uses(await settings()).github_key).toEqual(["MCP server github"]);
  });

  test("a key an agent brings of its own is that server's too, while it is switched off as well", async () => {
    await secrets.set("noras_key", "a-value");
    writeFileSync(join(config.daemon.agentsDir, "nora", "mcp.toml"), '[servers.github]\non = false\nauth_secret = "noras_key"\n');
    expect(uses(await settings()).noras_key).toEqual(["MCP server github"]);
  });

  test("a library that does not load leaves the page answering", async () => {
    await secrets.set("github_key", "a-value");
    writeFileSync(join(config.daemon.agentsDir, "mcp.toml"), "[[servers]\n");
    expect(uses(await settings())).toEqual({ github_key: [] });
  });

  test("the key of a service a failed search goes on to is web search's, where it is set", async () => {
    config.security.web = { ...config.security.web, searchKind: "brave", fallbackEnabled: true, fallbackBackends: ["exa", "duckduckgo"] };
    expect(uses(await settings())).not.toHaveProperty("exa_api_key");
    await secrets.set("exa_api_key", "a-value");
    expect(uses(await settings()).exa_api_key).toEqual(["web search"]);
  });

  test("a login's tokens are the login's, on the page that lists them", async () => {
    const bench = await loginBench({}, { nix: true });
    try {
      const control = new Hono();
      const settings = new SettingsService({ config, configPath: join(root, "config.toml"), secrets: bench.secrets, providers: new ProviderRegistry({}, bench.secrets), gatewayStatus: () => new Map() } as never);
      registerSecretRoutes(control as never, { ctx: { config }, secrets: bench.secrets, settings, mcpLogins: bench.logins } as never);
      const listed = async () => ((await (await control.request("/secrets")).json()) as { secrets: { name: string; usedBy: string[] }[] }).secrets;
      expect(await listed()).toEqual([]);
      bench.logins.refused("nouva", "fake", await challengeOf(bench.servers.mcpUrl));
      const started = await bench.logins.start({ holder: "shared", server: "fake", by: "user:one" });
      if ("error" in started) throw new Error(started.error);
      await bench.logins.finish(await approve(started.url), "user:one", "one");
      const kept = await listed();
      expect(kept.map((entry) => entry.name)).toContain("mcp-oauth-shared-fake-access");
      expect(kept.flatMap((entry) => entry.usedBy)).toEqual(kept.map(() => "MCP server fake's login"));
      await bench.logins.logout("shared", "fake", "one");
      expect(await listed()).toEqual([]);
    } finally {
      await bench.close();
    }
  });
});

describe("removing a provider", () => {
  test("keeps its key where an MCP server is reached with the same one", async () => {
    const service = await settings();
    await service.saveProvider({ name: "github", kind: "openai", baseUrl: "https://models.example.test/v1", apiKey: "the-key", apiKeySecret: "github_key", actor: "t" } as never);
    const key = config.providers.github!.apiKeySecret;
    writeFileSync(join(config.daemon.agentsDir, "mcp.toml"), LIBRARY.replace("github_key", key));
    expect(await service.removeProvider("github", "t", () => [])).toMatchObject({ ok: true, keyStays: "used", secret: key });
    expect(secrets.resolve(key)).toBe("the-key");
  });
});
