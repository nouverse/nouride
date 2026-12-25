/**
 * What an agent is told where its coding CLI runs commands in a sandbox of its own: what the sandbox withholds, and how
 * one command is given it. Codex read that a helper's command had no network and told the person the link could not be
 * read, having never asked for the network, in three asks of five in the dev sandbox: its sandbox was its own to know,
 * that asking is wanted of it was not. Told once a session and again when the agent's level changes, as who is here is.
 * Against the fake CLI, started as a real process, which answers a prompt with the prompt it was given.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { runAgentCommandsThrough } from "@nouride/runtime";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ScannedCli } from "@/modules/external-agents/scan.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const SAID = "Your commands run in a sandbox here: no network. Run one again asking for more, before you say it cannot be done.";
const NOTE = `[Nouride: how your commands run on this level, said again only when it changes]\n${SAID}\n\n`;
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  runAgentCommandsThrough(null);
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A CLI whose commands run in its own sandbox on two levels, and which says so. */
const row: CliRow = {
  id: "fake",
  name: "Fake CLI",
  command: process.execPath,
  args: [FAKE],
  install: "it is a test",
  versionArgs: ["--version"],
  profileEnv: "FAKE_HOME",
  env: { FAKE_MODE: "" },
  modes: { folder: "yolo", risky: "default", all: "default" },
  instructionFile: "AGENTS.md",
  ownSandbox: ["risky", "all"],
  ownSandboxSays: SAID,
};

/** One agent on that CLI, on a level, and what its CLI was prompted with for each message. */
function setup(permissions: "folder" | "risky" | "all", scan?: (scanned: CliRow) => Promise<ScannedCli>) {
  // Agents with their own users: a pack's level is the one its CLI runs on.
  runAgentCommandsThrough({ prefix: () => ["env"], put: () => [], putUnder: () => [], getUnder: () => [] });
  const dir = mkdtempSync(join(tmpdir(), "external-sandbox-said-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} }, ...(scan ? { scan } : {}) });
  services.push(service);
  const external: { cli: string; permissions: string } = { cli: "fake", permissions };
  const agent = { config: { id: "coder", displayName: "Coder", external, workspaceRoots: [], workspaceReadOnlyRoots: [] }, persona: { identity: "# IDENTITY\nCoder" }, dir } as unknown as LoadedAgent;
  const prompted = async (text: string, holds?: string): Promise<string> => {
    const req = { agent, workspaceDir: join(dir, "shared"), toolset: { definitions: holds ? [{ name: holds, description: "", parameters: {} }] : [], get: () => undefined }, history: [], userMessage: { role: "user", content: text }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira" } as unknown as TurnRequest;
    return (await service.runnerFor(agent, { onActivity: () => {} } as unknown as ExecutorDeps)!.run(req)).text;
  };
  /** What its CLI reads of Nouride's as a session opens. */
  const instructions = (): string => readFileSync(join(privateWorkspace(dir, "coder"), "AGENTS.md"), "utf8");
  return { external, prompted, instructions, dir };
}

describe("a coding CLI that runs commands in a sandbox of its own", () => {
  test("is told what it withholds and how to ask, once a session, and again when the agent's level changes", async () => {
    const { external, prompted } = setup("risky");
    const first = await prompted("one");
    expect(first).toContain(NOTE);
    // After who is here, before the message itself.
    expect(first.indexOf(NOTE)).toBeGreaterThan(first.indexOf("[Nouride: who is here"));
    expect(first.indexOf(NOTE)).toBeLessThan(first.indexOf("[telegram"));
    expect(await prompted("two")).not.toContain("how your commands run");
    // Free in its folder: its commands run in no sandbox, and nothing is said of one.
    external.permissions = "folder";
    expect(await prompted("three")).not.toContain("how your commands run");
    // Back on a level with the sandbox: said again, as what changed.
    external.permissions = "all";
    expect(await prompted("four")).toContain(NOTE);
  });

  test("is told nothing of it on a level without it, and is told on a host read as refusing the sandbox, where its mode stays in it", async () => {
    expect(await setup("folder").prompted("one")).not.toContain("how your commands run");
    // The dev sandbox's host: the scan's own try at a namespace was refused, Codex's sandbox was let make one, each
    // command ran in it with no network, and nothing was said. The row has no mode outside the sandbox to move to.
    const scan = async (scanned: CliRow): Promise<ScannedCli> => ({ id: scanned.id, name: scanned.name, command: scanned.command, install: "", login: false, installed: true, sandboxRefused: { presets: ["risky", "all"], said: "unshare: write failed /proc/self/uid_map: Operation not permitted" } });
    expect(await setup("risky", scan).prompted("one")).toContain(NOTE);
  });

  test("is told which folders are its own, the one every agent shares among them, where it can ask for another", async () => {
    // Codex was told of its own folder alone, took the shared one for somebody else's, asked for it and was refused.
    const lent = setup("risky");
    // Its file written as Nouride's own user, where the test reads it.
    runAgentCommandsThrough(null);
    await lent.prompted("one", "folder");
    expect(lent.instructions()).toContain(`Your folders: your own, ${privateWorkspace(lent.dir, "coder")}, and ${join(lent.dir, "shared")} (every agent's, read and write). A folder outside these you need is asked for with \`folder\``);
    const without = setup("risky");
    runAgentCommandsThrough(null);
    await without.prompted("one");
    expect(without.instructions()).not.toContain("Your folders:");
  });
});
