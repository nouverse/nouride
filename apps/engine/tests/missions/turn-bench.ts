/**
 * A daemon's missions over the pipeline every chat uses, wired as boot wires them: their turns on a scripted model or a
 * stand-in coding CLI, a person's words into a turn at work (`boot/mission-words.ts`), and what came with the words,
 * kept on real folders (`boot/mission-folders.ts`). One place, so no test of a mission's turn runs a wiring of its own.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { MessageEnvelope } from "@nouride/shared";
import { missionAgents } from "@/boot/mission-agents.ts";
import { givenFilePorts, noteFilePorts } from "@/boot/mission-folders.ts";
import { wordsIntoTurn } from "@/boot/mission-words.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { ToolOutputSpill } from "@/modules/llm/spill.ts";
import { MissionGateway } from "@/modules/missions/gateway.ts";
import { Missions } from "@/modules/missions/missions.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { createReadTool } from "@/modules/tools/builtins/files.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { asAgent } from "./as-agent.ts";

const FAKE_CLI = join(import.meta.dir, "../external-agents/fixtures/fake-cli.ts");

export interface MissionBenchOptions extends Pick<BenchOptions, "turns" | "config"> {
  /** Agents beside the missions' own. */
  beside?: BenchOptions["agents"];
  /** Awaited before each request is answered, by its number: held, the model is at work on it. */
  before?: (request: number) => Promise<void>;
  /** Tools its agent holds besides the ones every mission's test here needs. */
  enabled?: readonly string[];
  /** Folders of this machine the missions' agent may use, besides its own. */
  opens?: readonly string[];
  /** The agent on a stand-in coding CLI, by what the fake is told (`external-agents/fixtures/fake-cli.ts`). */
  cli?: Record<string, string>;
  /** As a mission ends or waits, its agent says so in the chat too (`missions/word.ts`): turns more than a test of the mission's own counts. */
  words?: true;
}

function fakeCli(env: Record<string, string>): CliRow {
  return { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE_CLI], install: "it is a test", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
}

export async function missionBench(options: MissionBenchOptions = {}) {
  const told: string[] = [];
  const chat = new FakeGateway();
  let missions!: Missions;
  let bench!: Bench;
  let clis: ExternalAgents | undefined;
  let requests = 0;
  const { before } = options;
  bench = await pipelineBench({
    turns: options.turns ?? [],
    ...(options.config ? { config: options.config } : {}),
    ...(options.beside ? { agents: ["nouva", ...options.beside] } : {}),
    agentToml: `[llm]\nprovider = "test"\n\n[tools]\nenabled = ${JSON.stringify(["notes", "mission", "read", ...(options.enabled ?? [])])}\n${options.cli ? '\n[external]\ncli = "fake"\n' : ""}`,
    gateways: [chat, new MissionGateway()],
    ...(before
      ? {
          fetch: (scripted: typeof fetch) =>
            (async (...args: Parameters<typeof fetch>) => {
              requests += 1;
              await before(requests);
              return await scripted(...args);
            }) as typeof fetch,
        }
      : {}),
    deps: ({ db, dataDir, config, registry }) => {
      const notes = new NotesStore(join(dataDir, "notes"));
      const privateDir = (agentId: string) => privateWorkspace(config.daemon.workspaceDir, agentId);
      mkdirSync(privateDir("nouva"), { recursive: true });
      const ports = { config: () => config, registry };
      missions = new Missions({
        store: new MissionStore(db),
        settings: () => ({ perAgent: 1, maxRunning: 2, limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 }),
        agents: missionAgents(ports),
        notes,
        parked: () => [],
        tell: async (_mission, text) => void told.push(text),
        queueTurn: (envelope: MessageEnvelope) => bench.pipeline.queueTurn(envelope),
        ...(options.words ? { word: (mission, made) => bench.pipeline.wakeForMission(mission, mission.agentId, () => made(mission.agentId)) } : {}),
        stopTurn: (mission) => void bench.pipeline.cancelTurnFor(mission.agentId, mission.id),
        ...wordsIntoTurn(() => bench.pipeline),
        ...givenFilePorts(ports, () => asAgent),
        ...noteFilePorts(ports, () => asAgent, (mission) => [privateDir(mission.agentId), ...(options.opens ?? [])]),
        branchRefusal: async () => null,
        prepare: async () => {},
        check: async () => ({ passed: true, failed: null }),
        review: async () => ({ pass: true, findings: "", tokens: 0 }),
      });
      if (options.cli) {
        const row = fakeCli(options.cli);
        clis = new ExternalAgents({ rows: () => [row], workspaceDir: () => config.daemon.workspaceDir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
      }
      return {
        notes,
        shaper: missions,
        missionTools: createMissionTools(missions),
        missionCommands: missions,
        attachmentIndex: new ChatAttachmentIndex(db),
        attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 8_000_000 }),
        // Where the copy of a picture the agent opened is kept: without it, no request carries one.
        spill: new ToolOutputSpill(join(dataDir, "tool-output")),
        ...(clis ? { externalAgents: clis } : {}),
      };
    },
  });
  const tools = createBuiltinTools({
    security: bench.config.security,
    notes: (bench.pipeline as unknown as { deps: { notes: NotesStore } }).deps.notes,
    askAgent: { run: bench.pipeline.peerTurnRunner(), ...peersFrom(bench.registry, () => bench.config.agents.mentionsEnabled) },
  });
  tools.set("read", createReadTool({ mode: () => "native", describe: async () => ({ description: "" }), maxBytes: () => 8 * 1024 * 1024 }));
  bench.pipeline.setTools(tools);
  bench.pipeline.onToldRead((id, ids, read) => missions.toldRead(id, ids, read));
  bench.pipeline.attach();
  return {
    bench,
    /** The person's chat, where the missions report and `/mission` is typed. */
    chat,
    /** The missions' agent's own folder. */
    own: privateWorkspace(bench.config.daemon.workspaceDir, "nouva"),
    told,
    missions: () => missions,
    /** The stand-in CLI's connection, once a turn runs on it: what it was sent is on its stderr. */
    cli: async () => await clis!.connection(bench.registry.get("nouva")!),
    /** A mission of the bench's agent, started from its chat, its first turn queued. */
    start: () => {
      const started = missions.start({ agentId: "nouva", goal: "the viewers and the gallery", checks: ["true"], review: false, startedBy: "u1", gatewayId: "telegram:main", chatId: "chat-1" });
      if ("refused" in started) throw new Error(started.refused);
      return started.mission.id;
    },
    dispose: async () => {
      // What still works is stopped first, and waited for: a turn that outlived its database failed in the next test's log.
      for (const mission of missions.forChat("telegram:main", "chat-1")) missions.stop(mission.id, "the test");
      await bench.pipeline.idle();
      await clis?.stopAll();
      bench.dispose();
    },
  };
}
