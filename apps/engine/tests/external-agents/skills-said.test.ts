/**
 * What an agent on a coding CLI is told its skills are for, in the instruction file its CLI reads, where Nouride's
 * skills reach that CLI. The CLI lists them itself, each with when to open it, and a model reads that list for a task
 * that begins as a skill's: not when its own way has just failed. Codex, sent a link its own web tool could not open,
 * said the post could not be read, with the skill that reads such a link in its list. Against the fake CLI, started as
 * a real process.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { runAgentCommandsThrough } from "@nouride/runtime";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  runAgentCommandsThrough(null);
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const base: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "it is a test", versionArgs: ["--version"], env: { FAKE_MODE: "" }, instructionFile: "AGENTS.md" };

/** One agent on `row`, sent one message: what its CLI's instruction file says after it. */
async function instructed(row: CliRow): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "external-skills-said-"));
  dirs.push(dir);
  const folder = privateWorkspace(dir, "coder");
  mkdirSync(folder, { recursive: true });
  const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
  services.push(service);
  const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" }, tools: { enabled: [] } }, persona: { identity: "# IDENTITY\nCoder" }, skills: [], dir } as unknown as LoadedAgent;
  const req = { agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: "one" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira" } as unknown as TurnRequest;
  await service.runnerFor(agent, { onActivity: () => {} } as unknown as ExecutorDeps)!.run(req);
  return readFileSync(join(folder, "AGENTS.md"), "utf8");
}

describe("an agent on a coding CLI that Nouride's skills reach", () => {
  test("is told what they are for, and to read the one that covers it before it says something cannot be done", async () => {
    const written = await instructed({ ...base, profileEnv: "FAKE_HOME", skillsDir: "skills" });
    // The words that carry the rule: whose list it is, and what comes before giving up.
    expect(written).toContain("your own list of skills names each and says when to open it");
    expect(written).toContain("Before you tell the person that something cannot be opened, reached or done, read the skill that covers it and go its way first.");
  });

  test("is told nothing of skills where they do not reach its CLI: one that reads none of its own, or reads them from a HOME every agent shares", async () => {
    expect(await instructed({ ...base, profileEnv: "FAKE_HOME" })).not.toContain("Your skills are");
    // No profile folder, and no user of its own: its HOME is the daemon's, where nothing of one agent's is written.
    expect(await instructed({ ...base, skillsDir: ".fake/skills" })).not.toContain("Your skills are");
  });
});

describe("a skill of Nouride's whose name the CLI's skills folder already has", () => {
  test("is said to the turn that found it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "external-skills-said-"));
    dirs.push(dir);
    const folder = privateWorkspace(dir, "coder");
    mkdirSync(join(folder, ".cli", "fake", "default", "skills", "deploy"), { recursive: true });
    mkdirSync(join(dir, "pool", "deploy"), { recursive: true });
    writeFileSync(join(dir, "pool", "deploy", "SKILL.md"), "---\nname: deploy\n---\nDo deploy.\n");
    const service = new ExternalAgents({ rows: () => [{ ...base, profileEnv: "FAKE_HOME", skillsDir: "skills" }], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
    services.push(service);
    const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" }, tools: { enabled: [] } }, persona: { identity: "# IDENTITY\nCoder" }, skills: [{ name: "deploy", description: "deploy", path: join(dir, "pool", "deploy", "SKILL.md") }], dir } as unknown as LoadedAgent;
    const req = { agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: "one" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira" } as unknown as TurnRequest;
    const notes: string[] = [];
    await service.runnerFor(agent, { onActivity: (_kind: string, text: string) => notes.push(text) } as unknown as ExecutorDeps)!.run(req);
    expect(notes).toContain("did not give Fake CLI the skills deploy: its skills folder has its own of the same name");
  });
});
