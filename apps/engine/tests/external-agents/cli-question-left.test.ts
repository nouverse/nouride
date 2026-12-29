/**
 * A permission question whose CLI is gone, with the real approval gate. Only the turn's stop withdrew it, so a CLI that
 * died left its turn waiting on nothing: an Allow was taken for a call nobody would run.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { LoadedAgent } from "@nouride/shared";
import { openAndMigrate } from "@/db/index.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { eventually } from "../wait.ts";
import { clockDeps } from "./fixtures/clock.ts";
import { stderrSaid } from "./fixtures/stderr.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** An agent on the fake CLI behind the real gate, and what was answered with nobody waiting. */
async function setup(env: Record<string, string>, more: Partial<CliRow> = {}, heldQuietMs?: number) {
  const dir = mkdtempSync(join(tmpdir(), "question-left-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const db = await openAndMigrate(join(dir, "test.db"));
  const late: string[] = [];
  const gate = new SqliteApprovalGate({ db, timeoutMs: 60_000, onRequest: () => {}, onLateAnswer: (_request, decision) => void late.push(decision) });
  cleanups.push(() => (gate.shutDown(), db.close()));
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "x", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md", ...more };
  const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} }, ...(heldQuietMs !== undefined ? { heldQuietMs } : {}) });
  services.push(service);
  const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake", permissions: "risky" } }, persona: { identity: "" }, dir } as unknown as LoadedAgent;
  const req = { agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: "push it" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira" } as unknown as TurnRequest;
  const run = () => service.runnerFor(agent, { ...clockDeps, approvals: gate } as unknown as ExecutorDeps)!.run(req);
  const asked = async () => {
    await eventually(() => gate.pending("coder").length === 1, 5_000, "the question");
    return gate.pending("coder")[0]!.id;
  };
  return { service, agent, gate, late, run, asked };
}

describe("a permission question left by a CLI that died", () => {
  test("nothing waits on it: its Allow wakes the agent, as one asked by a stopped turn does", async () => {
    const t = await setup({});
    const failed = t.run().then(() => "answered", () => "failed");
    const id = await t.asked();
    await t.service.stop("coder");
    expect(await failed).toBe("failed");

    expect(t.gate.resolve(id, "allow-once", "555")).toBe(true);
    expect(t.late).toEqual(["allow-once"]);
  });

  test("not one a helper asks after its turn ended: that CLI still waits, and is answered", async () => {
    const t = await setup({ FAKE_MODE: "held", FAKE_HELPER_ASKS: "1", FAKE_HELPER_MS: "400" }, { helper: { meta: "fake", parent: "startedBy" }, ended: { usage: "cost" } }, 100);
    expect((await t.run()).text).toContain("Started.");
    const id = await t.asked();

    expect(t.gate.resolve(id, "allow-once", "555")).toBe(true);
    expect(await stderrSaid(await t.service.connection(t.agent), (line) => line.startsWith("helper-asked:"), 1)).toEqual(["helper-asked:selected"]);
    expect(t.late).toEqual([]);
  });

  test("a helper's too, once the CLI dies with its prompt still unanswered", async () => {
    const t = await setup({ FAKE_MODE: "held", FAKE_HELPER_ASKS: "1", FAKE_HELPER_MS: "400" }, { helper: { meta: "fake", parent: "startedBy" }, ended: { usage: "cost" } }, 100);
    await t.run();
    const id = await t.asked();
    const cli = await t.service.connection(t.agent);
    await cli.close("it died");
    await eventually(() => cli.closed !== null, 5_000, "the CLI's end");

    expect(t.gate.resolve(id, "allow-once", "555")).toBe(true);
    expect(t.late).toEqual(["allow-once"]);
  });
});
