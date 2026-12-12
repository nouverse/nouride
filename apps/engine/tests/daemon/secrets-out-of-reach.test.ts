/**
 * A credential kept for some commands, for an agent on a coding CLI with `exec` off: said at a start. Its CLI's own
 * shell starts with the credentials kept for every command and no other, and Nouride's `exec` is what hands one to its
 * command. The pack read as set up, the Secrets page listed the agent as needing the key, and the agent met an empty
 * variable and asked for a key already kept.
 *
 * And a pack's `blocked` patterns on such an agent, said the same way: they hold a command run with Nouride's `exec`,
 * and none the CLI runs in its own shell.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { addLogSink, type GlobalConfig } from "@nouride/shared";
import { groupAdvisories, readAdvisories } from "@/boot/advisories.ts";
import { packSecrets } from "@/boot/pack-secrets.ts";
import { runPreflightChecks } from "@/boot/preflight.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { secretInventory } from "@/modules/config/settings/secrets.ts";
import type { SettingsDeps } from "@/modules/config/settings/types.ts";
import { stateRows } from "../helpers.ts";

let root: string;
let config: GlobalConfig;

function pack(id: string, toml: string): void {
  mkdirSync(join(root, "agents", id), { recursive: true });
  writeFileSync(join(root, "agents", id, "IDENTITY.md"), `${id}\n`);
  writeFileSync(join(root, "agents", id, "config.toml"), toml);
}

const BOUND = '\n[security.exec_secrets]\ncloudflare_api_key = ["curl", "wrangler"]\ngithub_token = ["*"]\n';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nouride-secrets-out-of-reach-"));
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = join(root, "data");
  config.daemon.agentsDir = join(root, "agents");
  config.daemon.workspaceDir = join(root, "workspace");
  config.providers = {};
  config.gateways = [];
  mkdirSync(config.daemon.dataDir, { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const loaded = () => AgentRegistry.create({ agentsDir: config.daemon.agentsDir, llmDefaults: { ...DEFAULT_CONFIG.llm.defaults, provider: "p", model: "m" }, knownClis: ["codex", "claude-code", "grok"] });

/** What `nouride doctor` and the dashboard's Overview list of the last start, as they read it. */
let listed: ReturnType<typeof groupAdvisories> = [];

/** What a start says of these packs, at warn: each message that names `about`, with its hint. */
async function said(about = "exec_secrets"): Promise<{ message: string; hint?: unknown }[]> {
  const agents = await loaded();
  const lines: { message: string; hint?: unknown }[] = [];
  addLogSink((entry) => {
    if (entry.level === "warn") lines.push({ message: entry.message, hint: (entry.data as { hint?: unknown } | undefined)?.hint });
  });
  const state = stateRows();
  runPreflightChecks({ config, registry: agents, providers: { available: () => [] } as never, credentialsDir: join(root, ".credentials"), state });
  listed = groupAdvisories(readAdvisories(state.get("advisories"))).filter((line) => line.message.includes(about));
  return lines.filter((line) => line.message.includes(about));
}

describe("a start with a credential no command of its agent is handed", () => {
  test("an agent on a coding CLI with `exec` off: said, by its file and the secret's name, with what turns it on", async () => {
    pack("nouva", `[agent]\ndisplay_name = "Nouva"\n\n[tools]\nenabled = ["read", "web_fetch"]\n\n[external]\ncli = "grok"\n${BOUND}`);
    expect(await said()).toEqual([
      {
        message: "agents/nouva/config.toml [security.exec_secrets] cloudflare_api_key is kept for `curl`, `wrangler` alone, and nouva runs on a coding CLI with `exec` off: no command of its is handed it",
        hint: "turn `exec` on for it (its Tools tab, or [tools] enabled): Nouride's `exec` hands the secret to those commands",
      },
    ]);
    // Kept for `nouride doctor` and the dashboard's Overview, which list what the last start said, by its agent.
    expect(listed).toEqual([expect.objectContaining({ message: expect.stringContaining("cloudflare_api_key is kept for `curl`, `wrangler` alone"), agents: ["nouva"], hint: expect.stringContaining("turn `exec` on for it") })]);
  });

  test("a pack that says nothing of its tools holds no `exec` either: said of it too", async () => {
    pack("kuro", `[agent]\ndisplay_name = "Kuro"\n\n[external]\ncli = "grok"\n${BOUND}`);
    expect((await said()).map((line) => line.message)).toEqual([expect.stringContaining("agents/kuro/config.toml [security.exec_secrets] cloudflare_api_key is kept for")]);
  });

  test("nothing with `exec` on, and nothing for an agent on a model", async () => {
    pack("nix", `[agent]\ndisplay_name = "Nix"\n\n[tools]\nenabled = ["read", "exec"]\n\n[external]\ncli = "claude-code"\n${BOUND}`);
    pack("nova", `[agent]\ndisplay_name = "Nova"\n\n[tools]\nenabled = ["read"]\n${BOUND}`);
    expect(await said()).toEqual([]);
  });

  test("nothing for one whose credentials are all kept for every command: its CLI's own shell has them", async () => {
    pack("codex", '[agent]\ndisplay_name = "Codex"\n\n[external]\ncli = "codex"\n\n[security.exec_secrets]\ngithub_token = ["*"]\n');
    expect(await said()).toEqual([]);
  });
});

describe("a start with a pack's `blocked` patterns on a coding CLI", () => {
  const BLOCKED = (patterns: string) => `\n[tools]\nenabled = ["read", "exec"]\nblocked = ${patterns}\n`;

  test("said by its file, with what the patterns hold and what holds its CLI's own shell", async () => {
    pack("nouva", `[agent]\ndisplay_name = "Nouva"\n${BLOCKED('["rm -rf", "git push --force"]')}\n[external]\ncli = "grok"\n`);
    expect(await said("[tools] blocked")).toEqual([
      {
        message: "agents/nouva/config.toml [tools] blocked holds 2 patterns, and nouva runs on a coding CLI: what is blocked there is a command run with Nouride's `exec`, never one its CLI runs in its own shell",
        hint: "its CLI's own shell is held by the agent's approval level, as the CLI's own mode, and by the user it runs as",
      },
    ]);
    expect(listed.map((line) => line.agents)).toEqual([["nouva"]]);
  });

  test("one pattern is said as one; an agent on a model, whose every command the patterns hold, is said nothing", async () => {
    pack("kuro", `[agent]\ndisplay_name = "Kuro"\n${BLOCKED('["rm -rf"]')}\n[external]\ncli = "codex"\n`);
    pack("nova", `[agent]\ndisplay_name = "Nova"\n${BLOCKED('["rm -rf"]')}`);
    expect((await said("[tools] blocked")).map((line) => line.message)).toEqual([expect.stringContaining("agents/kuro/config.toml [tools] blocked holds a pattern, and kuro runs on a coding CLI")]);
  });

  test("nothing for an agent on a coding CLI that blocks none", async () => {
    pack("nix", '[agent]\ndisplay_name = "Nix"\n\n[tools]\nenabled = ["read", "exec"]\n\n[external]\ncli = "claude-code"\n');
    expect(await said("[tools] blocked")).toEqual([]);
  });
});

describe("a credential kept for the program its CLI is started as", () => {
  // Its CLI's process is handed what is kept for that command (`launchFor`), so its own shell has it: nothing to say.
  const OWN = '[agent]\ndisplay_name = "Nouva"\n\n[tools]\nenabled = ["read"]\n\n[external]\ncli = "grok"\n\n[security.exec_secrets]\nxai_api_key = ["grok"]\n';

  test("is not said at a start, and not on the Secrets page's list", async () => {
    pack("nouva", OWN);
    expect(await said()).toEqual([]);
    expect(packSecrets(await loaded(), config)[0]).toMatchObject({ secrets: ["xai_api_key"], outOfReach: [], onCli: true });
  });
});

describe("the Secrets page's list, from the packs as they are loaded", () => {
  const store = { inventory: () => [], origin: () => "store", describe: () => null };
  const listed = async () => {
    const agents = await loaded();
    return secretInventory({ config, secrets: store, packs: () => packSecrets(agents, config) } as unknown as SettingsDeps);
  };

  test("a credential no command of its agent is handed carries that agent's name; one its CLI's shell has does not", async () => {
    pack("nouva", `[agent]\ndisplay_name = "Nouva"\n\n[tools]\nenabled = ["read"]\n\n[external]\ncli = "grok"\n${BOUND}`);
    pack("nix", `[agent]\ndisplay_name = "Nix"\n\n[tools]\nenabled = ["read", "exec"]\n\n[external]\ncli = "claude-code"\n${BOUND}`);
    const entries = await listed();
    expect(entries.find((entry) => entry.name === "cloudflare_api_key")).toMatchObject({ usedBy: ["agent nix's commands", "agent nouva's commands"], notHandedTo: ["nouva"] });
    expect(entries.find((entry) => entry.name === "github_token")).not.toHaveProperty("notHandedTo");
  });

  test("each pack is listed with its file and its secrets, as deleting one reads them", async () => {
    pack("nova", `[agent]\ndisplay_name = "Nova"\n\n[tools]\nenabled = ["read"]\n${BOUND}`);
    const [only] = packSecrets(await loaded(), config);
    expect(only).toMatchObject({ agentId: "nova", configPath: join(config.daemon.agentsDir, "nova", "config.toml"), secrets: ["cloudflare_api_key", "github_token"], outOfReach: [], onCli: false });
  });

  test("each secret says the agents it is given to and their commands, as the page gives and takes them", async () => {
    pack("nouva", `[agent]\ndisplay_name = "Nouva"\n\n[tools]\nenabled = ["read"]\n${BOUND}`);
    pack("nix", `[agent]\ndisplay_name = "Nix"\n\n[tools]\nenabled = ["read", "exec"]\n\n[security.exec_secrets]\ngithub_token = ["gh", "git"]\n`);
    const entries = await listed();
    expect(entries.find((entry) => entry.name === "cloudflare_api_key")?.givenTo).toEqual([{ agent: "nouva", commands: ["curl", "wrangler"] }]);
    expect(entries.find((entry) => entry.name === "github_token")?.givenTo).toEqual(
      expect.arrayContaining([{ agent: "nouva", commands: ["*"] }, { agent: "nix", commands: ["gh", "git"] }]),
    );
    expect(entries.find((entry) => entry.name === "github_token")?.givenTo).toHaveLength(2);
  });
});
