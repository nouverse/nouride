/**
 * A conversation ended (`/new`, `/reset`, a delete) while its CLI's session is being opened or reopened: the session
 * that comes back is that turn's alone. It was kept again, and the next message went on in what was just cleared.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { LoadedAgent } from "@nouride/shared";
import { externalModelsState } from "@/commons/daemon-state.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { stateRows } from "../helpers.ts";
import { clockDeps } from "./fixtures/clock.ts";
import { stderrSaid } from "./fixtures/stderr.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(at: "FAKE_OPEN_GATE" | "FAKE_MODE_GATE" = "FAKE_OPEN_GATE", llm: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ended-while-opening-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const gate = join(dir, "gate");
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "x", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: { FAKE_MODE: "script", FAKE_SCRIPT: "[]", [at]: gate, FAKE_EFFORTS: JSON.stringify({ small: ["low", "high"] }) }, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
  let kept: Record<string, string> = {};
  const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), models: externalModelsState(stateRows()), sessions: { load: () => ({}), save: (now) => void (kept = now) } });
  services.push(service);
  const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" }, ...llm }, persona: { identity: "" }, dir } as unknown as LoadedAgent;
  const deps = { ...clockDeps } as unknown as ExecutorDeps;
  const run = (text: string) => service.runnerFor(agent, deps)!.run({ agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: text }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira" } as unknown as TurnRequest);
  /** `/new` while the next turn's session is opening. */
  const endedWhileOpening = async () => {
    writeFileSync(`${gate}.shut`, "");
    const turn = run("and then?");
    await stderrSaid(await service.connection(agent), (line) => line === "opening", 1);
    service.forgetSession("coder", "telegram:coder", "555");
    writeFileSync(gate, "");
    await turn;
    rmSync(`${gate}.shut`);
  };
  return { service, agent, run, endedWhileOpening, kept: () => kept["coder|telegram:coder|555"] };
}

/** The sessions the CLI closed, once it has closed `count`. */
const closed = async (t: ReturnType<typeof setup>, count: number) => (await stderrSaid(await t.service.connection(t.agent), (line) => line.startsWith("closed:"), count)).map((line) => line.slice("closed:".length));

describe("a conversation ended while its CLI's session opens", () => {
  test("a new one: not kept, closed after its turn, and the next message opens another", async () => {
    const t = setup();
    await t.endedWhileOpening();
    expect(t.kept()).toBeUndefined();
    expect(await closed(t, 1)).toEqual(["s1"]);
    await t.run("fresh question");
    expect(t.kept()).toBe("s2");
  });

  test("one being set, its conversation ended: still set as the turn wants it, then closed", async () => {
    const t = setup("FAKE_MODE_GATE", { llm: { effort: "high" } });
    await t.endedWhileOpening();
    expect(await closed(t, 1)).toEqual(["s1"]);
    expect((await t.service.connection(t.agent)).stderrTail).toContain("reasoning:high");
    expect(t.kept()).toBeUndefined();
  });

  test("a kept one being reopened: the same", async () => {
    const t = setup();
    await t.run("remember the word swordfish");
    const first = t.kept()!;
    await t.service.stop("coder"); // the idle stop
    await t.endedWhileOpening();
    expect(t.kept()).toBeUndefined();
    expect(await closed(t, 1)).toEqual([first]);
    await t.run("fresh question");
    expect(t.kept()).toBeDefined();
    expect(t.kept()).not.toBe(first);
  });
});
