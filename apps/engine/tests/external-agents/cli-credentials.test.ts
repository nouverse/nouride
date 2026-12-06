/**
 * What an agent on a coding CLI is told of the credentials kept for its commands, and of Nouride's `exec` beside its own
 * shell. An agent moved from a model to a coding CLI kept `cloudflare_api_key = ["curl", "wrangler"]` in its pack: its
 * CLI's shell starts with the credentials kept for every command and no other, so `$CLOUDFLARE_API_KEY` was empty there,
 * nothing lent handed it one, and nothing told it either. It tried other ways to the same service for an hour, then
 * asked for a key that was already kept.
 *
 * The words carry the rule, so they are asserted: which variables its own shell has, which only Nouride's `exec` hands
 * to a command, and what a person changes where it holds no `exec`. Told once a session and again when the pack's
 * bindings change, against the fake CLI, started as a real process, which answers a prompt with the prompt it was given.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { ExecSecret, LoadedAgent } from "@nouride/shared";
import type { CliConnection } from "@/modules/external-agents/connection.ts";
import { credentialsSaid, outOfReach } from "@/modules/external-agents/credentials.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { besideItsOwn, writeInstruction } from "@/modules/external-agents/instruction.ts";
import { untold } from "@/modules/external-agents/situation.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { setSecretFields } from "@/modules/tools/exec-secrets.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const ARGV = ["claude-agent-acp"];
const EVERY: ExecSecret = { name: "github_token", commands: ["*"] };
const NAMED: ExecSecret = { name: "cloudflare_api_key", commands: ["curl", "wrangler"] };
const HEAD = "[Nouride: the credentials kept for your commands, said again only when it changes]";

const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  setSecretFields(() => undefined);
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the credentials an agent on a coding CLI is told of", () => {
  test("one kept for every command is in its own shell; one kept for some is handed by Nouride's `exec` alone", () => {
    const said = credentialsSaid({ bindings: [EVERY, NAMED], argv: ARGV, exec: true, asks: true });
    expect(said).toContain("- In your own shell, as environment variables: $GITHUB_TOKEN.");
    expect(said).toContain("- Not in your own shell, where each of these is empty: $CLOUDFLARE_API_KEY (only `curl`, `wrangler`).");
    expect(said).toContain("An empty one is not a missing credential.");
    expect(said).toContain("Nouride's `exec` tool (the `nouride` MCP server's) hands each to the command it is kept for: run that command with it, the variable by name inside the command.");
    expect(said).toContain("Every part of the command line has to be one of those commands, so anything chained to it gets none, and such a command asks a person before it runs.");
    expect(said).toContain("- Their values are never shown to you: use one by its name, and never print it.");
    // In its shell or through `exec`, never both: the one kept for every command is not named as `exec`'s alone.
    expect(said.split("\n")[1]).not.toContain("$GITHUB_TOKEN");
    // Three lines and no more: with `exec` in hand none of them is said to be out of its reach.
    expect(said.split("\n")).toHaveLength(3);
    expect(said).not.toContain("out of your reach");
  });

  test("on the level that answers a credential leaving by itself, nothing is said of asking", () => {
    const said = credentialsSaid({ bindings: [NAMED], argv: ARGV, exec: true, asks: false });
    expect(said).toContain("so anything chained to it gets none.");
    expect(said).not.toContain("asks a person");
  });

  test("without `exec`, one kept for some commands is out of its reach: it says what stops it, and does not ask for the key again", () => {
    const said = credentialsSaid({ bindings: [EVERY, NAMED], argv: ARGV, exec: false, asks: true });
    expect(said).toContain("- In your own shell, as environment variables: $GITHUB_TOKEN.");
    expect(said).toContain("- Kept for some commands only, and out of your reach: $CLOUDFLARE_API_KEY (only `curl`, `wrangler`).");
    expect(said).toContain("Your own shell is not handed these, and Nouride's `exec`, the one tool that hands each to its command, is not on for you.");
    expect(said).toContain("Do not ask the person for one again: it is kept. Tell them what stops you: `exec` is turned on for you on your Tools tab in the dashboard.");
    expect(said).not.toContain("run that command with it");
  });

  test("what is said about a credential goes with its name, as a model's prompt has it", () => {
    setSecretFields((name) => (name === "cloudflare_api_key" ? { site: "dash.cloudflare.com", account: "nouverse" } : undefined));
    const said = credentialsSaid({ bindings: [NAMED], argv: ARGV, exec: true, asks: true });
    expect(said).toContain("$CLOUDFLARE_API_KEY (only `curl`, `wrangler`; site: dash.cloudflare.com, account: nouverse)");
  });

  test("its own shell is read by the command its CLI is started as: a credential kept for that command is in it", () => {
    const said = credentialsSaid({ bindings: [{ name: "cli_key", commands: ["claude-agent-acp"] }, NAMED], argv: ARGV, exec: true, asks: true });
    expect(said).toContain("- In your own shell, as environment variables: $CLI_KEY.");
    expect(said).toContain("where each of these is empty: $CLOUDFLARE_API_KEY");
  });

  test("a pack that keeps none says nothing; one that keeps only what its shell has says no word of `exec`", () => {
    expect(credentialsSaid({ bindings: [], argv: ARGV, exec: true, asks: true })).toBe("");
    const said = credentialsSaid({ bindings: [EVERY], argv: ARGV, exec: true, asks: true });
    expect(said).toBe("- In your own shell, as environment variables: $GITHUB_TOKEN.\n- Their values are never shown to you: use one by its name, and never print it.");
  });
});

describe("the credentials nothing hands an agent", () => {
  const agent = (enabled: string[], external = true) =>
    ({ config: { id: "nouva", execSecrets: [EVERY, NAMED], tools: { enabled }, ...(external ? { external: { cli: "grok" } } : {}) } }) as unknown as LoadedAgent;

  test("on a coding CLI with `exec` off: the ones kept for some commands", () => {
    expect(outOfReach(agent(["read", "web_fetch"]), ARGV)).toEqual([NAMED]);
    // Where the install does not know its CLI, only what is kept for every command counts as in its shell.
    expect(outOfReach(agent(["read"]), null)).toEqual([NAMED]);
  });

  test("none with `exec` on, and none for an agent on a model, whose `exec` is how its commands run at all", () => {
    expect(outOfReach(agent(["read", "exec"]), ARGV)).toEqual([]);
    expect(outOfReach(agent(["read"], false), ARGV)).toEqual([]);
  });
});

describe("the line on Nouride's shell beside its own", () => {
  test("says its own tools stay first, and what each of Nouride's does that its own cannot", () => {
    const line = besideItsOwn({ exec: true, session: true, search: true })!;
    expect(line).toStartWith("Your own shell, file and web tools stay the ones for everyday work, where a file below names `exec`, `read`, `write`, `edit` or `web_fetch` too.");
    expect(line).toContain("Nouride's of those names, on the `nouride` MCP server beside yours, are for what yours cannot do:");
    expect(line).toContain("`exec` runs a command that needs a credential kept for it by name or sent in chat (a `$TMP_SECRET_…` handle), neither of which your own shell is handed, and starts a job or a service that outlives your turn and tells you when it ends (`background`, `service`)");
    expect(line).toContain("`session` holds a program that asks something back");
    expect(line).toContain("`web_search` asks the search service this install is set up with");
    expect(line).toEndWith("Each follows Nouride's approval level, so one may ask a person before it runs.");
  });

  test("names only what the turn holds, and is not there where it holds none of them", () => {
    const line = besideItsOwn({ exec: false, session: false, search: true })!;
    expect(line).toContain("`web_search` asks");
    expect(line).not.toContain("`exec` runs");
    expect(line).not.toContain("`session` holds");
    expect(besideItsOwn({ exec: false, session: false, search: false })).toBeNull();
  });

  test("is in the file its CLI reads where the turn holds `exec`, and no part of what a session is compared by", async () => {
    const folder = mkdtempSync(join(tmpdir(), "cli-credentials-"));
    dirs.push(folder);
    const agent = { config: { displayName: "Coder" }, persona: { identity: "# IDENTITY" } } as unknown as LoadedAgent;
    const cli = { row: { name: "Claude Code", instructionFile: "CLAUDE.md" }, launch: {} } as unknown as CliConnection;
    const without = await writeInstruction(agent, cli, folder);
    expect(readFileSync(join(folder, "CLAUDE.md"), "utf8")).not.toContain("Your own shell, file and web tools stay");
    const withExec = await writeInstruction(agent, cli, folder, { exec: true });
    const written = readFileSync(join(folder, "CLAUDE.md"), "utf8");
    expect(written).toContain("`exec` runs a command that needs a credential kept for it by name or sent in chat");
    // The base line stands as it was: it is part of what a session is compared by, and a change there lets every one go.
    expect(written).toContain("Where the files below name a tool you do not have (`exec`, `read`, `write`, `edit`, `web_fetch`), use your own that does it.");
    // A tool switched on its Tools tab is no change of who it is: the conversation's session is kept.
    expect(withExec).toBe(without);
  });
});

describe("in a session's first prompt", () => {
  test("`untold` says the credentials under a note of their own, and not again while they stand", () => {
    const base = { who: "", recall: "", writing: "", agents: "" };
    const now = { ...base, credentials: "- In your own shell, as environment variables: $GITHUB_TOKEN." };
    expect(untold(now, undefined)).toBe(`${HEAD}\n- In your own shell, as environment variables: $GITHUB_TOKEN.\n\n`);
    expect(untold(now, now)).toBe("");
    // A session kept by a build before the line is told at its next turn.
    expect(untold(now, base)).toContain(HEAD);
    expect(untold({ ...base, credentials: "" }, now)).toBe("");
  });

  /** One agent on the fake CLI, its pack's bindings and tools changed between turns, and what each prompt was. */
  function setup(bindings: ExecSecret[], tools: string[]) {
    const dir = mkdtempSync(join(tmpdir(), "cli-credentials-"));
    dirs.push(dir);
    mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
    const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "it is a test", versionArgs: ["--version"], env: { FAKE_MODE: "" }, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
    const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
    services.push(service);
    const pack = { execSecrets: bindings, tools };
    const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" }, get execSecrets() { return pack.execSecrets; } }, persona: { identity: "# IDENTITY\nCoder" }, dir } as unknown as LoadedAgent;
    const prompted = async (text: string, level = "careful", extra: Partial<TurnRequest> = {}): Promise<string> => {
      const definitions = pack.tools.map((name) => ({ name, description: name, parameters: { type: "object", properties: {} } }));
      const req = { agent, toolset: { definitions, get: () => undefined }, history: [], userMessage: { role: "user", content: text }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira", ...extra } as unknown as TurnRequest;
      return (await service.runnerFor(agent, { onActivity: () => {}, approvalLevel: () => level } as unknown as ExecutorDeps)!.run(req)).text;
    };
    return { pack, prompted, file: () => readFileSync(join(privateWorkspace(dir, "coder"), "AGENTS.md"), "utf8") };
  }

  test("the agent is told where each credential is, once a session, and again when its pack's bindings change", async () => {
    const { pack, prompted } = setup([EVERY, NAMED], ["exec"]);
    const first = await prompted("one");
    expect(first).toContain(`${HEAD}\n- In your own shell, as environment variables: $GITHUB_TOKEN.\n- Not in your own shell, where each of these is empty: $CLOUDFLARE_API_KEY (only \`curl\`, \`wrangler\`).`);
    expect(first).toContain("Nouride's `exec` tool (the `nouride` MCP server's) hands each to the command it is kept for");
    // After who is here, before the message itself.
    expect(first.indexOf(HEAD)).toBeGreaterThan(first.indexOf("[Nouride: who is here"));
    expect(first.indexOf(HEAD)).toBeLessThan(first.indexOf("[telegram"));
    expect(await prompted("two")).not.toContain(HEAD);
    // A credential bound since: said again, as what changed.
    pack.execSecrets = [EVERY, NAMED, { name: "npm_token", commands: ["npm publish"] }];
    expect(await prompted("three")).toContain("$NPM_TOKEN (only `npm publish`)");
  });

  test("a turn that holds no `exec` is told the credential is out of its reach; switched on, it is told the way", async () => {
    const { pack, prompted } = setup([NAMED], ["read"]);
    const first = await prompted("one");
    expect(first).toContain("- Kept for some commands only, and out of your reach: $CLOUDFLARE_API_KEY (only `curl`, `wrangler`).");
    expect(first).not.toContain("run that command with it");
    pack.tools = ["read", "exec"];
    expect(await prompted("two")).toContain("Nouride's `exec` tool (the `nouride` MCP server's) hands each to the command it is kept for");
  });

  test("a turn the daemon started, a scheduled job's, is told them as a person's is: its command is handed the same ones", async () => {
    // Nobody is speaking, so who is here stands as the session was told it. The credentials are the pack's.
    const job = await setup([NAMED], ["exec"]).prompted("the job's run", "careful", { systemEvent: true });
    expect(job).toContain(`${HEAD}\n- Not in your own shell, where each of these is empty: $CLOUDFLARE_API_KEY (only \`curl\`, \`wrangler\`).`);
  });

  test("its own shell is read by the command its CLI is started as: one kept for that program is said to be in it", async () => {
    // The fake CLI is started as this test's own runtime, by its path: a binding names the program, wherever it is.
    const own: ExecSecret = { name: "cli_key", commands: [basename(process.execPath)] };
    const first = await setup([own, NAMED], ["exec"]).prompted("one");
    expect(first).toContain(`${HEAD}\n- In your own shell, as environment variables: $CLI_KEY.\n- Not in your own shell, where each of these is empty: $CLOUDFLARE_API_KEY`);
  });

  test("the file its CLI reads names each of Nouride's shell tools the turn holds beside its own, and none where it holds none", async () => {
    const all = setup([], ["exec", "session", "web_search"]);
    await all.prompted("one");
    expect(all.file()).toContain("`exec` runs a command that needs a credential kept for it by name or sent in chat");
    expect(all.file()).toContain("`session` holds a program that asks something back");
    expect(all.file()).toContain("`web_search` asks the search service this install is set up with");
    const one = setup([], ["exec"]);
    await one.prompted("one");
    expect(one.file()).toContain("`exec` runs a command that needs a credential kept for it");
    expect(one.file()).not.toContain("`session` holds a program");
    expect(one.file()).not.toContain("`web_search` asks the search service");
    const none = setup([], ["read"]);
    await none.prompted("one");
    expect(none.file()).toContain("You are Coder, an agent in Nouride");
    expect(none.file()).not.toContain("Your own shell, file and web tools stay");
  });

  test("an agent whose pack keeps no credential is told nothing of them", async () => {
    expect(await setup([], ["exec"]).prompted("one")).not.toContain("credentials kept for your commands");
  });

  test("on the level that answers a credential leaving by itself, it is not told its command asks", async () => {
    expect(await setup([NAMED], ["exec"]).prompted("one", "trusted")).not.toContain("asks a person before it runs");
  });
});
