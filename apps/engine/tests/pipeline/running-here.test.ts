/**
 * What a conversation has running, said in two places from one reading (`pipeline/running-here.ts`): the rows the
 * dashboard's chat is handed (`GET /sessions/:id/live`, `GET /rooms/:chatId/live`) and the lines `/status` writes in
 * the chat itself.
 *
 * A chat said "Working" and no more: a command in the background, a server and a mission were listed on other pages
 * and counted on the agent's card. Each is started here as the product starts it: a command and a server by the
 * agent's own `exec` through the job store boot wires, a helper and an ask by the store's own starts, a mission by
 * the missions' own start. Then the same chat is asked both ways, and another chat of the same agent, which is told a
 * number and no name.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { sessionIdFor } from "@nouride/shared";
import type { RunningJob } from "@nouride/wire";
import type { HelperOutcome, RunningHelper } from "@/modules/jobs/helper-jobs.ts";
import { JobStore, startJobFor } from "@/modules/jobs/jobs.store.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { Missions } from "@/modules/missions/missions.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const PACK = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["exec"]\napproval_required = []\n';
const GATEWAY = "telegram:main";
const HERE = { agentId: "nouva", gatewayId: GATEWAY, chatId: "chat-1" };
const ADMIN = { kind: "user", actor: "admin", role: "admin", user: { id: "u0", username: "admin" } };

const benches: Bench[] = [];
const stores: JobStore[] = [];
afterEach(async () => {
  for (const jobs of stores.splice(0)) await jobs.killAll();
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

/** A helper's or an asked agent's turn that works until it is stopped. */
const works = (job: RunningHelper) =>
  new Promise<HelperOutcome>((resolve) => {
    const stopped: HelperOutcome = { report: { agentId: "nox", status: "incomplete", reason: "stopped", summary: "", files: [], spills: [], metrics: { toolCalls: 0, steps: 0, ms: 0 } } };
    job.signal.addEventListener("abort", () => resolve(stopped), { once: true });
  });

/** The pipeline, a job store and the missions over one database, and the dashboard's chat routes over all three. */
async function install(options: { members?: string[] } = {}) {
  const gateway = new FakeGateway();
  let jobs!: JobStore;
  let missions!: Missions;
  // Each mission a second after the last, so the oldest is told from the newest whatever the machine's own clock does.
  let clock = Date.now() - 60_000;
  // Each command its own line: the store refuses a second identical one of an agent's while the first runs.
  let seconds = 40;
  const bench = await pipelineBench({
    gateway,
    agents: ["nouva", "nox"],
    agentToml: PACK,
    // The first message's turn: a command left running, a server started, then what the agent says of them.
    turns: [
      { toolCalls: [{ id: "e1", name: "exec", args: { command: "sleep 31", background: true, keep_working: true } }] },
      { toolCalls: [{ id: "e2", name: "exec", args: { command: "sleep 32", service: true } }] },
      { text: "both are running" },
      { text: "both are running" },
    ],
    deps: ({ db, dataDir }) => {
      jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 6 });
      missions = new Missions({
        store: new MissionStore(db),
        settings: () => ({ perAgent: 4, maxRunning: 4, limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 }),
        agents: { exists: () => true, asleep: () => false, privateDir: () => join(dataDir, "private") },
        notes: new NotesStore(join(dataDir, "notes"), () => Date.now()),
        parked: () => [],
        tell: async () => {},
        queueTurn: () => true,
        stopTurn: () => {},
        branchRefusal: async () => null,
        prepare: async () => {},
        check: async () => ({ passed: true, failed: null }),
        review: async () => ({ pass: true, findings: "", tokens: 0 }),
        now: () => (clock += 1_000),
      });
      return { jobs, missionCommands: missions };
    },
  });
  benches.push(bench);
  stores.push(jobs);
  // As `boot/tools.ts` wires `exec`: its background jobs started through the store.
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, startJob: startJobFor(jobs) }));
  bench.pipeline.attach();

  let principal: unknown = ADMIN;
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  // One room of the dashboard's, with the members the test names; every other chat is a person's own.
  const isRoom = (_gatewayId: string, chatId: string) => chatId === "room-1";
  const rooms = { hasMembers: isRoom, membersOf: () => options.members ?? [], get: (gatewayId: string, chatId: string) => (isRoom(gatewayId, chatId) ? { createdBy: "admin" } : undefined) };
  registerChatRoutes(app as never, { local: { id: GATEWAY }, sessions: bench.sessions, turns: bench.turns, jobs, missions, rooms, approvals: { pending: () => [] }, pipeline: bench.pipeline, ctx: { config: bench.config } } as never);

  const said = async (more: NonNullable<Parameters<typeof envelope>[0]>) => {
    const before = gateway.sent.length;
    gateway.receive(envelope({ timestamp: Date.now(), mentions: ["nouva"], ...more }));
    await eventually(() => gateway.sent.length > before, 4_000, `an answer to ${more.text}`);
    return gateway.sent.at(-1)!.text;
  };
  const read = async (path: string) => (await (await app.request(path)).json()) as { jobs: RunningJob[]; elsewhere?: number };
  return {
    bench,
    jobs,
    missions,
    said,
    as: (who: unknown) => void (principal = who),
    /** The missions' clock moved on: what the next read measures from. */
    later: (ms: number) => void (clock += ms),
    live: (chatId: string) => read(`/sessions/${encodeURIComponent(sessionIdFor({ ...HERE, chatId }))}/live`),
    room: (chatId: string) => read(`/rooms/${chatId}/live`),
    /** A mission as a person starts one from a chat, or as an agent proposes one there. */
    mission: (title: string, more: Partial<Parameters<Missions["start"]>[0]> = {}) => {
      const started = missions.start({ title, goal: `${title}, and report what changed.`, checks: ["true"], workdir: bench.dataDir, startedBy: "user-1", ...HERE, ...more });
      if ("refused" in started) throw new Error(started.refused);
      return started.mission;
    },
    command: (chatId: string, more: { gatewayId?: string; agentId?: string } = {}) =>
      jobs.start({ ...HERE, chatId, ...more, argv: ["sleep", String((seconds += 1))], sandbox: { cwd: bench.dataDir, env: { PATH: process.env.PATH ?? "" } } }),
  };
}

/** A row as the tests compare it: what it is and how it stands, without its id and its clocks. */
const shape = ({ id: _id, startedAt: _startedAt, mission: _mission, ...row }: RunningJob) => row;
/** A mission's row as the strip draws it: how it stands, and which of its clocks it carries. */
const standing = (row: RunningJob) => ({ state: row.mission?.state, worked: typeof row.mission?.workedMs, retry: typeof row.mission?.retryInMs, queuedFor: row.mission?.queuedFor });

/** Everything one chat can have running, each started the way the product starts it. */
async function everyKind(d: Awaited<ReturnType<typeof install>>) {
  d.bench.gateway.receive(envelope({ id: "m1", senderId: "user-1", mentions: ["nouva"], text: "run the build and the dev server", timestamp: Date.now() }));
  await eventually(() => d.jobs.running("nouva").length === 2, 4_000, "the command and the server");
  await d.bench.pipeline.idle();
  d.jobs.startHelper({ ...HERE, cwd: d.bench.dataDir, brief: { goal: "Check the docs links", context: "The docs are in docs/.", deliverable: "The broken ones." }, senderId: "user-1", limit: 4, run: works });
  d.jobs.startAsk({ ...HERE, cwd: d.bench.dataDir, ask: { agent: "nox", task: "Which step failed?" }, senderId: "user-1", limit: 4, startedAt: Date.now() - 60_000, run: works });
  const working = d.mission("Tidy the old logs");
  const paused = d.mission("Renew the certificate");
  expect("mission" in d.missions.pause(paused.id, "Sam")).toBe(true);
  const draft = d.mission("Sort the photos", { proposed: true, byAgent: "nouva" });
  return { working, paused, draft };
}

describe("what a conversation has running", () => {
  test("each kind is a row of its own chat: a command, a server, a helper, an ask and its missions, and /status says the same lines", async () => {
    const d = await install();
    await everyKind(d);

    const here = await d.live("chat-1");
    expect(here.jobs.map(shape)).toEqual([
      // The ask is the oldest: it was asked a minute before it moved to the background.
      { command: "ask nox: Which step failed?", kind: "ask", agentId: "nox", state: "working", task: "Which step failed?" },
      { command: "sleep 31", kind: "command" },
      { command: "sleep 32", kind: "command", service: true },
      { command: "helper: Check the docs links", kind: "helper", agentId: "nouva", state: "working", task: "Check the docs links" },
      { command: "Tidy the old logs", kind: "mission", agentId: "nouva", state: "working" },
      // Paused by a person: no question of it is waiting, so it is not among what needs them.
      { command: "Renew the certificate", kind: "mission", agentId: "nouva", state: "working" },
      { command: "Sort the photos", kind: "mission", agentId: "nouva", draft: true },
    ]);
    expect(here.jobs.filter((row) => row.kind === "mission").map(standing)).toEqual([
      { state: "working", worked: "number", retry: "undefined", queuedFor: undefined },
      // Paused before its turn came: like a draft, no clock, since it never began.
      { state: "paused", worked: "undefined", retry: "undefined", queuedFor: undefined },
      // A draft has no clock: it has not begun.
      { state: "draft", worked: "undefined", retry: "undefined", queuedFor: undefined },
    ]);
    expect(here.elsewhere).toBeUndefined();

    const status = (await d.said({ id: "m2", senderId: "user-1", text: "/status" })).split("\n");
    const at = status.findIndex((line) => line.startsWith("State: "));
    expect(status.slice(at + 1, at + 9)).toEqual([
      "Running from this chat (7):",
      expect.stringMatching(/^- Nox, asked · 1m · working: Which step failed\?$/),
      expect.stringMatching(/^- A command · \d+s: `sleep 31`$/),
      expect.stringMatching(/^- A server · \d+s · serves until stopped: `sleep 32`$/),
      expect.stringMatching(/^- A helper · \d+s · working: Check the docs links$/),
      expect.stringMatching(/^- A mission · \d+s · working: Tidy the old logs$/),
      expect.stringMatching(/^- A mission · \d+s · paused: Renew the certificate$/),
      expect.stringMatching(/^- A mission · \d+s · a draft, not started: Sort the photos$/),
    ]);
    // Nothing of the agent's runs anywhere else: no count is said.
    expect(status.join("\n")).not.toContain("other chats");
  });

  test("another chat of the same agent is told how many, and nothing of what they are", async () => {
    const d = await install();
    const { working } = await everyKind(d);
    // What the count leaves out: a command its mission runs in the mission's own conversation, which is that mission's
    // work; and another agent's command.
    d.command(working.id, { gatewayId: MISSION_GATEWAY_ID });
    d.command("chat-9", { agentId: "nox" });

    // The command, the server, the helper, the ask and the mission at work. The paused one and the draft run nothing.
    const empty = await d.said({ id: "m3", chatId: "chat-2", senderId: "user-2", text: "/status" });
    expect(empty).toContain("\nRunning from other chats: 5\n");
    expect(empty).not.toContain("Running from this chat");
    const other = await d.live("chat-2");
    expect([other.jobs, other.elsewhere]).toEqual([[], 5]);

    // With something of its own, the rest is one line at the foot of the list.
    const mine = d.command("chat-2");
    expect((await d.live("chat-2")).jobs.map(shape)).toEqual([{ command: mine.command, kind: "command" }]);
    const own = await d.said({ id: "m4", chatId: "chat-2", senderId: "user-2", text: "/status" });
    expect(own).toMatch(new RegExp(`\nRunning from this chat \\(1\\):\n- A command · \\d+s: \`${mine.command}\`\nAnd 5 more from other chats\\.\n`));
    for (const named of ["sleep 31", "sleep 32", "Check the docs links", "Which step failed?", "Tidy the old logs", "Renew the certificate", "Sort the photos"]) expect(own).not.toContain(named);
    // And the first chat now counts this one.
    expect((await d.live("chat-1")).elsewhere).toBe(1);
  });

  test("what is said to run in another chat goes on by itself: at work or trying its model again, not a mission that waits for an answer, for its turn or for its start", async () => {
    const d = await install();
    const mission = d.mission("The guide");
    const next = d.mission("The release", { after: mission.id });
    const elsewhere = async () => (await d.live("chat-2")).elsewhere;
    // Its conversation is kept from its first message, and the dashboard reads it by that.
    expect(await d.said({ id: "m7", chatId: "chat-2", senderId: "user-2", text: "/status" })).toContain("\nRunning from other chats: 1\n");
    d.missions.wait(d.missions.find(mission.id)!, "retry", "the model did not answer", false);
    expect(await elsewhere()).toBe(1);
    d.missions.wait(d.missions.find(mission.id)!, "input", "Which language is it for?", false);
    expect([d.missions.find(next.id)!.status, await elsewhere()]).toEqual(["queued", undefined]);
    expect(await d.said({ id: "m8", chatId: "chat-2", senderId: "user-2", text: "/status" })).not.toContain("other chats");
  });

  test("a chat that asks about a mission does not count that one: what runs elsewhere is the rest", async () => {
    const d = await install();
    // Each in a folder of its own: a second one in the same folder waits for the first.
    const [guide, shop] = ["The guide", "The shop"].map((title) => d.mission(title, { workdir: join(d.bench.dataDir, title) }));
    const chatOf = (about: string) => `about-${about}-user-1`;
    // Each such chat is kept from its first message, and the dashboard reads it by that.
    for (const { id } of [guide!, shop!]) await d.said({ id: `m-${id}`, chatId: chatOf(id), senderId: "user-1", text: "/status" });
    const asks = async (about: string) => {
      const { jobs, elsewhere } = await d.live(chatOf(about));
      return { jobs, elsewhere };
    };
    expect(await asks(guide!.id)).toEqual({ jobs: [], elsewhere: 1 });
    d.missions.stop(shop!.id, "Sam");
    expect(await asks(guide!.id)).toEqual({ jobs: [], elsewhere: undefined });
    // Beside the page of the one that ended, the other is still something else that runs.
    expect(await asks(shop!.id)).toEqual({ jobs: [], elsewhere: 1 });
  });

  test("a job that ends is gone from the next read; a mission stays an hour in the strip, marked as it ended, and /status lists neither", async () => {
    const d = await install();
    const job = d.command("chat-1");
    const mission = d.mission("Tidy the old logs");
    expect(await d.said({ id: "m5", senderId: "user-1", text: "/status" })).toContain("Running from this chat (2):");
    expect((await d.live("chat-1")).jobs.map((row) => row.id)).toEqual([job.id, mission.id]);
    d.jobs.kill(job.id, "test");
    await eventually(() => d.jobs.running("nouva").length === 0, 4_000, "the command ended");
    d.missions.stop(mission.id, "Sam");
    const after = await d.live("chat-1");
    expect([after.jobs.map((row) => [row.id, row.mission?.state]), after.elsewhere]).toEqual([[[mission.id, "stopped"]], undefined]);
    expect(await d.said({ id: "m6", senderId: "user-1", text: "/status" })).not.toContain("Running from");
    // An hour on, its notice and Work say it: the strip is empty.
    d.later(60 * 60_000);
    expect((await d.live("chat-1")).jobs).toEqual([]);
  });

  test("a mission's own marks: queued after another with what holds it, held up with when it tries again", async () => {
    const d = await install();
    const first = d.mission("The gate");
    const second = d.mission("The release", { after: first.id });
    d.missions.wait(d.missions.find(first.id)!, "retry", "the model did not answer", false);
    // Asked in the chat first: its conversation is kept from then, and the dashboard reads it by that.
    expect(await d.said({ id: "m8", senderId: "user-1", text: "/status" })).toMatch(/- A mission · \d+s · held up: The gate\n- A mission · \d+s · queued: The release\n/);
    const rows = Object.fromEntries((await d.live("chat-1")).jobs.map((row) => [row.command, standing(row)]));
    expect(rows).toEqual({
      "The gate": { state: "held up", worked: "number", retry: "number", queuedFor: undefined },
      "The release": { state: "queued", worked: "undefined", retry: "undefined", queuedFor: d.missions.queuedFor(second.id) ?? "" },
    });
    expect(rows["The release"]!.queuedFor).toContain("The gate");
  });

  test("a mission that asked its person something says so for as long as nobody has answered, also while it works on", async () => {
    const d = await install();
    const mission = d.mission("The guide");
    expect(await d.said({ id: "m9", senderId: "user-1", text: "/status" })).toContain("working: The guide");
    const row = async () => (await d.live("chat-1")).jobs.map((one) => ({ state: one.mission?.state, asks: one.mission?.asks }));
    expect(await row()).toEqual([{ state: "working", asks: undefined }]);
    expect(d.missions.ask(mission.id, { question: "Which language is it for?", meanwhile: true })).toMatchObject({ meanwhile: true });
    expect(await row()).toEqual([{ state: "working", asks: true }]);
    expect(d.missions.answer(mission.id, "Indonesian", { name: "Sam" })).toHaveProperty("mission");
    expect(await row()).toEqual([{ state: "working", asks: undefined }]);
  });

  test("a row whose Stop would be refused says so: every row to an account that only reads, another person's mission to an operator", async () => {
    const d = await install();
    // The chat is Rina's: she wrote in it first, and her dashboard account is the same person in People.
    d.bench.config.people = [{ key: "rina", name: "Rina", ids: ["web:u1", "telegram:user-1"] }] as never;
    d.bench.gateway.receive(envelope({ id: "m1", senderId: "user-1", mentions: ["nouva"], text: "run the build and the dev server", timestamp: Date.now() }));
    await eventually(() => d.jobs.running("nouva").length === 2, 4_000, "the command and the server");
    await d.bench.pipeline.idle();
    const [command, server] = d.jobs.running("nouva");
    const own = d.mission("Tidy the old logs");
    d.mission("Renew the certificate", { owner: "telegram:999" });
    const refused = async () => Object.fromEntries((await d.live("chat-1")).jobs.map((row) => [row.command, row.stoppable]));
    expect([command!.command, server!.command, own.owner]).toEqual(["sleep 31", "sleep 32", "telegram:user-1"]);

    // An admin stops any of them: nothing is marked.
    expect(await refused()).toEqual({ "sleep 31": undefined, "sleep 32": undefined, "Tidy the old logs": undefined, "Renew the certificate": undefined });
    // An operator stops what the routes let them: the chat's own work, and a mission that is theirs.
    d.as({ kind: "user", actor: "rina", role: "operator", user: { id: "u1", username: "rina" } });
    expect(await refused()).toEqual({ "sleep 31": undefined, "sleep 32": undefined, "Tidy the old logs": undefined, "Renew the certificate": false });
    // An account that only reads stops nothing.
    d.as({ kind: "user", actor: "rina", role: "viewer", user: { id: "u1", username: "rina" } });
    expect(await refused()).toEqual({ "sleep 31": false, "sleep 32": false, "Tidy the old logs": false, "Renew the certificate": false });
  });

  test("a mission is named as its page names it: by its title, and by its goal on one line where its record holds none", async () => {
    const d = await install();
    const titled = d.mission("The client upgrade", { goal: "Move the client to the new API.\nThen run its tests." });
    // A record from before missions had a title holds none.
    const store = new MissionStore(d.bench.db);
    store.save({ ...d.mission("Mail"), title: "", goal: "Sum up the week's mail.\n  Then file it." });
    // The second, saved over the first's record, is a new start of its own and waits its turn: it says so.
    expect(await d.said({ id: "m7", senderId: "user-1", text: "/status" })).toMatch(/- A mission · \d+s · working: The client upgrade\n- A mission · \d+s · queued: Sum up the week's mail\. Then file it\.\n/);
    expect((await d.live("chat-1")).jobs.map((row) => row.command)).toEqual(["The client upgrade", "Sum up the week's mail. Then file it."]);
    expect(titled.title).toBe("The client upgrade");
  });

  test("a room's read holds every member's work in it, and counts what its members run elsewhere", async () => {
    const d = await install({ members: ["nouva", "nox"] });
    const nouvas = d.command("room-1");
    const noxs = d.command("room-1", { agentId: "nox" });
    d.command("chat-7", { agentId: "nox" });
    d.mission("Renew the certificate", { chatId: "chat-7" });
    d.mission("Tidy the old logs", { chatId: "room-1" });
    const room = await d.room("room-1");
    expect(room.jobs.map(shape)).toEqual([{ command: nouvas.command, kind: "command" }, { command: noxs.command, kind: "command" }, { command: "Tidy the old logs", kind: "mission", agentId: "nouva", state: "working" }]);
    expect(room.elsewhere).toBe(2);
  });
});
