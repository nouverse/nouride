/**
 * An update or an uninstall while a CLI is starting: it is one that works, so the hold says to wait. Counted by the
 * processes that ran, a cold start was missed, and its turn was prompted while the CLI's files were being replaced.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { LoadedAgent } from "@nouride/shared";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { eventually } from "../wait.ts";
import { clockDeps } from "./fixtures/clock.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "update-starting-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const gate = join(dir, "gate");
  writeFileSync(`${gate}.shut`, "");
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "x", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: { FAKE_MODE: "script", FAKE_SCRIPT: "[]", FAKE_START_GATE: gate }, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
  const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
  services.push(service);
  const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" } }, persona: { identity: "" }, dir } as unknown as LoadedAgent;
  const run = () => service.runnerFor(agent, { ...clockDeps } as unknown as ExecutorDeps)!.run({ agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: "hello" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira" } as unknown as TurnRequest);
  const starts = () => eventually(() => existsSync(`${gate}.waiting`), 5_000, "the CLI's start");
  return { service, agent, run, starts, open: () => writeFileSync(gate, "") };
}

describe("an update's hold while a CLI is starting", () => {
  test("for a turn: it waits, and for as long as that turn holds the CLI", async () => {
    const t = setup();
    const turn = t.run();
    await t.starts();
    expect(await t.service.updates.hold("fake")).toBe(1);
    t.open();
    await turn;
    expect(await t.service.updates.hold("fake")).toBe(0);
  });

  test("for no turn, as what a message may carry is asked: it waits until the start is over", async () => {
    const t = setup();
    const takes = t.service.takes(t.agent);
    await t.starts();
    expect(await t.service.updates.hold("fake")).toBe(1);
    t.open();
    await takes;
    expect(await t.service.updates.hold("fake")).toBe(0);
  });
});
