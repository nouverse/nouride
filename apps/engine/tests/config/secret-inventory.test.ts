/**
 * What the Secrets screen is allowed to know.
 *
 * Two properties, and the first is the one that matters: **no value ever leaves this function.** The
 * store exists so a config file can name a credential instead of holding one, and an inventory that
 * returned values would hand every authenticated caller — the dashboard, the CLI, and through the CLI
 * an agent — every token on the box in one request.
 *
 * The second is why the screen is worth having at all. A list of names answers "what is stored"; the
 * question somebody arrives with is "is the Discord token for Nox set" — and a name cannot answer
 * that, because the name is whatever was typed into `config.toml` a year ago.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseToml } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { deleteSecret, secretInventory, setSecret } from "@/modules/config/settings/secrets.ts";
import type { SettingsDeps } from "@/modules/config/settings/types.ts";

let dir: string;
let config: GlobalConfig;

beforeEach(() => {
  dir = join(tmpdir(), `nouride-secret-inventory-${Math.floor(performance.now() * 1000)}`);
  mkdirSync(dir, { recursive: true });
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.gateways = [];
  config.providers = {};
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** The inventory over one store and one config. `env` stands in for the process environment. */
async function inventory(env: Record<string, string | undefined> = {}) {
  const secrets = await SecretStore.open(dir, env);
  return {
    secrets,
    list: () => secretInventory({ config, secrets } as unknown as SettingsDeps),
  };
}

describe("a key that is given by itself later", () => {
  // A new install on a build that carries Nougate has its two profiles from its first start, naming a key Nougate
  // makes when it is turned on. Set up on a coding app, with Nougate never on, the Secrets page said "1 secret is
  // needed but not set: nougate_local_key".
  const carried = () => {
    config.providers = {
      "nougate-openai": { kind: "openai", baseUrl: "http://127.0.0.1:18255/openai/v1", apiKeySecret: "nougate_local_key" },
      "nougate-anthropic": { kind: "anthropic", baseUrl: "http://127.0.0.1:18255/anthropic/v1", apiKeySecret: "nougate_local_key" },
      mine: { kind: "openai", baseUrl: "https://api.example.test/v1", apiKeySecret: "my_key" },
    } as unknown as GlobalConfig["providers"];
  };
  const off = (profile: { baseUrl: string }) => profile.baseUrl.startsWith("http://127.0.0.1:18255/");

  test("is not called needed while its gateway is off, and any other profile's missing key still is", async () => {
    carried();
    const { secrets } = await inventory();
    const list = (waits?: (profile: { baseUrl: string }) => boolean) => secretInventory({ config, secrets } as unknown as SettingsDeps, waits).map((entry) => [entry.name, entry.origin, entry.usedBy]);
    expect(list(off)).toEqual([["my_key", "missing", ["provider mine"]]]);
    // Nothing waits (the gateway runs, or the build carries none): both are said, as before.
    expect(list(() => false)).toEqual([["my_key", "missing", ["provider mine"]], ["nougate_local_key", "missing", ["provider nougate-openai", "provider nougate-anthropic"]]]);
    expect(list()).toEqual(list(() => false));
  });

  test("is listed with what uses it once it is there, the gateway off or on", async () => {
    carried();
    const { secrets } = await inventory();
    await secrets.set("nougate_local_key", "made-by-the-gateway");
    const entry = secretInventory({ config, secrets } as unknown as SettingsDeps, off).find((one) => one.name === "nougate_local_key");
    expect(entry).toMatchObject({ origin: "store", usedBy: ["provider nougate-openai", "provider nougate-anthropic"] });
  });
});

describe("what it reports", () => {
  test("a stored credential, without its value", async () => {
    const { secrets, list } = await inventory();
    await secrets.set("nougate", "sk-this-must-never-come-back");

    const entries = list();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: "nougate", origin: "store" });
    // The property the whole design rests on, asserted on the serialized shape rather than on a
    // field name — a value added under any key would fail this.
    expect(JSON.stringify(entries)).not.toContain("sk-this-must-never-come-back");
  });

  test("names what each credential is for", async () => {
    // The name is whatever somebody typed into the config; this is what makes it identifiable.
    config.providers = { nougate: { apiKeySecret: "gate-key" } as never };
    config.gateways = [
      { id: "discord:nox", tokenSecret: "discord_nox_token" } as never,
      { id: "whatsapp:nouva", tokenSecret: "wa", encryptionKeySecret: "wa_session" } as never,
    ];

    const { list } = await inventory();
    const by = Object.fromEntries(list().map((entry) => [entry.name, entry.usedBy]));

    expect(by["gate-key"]).toEqual(["provider nougate"]);
    expect(by["discord_nox_token"]).toEqual(["gateway discord:nox"]);
    expect(by["wa_session"]).toEqual(["gateway whatsapp:nouva (session encryption)"]);
  });

  test("one credential used by two things lists both", async () => {
    config.gateways = [
      { id: "discord:nox", tokenSecret: "shared" } as never,
      { id: "discord:nero", tokenSecret: "shared" } as never,
    ];

    const { list } = await inventory();
    expect(list()[0]?.usedBy).toEqual(["gateway discord:nox", "gateway discord:nero"]);
  });
});

describe("what is missing", () => {
  test("a name the config references and nobody sets", async () => {
    /**
     * The entry an operator most needs and the one a store-only listing cannot produce. A missing
     * credential surfaces as a gateway that will not connect, hours later, saying nothing about
     * which secret is absent.
     */
    config.gateways = [{ id: "discord:nox", tokenSecret: "discord_nox_token" } as never];

    const { list } = await inventory();
    expect(list()).toEqual([
      { name: "discord_nox_token", origin: "missing", usedBy: ["gateway discord:nox"], shadowed: false, fields: {} },
    ]);
  });

  test("a coding CLI's sign-in, kept as a secret no setting names, is listed with whose sign-in it is", async () => {
    // Claude Code's account keeps its token so: listed with "Nothing in your settings uses this name", it read as one
    // to tidy away, and deleting it signed the account out.
    const { secrets } = await inventory();
    await secrets.set("cli-claude-code-default", "a-test-token");
    const entry = (also: { name: string; usedBy: string }[]) => secretInventory({ config, secrets } as unknown as SettingsDeps, undefined, also).find((one) => one.name === "cli-claude-code-default");
    expect(entry([{ name: "cli-claude-code-default", usedBy: "Claude Code's sign-in (account default)" }])?.usedBy).toEqual(["Claude Code's sign-in (account default)"]);
    expect(entry([])?.usedBy).toEqual([]);
  });

  test("a stored credential nothing refers to is still listed, with nothing to show for it", async () => {
    // A leftover, or a name that does not match the config — and the second is a typo that looks
    // exactly like a working setup until something tries to authenticate.
    const { secrets, list } = await inventory();
    await secrets.set("orphan", "v");

    expect(list()[0]).toMatchObject({ name: "orphan", origin: "store", usedBy: [] });
  });
});

describe("when the environment wins", () => {
  test("a name provided only by the environment reports it", async () => {
    config.providers = { nougate: { apiKeySecret: "nougate" } as never };

    const { list } = await inventory({ NOUGATE: "from-the-deployment" });
    expect(list()[0]).toMatchObject({ name: "nougate", origin: "env", shadowed: false });
  });

  test("stored *and* in the environment is flagged, because the stored value does nothing", async () => {
    /**
     * The afternoon this saves. Resolution reads the environment first, so storing a value under a
     * shadowed name succeeds and changes nothing — a silent no-op indistinguishable from the new
     * value simply not working.
     */
    const { secrets, list } = await inventory({ NOUGATE: "from-the-deployment" });
    await secrets.set("nougate", "from-the-dashboard");

    expect(list()[0]).toMatchObject({ name: "nougate", origin: "env", shadowed: true });
  });

  test("the prefixed spelling counts too", async () => {
    // `NOURIDE_SECRET_NOUGATE` exists for names generic enough to collide with something else in the
    // environment, and it shadows exactly as the bare form does.
    const { secrets, list } = await inventory({ NOURIDE_SECRET_NOUGATE: "x" });
    await secrets.set("nougate", "y");

    expect(list()[0]).toMatchObject({ origin: "env", shadowed: true });
  });
});

describe("storing and removing one", () => {
  // What an agent's `nouride secret set` reaches. Nothing tested either refusal: both could be deleted with the suite green.
  test("a blank name or an empty value is refused, and nothing is stored", async () => {
    const { secrets } = await inventory();
    const deps = { config, secrets } as unknown as SettingsDeps;
    expect(await setSecret(deps, { name: "   ", value: "v" })).toEqual({ ok: false, field: "name", error: "secret name is required" });
    expect(await setSecret(deps, { name: "token", value: "" })).toEqual({ ok: false, field: "value", error: "a secret with no value is not a secret" });
    expect(secrets.inventory()).toEqual([]);
  });

  test("a name is trimmed both ways, so what was stored can be removed by the name it was typed with", async () => {
    const { secrets } = await inventory();
    const deps = { config, secrets } as unknown as SettingsDeps;
    expect(await setSecret(deps, { name: " token ", value: "v" })).toMatchObject({ ok: true });
    expect(secrets.resolve("token")).toBe("v");
    expect(await deleteSecret(deps, { name: "token " })).toBe(true);
    expect(secrets.resolve("token")).toBeUndefined();
  });
});

describe("an agent's commands", () => {
  /** Packs on disk, as the daemon's registry hands them over: where each is, how it reloads, the names it hands its commands. */
  function packs(files: Record<string, string>) {
    const reloads: string[] = [];
    const list = Object.entries(files).map(([agentId, text]) => {
      const configPath = join(dir, `${agentId}.toml`);
      writeFileSync(configPath, text);
      return {
        agentId,
        configPath,
        reload: async () => void reloads.push(agentId),
        secrets: () => {
          const security = parseToml<{ security?: { exec_secrets?: unknown } }>(readFileSync(configPath, "utf8")).security;
          return Object.keys((security?.exec_secrets as object | undefined) ?? {});
        },
      };
    });
    return {
      reloads,
      read: (agentId: string) => readFileSync(join(dir, `${agentId}.toml`), "utf8"),
      deps: (secrets: SecretStore) =>
        ({ config, secrets, packs: () => list.map((pack) => ({ ...pack, secrets: pack.secrets() })) }) as unknown as SettingsDeps,
    };
  }

  test("are listed among what uses a secret — and one they name that is not set shows as missing", async () => {
    const { secrets } = await inventory();
    await secrets.set("github_token", "ghp_x");
    const { deps } = packs({ nouva: `[security.exec_secrets]\nstirling_api_key = ["*"]\ngithub_token = ["gh"]\n` });
    expect(secretInventory(deps(secrets))).toEqual([
      { name: "github_token", origin: "store", usedBy: ["agent nouva's commands"], shadowed: false, fields: {}, addedAt: expect.any(String) },
      { name: "stirling_api_key", origin: "missing", usedBy: ["agent nouva's commands"], shadowed: false, fields: {} },
    ]);
  });

  test("one that no command of an agent is handed is listed with that agent's name, beside what uses it", async () => {
    // Kept for some commands, for an agent on a coding CLI with `exec` off: "needed by" alone read as working.
    const { secrets } = await inventory();
    await secrets.set("cloudflare_api_key", "cf_x");
    await secrets.set("github_token", "ghp_x");
    const deps = {
      config,
      secrets,
      packs: () => [
        { agentId: "nouva", configPath: "", reload: async () => {}, secrets: ["cloudflare_api_key", "github_token"], outOfReach: ["cloudflare_api_key"] },
        { agentId: "kuro", configPath: "", reload: async () => {}, secrets: ["cloudflare_api_key"], outOfReach: ["cloudflare_api_key"] },
        { agentId: "nix", configPath: "", reload: async () => {}, secrets: ["github_token"], outOfReach: [] },
      ],
    } as unknown as SettingsDeps;
    const listed = secretInventory(deps);
    expect(listed.find((entry) => entry.name === "cloudflare_api_key")).toMatchObject({ usedBy: ["agent nouva's commands", "agent kuro's commands"], notHandedTo: ["nouva", "kuro"] });
    // Handed to every agent that names it: the key is absent, not an empty list.
    expect(listed.find((entry) => entry.name === "github_token")).not.toHaveProperty("notHandedTo");
  });

  test("lose it when it is deleted — the rest of each pack kept, each agent that named it reloaded", async () => {
    const { secrets } = await inventory();
    await secrets.set("stirling_api_key", "s3cr3t-value-1");
    const { deps, read, reloads } = packs({
      nouva: `[agent]\nname = "Nouva"\n\n[security]\nsecret_guard = false\n\n[security.exec_secrets]\nstirling_api_key = ["*"]\ngithub_token = ["gh"]\n`,
      nix: `[security.exec_secrets]\nstirling_api_key = ["curl"]\npypi_token = ["twine upload"]\n`,
      nero: `[security.exec_secrets]\ngithub_token = ["gh"]\n`,
    });
    expect(await deleteSecret(deps(secrets), { name: "stirling_api_key" })).toBe(true);
    expect(read("nouva")).toBe(`[agent]\nname = "Nouva"\n\n[security]\nsecret_guard = false\n\n[security.exec_secrets]\ngithub_token = ["gh"]\n`);
    expect(read("nix")).toBe(`[security.exec_secrets]\npypi_token = ["twine upload"]\n`);
    expect(read("nero")).toBe(`[security.exec_secrets]\ngithub_token = ["gh"]\n`);
    expect(reloads.sort()).toEqual(["nix", "nouva"]);
    expect(secrets.resolve("stirling_api_key")).toBeUndefined();
  });

  test("a name only a pack still names — deleted by hand from the store — is taken out of it by a delete too", async () => {
    const { secrets } = await inventory();
    const { deps, read } = packs({ nouva: `[security.exec_secrets]\nstirling_api_key = ["*"]\ngithub_token = ["gh"]\n` });
    expect(await deleteSecret(deps(secrets), { name: "stirling_api_key" })).toBe(true);
    expect(read("nouva")).toBe(`[security.exec_secrets]\ngithub_token = ["gh"]\n`);
  });

  test("the last name deleted takes its table with it: a secret kept and deleted again leaves the pack as it was", async () => {
    // Seen live: `/secret set` then a delete left `[security.exec_secrets]` with nothing under it in the agent's pack.
    const { secrets } = await inventory();
    const before = `[agent]\nname = "Nouva"\n\n[security]\nsecret_guard = false\n`;
    const { deps, read, reloads } = packs({
      nouva: `${before}\n[security.exec_secrets]\nstirling_api_key = ["*"]\n`,
      nix: `[security.exec_secrets]\nstirling_api_key = ["*"]\n\n[skills]\nenabled = ["x"]\n`,
      nero: `[security.exec_secrets]\n# what my commands are handed\nstirling_api_key = ["*"]\n`,
    });
    expect(await deleteSecret(deps(secrets), { name: "stirling_api_key" })).toBe(true);
    expect(read("nouva")).toBe(before);
    expect(read("nix")).toBe(`[skills]\nenabled = ["x"]\n`);
    // A table the person wrote a comment under is theirs: it loses the name and stays.
    expect(read("nero")).toBe(`[security.exec_secrets]\n# what my commands are handed\n`);
    expect(reloads.sort()).toEqual(["nero", "nix", "nouva"]);
  });

  test("keep it while the environment still sets it: only the stored copy goes", async () => {
    const { secrets } = await inventory({ STIRLING_API_KEY: "from-the-deployment" });
    await secrets.set("stirling_api_key", "stored-copy-1");
    const { deps, read, reloads } = packs({ nouva: `[security.exec_secrets]\nstirling_api_key = ["*"]\n` });
    expect(await deleteSecret(deps(secrets), { name: "stirling_api_key" })).toBe(true);
    expect(read("nouva")).toBe(`[security.exec_secrets]\nstirling_api_key = ["*"]\n`);
    expect(reloads).toEqual([]);
  });
});
