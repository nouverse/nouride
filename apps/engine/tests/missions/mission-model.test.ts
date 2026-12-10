/**
 * A mission's model, picked by a person on its page (`web/control/routes/mission-model.ts`): the real route over the
 * real pipeline, so a pick is read where it counts, in the request a model is sent and the model a coding CLI's session
 * is set to. The pick is kept on the mission's own conversation, as `/model` keeps a chat's: it is that mission's
 * alone, counts from its next turn, is there after a restart, and goes when what answers the agent is changed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { sessionIdFor, type MessageEnvelope } from "@nouride/shared";
import type { MissionWorksOn } from "@nouride/wire";
import { privateWorkspace } from "@nouride/persona";
import { ModelOverrides } from "@/modules/hooks/registry.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { MissionGateway, MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { Missions } from "@/modules/missions/missions.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { worksOnPort } from "@/modules/missions/works-on.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { externalModelsState } from "@/commons/daemon-state.ts";
import { stderrSaid } from "../external-agents/fixtures/stderr.ts";
import { envelope, FakeGateway, stateRows } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { STARTERS_CTX } from "./harness.ts";

const FAKE_CLI = join(import.meta.dir, "../external-agents/fixtures/fake-cli.ts");
const ACCOUNTS = {
  operator: { kind: "user", actor: "op", role: "operator", user: { id: "usr_operator", username: "op", displayName: "op" } },
  viewer: { kind: "user", actor: "tamu", role: "viewer", user: { id: "usr_viewer", username: "tamu", displayName: "tamu" } },
  stranger: { kind: "user", actor: "lain", role: "operator", user: { id: "usr_other", username: "lain", displayName: "lain" } },
} as const;

const benches: Bench[] = [];
const clis: ExternalAgents[] = [];
afterEach(async () => {
  for (const service of clis.splice(0)) await service.stopAll();
  for (const bench of benches.splice(0)) bench.dispose();
});

/** One agent, `nouva`, on `pack`, its chat, its missions, its coding CLI where `cli` says, and the missions' routes. */
async function daemon(pack: string, options: { cli?: boolean } = {}) {
  let missions!: Missions;
  let bench!: Bench;
  let service: ExternalAgents | undefined;
  const gateway = new FakeGateway();
  /** What the missions said to the chat each reports to. */
  const told: string[] = [];
  bench = await pipelineBench({
    turns: Array.from({ length: 12 }, () => ({ text: "Looked around." })),
    agentToml: pack,
    gateways: [gateway, new MissionGateway()],
    deps: ({ db, dataDir, config }) => {
      const notes = new NotesStore(join(dataDir, "notes"));
      const own = privateWorkspace(config.daemon.workspaceDir, "nouva");
      mkdirSync(own, { recursive: true });
      if (options.cli) {
        service = new ExternalAgents({
          rows: () => [{ id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE_CLI], install: "a test", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: {}, instructionFile: "AGENTS.md" }],
          workspaceDir: () => config.daemon.workspaceDir,
          secretsFor: () => ({}),
          sessions: { load: () => ({}), save: () => {} },
          models: externalModelsState(stateRows()),
        });
        clis.push(service);
      }
      missions = new Missions({
        store: new MissionStore(db),
        settings: () => ({ perAgent: 1, maxRunning: 2, limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 }),
        agents: { exists: () => true, asleep: () => false, privateDir: () => own },
        notes,
        parked: () => [],
        tell: async (_mission, text) => void told.push(text),
        queueTurn: (queued: MessageEnvelope) => bench.pipeline.queueTurn(queued),
        stopTurn: (mission) => void bench.pipeline.cancelTurnFor(mission.agentId, mission.id),
        branchRefusal: async () => null,
        prepare: async () => {},
        check: async () => ({ passed: true, failed: null }),
        // What the daemon says each mission works on, as boot wires it: the pick read from the mission's conversation.
        worksOn: worksOnPort({
          agent: (agentId) => bench.registry.get(agentId),
          install: () => bench.config.llm.defaults,
          cli: (agentId, missionId) => service?.worksOn(bench.registry.get(agentId), MISSION_GATEWAY_ID, missionId) ?? null,
          chosen: (agentId, missionId) => bench.pipeline.chatChoice(sessionIdFor({ agentId, gatewayId: MISSION_GATEWAY_ID, chatId: missionId })).model,
        }),
      });
      return { notes, shaper: missions, missionTools: createMissionTools(missions), ...(service ? { externalAgents: service } : {}) };
    },
  });
  benches.push(bench);
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, notes: (bench.pipeline as unknown as { deps: { notes: NotesStore } }).deps.notes }));
  bench.pipeline.attach();

  const audits: Record<string, unknown>[] = [];
  let as: keyof typeof ACCOUNTS = "operator";
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", ACCOUNTS[as]);
    await next();
  });
  registerMissionRoutes(app as never, { ctx: STARTERS_CTX, missions, registry: bench.registry, pipeline: bench.pipeline, notes: undefined, approvals: { pending: () => [] }, audit: { record: (row: Record<string, unknown>) => void audits.push(row) }, ...(service ? { externalAgents: service } : {}) } as never);
  /** A pick from the mission's page, as `who`. */
  const pick = async (id: string, model: unknown, who: keyof typeof ACCOUNTS = "operator") => {
    as = who;
    const res = await app.request(`/missions/${id}/model`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }) });
    return { status: res.status, body: (await res.json()) as { worksOn?: MissionWorksOn; error?: string; note?: string; plain?: string } };
  };
  /** What its page reads of the model, as an operator. */
  const shown = async (id: string) => {
    as = "operator";
    return ((await (await app.request(`/missions/${id}`)).json()) as { mission: { worksOn?: MissionWorksOn } }).mission.worksOn;
  };
  const chat = async (text: string) => {
    gateway.receive(envelope({ id: `m-${text}`, text, timestamp: Date.now() }));
    await bench.pipeline.idle();
  };
  /** A mission of the operator's, from the chat it reports to; a draft where `draft` says. */
  const start = (draft = false) => {
    const started = missions.start({ agentId: "nouva", goal: "look around", startedBy: "usr_operator", owner: "web:usr_operator", gatewayId: "telegram:main", chatId: "chat-1", ...(draft ? { proposed: true } : {}) });
    if ("refused" in started) throw new Error(started.refused);
    return started.mission.id;
  };
  /** Its turns until it waits as stuck: three that call no tool, on a model. */
  const stuck = async (id: string) => {
    await eventually(() => missions.get(id)?.status === "waiting", 15_000, "the mission to wait as stuck");
    await bench.pipeline.idle();
  };
  const ranOn = (id: string) => [...bench.turns.forChat(MISSION_GATEWAY_ID, id)].sort((a, b) => a.startedAt - b.startedAt).map((turn) => turn.model);
  const asked = () => bench.requests.map((request: { model: string }) => request.model);
  return { bench, missions, told, audits, pick, shown, chat, start, stuck, ranOn, asked, cli: () => service! };
}

const ON_A_MODEL = '[llm]\nprovider = "test"\nmodel = "own-model"\nhigh_model = "strong-model"\n';

describe("a model picked for a mission, on a model", () => {
  test("for a draft: its first turn's request names it, its page and its notice say it was chosen, and a chat of the agent stays on its own", async () => {
    const d = await daemon(ON_A_MODEL);
    const id = d.start(true);
    const picked = await d.pick(id, "picked-model");
    expect(picked.status).toBe(200);
    expect(picked.body).toEqual({ worksOn: { model: "picked-model", stronger: false, chosen: true, own: "strong-model" }, note: "Kept for this mission: `picked-model` from its next turn.", plain: "Saved. It starts on this model." });
    expect(d.audits).toEqual([{ action: "mission_model", actor: "op", agentId: "nouva", details: { mission: id, model: "picked-model" } }]);

    d.missions.accept(id, "op");
    await d.stuck(id);
    expect(d.told.find((text) => text.startsWith("▶"))).toContain("\n\nWorks on `picked-model`, chosen for this mission.\n");
    await d.chat("hello");
    expect(d.asked()).toEqual(["picked-model", "picked-model", "picked-model", "own-model"]);
    expect(d.ranOn(id)).toEqual(["picked-model", "picked-model", "picked-model"]);
    expect(await d.shown(id)).toEqual({ model: "picked-model", stronger: false, chosen: true, own: "strong-model" });
  });

  test("while it runs: from its next turn; and the agent's own back puts the next on the tier's model again", async () => {
    const d = await daemon(ON_A_MODEL);
    const id = d.start();
    await d.stuck(id);
    const picked = await d.pick(id, "picked-model");
    expect(picked.body.plain).toBe("Saved. It works on this model from its next turn.");
    d.missions.continueMission(id, "op");
    await d.stuck(id);
    expect(d.ranOn(id)).toEqual(["strong-model", "strong-model", "strong-model", "picked-model", "picked-model", "picked-model"]);

    expect((await d.pick(id, null)).body.worksOn).toEqual({ model: "strong-model", stronger: true });
    d.missions.continueMission(id, "op");
    await d.stuck(id);
    expect(d.ranOn(id).slice(6)).toEqual(["strong-model", "strong-model", "strong-model"]);
    expect(d.audits.map((row) => (row.details as { model: unknown }).model)).toEqual(["picked-model", null]);
  });

  test("kept on its conversation's row: read again after a restart, and dropped when what answers the agent is changed", async () => {
    const d = await daemon(ON_A_MODEL);
    const id = d.start(true);
    await d.pick(id, "picked-model");
    const session = sessionIdFor({ agentId: "nouva", gatewayId: MISSION_GATEWAY_ID, chatId: id });
    // A daemon started again reads its choices from the rows (`ModelOverrides` holds none in memory).
    expect(new ModelOverrides(d.bench.sessions).get(session)).toBe("picked-model");
    d.bench.pipeline.forgetChoicesOf("nouva");
    expect(await d.shown(id)).toEqual({ model: "strong-model", stronger: true });
  });

  test("refused: an ended mission (409), a name with a space (400), a viewer (403), and a person who may not change it (404)", async () => {
    const d = await daemon(ON_A_MODEL);
    const id = d.start(true);
    expect(await d.pick(id, "two words")).toMatchObject({ status: 400, body: { plain: "A model's name is one word, with no spaces." } });
    expect((await d.pick(id, "picked", "viewer")).status).toBe(403);
    expect((await d.pick(id, "picked", "stranger")).status).toBe(404);
    expect((await d.pick("msn_nothere0000", "picked")).status).toBe(404);
    d.missions.stop(id, "op");
    expect(await d.pick(id, "picked")).toMatchObject({ status: 409, body: { plain: "This mission has ended. Its model is not changed." } });
    expect(d.audits).toEqual([]);
    expect(await d.shown(id)).toBeUndefined();
  });
});

describe("a model picked for a mission, on a coding CLI", () => {
  const PACK = '[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\nmodel = "small"\nhigh_model = "big"\n';

  test("for a draft: the mission's own session is set to it, not to the stronger model, and a chat's stays on the agent's own", async () => {
    const d = await daemon(PACK, { cli: true });
    await d.chat("hello");
    const id = d.start(true);
    // Its CLI listed `small` and `big` when the chat's session opened: a pick among them.
    expect((await d.pick(id, "small")).status).toBe(200);
    d.missions.accept(id, "op");
    await eventually(() => d.bench.turns.forChat(MISSION_GATEWAY_ID, id).some((turn) => turn.status !== "running"), 15_000, "the mission's first turn to end");
    d.missions.stop(id, "op");
    await d.bench.pipeline.idle();
    const connection = await d.cli().connection(d.bench.registry.get("nouva")!);
    const said = await stderrSaid(connection, (line) => line.startsWith("model:"), 2);
    // The chat's session on the agent's own, the mission's on the pick where it would have been on `big`.
    expect(said).toEqual(["model:small", "model:small"]);
    expect(new Set(d.ranOn(id))).toEqual(new Set(["Fake CLI · small"]));
  }, 30_000);

  test("one its CLI does not offer is refused with what it offers (400)", async () => {
    const d = await daemon(PACK, { cli: true });
    await d.chat("hello");
    const id = d.start(true);
    expect(await d.pick(id, "huge")).toMatchObject({ status: 400, body: { error: "its coding CLI does not offer `huge` (it offers: small, big)" } });
  }, 30_000);
});
