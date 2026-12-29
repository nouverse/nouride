/**
 * What an app sees and does of its person's beside its own conversations, through `/mcp` as an app calls it: their
 * missions, their automations, and what waits for their yes. Each needs a permission of its own, and none reaches past
 * the person or the agents of the connection.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { type ApprovalRequest, LOCAL_GATEWAY_ID } from "@nouride/shared";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { CronStore, type JobInput } from "@/modules/cron/cron.store.ts";
import { SCOPES, type Scope } from "@/modules/mcp-server/scopes.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { eventually, tempDir } from "../helpers.ts";
import { missionsHarness } from "../missions/harness.ts";
import { type AppBench, appBench, MIRA, MIRA_CHAT } from "./app-bench.ts";

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

const DAY = 86_400_000;
const use = (name: string, args: object, id = "c1") => ({ toolCalls: [{ id, name, args }] });
const refusal = (text: string) => ({ isError: true, text });
/** The audit's rows of one action, as they are kept. */
const audited = (b: AppBench, action: string) => (b.audit.flush(), b.audit.recent(500).filter((row) => row.action === action));

/** The bench with missions of nova's and kelana's, and automations over a database of their own. */
async function start(given: Parameters<typeof appBench>[0] = {}) {
  const h = await missionsHarness({ agents: ["nova", "kelana"] });
  const db: SqliteDb = openDatabase(join(tempDir("app-work"), "cron.db"));
  await migrate(db);
  const cron = new CronStore({ db, config: DEFAULT_CONFIG.cron, timezone: "Asia/Jakarta" });
  const b = await appBench({
    missions: h.missions,
    notes: h.notes,
    cron,
    ...given,
    configure: async (config, over) => {
      config.dashboard.publicUrl = "https://agents.example.com";
      config.daemon.timezone = "Asia/Jakarta";
      await given.configure?.(config, over);
    },
  });
  closing.push(() => db.close(), () => b.close());
  return { b, h, cron };
}

type Started = Awaited<ReturnType<typeof start>>;
/** A mission as Mira's own dashboard makes one. */
const hers = { startedBy: "usr_mira", gatewayId: LOCAL_GATEWAY_ID, chatId: "missions", owner: MIRA };
const rios = { startedBy: "555", gatewayId: "telegram:main", chatId: "555", owner: "telegram:555" };
const DRAFT = { agent: "nova", title: "The invoices of June", goal: "June's invoices are in one sheet.", summary: "One sheet with every invoice of June. It takes about an hour." };
const kept = ({ h }: Started): Mission => h.store.open()[0]!;

describe("a permission of its own for each", () => {
  const NEEDS: Record<string, [Scope, string]> = {
    missions_list: ["missions", "see missions"],
    mission_read: ["missions", "see missions"],
    mission_draft: ["missions", "draft missions"],
    mission_start: ["missions:start", "start missions"],
    schedules_list: ["schedules", "see automations"],
    schedule_read: ["schedules", "see automations"],
    approvals_list: ["approvals", "see or answer approvals"],
    approval_answer: ["approvals", "see or answer approvals"],
  };

  test("a connection without it is not offered the tool, and is refused it by name, with every other permission on", async () => {
    const { b, h } = await start();
    const mission = await h.start("Count the stock", { ...hers, proposed: true });
    for (const [tool, [scope, what]] of Object.entries(NEEDS)) {
      const without = b.connect({ scopes: SCOPES.filter((one) => one !== scope) });
      const offered = ((await b.rpc(without.value, "tools/list")).result!.tools as { name: string }[]).map((one) => one.name);
      expect(offered).not.toContain(tool);
      expect(await b.call(without.value, tool, { ...DRAFT, mission: mission.id, schedule: "x", approval: "x", answer: "allow" })).toMatchObject(refusal(`This app may not ${what}. Its owner can allow it on Nouride's Connected apps page.`));
      const alone = b.connect({ scopes: [scope] });
      expect(((await b.rpc(alone.value, "tools/list")).result!.tools as { name: string }[]).map((one) => one.name).sort()).toEqual(Object.keys(NEEDS).filter((one) => NEEDS[one]![0] === scope).sort());
    }
    // Nothing of it was done on the way: that draft still waits, alone.
    expect(h.store.open().map((one) => [one.id, one.startedAt])).toEqual([[mission.id, null]]);
  });

  test("one made without saying has none of them", async () => {
    const { b } = await start();
    const { value } = b.connect({ scopes: ["agents"] });
    const offered = ((await b.rpc(value, "tools/list")).result!.tools as { name: string }[]).map((one) => one.name);
    expect(offered.filter((one) => one in NEEDS)).toEqual([]);
  });

  test("an app whose person is gone from People, or may only read, does none of it", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions", "missions:start"] });
    const draft = await h.start("Count the stock", { ...hers, proposed: true });
    b.accounts.set("usr_mira", { role: "viewer" });
    expect(((await b.rpc(value, "tools/list")).result!.tools as { name: string }[]).map((one) => one.name)).toEqual(["missions_list", "mission_read"]);
    for (const [tool, args] of [["mission_draft", DRAFT], ["mission_start", { mission: draft.id }]] as const) {
      expect(await b.call(value, tool, args)).toMatchObject(refusal("The account of the person this app acts for may only read here, so nothing is sent or changed for them."));
    }
    b.bench.config.people = [];
    expect(await b.call(value, "missions_list")).toMatchObject(refusal("The account this app was connected under is not its person's any more, so the app reads and does nothing here. An admin can set it up again on Nouride's Connected apps page."));
    expect(h.store.open()).toHaveLength(1);
  });
});

describe("missions", () => {
  test("those of its person and its agents: what needs them first, then what is at work, then what ended this week", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions"] });
    const old = await h.start("Sort the archive", { ...hers, title: "The archive" });
    h.missions.stop(old.id, "Mira");
    h.tick(8 * DAY);
    const stopped = await h.start("Count the stock", { ...hers, title: "The stock" });
    h.missions.stop(stopped.id, "Mira");
    h.tick(1_000);
    const working = await h.start("Write the report", { ...hers, title: "The report" });
    await h.plan(working.id, [{ text: "Read", state: "done" }, { text: "Drop the old one", state: "skipped", reason: "gone" }, { text: "Write", state: "active" }]);
    h.tick(1_000);
    const queued = await h.start("Tidy the shelf", { ...hers, title: "The shelf" });
    h.tick(1_000);
    const draft = await h.start("Plan July", { ...hers, title: "July", proposed: true });
    // Another person's, another agent's, and nobody's: the last an admin alone sees.
    await h.start("Rio's own", { ...rios, title: "Rio's" });
    await h.start("Kelana's work", { ...hers, agentId: "kelana", title: "Kelana's" });
    await h.start("From the command line", { ...hers, startedBy: "cli", owner: null, title: "Nobody's" });

    const { data } = await b.call(value, "missions_list");
    expect(data.missions).toEqual([
      { mission: draft.id, title: "July", agent: "nova", state: "draft", waits_for: "its owner to start it", updated: new Date(draft.updatedAt).toISOString(), page: `https://agents.example.com/dashboard/missions/${draft.id}` },
      { mission: queued.id, title: "The shelf", agent: "nova", state: "queued", waits_for: "its turn: other missions are at work", updated: expect.any(String), page: expect.any(String) },
      { mission: working.id, title: "The report", agent: "nova", state: "working", steps: "2 of 3 done", updated: expect.any(String), page: expect.any(String) },
      { mission: stopped.id, title: "The stock", agent: "nova", state: "stopped", why: "stopped by Mira", updated: expect.any(String), page: expect.any(String) },
    ]);
  });

  test("fifty at most, said to go on; and a long reason is cut", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions"] });
    const failed = await h.start("Mine", hers);
    h.missions.stop(failed.id, "y".repeat(400));
    const only = await b.call(value, "missions_list");
    expect((only.data.missions[0] as unknown as { why: string }).why).toHaveLength(300);
    expect(Object.keys(only.data)).toEqual(["missions"]);
    for (let n = 0; n < 50; n += 1) await h.start("Mine", { ...hers, proposed: true });
    const { data } = await b.call(value, "missions_list");
    expect([data.missions.length, (data as unknown as { more?: true }).more]).toEqual([50, true]);
  });

  test("an admin's app has the admin's own, and never everybody's", async () => {
    const { b, h } = await start();
    b.accounts.set("usr_mira", { role: "admin" });
    const mine = await h.start("Mine", hers);
    const his = await h.start("Rio's own", rios);
    const { value } = b.connect({ scopes: ["missions"] });
    expect((await b.call(value, "missions_list")).data.missions.map((one) => one.mission)).toEqual([mine.id]);
    expect(await b.call(value, "mission_read", { mission: his.id })).toMatchObject({ isError: true });
  });

  test("one read whole: what shows it is done, its steps, and what it asks its person", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions"] });
    const mission = await h.start("The report is written.", { ...hers, title: "The report", checks: ["test -s report.md"], review: "It names every source" });
    await h.plan(mission.id, [{ text: "Read", state: "done", note: "12 pages" }, { text: "Write", state: "active" }]);
    h.turn(mission, {}, () => void h.missions.ask(mission.id, { question: "Which month?", options: ["June", "July"] }));
    await h.settle();
    const { data } = await b.call(value, "mission_read", { mission: mission.id });
    expect(data as unknown).toEqual({
      mission: mission.id,
      title: "The report",
      agent: "nova",
      state: "waiting",
      waits_for: "its owner's answer to its question",
      why: expect.stringContaining("Which month?"),
      question: { text: "Which month?", choices: ["June", "July"] },
      goal: "The report is written.",
      done_when: 'the commands pass (`test -s report.md`), then the reviewer agrees: "It names every source"',
      steps: [{ text: "Read", state: "done", note: "12 pages" }, { text: "Write", state: "active" }],
      started: expect.any(String),
      updated: expect.any(String),
      page: `https://agents.example.com/dashboard/missions/${mission.id}`,
    });
  });

  test("its result, report and files once it is done, a long report cut and said to go on; not while it is only claimed", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions"] });
    const mission = await h.start("The report is written.", { ...hers, title: "The report" });
    const read = async () => (await b.call(value, "mission_read", { mission: mission.id })).data as unknown as Record<string, unknown>;
    let judged = (_verdict: { pass: boolean; findings: string; tokens: number }) => {};
    h.setReview(() => new Promise((resolve) => (judged = resolve)));
    h.turn(mission, {}, () => void h.missions.claim(mission.id, { kind: "done", summary: "Written.", report: "x".repeat(40_001), files: [{ path: `${mission.workdir}/out/report.pdf`, send: true }] }));
    await h.settle();
    expect(await read()).toMatchObject({ state: "checking" });
    expect(Object.keys(await read())).not.toContain("result");
    expect(Object.keys(await read())).not.toContain("report");
    judged({ pass: true, findings: "", tokens: 0 });
    await h.settle();
    const done = await read();
    expect(done).toMatchObject({ state: "done", result: "Written.", report_goes_on: true, files: ["out/report.pdf"], ended: expect.any(String) });
    expect((done.report as string).length).toBe(40_000);
  });

  test("one of another person's, of an agent it was not given, and one that never was are refused in the same words", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions", "missions:start"] });
    const his = await h.start("Rio's own", { ...rios, proposed: true });
    const kelanas = await h.start("Kelana's work", { ...hers, agentId: "kelana", proposed: true });
    for (const mission of [his.id, kelanas.id, "msn_nothing", "", undefined, 5]) {
      expect(await b.call(value, "mission_read", { mission })).toMatchObject(refusal("There is no such mission. missions_list has the ones this app may see."));
      expect(await b.call(value, "mission_start", { mission })).toMatchObject(refusal("There is no such mission for this app to start."));
    }
    expect(h.store.open().map((one) => one.startedAt)).toEqual([null, null]);
  });
});

describe("a mission drafted by an app", () => {
  test("waits in its person's own chat under the app's name, is theirs, and runs nothing", async () => {
    const made = await start();
    const { b, h } = made;
    const { value } = b.connect({ scopes: ["missions"], name: "Claude Code", label: "claude_code" });
    const { data, isError } = await b.call(value, "mission_draft", { ...DRAFT, brief: "The mails are under Invoices.", checks: ["test -s june.csv", " "], workdir: "/srv/books" });
    await h.settle();
    expect(isError).toBe(false);
    const draft = kept(made);
    expect(draft).toMatchObject({
      status: "waiting", waitKind: "accept", startedAt: null, agentId: "nova", title: DRAFT.title, goal: DRAFT.goal, gist: DRAFT.summary, checks: ["test -s june.csv"], reviewOn: false, workdir: "/srv/books",
      // In her chat with the household's bot, as her; hers; the app named; and marked as words from outside.
      gatewayId: "telegram:main", chatId: MIRA_CHAT, startedBy: MIRA_CHAT, owner: MIRA, byAgent: null, byApp: "Claude Code", untrusted: true,
    });
    expect(h.briefs.get(draft.id)).toBe("The mails are under Invoices.");
    expect(h.told.map((one) => one.mission)).toEqual([draft.id]);
    expect(h.told[0]!.text).toContain("from Claude Code: The invoices of June");
    expect(h.queued).toEqual([]);
    expect(data as unknown).toEqual({
      mission: draft.id, title: DRAFT.title, agent: "nova", state: "draft", waits_for: "its owner to start it",
      told: "Its owner was sent it in their own chat, and starts it from there or from its page.",
      page: `https://agents.example.com/dashboard/missions/${draft.id}`,
    });
    expect(audited(b, "mission_drafted")).toMatchObject([{ actor: "mcp:claude_code", agentId: "nova", details: { mission: draft.id } }]);
  });

  test("with no chat of theirs up, it waits on the Missions page alone, and the app is told so", async () => {
    const made = await start();
    made.b.bench.config.people = [{ key: "mira", name: "Mira", ids: [MIRA] }];
    const { value } = made.b.connect({ scopes: ["missions"] });
    const { data } = await made.b.call(value, "mission_draft", DRAFT);
    expect(kept(made)).toMatchObject({ gatewayId: LOCAL_GATEWAY_ID, chatId: "missions", startedBy: "usr_mira", owner: MIRA });
    expect((data as unknown as { told: string }).told).toBe("Its owner has no chat connected here: it waits in the Backlog on their Missions page.");
  });

  test("a reviewer judges it by what the app wrote; with neither a check nor that, by the goal", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions"] });
    await b.call(value, "mission_draft", { ...DRAFT, checks: ["test -s june.csv"], review: "No invoice is there twice" });
    await b.call(value, "mission_draft", DRAFT);
    expect(h.store.recent(5).map((one) => [one.checks.length, one.reviewOn, one.review]).sort()).toEqual([[0, true, null], [1, true, "No invoice is there twice"]]);
  });

  test("a brief that could not be written is said", async () => {
    const h = await missionsHarness({ briefWritten: async () => { throw new Error("the disk is full"); } });
    const { b } = await start({ missions: h.missions });
    const { data } = await b.call(b.connect({ scopes: ["missions"] }).value, "mission_draft", { ...DRAFT, brief: "All of it." });
    expect((data as unknown as { brief_failed: string }).brief_failed).toContain("the disk is full");
  });

  test("what is missing or is no mission is refused, and nothing is kept", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions"] });
    const draft = (over: object) => b.call(value, "mission_draft", { ...DRAFT, ...over });
    expect(await draft({ agent: "kelana" })).toMatchObject(refusal("This app may draft for nova."));
    expect(await draft({ title: " " })).toMatchObject(refusal("`title` is what the work is called: a draft needs one."));
    expect(await draft({ goal: undefined })).toMatchObject(refusal("`goal` is what must be true once it is done: a draft needs one."));
    expect(await draft({ summary: 5 })).toMatchObject(refusal("`summary` is what the work is, for its owner to decide on: a draft needs one."));
    expect(await draft({ checks: "test -s june.csv" })).toMatchObject(refusal("`checks` is a list of commands, each a string."));
    expect(await draft({ checks: ["true", 5] })).toMatchObject({ isError: true });
    expect(await draft({ brief: "x".repeat(100_001) })).toMatchObject(refusal("That brief is too long: at most 100000 characters."));
    // The missions' own rules hold for an app's as for anybody's.
    expect((await draft({ title: "x".repeat(61) })).text).toContain("at most 60 characters");
    expect((await draft({ workdir: "books" })).text).toContain("`workdir` is an absolute path");
    expect(await draft({ workdir: "/a".repeat(2_049) })).toMatchObject({ isError: true, text: "`workdir` is a folder's path, at most 4096 characters." });
    h.missionOff.add("nova");
    expect((await draft({})).text).toBe("Nova's `mission` tool is off, so it cannot be given a mission. Turn it on in its Tools tab.");
    expect(h.store.recent(5)).toEqual([]);
  });

  test("twenty a day from one app for one person, counted without those its agents drafted for it", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions"], name: "Zed" });
    for (let n = 0; n < 20; n += 1) expect((await b.call(value, "mission_draft", DRAFT)).isError).toBe(false);
    expect(await b.call(value, "mission_draft", DRAFT)).toMatchObject(refusal("Zed has drafted 20 missions in the last day, the most an app may."));
    // Another of her apps has its own count, and so has the next day.
    expect((await b.call(b.connect({ scopes: ["missions"], name: "Codex" }).value, "mission_draft", DRAFT)).isError).toBe(false);
    h.tick(DAY + 1);
    expect((await b.call(value, "mission_draft", DRAFT)).isError).toBe(false);
    const agents = { ...hers, byApp: "Zed", byAgent: "nova", proposed: true, title: "An agent's" };
    for (let n = 0; n < 19; n += 1) await h.start("Count the stock", agents);
    expect((await b.call(value, "mission_draft", DRAFT)).isError).toBe(false);
  });

  test("none for an agent that takes no messages from that person, and none of its drafts is started", async () => {
    const pack = (id: string) => ({ id, configToml: '[llm]\nprovider = "test"\n\n[security]\nsender_allowlist = ["telegram:555"]\n' });
    const { b, h } = await start({ agents: [pack("nova"), "kelana"], config: { security: { access: { mode: "allowlist", allowlist: [MIRA, "telegram:555"] } } } });
    const draft = await h.start("Count the stock", { ...hers, proposed: true });
    const { value } = b.connect({ scopes: ["missions", "missions:start"] });
    for (const [tool, args] of [["mission_draft", DRAFT], ["mission_start", { mission: draft.id }]] as const) {
      expect(await b.call(value, tool, args)).toMatchObject(refusal("Nova does not take messages from Mira."));
    }
    expect(h.store.open().map((one) => [one.id, one.startedAt])).toEqual([[draft.id, null]]);
  });
});

describe("a draft started by an app", () => {
  test("runs as its person's own yes would have it run, and the record says who", async () => {
    const made = await start();
    const { b, h } = made;
    const { value } = b.connect({ scopes: ["missions", "missions:start"], name: "Zed", label: "zed" });
    await b.call(value, "mission_draft", DRAFT);
    const draft = kept(made);
    const { data, isError } = await b.call(value, "mission_start", { mission: draft.id });
    await h.settle();
    expect([isError, (data as unknown as { state: string }).state]).toEqual([false, "working"]);
    expect(h.store.get(draft.id)).toMatchObject({ status: "running", owner: MIRA, startedBy: MIRA_CHAT, untrusted: true });
    expect(h.queued.map((one) => one.chatId)).toEqual([draft.id]);
    expect(audited(b, "mission_started")).toMatchObject([{ actor: "mcp:zed", agentId: "nova", details: { mission: draft.id } }]);
    // Once is all: it is no draft any more, and an app says no other yes to a mission.
    expect(await b.call(value, "mission_start", { mission: draft.id })).toMatchObject(refusal("That mission is no draft: it is working."));
  });

  test("a result that waits for its person is never accepted by it", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions:start"] });
    const mission = await h.start("The report is written.", hers);
    h.reviewerDown();
    h.turn(mission, {}, () => void h.missions.claim(mission.id, { kind: "done", summary: "Written.", report: "", files: [] }));
    await h.settle();
    expect(h.store.get(mission.id)).toMatchObject({ status: "waiting", waitKind: "accept" });
    expect(await b.call(value, "mission_start", { mission: mission.id })).toMatchObject(refusal("That mission is no draft: it is waiting."));
    expect(h.store.get(mission.id)!.status).toBe("waiting");
  });

  test("one an agent proposed in her chat becomes hers; one she only reads of, in a group, is not hers to start", async () => {
    const { b, h } = await start();
    const { value } = b.connect({ scopes: ["missions:start"] });
    b.bench.sessions.keepOpened({ agentId: "nova", gatewayId: "telegram:main", chatId: MIRA_CHAT }, `telegram:${MIRA_CHAT}`);
    const proposed = await h.start("Tidy the shelf", { gatewayId: "telegram:main", chatId: MIRA_CHAT, startedBy: "nouride:system", owner: null, byAgent: "nova", proposed: true });
    expect((await b.call(value, "mission_start", { mission: proposed.id })).isError).toBe(false);
    expect(h.store.get(proposed.id)).toMatchObject({ owner: MIRA });
    // Rio's, told in Mira's chat: she sees it, and its start is Rio's.
    const his = await h.start("Rio's own", { ...rios, chatId: MIRA_CHAT, proposed: true });
    expect(await b.call(value, "mission_start", { mission: his.id })).toMatchObject(refusal("That draft is not Mira's to start."));
    expect(h.store.get(his.id)!.startedAt).toBeNull();
  });
});

describe("automations", () => {
  const job = (over: Partial<JobInput>): JobInput => ({ agentId: "nova", name: "The news", trigger: { kind: "cron", expr: "0 9 * * *" }, payload: { kind: "agentTurn", message: "Sum up the news" }, target: { gatewayId: "telegram:main", chatId: MIRA_CHAT }, createdBy: "usr_mira", owner: MIRA, ...over }) as JobInput;

  test("those of its person and its agents, with when each runs next and how it went last", async () => {
    const { b, cron } = await start();
    const { value } = b.connect({ scopes: ["schedules"] });
    const news = cron.create(job({}));
    const run = cron.startRun(news.id);
    cron.finishRun(run.id, { status: "success", result: "Quiet today." });
    const off = cron.create(job({ name: "The backup", trigger: { kind: "every", everyMs: 3_600_000 }, enabled: false }));
    cron.create(job({ name: "Rio's", owner: "telegram:555", target: { gatewayId: "telegram:main", chatId: "555" } }));
    cron.create(job({ name: "Kelana's", agentId: "kelana" }));
    const { data } = await b.call(value, "schedules_list");
    expect(data.schedules).toEqual([
      { schedule: news.id, name: "The news", agent: "nova", state: "on", when: "cron `0 9 * * *` (Asia/Jakarta)", next: new Date(news.nextRunAt!).toISOString(), last: { at: expect.any(String), went: "success", ended: expect.any(String) }, page: `https://agents.example.com/dashboard/automations/${news.id}` },
      { schedule: off.id, name: "The backup", agent: "nova", state: "off", when: "every 1h", page: `https://agents.example.com/dashboard/automations/${off.id}` },
    ]);
  });

  test("one read whole: what it does and what its last runs said", async () => {
    const { b, cron } = await start();
    const { value } = b.connect({ scopes: ["schedules"] });
    const news = cron.create(job({}));
    for (let n = 1; n <= 6; n += 1) cron.finishRun(cron.startRun(news.id).id, n === 6 ? { status: "error", result: "The page did not answer." } : { status: "success", result: `Day ${n}` });
    const { data } = await b.call(value, "schedule_read", { schedule: news.id });
    const read = data as unknown as { does: string; runs: { went: string; said?: string }[] };
    expect(read.does).toBe('nova works on: "Sum up the news"');
    expect(read.runs.map((run) => [run.went, run.said])).toEqual([["error", "The page did not answer."], ["success", "Day 5"], ["success", "Day 4"], ["success", "Day 3"], ["success", "Day 2"]]);
  });

  test("the address of a webhook is told to no app: whoever holds it can run the automation", async () => {
    const { b, cron } = await start();
    const { value } = b.connect({ scopes: ["schedules"] });
    const hook = cron.create(job({ name: "On a push", trigger: { kind: "webhook" } }));
    expect(hook.webhookToken!.length).toBeGreaterThan(10);
    const said = [await b.call(value, "schedules_list"), await b.call(value, "schedule_read", { schedule: hook.id })];
    for (const answer of said) {
      expect(answer.text).toContain("when its webhook is called");
      expect(answer.text).not.toContain(hook.webhookToken!);
    }
  });

  test("a proposed one waits for its owner; another's, another agent's and one that never was read the same", async () => {
    const { b, cron } = await start();
    const { value } = b.connect({ scopes: ["schedules"] });
    const proposed = cron.create(job({ owner: undefined, proposal: { by: "nova", gatewayId: "telegram:main", chatId: "555", for: "555", at: 1 }, enabled: false }));
    const his = cron.create(job({ owner: "telegram:555", target: { gatewayId: "telegram:main", chatId: "555" } }));
    const kelanas = cron.create(job({ agentId: "kelana" }));
    const nothing = refusal("There is no such automation. schedules_list has the ones this app may see.");
    for (const schedule of [proposed.id, his.id, kelanas.id, "cron_x", "", undefined]) expect(await b.call(value, "schedule_read", { schedule })).toMatchObject(nothing);
    // Its card went to a chat she never wrote in: hers all the same, since it was asked for by her.
    const mine = cron.create(job({ proposal: { by: "nova", gatewayId: "telegram:main", chatId: MIRA_CHAT, for: MIRA_CHAT, at: 1 }, enabled: false }));
    expect((await b.call(value, "schedule_read", { schedule: mine.id })).data as unknown).toMatchObject({ state: "proposed", waits_for: "its owner to turn it on" });
  });
});

describe("what waits for a yes", () => {
  /** A question put to somebody, as the gate keeps one that a turn raised. */
  const asks = (b: AppBench, over: Partial<Parameters<AppBench["gate"]["request"]>[0]> = {}): ApprovalRequest => {
    void b.gate.request({ agentId: "nova", gateway: "telegram", gatewayId: "telegram:main", chatId: MIRA_CHAT, senderId: MIRA_CHAT, tool: "exec", params: { command: "rm -r build" }, grantable: true, autoCoverable: true, reason: "it deletes a folder", ...over });
    return b.gate.pending().at(-1)!;
  };
  const opened = (b: AppBench, chatId = MIRA_CHAT, by = `telegram:${chatId}`) => b.bench.sessions.keepOpened({ agentId: "nova", gatewayId: "telegram:main", chatId }, by);

  test("one its own agent asked for is allowed by the app, the agent goes on, and the person's chat says who said so", async () => {
    const { b } = await start({ turns: [use("probe", { target: "the disk" }), { text: "Probed." }] });
    const { value } = b.connect({ scopes: ["agents", "approvals"], name: "Zed" });
    const asked = await b.call(value, "agent_ask", { agent: "nova", message: "Probe the disk", wait: 60 });
    const [waiting] = (await b.call(value, "approvals_list")).data.approvals;
    expect(waiting).toEqual({ id: asked.data.approvals[0]!.id, agent: "nova", tool: "probe", what: expect.any(String), why: "it touches the box", asked: expect.any(String), conversation: asked.data.conversation } as never);
    await eventually(() => b.chat.sent.length === 1);
    expect((await b.call(value, "approval_answer", { approval: waiting!.id, answer: "allow" })).data as unknown).toEqual({ approval: waiting!.id, agent: "nova", answered: "allowed once" });
    expect((await b.call(value, "conversation_read", { conversation: asked.data.conversation, wait: 60 })).data).toMatchObject({ state: "done", reply: "Probed." });
    expect(b.gate.get(waiting!.id)).toMatchObject({ status: "approved", decision: "allow-once", resolvedBy: "mcp:zed" });
    await eventually(() => b.chat.settled.some((one) => one.text.startsWith("✅ Approved by Mira, through Zed: **nova** may run **probe**")));
    expect((await b.call(value, "approvals_list")).data.approvals).toEqual([]);
    expect(await b.call(value, "approval_answer", { approval: waiting!.id, answer: "deny" })).toMatchObject(refusal("Nothing with that id waits for an answer. approvals_list has what does."));
  });

  test("a call with nothing in it is told by its tool and its reason, with no braces around nothing", async () => {
    const { b } = await start({ turns: [use("probe", {}), { text: "Probed." }] });
    const { value } = b.connect({ scopes: ["agents", "approvals"] });
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "Probe it", wait: 60 });
    expect(data.approvals).toEqual([{ id: expect.any(String), agent: "nova", tool: "probe", why: "it touches the box", asked: expect.any(String) }] as never);
    await b.call(value, "approval_answer", { approval: data.approvals[0]!.id, answer: "allow" });
    expect((await b.call(value, "conversation_read", { conversation: data.conversation, wait: 60 })).data).toMatchObject({ state: "done", reply: "Probed." });
  });

  test("a no is a no", async () => {
    const { b } = await start({ turns: [use("probe", { target: "the disk" }), { text: "I may not." }] });
    const { value } = b.connect({ scopes: ["agents", "approvals"] });
    const asked = await b.call(value, "agent_ask", { agent: "nova", message: "Probe the disk", wait: 60 });
    expect((await b.call(value, "approval_answer", { approval: asked.data.approvals[0]!.id, answer: "deny" })).data as unknown).toMatchObject({ answered: "denied" });
    expect((await b.call(value, "conversation_read", { conversation: asked.data.conversation, wait: 60 })).data).toMatchObject({ state: "done", reply: "I may not." });
    expect(JSON.stringify(b.bench.requests)).not.toContain("probed the disk");
  });

  test("those of its person's other chats too, and never another person's or another agent's", async () => {
    const { b } = await start();
    const { value } = b.connect({ scopes: ["approvals"] });
    opened(b);
    opened(b, "555");
    const mine = asks(b);
    const his = asks(b, { chatId: "555", senderId: "555" });
    const kelanas = asks(b, { agentId: "kelana" });
    const { data } = await b.call(value, "approvals_list");
    expect(data.approvals.map((one) => one.id)).toEqual([mine.id]);
    expect(data.approvals[0]).toMatchObject({ what: "rm -r build", why: "it deletes a folder" });
    expect(Object.keys(data.approvals[0]!)).not.toContain("conversation");
    for (const approval of [his.id, kelanas.id, "nothing", "", undefined]) {
      expect(await b.call(value, "approval_answer", { approval, answer: "allow" })).toMatchObject(refusal("Nothing with that id waits for an answer. approvals_list has what does."));
    }
    expect(b.gate.pending().map((one) => one.id).sort()).toEqual([mine.id, his.id, kelanas.id].sort());
  });

  test("one asked in another app's conversation is theirs as well, and that conversation is not named", async () => {
    const { b } = await start({ turns: [use("probe", { target: "the disk" }), { text: "I may not." }] });
    const other = await b.call(b.connect({ name: "Codex" }).value, "agent_ask", { agent: "nova", message: "Probe the disk", wait: 60 });
    const { value } = b.connect({ scopes: ["approvals"], name: "Zed" });
    const [waiting] = (await b.call(value, "approvals_list")).data.approvals;
    expect([waiting!.id, Object.keys(waiting!)]).toEqual([other.data.approvals[0]!.id, ["id", "agent", "tool", "what", "why", "asked"]]);
    expect((await b.call(value, "approval_answer", { approval: waiting!.id, answer: "deny" })).isError).toBe(false);
  });

  test("an admin's app answers the admin's own, and not everybody's", async () => {
    const { b } = await start();
    b.accounts.set("usr_mira", { role: "admin" });
    opened(b, "555");
    asks(b, { chatId: "555", senderId: "555" });
    expect((await b.call(b.connect({ scopes: ["approvals"] }).value, "approvals_list")).data.approvals).toEqual([]);
  });

  test("what only a person answers is shown and not answered: an admin's, and what every level asks", async () => {
    const { b } = await start();
    b.accounts.set("usr_mira", { role: "admin" });
    const { value } = b.connect({ scopes: ["approvals"] });
    opened(b);
    for (const hardlineClass of ["setting", "persona", "system-packages", "unwatched"] as const) {
      const request = asks(b, { hardlineClass, params: { command: `x ${hardlineClass}` } });
      const shown = (await b.call(value, "approvals_list")).data.approvals.find((one) => one.id === request.id);
      expect(shown).toMatchObject({ only_they_answer: true });
      for (const answer of ["allow", "deny"]) expect(await b.call(value, "approval_answer", { approval: request.id, answer })).toMatchObject(refusal("Only a person answers this one: in their chat, or on Nouride's dashboard."));
      expect(b.gate.get(request.id)!.status).toBe("pending");
      b.gate.resolve(request.id, "deny", "814");
    }
    // One of a class the levels do answer is the app's to answer as well.
    const push = asks(b, { hardlineClass: "force-push" });
    expect((await b.call(value, "approval_answer", { approval: push.id, answer: "allow" })).isError).toBe(false);
  });

  test("one that asks for more than its call shows is told in its own words", async () => {
    const { b } = await start();
    const { value } = b.connect({ scopes: ["approvals"] });
    opened(b);
    const folder = asks(b, { tool: "read", hardlineClass: "folder", params: { path: "/home/peb/photos/a.jpg" }, preview: { kind: "files", paths: ["/home/peb/photos/a.jpg"], clipped: false }, reason: "Nova asks to read /home/peb/photos." });
    const [shown] = (await b.call(value, "approvals_list")).data.approvals as unknown[];
    expect(shown).toEqual({ id: folder.id, agent: "nova", tool: "read", what: "/home/peb/photos/a.jpg", question: "Nova asks to read /home/peb/photos.", asked: expect.any(String), only_they_answer: true });
  });

  test("an answer is `allow` or `deny`: never always, never anything else", async () => {
    const { b } = await start();
    const { value } = b.connect({ scopes: ["approvals"] });
    opened(b);
    const mine = asks(b);
    for (const answer of ["always", "allow-always", "yes", "", undefined]) expect(await b.call(value, "approval_answer", { approval: mine.id, answer })).toMatchObject(refusal("`answer` is `allow` or `deny`."));
    expect(b.gate.get(mine.id)!.status).toBe("pending");
  });

  test("an app that may answer is told to when it asks an agent, one that may not is told it cannot; looking counts as somebody there", async () => {
    const { b } = await start();
    const says = async (scopes: Scope[]) => ((await b.rpc(b.connect({ scopes }).value, "tools/list")).result!.tools as { name: string; description: string }[]).find((one) => one.name === "agent_ask")!.description;
    expect(await says(["agents"])).toContain("you cannot, so tell them and read again later.");
    expect(await says(["agents", "approvals"])).toContain("who answers there, or tells you to: approval_answer.");
    expect(await says(["agents", "approvals"])).not.toContain("you cannot");
    expect(b.reach.hasWatcher()).toBe(false);
    await b.call(b.connect({ scopes: ["approvals"] }).value, "approvals_list");
    expect(b.reach.hasWatcher()).toBe(true);
  });
});
