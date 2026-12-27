/**
 * A mission works on its agent's stronger model: every turn of its work runs on the agent's `high` tier, through the
 * pipeline every chat uses. An agent on a model has the stronger model named in the turn's requests and its record; one
 * a coding CLI answers has the mission's own session set to the CLI's stronger model. With no stronger model set the
 * mission is on the agent's own, and a chat turn of the same agent stays on the agent's own either way. A coding CLI
 * that cannot switch a session to the stronger model stays on the agent's own, and the turn's record says that.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { MessageEnvelope } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { MissionGateway, MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { Missions } from "@/modules/missions/missions.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { MISSION_TIER } from "@/modules/missions/works-on.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { stderrSaid } from "../external-agents/fixtures/stderr.ts";
import { externalModelsState } from "@/commons/daemon-state.ts";
import { envelope, FakeGateway, stateRows } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const FAKE_CLI = join(import.meta.dir, "../external-agents/fixtures/fake-cli.ts");

const benches: Bench[] = [];
const clis: ExternalAgents[] = [];
afterEach(async () => {
  for (const service of clis.splice(0)) await service.stopAll();
  for (const bench of benches.splice(0)) bench.dispose();
});

/** A daemon with one agent, `nouva`, on `pack`: its chat's gateway, its missions, and its coding CLI where `cli` asks for one. */
async function daemon(pack: string, options: { cli?: boolean | Record<string, string>; config?: Record<string, unknown> } = {}) {
  let missions!: Missions;
  let bench!: Bench;
  let service: ExternalAgents | undefined;
  const gateway = new FakeGateway();
  bench = await pipelineBench({
    // Every turn answers in words alone: what is read here is the model each was asked on.
    turns: Array.from({ length: 8 }, () => ({ text: "Looked around." })),
    agentToml: pack,
    ...(options.config ? { config: options.config } : {}),
    gateways: [gateway, new MissionGateway()],
    deps: ({ db, dataDir, config }) => {
      const notes = new NotesStore(join(dataDir, "notes"));
      const own = privateWorkspace(config.daemon.workspaceDir, "nouva");
      mkdirSync(own, { recursive: true });
      missions = new Missions({
        store: new MissionStore(db),
        settings: () => ({ perAgent: 1, maxRunning: 2, limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 }),
        agents: { exists: () => true, asleep: () => false, privateDir: () => own },
        notes,
        parked: () => [],
        tell: async () => {},
        queueTurn: (queued: MessageEnvelope) => bench.pipeline.queueTurn(queued),
        stopTurn: (mission) => void bench.pipeline.cancelTurnFor(mission.agentId, mission.id),
        branchRefusal: async () => null,
        prepare: async () => {},
        check: async () => ({ passed: true, failed: null }),
        review: async () => ({ pass: true, findings: "", tokens: 0 }),
      });
      if (options.cli) {
        service = new ExternalAgents({
          rows: () => [{ id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE_CLI], install: "a test", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: typeof options.cli === "object" ? options.cli : {}, instructionFile: "AGENTS.md" }],
          workspaceDir: () => config.daemon.workspaceDir,
          secretsFor: () => ({}),
          sessions: { load: () => ({}), save: () => {} },
          // What its sessions offer is kept as the daemon keeps it: a session's model is set only among those.
          models: externalModelsState(stateRows()),
        });
        clis.push(service);
      }
      return { notes, shaper: missions, missionTools: createMissionTools(missions), ...(service ? { externalAgents: service } : {}) };
    },
  });
  benches.push(bench);
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, notes: (bench.pipeline as unknown as { deps: { notes: NotesStore } }).deps.notes }));
  bench.pipeline.attach();
  /** A message from a person in the agent's chat, answered. */
  const chat = async (text: string) => {
    gateway.receive(envelope({ id: `m-${text}`, text, timestamp: Date.now() }));
    await bench.pipeline.idle();
  };
  /**
   * A mission started and run until it stops by itself or is stopped. `turns` of it are waited for: three that call no
   * tool leave it waiting as stuck, which is where an agent on a model ends here; a coding CLI's is stopped after one.
   */
  const mission = async (turns: 1 | 3 = 3) => {
    const started = missions.start({ agentId: "nouva", goal: "look around", startedBy: "u1", gatewayId: "telegram:main", chatId: "chat-1" });
    if ("refused" in started) throw new Error(started.refused);
    const id = started.mission.id;
    if (turns === 3) await eventually(() => missions.get(id)?.status === "waiting", 15_000, "the mission to wait as stuck");
    else await eventually(() => bench.turns.forChat(MISSION_GATEWAY_ID, id).some((turn) => turn.status !== "running"), 15_000, "the mission's first turn to end");
    missions.stop(id, "the test");
    await bench.pipeline.idle();
    return id;
  };
  /** The model each turn in a conversation ran on, as its record says, oldest first. */
  const ranOn = (gatewayId: string, chatId: string) => [...bench.turns.forChat(gatewayId, chatId)].sort((a, b) => a.startedAt - b.startedAt).map((turn) => turn.model);
  /** What a conversation's turns noted as they went: the lines its page shows among a turn's steps. */
  const noted = (gatewayId: string, chatId: string) => bench.turns.forChat(gatewayId, chatId).flatMap((turn) => turn.steps.filter((step) => step.kind === "note").map((step) => step.text));
  /** The model a conversation's turn named that its CLI session could not be set to, as the CLI's service keeps it. */
  const kept = (gatewayId: string, chatId: string) => service!.worksOn(bench.registry.get("nouva"), gatewayId, chatId)?.kept ?? null;
  return { bench, gateway, chat, mission, ranOn, noted, kept, cli: () => service! };
}

/** The model each request to the provider named, in order. */
const asked = (bench: Bench) => bench.requests.map((request: { model: string }) => request.model);

describe("a mission's work runs on its agent's stronger model", () => {
  test("its tier is `high`, the one name the turn's shape carries", () => {
    // What every case below follows from, said once: tier: "high".
    expect(MISSION_TIER).toBe("high");
  });

  test("an agent with a stronger model set: the mission's turn is on it, and its chat's turns stay on its own", async () => {
    const d = await daemon('[llm]\nprovider = "test"\nmodel = "own-model"\nhigh_model = "strong-model"\n');
    await d.chat("hello");
    const id = await d.mission();
    await d.chat("and again");

    // The chat before, the mission's three turns, the chat after: only the mission's requests name the stronger model.
    expect(asked(d.bench)).toEqual(["own-model", "strong-model", "strong-model", "strong-model", "own-model"]);
    // And each turn's record says what it ran on.
    expect(d.ranOn(MISSION_GATEWAY_ID, id)).toEqual(["strong-model", "strong-model", "strong-model"]);
    expect(d.ranOn(d.gateway.id, "chat-1")).toEqual(["own-model", "own-model"]);
  });

  test("an agent with none set: the mission's turn is on the agent's own model", async () => {
    const d = await daemon('[llm]\nprovider = "test"\nmodel = "own-model"\n');
    const id = await d.mission();
    expect(asked(d.bench)).toEqual(["own-model", "own-model", "own-model"]);
    expect(d.ranOn(MISSION_GATEWAY_ID, id)).toEqual(["own-model", "own-model", "own-model"]);
  });

  test("the install's stronger model is the agent's while it runs on the install's provider", async () => {
    const d = await daemon('[llm]\nprovider = "test"\nmodel = "own-model"\n', {
      config: { llm: { defaults: { provider: "test", model: "test-model", high_model: "install-strong" } } },
    });
    await d.chat("hello");
    await d.mission();
    expect(asked(d.bench)).toEqual(["own-model", "install-strong", "install-strong", "install-strong"]);
  });

  test("an agent a coding CLI answers: the mission's own session is switched to the CLI's stronger model", async () => {
    const d = await daemon('[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\nmodel = "small"\nhigh_model = "big"\n', { cli: true });
    const own = privateWorkspace(d.bench.config.daemon.workspaceDir, "nouva");
    await d.chat("hello");
    const id = await d.mission(1);
    await d.chat("and again");

    // Two sessions of the one CLI: the chat's, in the agent's own folder, set to the model the agent runs on; the
    // mission's, in the mission's folder, set to the stronger one. The chat's second turn sets nothing more.
    const connection = await d.cli().connection(d.bench.registry.get("nouva")!);
    const said = await stderrSaid(connection, (line) => line.startsWith("cwd:") || line.startsWith("model:"), 4);
    expect(said).toEqual([`cwd:${own}`, "model:small", `cwd:${join(own, "missions", id)}`, "model:big"]);
    // No request went to the agent's provider, and each record names the CLI with the model its session was on.
    expect(asked(d.bench)).toEqual([]);
    expect(new Set(d.ranOn(MISSION_GATEWAY_ID, id))).toEqual(new Set(["Fake CLI · big"]));
    expect(d.ranOn(d.gateway.id, "chat-1")).toEqual(["Fake CLI · small", "Fake CLI · small"]);
  }, 30_000);

  test("…and with no stronger model of its CLI named, the mission's session is on the one the agent runs on", async () => {
    const d = await daemon('[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\nmodel = "small"\n', { cli: true });
    const id = await d.mission(1);
    const connection = await d.cli().connection(d.bench.registry.get("nouva")!);
    expect(await stderrSaid(connection, (line) => line.startsWith("model:"), 1)).toEqual(["model:small"]);
    expect(new Set(d.ranOn(MISSION_GATEWAY_ID, id))).toEqual(new Set(["Fake CLI · small"]));
  }, 30_000);

  describe("…at its high tier's effort", () => {
    const efforts = (bench: Bench) => bench.requests.map((request: { reasoning_effort?: string }) => request.reasoning_effort ?? null);

    test("its own high effort on the same model, its chats at its own effort", async () => {
      const d = await daemon('[llm]\nprovider = "test"\nmodel = "own-model"\neffort = "medium"\nhigh_effort = "xhigh"\n');
      await d.chat("hello");
      await d.mission();
      await d.chat("and again");
      // The same model throughout: missions think longer on it, and nothing else changes.
      expect(asked(d.bench)).toEqual(["own-model", "own-model", "own-model", "own-model", "own-model"]);
      expect(efforts(d.bench)).toEqual(["medium", "xhigh", "xhigh", "xhigh", "medium"]);
    });

    test("the install's high effort where the agent names none; neither, the agent's own", async () => {
      const install = await daemon('[llm]\nprovider = "test"\nmodel = "own-model"\neffort = "low"\n', { config: { llm: { defaults: { provider: "test", model: "test-model", high_effort: "high" } } } });
      await install.mission();
      expect(efforts(install.bench)).toEqual(["high", "high", "high"]);
      const own = await daemon('[llm]\nprovider = "test"\nmodel = "own-model"\neffort = "low"\n');
      await own.mission();
      expect(efforts(own.bench)).toEqual(["low", "low", "low"]);
    });

    test("an agent a coding CLI answers: the mission's session is set to the high effort, the chat's stays on its own", async () => {
      const d = await daemon('[llm]\nprovider = "test"\neffort = "low"\nhigh_effort = "xhigh"\n\n[external]\ncli = "fake"\nmodel = "small"\n', { cli: { FAKE_EFFORTS: JSON.stringify({ small: ["medium", "low", "xhigh"] }) } });
      await d.chat("hello");
      const id = await d.mission(1);
      const own = privateWorkspace(d.bench.config.daemon.workspaceDir, "nouva");
      const connection = await d.cli().connection(d.bench.registry.get("nouva")!);
      // The CLI files its effort as `reasoning`, its sessions opening on its first level, `medium`.
      const said = await stderrSaid(connection, (line) => line.startsWith("cwd:") || line.startsWith("reasoning:"), 4);
      expect(said).toEqual([`cwd:${own}`, "reasoning:low", `cwd:${join(own, "missions", id)}`, "reasoning:xhigh"]);
    }, 30_000);
  });

  describe("a coding CLI that cannot switch the mission's session", () => {
    test("refusing the stronger model's name: the session is on the agent's own, and the record and the conversation say so", async () => {
      // The fake CLI offers `small` and `big`: a stronger model called anything else is refused, as a real CLI refuses a name it does not have.
      const d = await daemon('[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\nmodel = "big"\nhigh_model = "huge"\n', { cli: true });
      const id = await d.mission(1);
      const connection = await d.cli().connection(d.bench.registry.get("nouva")!);
      // Its session opens on the CLI's default, `small`: refused the stronger model, it is set to the model the agent runs on.
      expect(await stderrSaid(connection, (line) => line.startsWith("model:"), 1)).toEqual(["model:big"]);
      expect(new Set(d.ranOn(MISSION_GATEWAY_ID, id))).toEqual(new Set(["Fake CLI · big"]));
      expect(d.noted(MISSION_GATEWAY_ID, id)[0]).toStartWith("Fake CLI kept its own model: ");
      expect(d.kept(MISSION_GATEWAY_ID, id)).toBe("huge");
      // A chat's turn names no model, so nothing is kept of it.
      await d.chat("hello");
      expect(d.kept(d.gateway.id, "chat-1")).toBeNull();
    }, 30_000);

    test("offering no model to switch to: nothing is set, and the record names the agent's own, not the stronger model", async () => {
      const d = await daemon('[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\nmodel = "small"\nhigh_model = "big"\n', { cli: { FAKE_MODELS: "none" } });
      const id = await d.mission(1);
      const connection = await d.cli().connection(d.bench.registry.get("nouva")!);
      expect(await stderrSaid(connection, (line) => line.startsWith("cwd:"), 1)).toHaveLength(1);
      expect(connection.stderrTail.filter((line) => line.startsWith("model:"))).toEqual([]);
      expect(new Set(d.ranOn(MISSION_GATEWAY_ID, id))).toEqual(new Set(["Fake CLI · small"]));
      expect(d.noted(MISSION_GATEWAY_ID, id)[0]).toBe("Fake CLI kept its own model: it offers none to switch to");
      expect(d.kept(MISSION_GATEWAY_ID, id)).toBe("big");
    }, 30_000);

    test("and one that takes the stronger model keeps nothing: the mission is on it", async () => {
      const d = await daemon('[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\nmodel = "small"\nhigh_model = "big"\n', { cli: true });
      const id = await d.mission(1);
      expect(d.kept(MISSION_GATEWAY_ID, id)).toBeNull();
      expect(d.noted(MISSION_GATEWAY_ID, id)).toEqual([]);
      // What the service answers of its CLI for the mission's page: its name, what its sessions open on, nothing kept.
      expect(d.cli().worksOn(d.bench.registry.get("nouva"), MISSION_GATEWAY_ID, id)).toEqual({ name: "Fake CLI", runsOn: "small", kept: null });
      expect(d.cli().worksOn(undefined, MISSION_GATEWAY_ID, id)).toBeNull();
    }, 30_000);
  });
});
