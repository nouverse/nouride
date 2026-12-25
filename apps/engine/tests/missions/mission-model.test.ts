/**
 * A mission's model and effort, picked by a person on its page or as they make it, or by the agent that drafts it
 * (`web/control/routes/mission-model.ts`, `missions/choice.ts`): the real routes and the real tool over the real
 * pipeline, so a pick is read where it counts, in the request a model is sent and what a coding CLI's session is set
 * to. The pick is kept on the mission's own conversation, as `/model` keeps a chat's: it is that mission's
 * alone, counts from its next turn, is there after a restart, and goes when what answers the agent is changed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { sessionIdFor, type MessageEnvelope, type ToolContext } from "@nouride/shared";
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
import { externalEffortsState, externalModelsState } from "@/commons/daemon-state.ts";
import { stderrSaid } from "../external-agents/fixtures/stderr.ts";
import { envelope, FakeGateway, stateRows } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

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
async function daemon(pack: string, options: { cli?: boolean | Record<string, string>; now?: () => number } = {}) {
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
          rows: () => [{ id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE_CLI], install: "a test", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: typeof options.cli === "object" ? options.cli : {}, instructionFile: "AGENTS.md" }],
          workspaceDir: () => config.daemon.workspaceDir,
          secretsFor: () => ({}),
          sessions: { load: () => ({}), save: () => {} },
          models: externalModelsState(stateRows()),
          efforts: externalEffortsState(stateRows()),
          ...(options.now ? { now: options.now } : {}),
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
        review: async () => ({ pass: true, findings: "", tokens: 0 }),
        // What the daemon says each mission works on, as boot wires it: the pick read from the mission's conversation.
        worksOn: worksOnPort({
          agent: (agentId) => bench.registry.get(agentId),
          install: () => bench.config.llm.defaults,
          cli: (agentId, missionId) => service?.worksOn(bench.registry.get(agentId), MISSION_GATEWAY_ID, missionId) ?? null,
          chosen: (agentId, missionId) => bench.pipeline.chatChoice(sessionIdFor({ agentId, gatewayId: MISSION_GATEWAY_ID, chatId: missionId }), bench.registry.get(agentId)?.config.external !== undefined),
        }),
        // A choice kept as boot keeps it: on the mission's own conversation, held to what its coding CLI last listed.
        choose: (mission, choice) => bench.pipeline.chooseInChat({ agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id }, choice),
        offered: (agentId) => ({ models: service?.models.of(agentId).map((one) => one.value) ?? [], efforts: service?.efforts.of(agentId).map((one) => one.value) ?? [] }),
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
  registerMissionRoutes(app as never, { ctx: STARTERS_CTX, missions, registry: bench.registry, pipeline: bench.pipeline, notes: undefined, approvals: NO_APPROVALS, audit: { record: (row: Record<string, unknown>) => void audits.push(row) }, ...(service ? { externalAgents: service } : {}) } as never);
  /** A pick from the mission's page, as `who`. */
  const send = async (path: string, body: unknown) => {
    const res = await app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as { worksOn?: MissionWorksOn; mission?: { id: string; worksOn?: MissionWorksOn }; error?: string; note?: string; plain?: string } };
  };
  const pick = async (id: string, model: unknown, who: keyof typeof ACCOUNTS = "operator") => {
    as = who;
    return await send(`/missions/${id}/model`, { model });
  };
  /** Any choice from its page, a model, an effort or both, as an operator. */
  const choose = async (id: string, choice: Record<string, unknown>) => {
    as = "operator";
    return await send(`/missions/${id}/model`, choice);
  };
  /** A mission made from the dashboard's form, as an operator. */
  const make = async (body: Record<string, unknown>) => {
    as = "operator";
    return await send("/missions", { agent: "nouva", goal: "look around", ...body });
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
  /** The effort each request to the provider asked for, in order; null where one asked for none. */
  const efforts = () => bench.requests.map((request: { reasoning_effort?: string }) => request.reasoning_effort ?? null);
  /** The agent's own `mission` tool, called from the chat its missions report to. */
  const tool = async (args: Record<string, unknown>) => await createMissionTools(missions).chat.execute(args, { agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1", chatType: "dm", senderId: "usr_operator" } as ToolContext);
  /** What a mission works on as the missions say it, whoever's it is. */
  const works = (id: string) => missions.worksOn(missions.get(id)!);
  return { bench, missions, told, audits, pick, choose, make, tool, works, shown, chat, start, stuck, ranOn, efforts, asked, cli: () => service! };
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
    d.missions.continueMission(id, { name: "op" });
    await d.stuck(id);
    expect(d.ranOn(id)).toEqual(["strong-model", "strong-model", "strong-model", "picked-model", "picked-model", "picked-model"]);

    expect((await d.pick(id, null)).body.worksOn).toEqual({ model: "strong-model", stronger: true });
    d.missions.continueMission(id, { name: "op" });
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

describe("an effort picked for a mission, on a model", () => {
  const PACK = `${ON_A_MODEL}effort = "low"\nhigh_effort = "high"\n`;

  test("by itself it asks for its stronger model's effort; one picked on its page is asked for from its first turn, said as chosen, and a chat keeps the agent's own", async () => {
    const d = await daemon(PACK);
    const id = d.start(true);
    expect(await d.shown(id)).toEqual({ model: "strong-model", stronger: true, effort: "high" });
    const picked = await d.choose(id, { effort: "MAX" });
    expect(picked.status).toBe(200);
    expect(picked.body).toEqual({ worksOn: { model: "strong-model", stronger: true, effort: "max", effortChosen: true, ownEffort: "high" }, note: "Kept for this mission: `max` from its next turn.", plain: "Saved. It starts on this effort." });
    expect(d.audits).toEqual([{ action: "mission_model", actor: "op", agentId: "nouva", details: { mission: id, effort: "max" } }]);

    d.missions.accept(id, "op");
    await d.stuck(id);
    expect(d.told.find((text) => text.startsWith("▶"))).toContain("\n\nWorks on its stronger model, `strong-model` at max (chosen for this mission), which costs more than its own.\n");
    await d.chat("hello");
    // The mission's three turns at the level picked, on the model it takes by itself; the chat at the agent's own.
    expect(d.efforts()).toEqual(["max", "max", "max", "low"]);
    expect(d.asked()).toEqual(["strong-model", "strong-model", "strong-model", "own-model"]);

    // Null is the effort it takes by itself again: the next turns ask for its stronger model's.
    expect((await d.choose(id, { effort: null })).body).toMatchObject({ worksOn: { model: "strong-model", stronger: true, effort: "high" }, note: "Back on the effort it takes by itself, from its next turn." });
    d.missions.continueMission(id, { name: "op" });
    await d.stuck(id);
    expect(d.efforts().slice(4)).toEqual(["high", "high", "high"]);
  });

  test("a model and an effort in one pick are kept together; a word that is no level is refused and nothing is kept", async () => {
    const d = await daemon(PACK);
    const id = d.start(true);
    const both = await d.choose(id, { model: "picked-model", effort: "xhigh" });
    expect(both.body).toEqual({ worksOn: { model: "picked-model", stronger: false, chosen: true, own: "strong-model", effort: "xhigh", effortChosen: true, ownEffort: "high" }, note: "Kept for this mission: `picked-model` and `xhigh` from its next turn.", plain: "Saved. It starts on this model and effort." });
    expect(await d.choose(id, { model: "other-model", effort: "ultra" })).toMatchObject({ status: 400, body: { error: "`ultra` is not a level: low, medium, high, xhigh, max", plain: "That is not a level. Pick one of the levels shown." } });
    // The refused pick's model was not kept either: a choice is kept whole or not at all.
    expect(await d.shown(id)).toMatchObject({ model: "picked-model", effort: "xhigh" });
    expect((await d.choose(id, {})).status).toBe(400);
  });

  test("made with a model and an effort (the form's POST /missions): kept before its first turn, and a level that is none makes no mission", async () => {
    const d = await daemon(PACK);
    const made = await d.make({ model: "picked-model", effort: "xhigh" });
    expect(made.status).toBe(201);
    expect(made.body.mission?.worksOn).toEqual({ model: "picked-model", stronger: false, chosen: true, own: "strong-model", effort: "xhigh", effortChosen: true, ownEffort: "high" });
    await d.stuck(made.body.mission!.id);
    expect(d.asked()).toEqual(["picked-model", "picked-model", "picked-model"]);
    expect(d.efforts()).toEqual(["xhigh", "xhigh", "xhigh"]);

    const before = d.missions.recent(50).length;
    expect(await d.make({ effort: "ultra", draft: true })).toMatchObject({ status: 400, body: { plain: "That is not a level. Pick one of the levels shown." } });
    expect(await d.make({ model: "two words", draft: true })).toMatchObject({ status: 400, body: { plain: "A model's name is one word, with no spaces." } });
    expect(d.missions.recent(50).length).toBe(before);
    // Neither named: nothing is kept for it, and it takes its agent's stronger model and that model's effort.
    const plain = await d.make({ draft: true });
    expect(plain.body.mission?.worksOn).toEqual({ model: "strong-model", stronger: true, effort: "high" });
  });

  test("the agent's own tool: a draft started with a model and an effort works on them, `edit` changes them, and a level that is none is refused in words the agent can act on", async () => {
    const d = await daemon(PACK);
    const drafted = await d.tool({ action: "start", title: "A look around", goal: "look around", model: "picked-model", effort: "max" });
    expect(drafted.isError).toBe(false);
    const id = d.missions.stillOpen()[0]!.id;
    expect(d.works(id)).toMatchObject({ model: "picked-model", chosen: true, effort: "max", effortChosen: true });

    const edited = await d.tool({ action: "edit", id, effort: "medium" });
    expect(edited).toMatchObject({ isError: false, content: expect.stringContaining("works on the effort `medium` now.") });
    expect(d.works(id)).toMatchObject({ model: "picked-model", effort: "medium" });
    // Back to what it takes by itself, by the word the tool's own fields give for it.
    expect((await d.tool({ action: "edit", id, model: "default" })).content).toContain("works on the model it takes by itself now.");
    expect(d.works(id)).toMatchObject({ model: "strong-model", stronger: true, effort: "medium" });

    const refused = await d.tool({ action: "edit", id, effort: "ultra" });
    expect(refused).toMatchObject({ isError: true, content: "Nothing was changed. `ultra` is not a level: low, medium, high, xhigh, max" });
    const none = d.missions.stillOpen().length;
    expect(await d.tool({ action: "start", title: "Another", goal: "look again", effort: "ultra" })).toMatchObject({ isError: true, content: "No mission was drafted or started. `ultra` is not a level: low, medium, high, xhigh, max" });
    expect(d.missions.stillOpen().length).toBe(none);
  });

  test("the tool's two fields say when to name one and what holds when it is left out, in a chat and inside a mission", async () => {
    const d = await daemon(PACK);
    const { chat, inside } = createMissionTools(d.missions);
    for (const tool of [chat, inside]) {
      const fields = (tool.definition.parameters as { properties: Record<string, { description: string }> }).properties;
      // Left out is the rule: a model that fills every field it is offered would move each draft off the stronger model.
      expect(fields.model!.description).toStartWith("Only when the person asks: ");
      expect(fields.model!.description).toEndWith("Left out: the agent's stronger model.");
      expect(fields.effort!.description).toStartWith("Only when the person asks: ");
      expect(fields.effort!.description).toContain("low, medium, high, xhigh, max");
      expect(fields.effort!.description).toEndWith("Left out: its stronger model's effort.");
    }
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

  test("with nothing listed yet, its CLI is asked first, and one it does not offer is refused all the same", async () => {
    // After `agents update` the lists are let go until a session lists them again; a pick then was taken as written,
    // and met the CLI's refusal at the mission's next turn. No chat first here: no session of it has listed anything.
    const d = await daemon(PACK, { cli: true });
    const id = d.start(true);
    expect(d.cli().models.of("nouva")).toEqual([]);
    expect(await d.pick(id, "huge")).toMatchObject({ status: 400, body: { error: "its coding CLI does not offer `huge` (it offers: small, big)" } });
    expect((await d.pick(id, "big")).status).toBe(200);
  }, 30_000);

  test("a CLI that offers none is asked once, and a disabled agent's is never started to ask", async () => {
    // Asked again every ten minutes for good, a CLI that lists nothing was started for each look at a picker.
    const starts = join(mkdtempSync(join(tmpdir(), "nr-starts-")), "starts");
    let at = Date.now();
    const d = await daemon(PACK, { cli: { FAKE_MODELS: "none", FAKE_STARTS: starts }, now: () => at });
    const id = d.start(true);
    expect((await d.pick(id, "huge")).status).toBe(200);
    // Past the ten minutes its sign-in check stands: asked again, it was started again.
    at += 11 * 60_000;
    expect((await d.pick(id, "other")).status).toBe(200);
    expect(readFileSync(starts, "utf8")).toBe("started\nsession\n");
    const off = await daemon(PACK, { cli: { FAKE_STARTS: `${starts}-off` } });
    (off.bench.registry.get("nouva")!.config as { enabled: boolean }).enabled = false;
    expect((await off.pick(off.start(true), "huge")).status).toBe(200);
    expect(existsSync(`${starts}-off`)).toBe(false);
    rmSync(dirname(starts), { recursive: true, force: true });
  }, 30_000);

  test("an effort is held to what its CLI offers for its model: one it names itself is kept as it writes it and set on the mission's own session; one it does not offer is refused with the ones it does", async () => {
    const d = await daemon(PACK, { cli: { FAKE_EFFORTS: JSON.stringify({ small: ["low", "high", "Ultra"], big: ["low", "high", "Ultra"] }) } });
    await d.chat("hello");
    const id = d.start(true);
    expect(await d.choose(id, { effort: "max" })).toMatchObject({ status: 400, body: { error: "its coding CLI does not offer `max` for the model it is on (it offers: low, high, Ultra)", plain: "max is not offered for the model it is on: it offers low, high, Ultra." } });
    const picked = await d.choose(id, { effort: "ultra" });
    expect(picked.body.worksOn).toMatchObject({ model: "big", cli: "Fake CLI", effort: "Ultra", effortChosen: true });
    d.missions.accept(id, "op");
    await eventually(() => d.bench.turns.forChat(MISSION_GATEWAY_ID, id).some((turn) => turn.status !== "running"), 15_000, "the mission's first turn to end");
    d.missions.stop(id, "op");
    await d.bench.pipeline.idle();
    const connection = await d.cli().connection(d.bench.registry.get("nouva")!);
    // Its session's level, set once: the chat's session was never asked for one.
    expect(await stderrSaid(connection, (line) => line.startsWith("reasoning:"), 1)).toEqual(["reasoning:Ultra"]);
  }, 30_000);

  test("a CLI that could not say because it is signed out is asked again, not remembered as offering none", async () => {
    const starts = join(mkdtempSync(join(tmpdir(), "nr-starts-")), "starts");
    let at = Date.now();
    const d = await daemon(PACK, { cli: { FAKE_MODE: "auth", FAKE_STARTS: starts }, now: () => at });
    const id = d.start(true);
    expect((await d.pick(id, "huge")).status).toBe(200);
    at += 11 * 60_000;
    expect((await d.pick(id, "huge")).status).toBe(200);
    expect(readFileSync(starts, "utf8").split("\n").filter((line) => line === "refused")).toHaveLength(2);
    rmSync(dirname(starts), { recursive: true, force: true });
  }, 30_000);
});
