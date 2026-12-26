/**
 * What the Helpers page is sent (`GET /jobs`, `GET /jobs/:id`), over the real tables: a title, what came of it, what it
 * says so far, whether somebody should look, who stopped it, and what an agent's coding CLI left running, each to whoever
 * may read of it. The turns as the daemon writes them are `pipeline/job-told.test.ts` and `pipeline/waited-helpers.test.ts`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import { childSessionId, sessionIdFor } from "@nouride/shared";
import type { BackgroundJob, BackgroundJobDetail } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { DEADLINE } from "@/modules/jobs/deadline.ts";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import type { CliCommandLeft } from "@/modules/pipeline/brain.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { BackgroundTurns } from "@/modules/turns/background-turns.store.ts";
import { doingFor, wroteFrom } from "@/modules/web/control/job-rows.ts";
import { EventStore } from "@/modules/events/events.store.ts";
import { EventedTurnStore } from "@/modules/events/turn-events.store.ts";
import { registerJobRoutes } from "@/modules/web/control/routes/jobs.ts";
import { tempDir } from "../helpers.ts";

const ACCOUNTS = {
  ana: { kind: "user", actor: "ana", role: "admin", user: { id: "u1", username: "ana", displayName: "", role: "admin" } },
  budi: { kind: "user", actor: "budi", role: "operator", user: { id: "u2", username: "budi", displayName: "", role: "operator" } },
  cli: { kind: "token", actor: "cli", role: "admin" },
} as const;
const LOCAL = "web:dashboard";
/** Each one's own chat with nix. */
const ANA = { agentId: "nix", gatewayId: LOCAL, chatId: "web-ana" };
const BUDI = { agentId: "nix", gatewayId: LOCAL, chatId: "web-budi" };
const NOW = Date.UTC(2026, 8, 24, 12, 0, 0);
const MINUTE = 60_000;

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

type Put = Partial<{ id: string; agent: string; at: { gatewayId: string; chatId: string }; command: string; status: string; exit: number | null; started: number; ended: number | null; kind: string; brief: unknown; report: unknown; turn: string; woke: number; title: string; stoppedBy: string; log: string }>;
/** Conversations of what nix handed on from Ana's chat, each named as the daemon names a helper's and an asked agent's. */
const helperOf = () => childSessionId(sessionIdFor(ANA), "sub");
const askedOf = () => childSessionId(sessionIdFor(ANA), "peer");
type Turn = Partial<{ id: string; at: typeof ANA; session: string; status: string; prompt: string; reply: string; model: string | null; started: number; cause: unknown }>;

async function house() {
  const dir = tempDir("job-rows");
  cleanup.push(() => removePath(dir));
  const db = await openAndMigrate(join(dir, "t.db"));
  cleanup.push(() => db.close());
  mkdirSync(join(dir, "logs"));
  const jobs = new JobStore({ db, logDir: join(dir, "jobs"), maxConcurrentPerAgent: 4 });
  const sessions = new SessionStore(db);
  for (const [where, by] of [[ANA, "web:u1"], [BUDI, "web:u2"]] as const) {
    sessions.save(where, [{ role: "user", content: "hi", timestamp: NOW }], 1);
    db.prepare("UPDATE sessions SET opened_by = ? WHERE id = ?").run(by, sessionIdFor(where));
  }
  let made = 0;
  /** A job's row, as the daemon would have left it. */
  const put = (job: Put = {}): string => {
    const id = job.id ?? `job_${(made += 1)}`;
    const log = join(dir, "logs", `${id}.log`);
    if (job.log !== undefined) writeFileSync(log, job.log);
    const status = job.status ?? "succeeded";
    const started = job.started ?? NOW - 10 * MINUTE;
    db.prepare(
      `INSERT INTO jobs (id, agent_id, gateway_id, chat_id, command, cwd, status, exit_code, log_path, started_at, ended_at, woke_at, kind, brief, report, turn_id, title, stopped_by)
       VALUES (?, ?, ?, ?, ?, '/srv/work', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, job.agent ?? "nix", (job.at ?? ANA).gatewayId, (job.at ?? ANA).chatId, job.command ?? "bun test", status, job.exit ?? null, log, started, job.ended === undefined ? (status === "running" ? null : started + MINUTE) : job.ended, job.woke ?? null, job.kind ?? "command", job.brief ? JSON.stringify(job.brief) : null, job.report ? JSON.stringify(job.report) : null, job.turn ?? null, job.title ?? null, job.stoppedBy ?? null);
    return id;
  };
  const end = (id: string, status: string) => db.prepare("UPDATE jobs SET status = ?, ended_at = ? WHERE id = ?").run(status, NOW, id);
  const turn = (one: Turn = {}): string => {
    const id = one.id ?? `turn_${(made += 1)}`;
    const at = one.at ?? ANA;
    db.prepare("INSERT INTO turn_records (id, session_id, agent_id, gateway_id, chat_id, status, prompt, reply, model, started_at, ended_at, cause) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      id, one.session ?? sessionIdFor(at), at.agentId, at.gatewayId, at.chatId, one.status ?? "done", one.prompt ?? "hi", one.reply ?? "", one.model === undefined ? "a-model" : one.model, one.started ?? NOW, one.status === "running" ? null : (one.started ?? NOW) + 1_000, one.cause ? JSON.stringify(one.cause) : null,
    );
    return id;
  };
  const left: CliCommandLeft[] = [];
  const open: { chatId: string; reason?: string }[] = [];
  const killed: [string, string][] = [];
  const deps = {
    ctx: { config: { people: [], daemon: {} } },
    jobs: Object.assign(jobs, { kill: (id: string, by: string) => (killed.push([id, by]), true) }),
    sessions,
    backgroundTurns: new BackgroundTurns(db),
    externalAgents: { leftNow: (agentId?: string) => left.filter((one) => !agentId || one.agentId === agentId) },
    approvals: { pending: () => open },
    registry: { get: (id: string) => (id === "nouva" ? { config: { id, displayName: "Nouva" } } : undefined) },
    pipeline: { chatTypeOf: () => undefined, agentStatus: (agentId: string) => ({ activity: "working", working: [], jobs: jobs.runningWith(agentId).length + left.filter((one) => one.agentId === agentId).length }) },
  };
  let as: keyof typeof ACCOUNTS = "ana";
  const app = new Hono();
  app.use("*", async (c, next) => {
    c.set("principal" as never, ACCOUNTS[as] as never);
    await next();
  });
  registerJobRoutes(app as never, deps as never);
  const ask = async (who: keyof typeof ACCOUNTS, method: string, path: string) => {
    as = who;
    const response = await app.request(path, { method });
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  const list = async (who: keyof typeof ACCOUNTS = "ana", query = "?all=1") => (JSON.parse((await ask(who, "GET", `/jobs${query}`)).text) as { jobs: BackgroundJob[] }).jobs;
  const row = async (id: string, who: keyof typeof ACCOUNTS = "ana") => (await list(who)).find((job) => job.id === id);
  const page = async (id: string, who: keyof typeof ACCOUNTS = "ana") => JSON.parse((await ask(who, "GET", `/jobs/${encodeURIComponent(id)}`)).text) as BackgroundJobDetail;
  return { put, end, turn, left, open, killed, ask, list, row, page, deps, db };
}

const handedBack = (over: Record<string, unknown> = {}) => ({ agentId: "nix", status: "success", summary: "Done.", files: [], spills: [], metrics: { toolCalls: 1, steps: 1, ms: 1_000 }, ...over });

describe("a row of the list", () => {
  test("has its title, the first paragraph of what came of it, and what it was given cut to its opening; its page has them whole", async () => {
    const h = await house();
    const goal = `Check every link of the docs site. ${"Each page, one by one. ".repeat(60)}`;
    const conclusion = `# Links\n\nHere is what I found:\n\n- 3 broken links, all on **one** page\n\n${"The rest of the report. ".repeat(80)}`;
    const id = h.put({ kind: "helper", command: `helper: ${goal}`, brief: { goal, context: "It is in /srv/docs." }, title: "Broken links in the docs", report: handedBack({ summary: `Let me look at the site first.\n\n${conclusion}`, conclusion }) });
    const row = (await h.row(id))!;
    expect(row).toMatchObject({ title: "Broken links in the docs", status: "succeeded", report: { status: "success", summary: "Here is what I found: 3 broken links, all on one page" } });
    // The list is asked for every few seconds: what is long is not in it.
    expect(row.brief!.goal.length).toBeLessThanOrEqual(500);
    expect(row.brief!.context).toBeUndefined();
    expect(row.command.length).toBeLessThanOrEqual(500);
    expect(row.report!.conclusion).toBeUndefined();
    const { job, steps } = await h.page(id);
    expect(job).toMatchObject({ command: `helper: ${goal}`, brief: { goal, context: "It is in /srv/docs." }, report: { conclusion } });
    expect(steps).toEqual([]);
    // What the page does not say is not sent: where the log is on disk.
    expect(JSON.stringify(row)).not.toContain("logPath");
    expect(JSON.stringify(job)).not.toContain("logPath");
  });

  test("a command says what its agent said when it ended: the turn that end woke, and no other's", async () => {
    const h = await house();
    const [built, silent] = [h.put({ woke: NOW }), h.put({ woke: NOW + 500 })];
    h.turn({ started: NOW + 2_000, reply: "The build is done.\n\nIt took a while.", cause: { via: "job completion", job: built } });
    // The other's turn said nothing, and one an hour later that names it is some other turn's cause.
    h.turn({ started: NOW + 3_000, reply: "", cause: { via: "job completion", job: silent } });
    h.turn({ started: NOW + 60 * MINUTE, reply: "An hour on.", cause: { via: "job completion", job: silent } });
    // Nor one in another chat, nor what its agent said of it a moment before it ended.
    h.turn({ at: BUDI, started: NOW + 1_000, reply: "Elsewhere.", cause: { via: "job completion", job: silent } });
    h.turn({ started: NOW, reply: "It is still running.", cause: { via: "job quiet", job: silent } });
    expect((await h.row(built))!.told).toBe("The build is done.");
    expect((await h.row(silent))!.told).toBeUndefined();
    expect((await h.page(built)).told).toBe("The build is done.\n\nIt took a while.");
  });

  test("while it runs: the newest paragraph a helper wrote, the last line a command printed, and nothing before there is one", async () => {
    const h = await house();
    const helper = h.put({ status: "running", kind: "helper", brief: { goal: "Check the links" }, log: "12:00:00 started: Check the links\n" });
    const quiet = h.put({ status: "running", kind: "ask", brief: { agent: "nox", task: "Audit it" }, log: "12:00:00 started: nix asked nox: Audit it\n" });
    const command = h.put({ status: "running", log: "\u001b[32mpass\u001b[0m a.test.ts\n\nrunning b.test.ts\n\n" });
    // Hours of work are pages of words: the newest are at their end.
    h.turn({ session: helperOf(), status: "running", reply: `${"I read 12 pages.\n\n".repeat(500)}Two links are broken so far`, cause: { via: "delegate", job: helper } });
    h.turn({ session: askedOf(), status: "running", reply: "", cause: { via: "ask_agent", job: quiet } });
    expect((await h.row(helper))!.soFar).toBe("Two links are broken so far");
    expect((await h.row(quiet))!.soFar).toBeUndefined();
    expect((await h.row(command))!.soFar).toBe("running b.test.ts");
  });

  test("an asked agent's page is its work, not what it added once that was handed back", async () => {
    const h = await house();
    const asked = h.put({ kind: "ask", brief: { agent: "nox", task: "Audit it" }, report: handedBack({ agentId: "nox" }) });
    const work = h.turn({ session: askedOf(), reply: "All good.", cause: { via: "ask_agent", job: asked } });
    h.turn({ session: askedOf(), started: NOW + MINUTE, reply: "One more thing.", cause: { via: "ask_agent", job: asked, update: "upd_1" } });
    expect((await h.page(asked)).turnId).toBe(work);
  });

  test("the steps it took while the turn that asked still waited are on its page, and not those of another asked beside it", async () => {
    const h = await house();
    const asking = h.turn({ status: "running" });
    const asked = h.put({ status: "running", kind: "ask", brief: { agent: "nox", task: "Audit it" }, turn: asking, log: "" });
    const events = new EventStore(h.db, Date.now, { strict: true });
    for (const by of ["nox", "nero"]) new EventedTurnStore(h.db, events).step(asking, "tool", `[${by}] cat ${by}.md`, { callId: by, name: "read", via: "ask_agent", by });
    expect((await h.page(asked)).steps.map((step) => step.text)).toEqual(["cat nox.md"]);
  });

  test("a step on its page says what the coding CLI itself says it is for, where it said one", async () => {
    const h = await house();
    const helper = h.put({ kind: "helper", brief: { goal: "Check the links" }, ended: null, status: "running" });
    const turnId = h.turn({ session: helperOf(), status: "running", cause: { via: "delegate", job: helper } });
    const events = new EventStore(h.db, Date.now, { strict: true });
    new EventedTurnStore(h.db, events).step(turnId, "tool", "cat out.log", { callId: "c1", name: "Bash", about: "Read the last errors" });
    expect((await h.page(helper)).steps).toEqual([{ seq: 1, at: expect.any(Number), kind: "tool", text: "cat out.log", callId: "c1", name: "Bash", about: "Read the last errors" }]);
  });

  test("the newest first, twenty unless more is asked for; an agent's are those it started and those it was asked", async () => {
    const h = await house();
    const mine = h.put({ started: NOW });
    const asked = h.put({ agent: "nouva", kind: "ask", brief: { agent: "nix", task: "Fix the build" }, started: NOW + 1 });
    h.put({ agent: "nouva", kind: "ask", brief: { agent: "nox", task: "Audit it" }, started: NOW + 2 });
    for (let n = 0; n < 25; n += 1) h.put({ agent: "nexa", started: NOW - n - 1 });
    expect((await h.list("ana", "?agent=nix")).map((job) => job.id)).toEqual([asked, mine]);
    expect((await h.list("ana", "")).length).toBe(20);
    expect((await h.list("ana", "?limit=5")).length).toBe(5);
    expect((await h.list()).length).toBe(28);
  });
});

describe("whether somebody should look", () => {
  const looks = async (h: Awaited<ReturnType<typeof house>>) => new Map((await h.list()).map((job) => [job.id, [job.needsYou === true, job.look === true]]));

  test("at what did not get to its end, and at what waits for a person; not at what ended well or was stopped", async () => {
    const h = await house();
    const failed = h.put({ status: "failed", exit: 1 });
    const cut = h.put({ status: "interrupted" });
    const well = h.put({ exit: 0 });
    const stopped = h.put({ status: "killed", stoppedBy: "ana" });
    const refused = h.put({ kind: "helper", brief: { goal: "Send it" }, report: handedBack({ status: "requires_human", reason: "not approved" }) });
    const blocked = h.put({ kind: "ask", brief: { agent: "nox", task: "Deploy" }, report: handedBack({ agentId: "nox", summary: "I tried the deploy twice.\n\nBlocked: staging asks for a key I was not given.\nTo unblock: give me the key of staging." }) });
    const said = await looks(h);
    expect([failed, cut, well, stopped, refused, blocked].map((id) => said.get(id))).toEqual([[false, true], [false, true], [false, false], [false, false], [true, true], [true, true]]);
    // What it waits for, before how it got there.
    expect((await h.row(blocked))!.report!.summary).toBe("Blocked: staging asks for a key I was not given. To unblock: give me the key of staging.");
  });

  test("until somebody writes in the chat it reported to: a message or an edit of one, after it ended, there", async () => {
    const h = await house();
    const ended = NOW - 9 * MINUTE;
    const failed = h.put({ status: "failed" });
    const asks = h.put({ kind: "helper", brief: { goal: "Send it" }, report: handedBack({ status: "requires_human" }) });
    const both = async () => [(await looks(h)).get(failed), (await looks(h)).get(asks)];
    const open = [[false, true], [true, true]];
    // Before it ended; in another chat; the agent's own, woken by it or by a schedule; a command the daemon answered.
    h.turn({ started: ended - 1 });
    h.turn({ at: BUDI, started: NOW });
    h.turn({ started: NOW, cause: { via: "job completion", job: failed } });
    h.turn({ started: NOW, cause: { via: "schedule", job: "cron_1" } });
    h.turn({ started: NOW, prompt: "/status", model: null });
    expect(await both()).toEqual(open);
    h.turn({ started: NOW, cause: { via: "edit" } });
    expect(await both()).toEqual([[false, false], [false, false]]);
  });

  test("or until somebody writes to its agent from its page, wherever it reported: that one's alone, and by whoever may read of it", async () => {
    const h = await house();
    const telegram = { gatewayId: "telegram:nix", chatId: "555" };
    const [asks, failed] = [h.put({ at: telegram, kind: "helper", brief: { goal: "Send it" }, report: handedBack({ status: "requires_human" }) }), h.put({ at: telegram, status: "failed" })];
    const running = h.put({ at: telegram, status: "running", log: "" });
    const [ana, budi] = [{ everyone: true, ids: ["web:u1"] }, { everyone: false, ids: ["web:u2"] }];
    const wrote = (reader: typeof ana, agent: string, path: string | undefined) => wroteFrom(h.deps as never, reader, agent, path);
    // To another agent; by an account that may not read of it; from another page, and from one that only names it.
    wrote(ana, "nouva", `/dashboard/jobs/${asks}`);
    wrote(budi, "nix", `/dashboard/jobs/${asks}`);
    for (const path of [undefined, "/dashboard/jobs", `/dashboard/work?from=/jobs/${asks}`, "/dashboard/jobs/job_gone"]) wrote(ana, "nix", path);
    wrote(ana, "nix", `/dashboard/jobs/${running}`);
    const open = async () => [(await looks(h)).get(asks), (await looks(h)).get(failed)];
    expect(await open()).toEqual([[true, true], [false, true]]);
    wrote(ana, "nix", `/dashboard/jobs/${asks}?tab=look`);
    expect(await open()).toEqual([[false, false], [false, true]]);
    // What was written while it ran was not about how it ended.
    h.end(running, "failed");
    expect((await looks(h)).get(running)).toEqual([false, true]);
  });

  test("not at a mission's or an automation's, whose page says how it ended, nor at one with no chat", async () => {
    const h = await house();
    for (const at of [{ gatewayId: "web:mission", chatId: "msn_1" }, { gatewayId: LOCAL, chatId: "cron:cron_1" }, { gatewayId: "", chatId: "" }]) h.put({ at, status: "failed" });
    expect([...(await looks(h)).values()]).toEqual([[false, false], [false, false], [false, false]]);
  });

  test("not at one a restart cut off and that was started again, which says as what", async () => {
    const h = await house();
    const cut = h.put({ status: "interrupted", kind: "helper", brief: { goal: "Check the links" } });
    const next = h.put({ status: "running", kind: "helper", brief: { goal: "Check the links", again: cut }, started: NOW });
    const row = (await h.row(cut))!;
    expect([row.startedAgain, row.look]).toEqual([next, undefined]);
    // Its page is asked for alone: it finds the other by itself.
    expect((await h.page(cut)).job).toMatchObject({ startedAgain: next });
    expect((await h.page(cut)).job.look).toBeUndefined();
  });

  test("at one at work whose question is open: that job's, not another's in the same chat", async () => {
    const h = await house();
    const [asking, other] = [h.put({ status: "running", kind: "helper", brief: { goal: "Send it" }, log: "" }), h.put({ status: "running", log: "" })];
    h.open.push({ chatId: ANA.chatId, reason: `a background task (${asking}: "Send it") wants to run this: it sends mail` });
    // One in another chat, about a command that names the other job.
    h.open.push({ chatId: BUDI.chatId, reason: `it runs: nouride jobs kill ${other}` });
    expect([(await looks(h)).get(asking), (await looks(h)).get(other)]).toEqual([[true, true], [false, false]]);
    h.open.splice(0);
    expect((await looks(h)).get(asking)).toEqual([false, false]);
  });
});

describe("one that never handed anything back", () => {
  test("has on its page all it had written by then, stopped or cut off; its row says no more than that", async () => {
    const h = await house();
    const said = "I read ten pages.\n\nTwo links are broken so far.";
    const own = (id: string, reply: string) => h.turn({ session: helperOf(), status: "cancelled", reply, cause: { via: "delegate", job: id } });
    const brief = { goal: "Check the links" };
    const [stopped, cut, done, silent] = [h.put({ kind: "helper", brief, status: "killed", report: handedBack({ status: "failed", summary: "" }) }), h.put({ kind: "helper", brief, status: "interrupted" }), h.put({ kind: "helper", brief, report: handedBack() }), h.put({ kind: "helper", brief, status: "killed" })];
    for (const id of [stopped, cut, done]) own(id, said);
    own(silent, "");
    const soFar = async (id: string) => [(await h.page(id)).job.soFar, (await h.row(id))!.soFar];
    expect(await soFar(stopped)).toEqual([said, undefined]);
    expect(await soFar(cut)).toEqual([said, undefined]);
    // One that handed its answer back has that, and one that wrote nothing has nothing.
    expect(await soFar(done)).toEqual([undefined, undefined]);
    expect(await soFar(silent)).toEqual([undefined, undefined]);
  });
});

describe("who stopped it", () => {
  test("is said as whoever reads would say it", async () => {
    const h = await house();
    const by = async (stoppedBy: string, who: keyof typeof ACCOUNTS = "ana") => (await h.row(h.put({ status: "killed", stoppedBy }), who))!.stoppedBy;
    expect(await by("ana")).toBe("you");
    expect(await by("budi")).toBe("budi");
    expect(await by(DEADLINE)).toBe("its time limit");
    expect(await by("cli")).toBe("the command line");
    expect(await by("/stop")).toBe("/stop in its chat");
    expect(await by("mission msn_1")).toBe("its mission");
    expect(await by("agent nouva")).toBe("Nouva");
    expect(await by("agent gone")).toBe("gone");
  });

  test("a stop from the page is asked under the account's name", async () => {
    const h = await house();
    const id = h.put({ status: "running", log: "" });
    expect((await h.ask("ana", "POST", `/jobs/${id}/kill`)).status).toBe(200);
    expect(h.killed).toEqual([[id, "ana"]]);
  });
});

describe("what an agent's coding CLI left running", () => {
  const group = { agentId: "nix", cli: "Claude Code", line: "bun run dev", group: 4242, startedAt: NOW - MINUTE };

  test("is a row before the rest, with its chat where one is known: read by whoever may open that chat, by an admin alone where none is", async () => {
    const h = await house();
    const own = h.put({ at: BUDI, started: NOW });
    h.left.push({ ...group, place: { gatewayId: BUDI.gatewayId, chatId: BUDI.chatId } }, { ...group, group: 4343 }, { ...group, agentId: "nox", group: 0, helper: "h1", line: "Read the changelog", place: { gatewayId: ANA.gatewayId, chatId: ANA.chatId } });
    expect((await h.list("ana")).map((job) => job.id)).toEqual(["cli:nix:4242", "cli:nix:4343", "cli:nox:helper:h1", own]);
    expect((await h.list("budi")).map((job) => job.id)).toEqual(["cli:nix:4242", own]);
    expect((await h.list("ana", "?agent=nox")).map((job) => [job.id, job.kind, job.cli, job.brief?.goal, job.status])).toEqual([["cli:nox:helper:h1", "helper", "Claude Code", "Read the changelog", "running"]]);
    expect((await h.page("cli:nix:4242", "budi")).job).toMatchObject({ command: "bun run dev", cli: "Claude Code", chatId: BUDI.chatId, startedAt: NOW - MINUTE });
    expect((await h.ask("budi", "GET", "/jobs/cli%3Anix%3A4343")).status).toBe(404);
  });

  test("has no stop and no log here, and says so", async () => {
    const h = await house();
    h.left.push(group);
    const stop = await h.ask("ana", "POST", "/jobs/cli%3Anix%3A4242/kill");
    expect([stop.status, JSON.parse(stop.text).plain]).toEqual([409, "Its agent's coding app started this itself, so it ends there. Ask the agent to stop it."]);
    expect(h.killed).toEqual([]);
    const log = await h.ask("ana", "GET", "/jobs/cli%3Anix%3A4242/log");
    expect([log.status, JSON.parse(log.text).error]).toEqual([404, "a coding CLI's own work: Nouride keeps no log of it"]);
  });

  test("is in the number an agent's card says, which counts to each account what it may read; that it is at work is said to all", async () => {
    const h = await house();
    h.put({ status: "running" });
    h.put({ status: "running", at: BUDI });
    h.put({ status: "running", agent: "nouva", kind: "ask", brief: { agent: "nix", task: "Fix it" } });
    h.left.push(group, { ...group, group: 4343, place: { gatewayId: BUDI.gatewayId, chatId: BUDI.chatId } });
    const [admin, budi] = [doingFor(h.deps as never, { everyone: true, ids: ["web:u1"] }), doingFor(h.deps as never, { everyone: false, ids: ["web:u2"] })];
    expect([admin("nix").jobs, budi("nix").jobs]).toEqual([5, 2]);
    expect(budi("nix").activity).toBe("working");
    // The rows the number is a link to.
    for (const who of ["ana", "budi"] as const) {
      const running = (await h.list(who, "?all=1&agent=nix")).filter((job) => job.status === "running");
      expect([who, running.length]).toEqual([who, who === "ana" ? 5 : 2]);
    }
  });
});

describe("another person's job", () => {
  test("is in no list, has no page, no log and no stop for an account that may not open its chat", async () => {
    const h = await house();
    const id = h.put({ status: "running", log: "secret figures\n" });
    expect(await h.list("budi")).toEqual([]);
    for (const [method, path] of [["GET", `/jobs/${id}`], ["GET", `/jobs/${id}/log`], ["GET", `/jobs/${id}/log?download=1`], ["POST", `/jobs/${id}/kill`]] as const) {
      const answer = await h.ask("budi", method, path);
      expect([path, answer.status, answer.text.includes("secret")]).toEqual([path, method === "POST" ? 409 : 404, false]);
    }
    expect(h.killed).toEqual([]);
  });
});

describe("a job's log", () => {
  test("is cut in an answer and whole as a file to keep", async () => {
    const h = await house();
    const whole = `first line\n${"a line of a long build\n".repeat(3_000)}last line\n`;
    const id = h.put({ log: whole });
    const shown = JSON.parse((await h.ask("cli", "GET", `/jobs/${id}/log`)).text) as { log: string; job: BackgroundJob };
    expect(shown.log.length).toBeLessThan(21_000);
    expect(shown.log).toEndWith("last line\n");
    expect(shown.job).toMatchObject({ id, command: "bun test" });
    const file = await h.ask("ana", "GET", `/jobs/${id}/log?download=1`);
    expect(file.text).toBe(whole);
    expect(file.headers.get("content-disposition")).toBe(`attachment; filename="${id}.log"`);
    expect((await h.ask("ana", "GET", `/jobs/${h.put()}/log?download=1`)).status).toBe(404);
  });
});
