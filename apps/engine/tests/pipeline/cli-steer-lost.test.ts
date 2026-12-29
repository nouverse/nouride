/**
 * A message sent to a working coding CLI, and a turn that then fails or is stopped. A CLI reads no history of Nouride's,
 * so one it did not take has to be the next turn's question; one it did take is in its session, and stays in the
 * conversation.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const FAKE = join(import.meta.dir, "../external-agents/fixtures/fake-cli.ts");
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** A turn at work on a CLI that answers a steer with `outcome` and then dies, or works on; then a message sent to it. */
async function atWork(outcome: "failed" | "startedNewTurn", dies: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "steer-lost-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const env = { FAKE_MODE: "steer", FAKE_STEER: outcome, ...(dies ? { FAKE_STEER_DIES: "1" } : {}), FAKE_STEER_WAIT_MS: "1500", FAKE_TOOL_MS: "200" };
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "x", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env, modes: { folder: "a", risky: "a", all: "a" }, instructionFile: "AGENTS.md" };
  const gateway = new FakeGateway();
  let service!: ExternalAgents;
  const bench: Bench = await pipelineBench({
    gateway,
    agentToml: '[llm]\nprovider = "test"\nmodel = "m"\n\n[external]\ncli = "fake"\n',
    deps: (made) => {
      service = new ExternalAgents({ rows: () => [row], workspaceDir: () => made.config.daemon.workspaceDir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
      mkdirSync(privateWorkspace(made.config.daemon.workspaceDir, "nouva"), { recursive: true });
      return { externalAgents: service };
    },
  });
  cleanups.push(bench.dispose, () => service.stopAll());
  bench.pipeline.attach();
  const turns = () => bench.turns.forChat("telegram:main", "chat-1");
  gateway.receive(envelope({ id: "m1", text: "release it", timestamp: Date.now() }));
  await eventually(() => turns().some((turn) => turn.steps.some((step) => step.text.includes("bun test"))), 10_000, "the CLI at work");
  gateway.receive(envelope({ id: "m2", text: "do not tag it yet", timestamp: Date.now() }));
  const history = () => bench.sessions.load({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" }).messages;
  return { bench, gateway, turns, history };
}

async function failsAfter(outcome: "failed" | "startedNewTurn") {
  const t = await atWork(outcome, true);
  await eventually(() => t.turns().some((turn) => turn.status === "failed"), 10_000, "the turn's failure");
  await t.bench.pipeline.idle();
  return t;
}

/** The turn that failed, oldest first however the record lists them. */
const failed = (t: Awaited<ReturnType<typeof failsAfter>>) => t.turns().find((turn) => turn.status === "failed")!;

describe("a message sent to a working coding CLI whose turn then fails", () => {
  test("one the CLI did not take is the next turn's question, and drawn once", async () => {
    const t = await failsAfter("failed");
    await eventually(() => t.gateway.sent.some((sent) => sent.text.startsWith("Done: ") && sent.text.includes("do not tag it yet")), 10_000, "the next turn's answer");
    await t.bench.pipeline.idle();
    expect(failed(t).steps.filter((step) => step.kind === "steer")).toEqual([]);
    expect(t.history().filter((message) => String(message.content).includes("do not tag it yet") && message.role === "user")).toHaveLength(1);
    expect(t.bench.inbox.open()).toEqual([]);
  }, 30_000);

  test("one the CLI took stays in the conversation, between the question and what it said", async () => {
    const t = await failsAfter("startedNewTurn");
    const kept = t.history().map((message) => `${message.role}: ${String(message.content)}`);
    const at = (words: string) => kept.findIndex((line) => line.includes(words));
    expect(at("release it")).toBeGreaterThanOrEqual(0);
    expect(at("do not tag it yet")).toBeGreaterThan(at("release it"));
    expect(at("Working.")).toBeGreaterThan(at("do not tag it yet"));
    expect(t.gateway.sent.some((sent) => sent.text.startsWith("Done: ") && sent.text.includes("do not tag it yet"))).toBe(false);
  }, 30_000);
});

describe("a message sent to a working coding CLI that did not take it, whose turn is then stopped", () => {
  test("is the next turn's question", async () => {
    const t = await atWork("failed", false);
    // Handed to the CLI, which will not have it: its prompt goes on.
    await eventually(() => !t.bench.inbox.open().some((row) => row.id.includes("m2")), 10_000, "the message handed over");
    expect(t.bench.pipeline.cancelTurnsInChat("telegram:main", "chat-1")).toBe(1);
    await eventually(() => t.gateway.sent.some((sent) => sent.text.startsWith("Done: ") && sent.text.includes("do not tag it yet")), 10_000, "the next turn's answer");
    await t.bench.pipeline.idle();
    expect(t.turns().map((turn) => turn.status).sort()).toEqual(["cancelled", "done"]);
    expect(t.history().filter((message) => String(message.content).includes("do not tag it yet") && message.role === "user")).toHaveLength(1);
    expect(t.bench.inbox.open()).toEqual([]);
  }, 30_000);
});
