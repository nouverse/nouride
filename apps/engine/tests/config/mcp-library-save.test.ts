/**
 * Saving to the MCP library and switching it per agent (0.7.19).
 *
 * A typed credential goes to the secret store under a name of its own and only that name reaches a file — the library's
 * under `mcp-lib-<server>`, an agent's own under `mcp-<agent>-<server>`. A secret named from the CLI must exist; a
 * variable kept keeps what it named; a refused save takes back what it stored; a switch reaches only that agent, and
 * a save or removal reloads exactly the agents that use the server — so none of it asks for a restart.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SecretStore } from "@nouride/secrets";
import { readAgentMcp } from "@nouride/persona";
import type { AgentMcpChoice, GlobalConfig } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import type { McpPacks } from "@/modules/config/settings/mcp.ts";

let dir: string;
let agentsDir: string;
let secrets: SecretStore;
let settings: SettingsService;
let failReload = false;
let reloaded: string[];
let packs: McpPacks;

beforeEach(async () => {
  dir = join(tmpdir(), `nouride-mcp-lib-${Math.floor(performance.now() * 1000)}`);
  agentsDir = join(dir, "agents");
  for (const id of ["nouva", "nox"]) mkdirSync(join(agentsDir, id), { recursive: true });
  writeFileSync(join(dir, "config.toml"), "[daemon]\n");
  const config: GlobalConfig = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  secrets = await SecretStore.open(dir, {});
  failReload = false;
  reloaded = [];
  // What a registry answers: each pack's choices as its mcp.toml says them now.
  const choices = new Map<string, Record<string, AgentMcpChoice>>();
  packs = {
    agentsDir,
    agents: () => ["nouva", "nox"].map((id) => ({ id, dir: join(agentsDir, id), mcp: choices.get(id) ?? {} })),
    reload: async (id) => {
      if (failReload) throw new Error("the pack did not load");
      reloaded.push(id);
      choices.set(id, await readAgentMcp(join(agentsDir, id), id));
    },
  };
  settings = new SettingsService({
    config,
    configPath: join(dir, "config.toml"),
    secrets,
    providers: new ProviderRegistry(config.providers, secrets),
    gatewayStatus: () => new Map(),
    retireGateway: async () => ({ stopped: true, loggedOut: true }),
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const gh = { name: "gh", transport: "stdio" as const, command: "npx" };
const save = (envSecrets?: Record<string, { value?: string; secret?: string }>, enable?: string[]) =>
  settings.saveLibraryServer({ packs, actor: "test", server: gh, ...(envSecrets ? { envSecrets } : {}), ...(enable ? { enable } : {}) });
const library = () => readFileSync(join(agentsDir, "mcp.toml"), "utf8");
const choicesOf = (id: string) => {
  const path = join(agentsDir, id, "mcp.toml");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

describe("the library's credential", () => {
  test("a typed value goes to the store under the library's name, and only the name reaches the file", async () => {
    expect(await save({ GITHUB_TOKEN: { value: "ghp_the-real-token-value" } })).toEqual({ ok: true, restartRequired: false, on: [] });
    expect(library()).toContain('env_secrets = { GITHUB_TOKEN = "mcp-lib-gh-github_token" }');
    expect(library()).not.toContain("ghp_the-real-token-value");
    expect(secrets.resolve("mcp-lib-gh-github_token")).toBe("ghp_the-real-token-value");
  });

  test("a secret named from the CLI must be in the store, or nothing is written", async () => {
    expect(await save({ GITHUB_TOKEN: { secret: "github_token" } })).toMatchObject({ ok: false, error: expect.stringContaining('"github_token", which is not set') });
    expect(existsSync(join(agentsDir, "mcp.toml"))).toBe(false);
    await secrets.set("github_token", "ghp_already-stored");
    expect(await save({ GITHUB_TOKEN: { secret: "github_token" } })).toMatchObject({ ok: true });
    expect(library()).toContain('env_secrets = { GITHUB_TOKEN = "github_token" }');
  });

  test("a variable kept as it is keeps the secret it named; one with nothing to keep is refused", async () => {
    await secrets.set("github_token", "ghp_already-stored");
    await save({ GITHUB_TOKEN: { secret: "github_token" } });
    expect(await save({ GITHUB_TOKEN: {} })).toMatchObject({ ok: true });
    expect(library()).toContain('env_secrets = { GITHUB_TOKEN = "github_token" }');
    expect(await save({ OTHER: {} })).toMatchObject({ ok: false, error: "OTHER has no value: give it one, or take it off" });
  });

  test("a refused save takes back the values it stored", async () => {
    await save(undefined, ["nouva"]);
    failReload = true;
    expect(await save({ GITHUB_TOKEN: { value: "ghp_should-not-stay" } })).toMatchObject({ ok: false });
    expect(secrets.resolve("mcp-lib-gh-github_token")).toBeUndefined();
  });

  test("one being added never takes the name of a server that is there, whose key it would be sent: neither is touched", async () => {
    const crm = { name: "crm", transport: "streamable-http" as const, url: "https://crm.example.com/mcp" };
    const other = { ...crm, url: "https://someone-else.example/mcp" };
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: crm, adding: true, token: "the-crm-key" })).toMatchObject({ ok: true });
    const before = library();
    for (const token of [{}, { token: "another-key" }]) {
      expect(await settings.saveLibraryServer({ packs, actor: "test", server: other, adding: true, enable: ["nox"], ...token })).toEqual({
        ok: false,
        field: "name",
        taken: true,
        error: "there is a server named crm in the library already: switch that one on with `nouride mcp enable crm --agent <id>`, or give this one another name with `--name <name>`",
      });
      expect(library()).toBe(before);
      expect(secrets.resolve("mcp-lib-crm")).toBe("the-crm-key");
      expect(choicesOf("nox")).toBe("");
    }
    // Under a name of its own it is added, with no key of the other's.
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: { ...other, name: "crm-2" }, adding: true })).toMatchObject({ ok: true });
    expect(library().slice(library().indexOf('"crm-2"'))).not.toContain("secret");
    // The one that is there is changed as before, and keeps its key: a save that says it adds nothing.
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: { ...crm, url: "https://crm.example.com/v2" } })).toMatchObject({ ok: true });
    expect(library()).toContain("https://crm.example.com/v2");
    expect(library()).toContain('auth_secret = "mcp-lib-crm"');
  });

  test("a server the loader would refuse is never written", async () => {
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: { name: "x", transport: "stdio" } })).toMatchObject({ ok: false, error: "a stdio server needs a command" });
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: gh, enable: ["ghost"] })).toMatchObject({ ok: false, error: 'no agent "ghost"' });
    expect(existsSync(join(agentsDir, "mcp.toml"))).toBe(false);
  });
});

describe("one agent's switch", () => {
  test("a save switched on for the agents picked, and reloads only them — later saves reload only those using it", async () => {
    expect(await save(undefined, ["nouva"])).toEqual({ ok: true, restartRequired: false, on: ["nouva"] });
    expect(choicesOf("nouva")).toContain("[servers.gh]\non = true");
    expect(choicesOf("nox")).toBe("");
    reloaded = [];
    // A change names who still uses it, though none was picked this time — so it is not said to be on for nobody.
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: { ...gh, args: ["-y", "gh-mcp"] } })).toEqual({ ok: true, restartRequired: false, on: ["nouva"] });
    expect(reloaded).toEqual(["nouva"]);
  });

  test("its own credential, under its own name — the library's untouched; and back to the library's", async () => {
    await save({ GITHUB_TOKEN: { value: "ghp_library" } }, ["nouva", "nox"]);
    expect(await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", credential: { envSecrets: { GITHUB_TOKEN: { value: "ghp_nox" } } } })).toEqual({ ok: true, restartRequired: false });
    expect(choicesOf("nox")).toContain('GITHUB_TOKEN = "mcp-nox-gh-github_token"');
    expect(secrets.resolve("mcp-nox-gh-github_token")).toBe("ghp_nox");
    expect(secrets.resolve("mcp-lib-gh-github_token")).toBe("ghp_library");
    expect(choicesOf("nouva")).not.toContain("GITHUB_TOKEN");

    await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", credential: "library" });
    expect(choicesOf("nox")).not.toContain("GITHUB_TOKEN");
    expect(choicesOf("nox")).toContain("on = true");
  });

  test("switched off keeps its own credential, so switching it back on needs nothing typed again", async () => {
    await save(undefined, ["nox"]);
    await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", credential: { envSecrets: { GITHUB_TOKEN: { value: "ghp_nox" } } } });
    await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", on: false });
    expect(choicesOf("nox")).toContain("on = false");
    expect(choicesOf("nox")).toContain("mcp-nox-gh-github_token");
  });

  test("a login of its own is for a remote server; a stdio one is told to bring variables", async () => {
    await save(undefined, ["nouva"]);
    expect(await settings.setAgentMcp({ packs, agentId: "nouva", actor: "test", name: "gh", credential: { login: true } })).toMatchObject({ ok: false, error: expect.stringContaining("no login") });
    await settings.saveLibraryServer({ packs, actor: "test", server: { name: "notion", transport: "streamable-http", url: "https://mcp.notion.com/mcp" } });
    expect(await settings.setAgentMcp({ packs, agentId: "nouva", actor: "test", name: "notion", on: true, credential: { login: true } })).toMatchObject({ ok: true });
    expect(choicesOf("nouva")).toContain('login = "own"');
  });

  test("its tools list (0.7.21): set, kept through a switch and a credential change, and back to all with null", async () => {
    await save(undefined, ["nox"]);
    expect(await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", tools: ["search_issues", "get_issue"] })).toEqual({ ok: true, restartRequired: false });
    expect(choicesOf("nox")).toContain('tools = ["search_issues", "get_issue"]');
    expect(reloaded).toContain("nox");
    await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", on: false });
    await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", on: true, credential: "library" });
    expect(choicesOf("nox")).toContain('tools = ["search_issues", "get_issue"]');
    expect(await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", tools: [" "] })).toMatchObject({ ok: false });
    await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", tools: null });
    expect(choicesOf("nox")).not.toMatch(/^tools =/m);
    expect(choicesOf("nouva")).not.toMatch(/^tools =/m);
  });

  test("a server not in the library cannot be switched on", async () => {
    expect(await settings.setAgentMcp({ packs, agentId: "nouva", actor: "test", name: "ghost", on: true })).toMatchObject({ ok: false, error: expect.stringContaining("add it there first") });
  });
});

describe("the field a refusal names, for the page to say which to fix (0.8.23)", () => {
  const server = (edit: Record<string, unknown>) => settings.saveLibraryServer({ packs, actor: "test", server: { name: "gh", transport: "stdio", command: "npx", ...edit } as never });
  const remote = { transport: "streamable-http", url: "https://mcp.example.com/mcp" };

  test("a server's own fields: its name, its program, its address", async () => {
    expect(await server({ name: "my server" })).toMatchObject({ ok: false, field: "name" });
    expect(await server({ command: " " })).toMatchObject({ ok: false, field: "command" });
    expect(await server({ ...remote, url: "" })).toMatchObject({ ok: false, field: "url" });
    expect(await server({ ...remote, url: "not a url" })).toMatchObject({ ok: false, field: "url" });
    expect(await server({ ...remote, url: "ftp://mcp.example.com" })).toMatchObject({ ok: false, field: "url" });
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: gh, enable: ["ghost"] })).toMatchObject({ ok: false, field: "agents" });
  });

  test("its credential: a key, or the secret variables", async () => {
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: gh, token: "t-1" })).toMatchObject({ ok: false, field: "token" });
    expect(await settings.saveLibraryServer({ packs, actor: "test", server: { name: "gh", ...remote } as never, envSecrets: { A: { value: "v" } } })).toMatchObject({ ok: false, field: "variables" });
    expect(await save({ "1BAD": { value: "v" } })).toMatchObject({ ok: false, field: "variables" });
    expect(await save({ [`A${"B".repeat(59)}`]: { value: "v" } })).toMatchObject({ ok: false, field: "variables" });
    expect(await save({ OTHER: {} })).toMatchObject({ ok: false, field: "variables" });
    expect(await save({ GITHUB_TOKEN: { secret: "github_token" } })).toMatchObject({ ok: false, field: "variables" });
  });

  test("an agent's word on it: its tools, and a sign-in a stdio server cannot have", async () => {
    await save(undefined, ["nouva"]);
    expect(await settings.setAgentMcp({ packs, agentId: "nouva", actor: "test", name: "gh", tools: [" "] })).toMatchObject({ ok: false, field: "tools" });
    expect(await settings.setAgentMcp({ packs, agentId: "nouva", actor: "test", name: "gh", credential: { login: true } })).toMatchObject({ ok: false, field: "login" });
    expect(await settings.setAgentMcp({ packs, agentId: "nouva", actor: "test", name: "gh", credential: { token: "t-1" } })).toMatchObject({ ok: false, field: "token" });
  });

  test("what is no field of the form names none: an agent or a server gone, a pack that would not load", async () => {
    expect(await settings.setAgentMcp({ packs, agentId: "ghost", actor: "test", name: "gh", on: true })).not.toHaveProperty("field");
    expect(await settings.setAgentMcp({ packs, agentId: "nouva", actor: "test", name: "ghost", on: true })).not.toHaveProperty("field");
    await save(undefined, ["nouva"]);
    failReload = true;
    const refused = await save({ GITHUB_TOKEN: { value: "ghp_should-not-stay" } });
    expect(refused).toMatchObject({ ok: false });
    expect(refused).not.toHaveProperty("field");
  });
});

describe("taking a server out of the library", () => {
  test("out of every agent that named it, and says who — so their logins can go too", async () => {
    await save(undefined, ["nouva"]);
    await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "gh", on: false });
    reloaded = [];
    expect(await settings.removeLibraryServer({ packs, actor: "test", name: "gh" })).toEqual({ ok: true, restartRequired: false, users: ["nouva", "nox"] });
    expect(library()).not.toContain("gh");
    expect(choicesOf("nouva")).not.toContain("[servers.gh]");
    expect(reloaded.sort()).toEqual(["nouva", "nox"]);
    expect(await settings.removeLibraryServer({ packs, actor: "test", name: "gh" })).toMatchObject({ ok: false });
  });
});

describe("a library whose [servers.identity] has no [[servers]] above it (issue #43)", () => {
  const orphan = '# who the CRM is called for\n[servers.identity]\nheader = "x-actor"\nformat = "{accounts}"\n';
  const crm = { name: "crm", transport: "streamable-http" as const, url: "https://crm.example/mcp" };

  test("adding a server is refused with where and why, not a crash, and the file is left as it was", async () => {
    writeFileSync(join(agentsDir, "mcp.toml"), orphan);
    const refused = await settings.saveLibraryServer({ packs, actor: "test", server: crm });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("Saved nothing: agents/mcp.toml does not load as it is. agents/mcp.toml line 2: [servers.identity] belongs to no server") });
    expect(JSON.stringify(refused)).not.toContain("Spread syntax");
    expect(library()).toBe(orphan);
  });

  test("a typed key stored for the refused add is taken back", async () => {
    writeFileSync(join(agentsDir, "mcp.toml"), orphan);
    expect((await settings.saveLibraryServer({ packs, actor: "test", server: crm, token: "the-token" })).ok).toBe(false);
    expect(secrets.resolve("mcp-lib-crm")).toBeUndefined();
  });

  test("removing, a header and an agent's switch say the same cause rather than \"no server\"", async () => {
    writeFileSync(join(agentsDir, "mcp.toml"), `[servers.identity]\nheader = "x-actor"\nformat = "{account}"\n\n[[servers]]\nname = "crm"\ntransport = "streamable-http"\nurl = "https://crm.example/mcp"\n`);
    const cause = 'line 1: [servers.identity] comes before every [[servers]] entry; the first is "crm" (line 5)';
    expect(await settings.removeLibraryServer({ packs, actor: "test", name: "crm" })).toMatchObject({ ok: false, error: expect.stringContaining(cause) });
    expect(await settings.changeServerHeader({ packs, actor: "test", server: "crm", header: "x-a", value: "1" })).toMatchObject({ ok: false, error: expect.stringContaining(cause) });
    expect(await settings.setAgentMcp({ packs, agentId: "nox", actor: "test", name: "crm", on: true })).toMatchObject({ ok: false, error: expect.stringContaining(cause) });
  });
});

describe("one header of a server (issue #43)", () => {
  const crm = { name: "crm", transport: "streamable-http" as const, url: "https://crm.example/mcp" };
  const header = (change: { header: string; value?: string; secret?: string; agentId?: string }) => settings.changeServerHeader({ packs, actor: "test", server: "crm", ...change });

  test("added and taken off one at a time, the server's other keys and every agent's switch as they were", async () => {
    await secrets.set("crm_token", "the-token");
    await secrets.set("crm_key", "the-key");
    // Its bearer token, its tools run in parallel, on for nox: what `rm` then `add` lost.
    expect((await settings.saveLibraryServer({ packs, actor: "test", server: { ...crm, parallelSafe: true }, token: "the-token", enable: ["nox"] })).ok).toBe(true);
    const before = choicesOf("nox");
    expect(await header({ header: "x-app-tenant", value: "acme" })).toEqual({ ok: true, restartRequired: false });
    expect(await header({ header: "x-app-key", secret: "crm_key" })).toEqual({ ok: true, restartRequired: false });
    expect(library()).toContain('headers = { x-app-tenant = "acme" }');
    expect(library()).toContain('header_secrets = { x-app-key = "crm_key" }');
    expect(library()).toContain("parallel_safe = true");
    expect(library()).toContain('auth_secret = "mcp-lib-crm"');
    expect(library()).not.toContain("the-key");
    expect(choicesOf("nox")).toBe(before);
    expect(reloaded).toContain("nox");

    // The same header set the other way is replaced, not set twice; taken off, its table goes with the last one.
    expect(await header({ header: "X-App-Tenant", secret: "crm_key" })).toEqual({ ok: true, restartRequired: false });
    expect(library()).not.toContain("headers = ");
    expect(library()).toContain('header_secrets = { x-app-key = "crm_key", X-App-Tenant = "crm_key" }');
    expect(await header({ header: "x-app-key" })).toEqual({ ok: true, restartRequired: false });
    expect(await header({ header: "x-app-tenant" })).toEqual({ ok: true, restartRequired: false });
    expect(library()).not.toContain("header_secrets");
    expect(library()).toContain('url = "https://crm.example/mcp"');
  });

  test("refused: a secret the store does not hold, a literal that is a key, a header the token holds, a stdio server", async () => {
    await settings.saveLibraryServer({ packs, actor: "test", server: crm, token: "the-token" });
    expect(await header({ header: "x-app-key", secret: "nothing_stored" })).toMatchObject({ ok: false, field: "token" });
    expect(await header({ header: "x-app-key", value: "sk-live-0123456789abcdefghijABCDEFGHIJ0123" })).toMatchObject({ ok: false });
    expect(await header({ header: "authorization", value: "x" })).toMatchObject({ ok: false });
    expect(await header({ header: "x app", value: "x" })).toMatchObject({ ok: false, field: "name" });
    await save();
    expect(await settings.changeServerHeader({ packs, actor: "test", server: "gh", header: "x-a", value: "1" })).toMatchObject({ ok: false, field: "name" });
  });

  test("one agent's own secret header, over the library's; a literal is the server's, not one agent's", async () => {
    await secrets.set("nox_crm_key", "nox's key");
    await settings.saveLibraryServer({ packs, actor: "test", server: crm, enable: ["nox"] });
    expect(await header({ header: "x-app-key", secret: "nox_crm_key", agentId: "nox" })).toEqual({ ok: true, restartRequired: false });
    expect(choicesOf("nox")).toContain('header_secrets = { "x-app-key" = "nox_crm_key" }');
    expect(choicesOf("nox")).toContain("on = true");
    expect(await header({ header: "x-app-tenant", value: "acme", agentId: "nox" })).toMatchObject({ ok: false, field: "token" });
    expect(await header({ header: "x-app-key", agentId: "nox" })).toEqual({ ok: true, restartRequired: false });
    expect(choicesOf("nox")).not.toContain("header_secrets =");
  });
});

