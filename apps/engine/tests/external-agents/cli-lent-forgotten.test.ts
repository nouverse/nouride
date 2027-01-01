/**
 * What is kept to answer a conversation's lent calls goes with the conversation. A helper's is its turn's alone, so kept
 * on, each left its tool list and its bearer for as long as the daemon ran.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { LoadedAgent } from "@nouride/shared";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { clockDeps } from "./fixtures/clock.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "lent-forgotten-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "x", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: { FAKE_MODE: "script", FAKE_SCRIPT: "[]" }, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
  const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} }, mcpUrl: () => "http://127.0.0.1:1/mcp/agent" });
  services.push(service);
  const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" } }, persona: { identity: "" }, dir } as unknown as LoadedAgent;
  const req = (more: Partial<TurnRequest> = {}) => ({ agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: "count the files" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira", ...more }) as unknown as TurnRequest;
  const run = (more: Partial<TurnRequest> = {}) => service.runnerFor(agent, { ...clockDeps } as unknown as ExecutorDeps)!.run(req(more));
  /** How much is kept by conversation, over every table of it. */
  const kept = () => ["tokens", "byConversation", "named", "names", "lastLent", "foldedFor", "made"].map((table) => (service.lent as unknown as Record<string, { size: number }>)[table]!.size);
  return { service, req, run, kept };
}

describe("what is kept for a conversation's lent calls", () => {
  test("none of it after a hundred helpers", async () => {
    const t = setup();
    for (let i = 0; i < 100; i += 1) await t.run({ cliSession: `helper|${i}` });
    expect(t.kept()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  }, 30_000);

  test("a chat's goes with /new, though not from under a turn that is running", async () => {
    const t = setup();
    await t.run();
    expect(t.kept().some((size) => size > 0)).toBe(true);
    t.service.forgetSession("coder", "telegram:coder", "555");
    expect(t.kept()).toEqual([0, 0, 0, 0, 0, 0, 0]);

    const end = t.service.lend("coder", "telegram:coder|555", t.req(), { ...clockDeps } as unknown as ExecutorDeps);
    const bearer = t.service.lent.tokenFor("coder", "telegram:coder|555");
    t.service.forgetSession("coder", "telegram:coder", "555");
    expect(t.service.lent.resolve(bearer)).toEqual({ agentId: "coder", key: "telegram:coder|555" });
    end();
  });
});
