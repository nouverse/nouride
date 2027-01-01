/**
 * How a coding CLI's prompt ended reaches who asked for the work: out of requests or declined, an asker is not told it
 * was done. Every reason but `max_tokens` read as a finished answer, and once one prompt ran out of room, a whole
 * answer after it was still called cut.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { ChatMessage, LoadedAgent } from "@nouride/shared";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { outcomeOf } from "@/modules/pipeline/turn-shape.ts";
import { buildHandoff } from "@/modules/tools/handoff.ts";
import { clockDeps } from "./fixtures/clock.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A turn whose CLI's prompts end as `stops` says, each after saying "Now I will fix the tests."; `then`: a message that waits for the second. */
async function ran(stops: string, then?: string) {
  const dir = mkdtempSync(join(tmpdir(), "prompt-ended-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const said = [{ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Now I will fix the tests." } }];
  const env = { FAKE_MODE: "script", FAKE_SCRIPT: JSON.stringify(said), FAKE_STOPS: stops };
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "x", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
  const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
  services.push(service);
  const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" } }, persona: { identity: "" }, dir } as unknown as LoadedAgent;
  const waiting: ChatMessage[] = then ? [{ role: "user", content: then }] : [];
  const req = { agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: "fix the tests" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira", steer: () => waiting.shift() ?? null } as unknown as TurnRequest;
  const result = await service.runnerFor(agent, { ...clockDeps } as unknown as ExecutorDeps)!.run(req);
  return { result, handoff: buildHandoff({ agentId: "coder", startedAt: Date.now(), result }), outcome: outcomeOf(result, false) };
}

describe("how a coding CLI's prompt ended, told to who asked", () => {
  test("out of requests: incomplete, with the chat still given what it said", async () => {
    const { result, handoff } = await ran("max_turn_requests");
    expect(result.text).toBe("Now I will fix the tests.");
    expect(handoff).toMatchObject({ status: "incomplete", reason: "it reached its tool-call limit with work still to do" });
  });

  test("declined: failed, and a mission's turn counted as failed", async () => {
    const { result, handoff, outcome } = await ran("refusal");
    expect(result.text).toBe("Now I will fix the tests.");
    expect(handoff).toMatchObject({ status: "failed", reason: "the provider declined to answer, so this was not done" });
    expect(outcome).toMatchObject({ failed: true, error: "the provider declined to answer" });
  });

  test("a whole answer after a prompt that ran out of room is not called cut", async () => {
    const { result, handoff } = await ran("max_tokens,end_turn", "go on");
    expect(result.iterations).toBe(2);
    expect(result.stopReason).toBe("stop");
    expect(handoff.status).toBe("success");
  });
});
