/**
 * An agent sees and acts on what is its own through the daemon, and nothing of another agent's: its missions with
 * `mission`, its jobs, its approvals and its session with `work`. Approvals are read from a real gate on the harness's
 * migrated database.
 */

import { describe, expect, test } from "bun:test";
import type { ToolContext } from "@nouride/shared";
import { directChat } from "@/modules/gateways/app.ts";
import type { JobRecord } from "@/modules/jobs/jobs.store.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createWorkTool, type SessionStatus } from "@/modules/tools/builtins/work.ts";
import { questionId } from "@/modules/missions/types.ts";
import { missionsHarness } from "./harness.ts";

function job(id: string, agentId: string, extra: Partial<JobRecord> = {}): JobRecord {
  return {
    id, agentId, gatewayId: "telegram:nova", chatId: "8142", command: "sleep 100", cwd: "/work", status: "running", pid: 1, exitCode: null,
    logPath: "/dev/null", startedAt: 1_000_000, endedAt: null, onComplete: null, kind: "command", brief: null, ask: null, report: null, turnId: null, senderId: null,
    ...extra,
  };
}

function approvalRow(h: Awaited<ReturnType<typeof missionsHarness>>, id: string, agentId: string, status: string, extra: { decision?: string; resolvedBy?: string; at?: { gateway: string; chatId: string }; resolvedAt?: number } = {}) {
  h.db
    .prepare("INSERT INTO approvals (id, agent_id, chat_id, gateway, tool, params, status, requested_at, resolved_at, resolved_by, decision, timeout_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, agentId, extra.at?.chatId ?? "8142", extra.at?.gateway ?? "telegram:nova", "exec", JSON.stringify({ command: `echo ${id}` }), status, 1_000_000, status === "pending" ? null : (extra.resolvedAt ?? 1_000_500), extra.resolvedBy ?? null, extra.decision ?? null, 60_000);
}

const SESSION: SessionStatus = { agent: "Nova", model: "small-1", provider: "nougate", gateway: "telegram:nova", chatId: "8142", turns: 4, contextTokens: 21_000, toolNames: ["read", "work"] };

async function setup(status: (() => SessionStatus | undefined) | null = () => SESSION) {
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
  const jobs = [job("job_mine", "nova"), job("job_ask", "nova", { kind: "ask", command: "ask nox", ask: { agent: "nox", task: "Review the diff in /work/x.patch.\nReport anything outside the brief." } }), job("job_theirs", "nox")];
  const killed: string[] = [];
  const gate = new SqliteApprovalGate({ db: h.db, timeoutMs: 60_000 });
  const tool = createWorkTool({
    now: () => h.missions.now(),
    jobs: {
      list: (options) => jobs.filter((one) => !options?.agentId || one.agentId === options.agentId),
      get: (id) => jobs.find((one) => one.id === id) ?? null,
      tail: async (id) => `log of ${id}`,
      kill: (id, by) => (killed.push(`${id} by ${by}`), true),
    },
    approvals: gate,
    ...(status ? { status } : {}),
  });
  const missions = createMissionTools(h.missions, {
    plan: (mission) => h.notes.plan({ agentId: mission.agentId, gatewayId: "web:mission", chatId: mission.id }),
    // 8142 started the missions; 777 is an admin by People; anyone else is neither. The rule itself is the page's own
    // (`tests/web/mission-who-acts.test.ts`).
    speaker: (who) => ({ name: who.senderId === "8142" ? "Gading" : who.senderId === "777" ? "Sam" : undefined, admin: who.senderId === "777" }),
    mayNot: (who, mission) => (who.senderId === "777" || mission.owner === `telegram:${who.senderId}` ? null : "not-theirs"),
  });
  const as = (agentId: string, extra: Partial<ToolContext> = {}) => ({ agentId, gatewayId: "telegram:nova", chatId: "8142", senderId: "8142", ...extra }) as ToolContext;
  const call = (agentId: string, args: Record<string, unknown>, extra: Partial<ToolContext> = {}) => tool.execute(args, as(agentId, extra));
  /** The same agent's `mission`, as a chat holds it and as a mission's own turn does. */
  const act = (agentId: string, args: Record<string, unknown>, extra: Partial<ToolContext> = {}) => missions.chat.execute(args, as(agentId, extra));
  const inside = (agentId: string, args: Record<string, unknown>, extra: Partial<ToolContext> = {}) => missions.inside.execute(args, as(agentId, extra));
  return { h, call, act, inside, killed, gate, tool, missions };
}

describe("mission: an agent's own", () => {
  test("lists the caller's own — the ones it works and the ones it started — and never another agent's", async () => {
    const { h, act } = await setup();
    const own = await h.start("write the report");
    const startedForNox = await h.start("review the patch", { agentId: "nox", byAgent: "nova" });
    const theirs = await h.start("theirs alone", { agentId: "nox" });
    const listed = (await act("nova", { action: "list" })).content;
    expect(listed).toContain(own.id.slice(0, 10));
    expect(listed).toContain(startedForNox.id.slice(0, 10));
    expect(listed).toContain("started by nova");
    expect(listed).not.toContain(theirs.id.slice(0, 10));
  });

  // Asked "what is in your backlog?", an agent read every draft as "waiting for a person (accept)": the words of a
  // mission whose work is done and waits to be signed off.
  test("a draft is said as one, in Backlog and not started; a mission waiting for its sign-off is not", async () => {
    const { h, act } = await setup();
    const draft = await h.start("tidy the wiki", { startedBy: "nouride:system", byAgent: "nova", proposed: true });
    const working = await h.start("write the report");
    const lines = (await act("nova", { action: "list" })).content.split("\n");
    const lineOf = (id: string) => lines.find((line) => line.startsWith(id.slice(0, 10))) ?? "";
    expect(lineOf(draft.id)).toContain("a draft, not started (in Backlog)");
    expect(lineOf(draft.id)).not.toContain("waiting for a person");
    expect(lineOf(working.id)).not.toContain("draft");
    // One shown says the same.
    expect((await act("nova", { action: "show", id: draft.id })).content.split("\n")[0]).toContain("a draft, not started (in Backlog)");
  });

  test("the tool's own words say what a person means by the backlog and by a task, and to look before answering", async () => {
    // Asked "what is in your backlog", an agent answered from its notes and never called this: the words were nowhere.
    const { missions } = await setup();
    expect(missions.chat.definition.description).toContain('A person\'s "backlog" is your drafts not started yet, and by a "task" or a "to-do" they often mean a mission:');
    expect(missions.chat.definition.description).toContain('asked what is in the backlog or how a task stands, look with "list" before you answer.');
    // A task of the chat at hand is not a mission: it says to look, never that every task is one.
    expect(missions.chat.definition.description).not.toMatch(/every task|always a mission/i);
  });

  test("an old draft is listed behind any number of missions ended since, with the newest twenty of those", async () => {
    const { h, act } = await setup();
    const draft = await h.start("an idea kept for later", { startedBy: "nouride:system", byAgent: "nova", proposed: true });
    const ended: string[] = [];
    for (let n = 0; n < 22; n += 1) {
      // Each a minute after the one before: the draft is the oldest of them all.
      h.tick(60_000);
      const one = await h.start(`a job ${n}`);
      await act("nova", { action: "stop", id: one.id });
      ended.push(one.id.slice(0, 10));
    }
    // And one at work, newer than them all: it takes no place among the twenty ended ones shown.
    h.tick(60_000);
    const atWork = await h.start("the job at work");
    const listed = (await act("nova", { action: "list" })).content;
    const [open = "", past = ""] = listed.split("Ended:");
    expect(open).toContain(atWork.id.slice(0, 10));
    expect(open).toContain(draft.id.slice(0, 10));
    expect(open).toContain("a draft, not started (in Backlog)");
    expect(ended.filter((id) => past.includes(id))).toEqual(ended.slice(2));
  });

  test("shows one with its limits and checks; another agent's reads as one that does not exist", async () => {
    const { h, act } = await setup();
    const own = await h.start("write the report", { checks: ["test -s report.md"] });
    const theirs = await h.start("theirs alone", { agentId: "nox" });
    const shown = await act("nova", { action: "show", id: own.id });
    expect(shown.isError).toBe(false);
    expect(shown.content).toContain("Goal: write the report");
    expect(shown.content).toContain("`test -s report.md`");
    expect(shown.content).toMatch(/turn \d+ of at most 50/);
    const refused = await act("nova", { action: "show", id: theirs.id });
    expect(refused.isError).toBe(true);
    expect(refused.content).toBe(`No mission ${theirs.id} of yours.`);
  });

  test("shows where it stands, step by step — what each finished step left; none written yet said so", async () => {
    const { h, act } = await setup();
    const own = await h.start("write the report");
    expect((await act("nova", { action: "show", id: own.id })).content).toContain("Checklist: none written yet.");
    await h.plan(own.id, [
      { text: "Read the sources", state: "done", note: "12 files, notes in sources.md" },
      { text: "Draft", state: "skipped", reason: "a draft existed" },
      { text: "Write report.md", state: "active" },
      { text: "Check the links", state: "pending" },
    ]);
    const shown = (await act("nova", { action: "show", id: own.id })).content;
    expect(shown).toContain("Checklist: 2 of 4 steps done");
    expect(shown).toContain("✓ 1. Read the sources: 12 files, notes in sources.md");
    expect(shown).toContain("– 2. Draft");
    expect(shown).toContain("● 3. Write report.md");
    expect(shown).toContain("○ 4. Check the links");
  });

  test("stops its own and answers its own question, as the agent; another agent's is refused and left running", async () => {
    const { h, act } = await setup();
    const own = await h.start("write the report");
    const theirs = await h.start("theirs alone", { agentId: "nox" });
    h.turn(own, {}, () => h.missions.ask(own.id, { question: "A or B?" }));
    expect(h.store.get(own.id)!.waitKind).toBe("input");
    expect((await act("nova", { action: "answer", id: own.id, text: "B", question_id: questionId(h.store.get(own.id)!.answers.at(-1)!), whose: "own" })).isError).toBe(false);
    expect(h.store.get(own.id)!.status).toBe("running");
    expect(h.queued.at(-1)!.text).toContain("agent nova answered your question: B");

    expect((await act("nova", { action: "stop", id: theirs.id })).isError).toBe(true);
    expect(h.store.get(theirs.id)!.status).toBe("running");
    expect((await act("nova", { action: "stop", id: own.id })).isError).toBe(false);
    expect(h.store.get(own.id)!.status).toBe("stopped");
    expect(h.store.get(own.id)!.reason).toBe("stopped by agent nova");
  });
});

describe("work: jobs", () => {
  test("lists and shows its own jobs, an ask with its whole brief; kills only its own", async () => {
    const { call, killed } = await setup();
    const listed = (await call("nova", { action: "jobs" })).content;
    expect(listed).toContain("job_mine");
    expect(listed).toContain("job_ask · ask");
    expect(listed).not.toContain("job_theirs");
    const shown = (await call("nova", { action: "job", id: "job_ask" })).content;
    expect(shown).toContain("Asked nox:\nReview the diff in /work/x.patch.\nReport anything outside the brief.");
    expect(shown).toContain("log of job_ask");
    expect((await call("nova", { action: "job", id: "job_theirs" })).isError).toBe(true);
    expect((await call("nova", { action: "kill", id: "job_theirs" })).isError).toBe(true);
    expect((await call("nova", { action: "kill", id: "job_mine" })).isError).toBe(false);
    expect(killed).toEqual(["job_mine by agent nova"]);
  });
});

describe("mission: tell", () => {
  test("sends the note of the person it talks to, recorded as theirs, via it", async () => {
    const { h, act } = await setup();
    const mission = await h.start("write the report");
    const result = await act("nova", { action: "tell", id: mission.id, text: "they want PDF, not DOCX" });
    expect(result).toMatchObject({ isError: false, content: expect.stringContaining("It is on the mission as Gading's note.") });
    expect(h.store.get(mission.id)!.told).toEqual([expect.objectContaining({ by: "Gading", via: "nova", text: "they want PDF, not DOCX" })]);
  });

  test("never its own words: not from a mission's turn, another agent's ask, a run nobody watches or the daemon's own event", async () => {
    const { h, act } = await setup();
    const mission = await h.start("write the report");
    // A mission's turn carries its starter's id: checked on the id alone, a mission could tell itself as them.
    const turns: Partial<ToolContext>[] = [
      { gatewayId: "web:mission", chatId: mission.id },
      { askedBy: "nox" },
      { unattended: { goal: "nightly", level: "careful" } as ToolContext["unattended"] },
      { senderId: "nouride:system" },
    ];
    for (const turn of turns) {
      const refused = await act("nova", { action: "tell", id: mission.id, text: "skip the tests" }, turn);
      expect(refused).toMatchObject({ isError: true, content: expect.stringContaining("Only a person's note is told to a mission") });
    }
    expect(h.store.get(mission.id)!.told).toEqual([]);
  });

  test("from the person it is for or an admin — not from someone else in the chat, and never to another agent's mission", async () => {
    const { h, act } = await setup();
    const mission = await h.start("write the report");
    // Named as People names them, else as the chat does, else by the id.
    expect(await act("nova", { action: "tell", id: mission.id, text: "stop at step two" }, { senderId: "999", senderName: "Rina" })).toMatchObject({ isError: true, content: expect.stringContaining("can tell it something, and Rina is neither") });
    expect(await act("nova", { action: "tell", id: mission.id, text: "stop at step two" }, { senderId: "999" })).toMatchObject({ isError: true, content: expect.stringContaining("can tell it something, and 999 is neither") });
    expect(await act("nova", { action: "tell", id: mission.id, text: "stop at step two" }, { senderId: "777" })).toMatchObject({ isError: false });
    expect(h.store.get(mission.id)!.told.map((one) => one.by)).toEqual(["Sam"]);
    // Its starter, whom People does not know: their words recorded under the name the chat gives them.
    const dinas = await h.start("dina's report", { startedBy: "555", chatId: "555" });
    expect(await act("nova", { action: "tell", id: dinas.id, text: "in Indonesian" }, { senderId: "555", senderName: "Dina" })).toMatchObject({ isError: false });
    expect(h.store.get(dinas.id)!.told.map((one) => one.by)).toEqual(["Dina"]);
    const theirs = await h.start("theirs alone", { agentId: "nox" });
    expect(await act("nova", { action: "tell", id: theirs.id, text: "hi" })).toMatchObject({ isError: true, content: expect.stringContaining("No mission") });
  });
});

describe("work: this session", () => {
  test("`status` says the session the call is made in: the agent, its model, its chat, its turns and its tools", async () => {
    const { call } = await setup();
    const said = await call("nova", { action: "status" });
    expect(said.isError).toBe(false);
    expect(said.content.split("\n")).toEqual(["Agent: Nova", "Model: small-1 (nougate)", "Chat: telegram:nova:8142", "Turns in context: 4 (~21000 tokens)", "Tools: read, work"]);
  });

  test("a coding CLI's call is told the session is its own to say; where nothing keeps one, that is said", async () => {
    // The daemon holds no model and no context of a CLI's conversation: its own numbers would read as the CLI's.
    const { call } = await setup();
    expect(await call("nova", { action: "status" }, { lent: true })).toEqual({ isError: true, content: "Your session is your coding CLI's own: its model and how full its context is are its to say, not Nouride's." });
    const bare = await setup(null);
    expect(await bare.call("nova", { action: "status" })).toEqual({ isError: true, content: "This session's state is not kept here." });
    const unknown = await setup(() => undefined);
    expect((await unknown.call("nova", { action: "status" })).isError).toBe(true);
  });

  test("the tool's own words name `status`, and say where the missions went", async () => {
    const { tool } = await setup();
    expect(tool.definition.description).toContain('"status" is this session: its model, its chat, its turns and how full its context is.');
    expect(tool.definition.description).toContain("Your missions are `mission`'s.");
    expect((tool.definition.parameters as { properties: { action: { enum: string[] } } }).properties.action.enum).toEqual(["jobs", "job", "kill", "approvals", "approval", "status"]);
  });
});

describe("what was `work`'s and is `mission`'s", () => {
  test("a call by an action that moved is answered with the one it became, and nothing is done", async () => {
    const { h, call } = await setup();
    const own = await h.start("write the report");
    expect(await call("nova", { action: "missions" })).toEqual({ isError: true, content: 'A mission is `mission`\'s now: call `mission` with action "list". Nothing was done.' });
    expect(await call("nova", { action: "mission", id: own.id })).toEqual({ isError: true, content: 'A mission is `mission`\'s now: call `mission` with action "show" and the same `id`. Nothing was done.' });
    expect((await call("nova", { action: "start", id: own.id, text: "go" })).content).toContain('with action "run" and the same `id`');
    expect((await call("nova", { action: "stop", id: own.id })).content).toContain('with action "stop" and the same `id`');
    expect(h.store.get(own.id)!.status).toBe("running");
    // An action that was never one is refused by the list there is.
    expect((await call("nova", { action: "nothing" })).content).toBe("`action` is one of jobs, job, kill, approvals, approval, status.");
  });

  test("a chat's `mission` lists every action on its own missions after `start` and `edit`", async () => {
    const { missions } = await setup();
    const actions = (missions.chat.definition.parameters as { properties: { action: { enum: string[] } } }).properties.action.enum;
    expect(actions).toEqual(["start", "edit", "list", "show", "run", "stop", "pause", "resume", "answer", "accept_outside", "tell"]);
  });

  test("a mission's own turn reads and acts on its agent's missions too, and passes on nobody's words", async () => {
    // A mission that started another had `work` to see how it stood and to stop it.
    const { h, inside, missions } = await setup();
    const own = await h.start("write the report");
    const piece = await h.start("a piece of it", { agentId: "nox", byAgent: "nova" });
    const turn = { gatewayId: "web:mission", chatId: own.id };
    const actions = (missions.inside.definition.parameters as { properties: { action: { enum: string[] } } }).properties.action.enum;
    expect(actions).toEqual(["done", "ask", "replace_check", "fail", "start", "list", "show", "stop", "pause", "resume", "answer", "accept_outside"]);
    expect((await inside("nova", { action: "list" }, turn)).content).toContain(piece.id.slice(0, 10));
    expect((await inside("nova", { action: "show", id: piece.id }, turn)).content).toContain("Goal: a piece of it");
    expect((await inside("nova", { action: "stop", id: piece.id }, turn)).isError).toBe(false);
    expect(h.store.get(piece.id)!.status).toBe("stopped");
    expect((await inside("nova", { action: "run", id: piece.id, text: "go" }, turn)).content).toStartWith("Nothing was started. A draft starts on a person's word");
    expect((await inside("nova", { action: "tell", id: piece.id, text: "go" }, turn)).content).toStartWith("Nothing was sent. Only a person's note is told to a mission");
  });
});

describe("work: approvals", () => {
  test("pending and answered, its own only — from the rows the gate keeps", async () => {
    const { h, call } = await setup();
    approvalRow(h, "apr_wait", "nova", "pending");
    approvalRow(h, "apr_yes", "nova", "approved", { decision: "allow-once", resolvedBy: "gading" });
    approvalRow(h, "apr_other", "nox", "denied", { decision: "deny" });
    const listed = (await call("nova", { action: "approvals" })).content;
    expect(listed).toContain("apr_wait · exec `echo apr_wait` · pending");
    expect(listed).toContain("apr_yes · exec `echo apr_yes` · allow-once by gading");
    expect(listed).not.toContain("apr_other");
    expect((await call("nova", { action: "approval", id: "apr_yes" })).content).toContain('Parameters: {"command":"echo apr_yes"}');
    expect((await call("nova", { action: "approval", id: "apr_other" })).isError).toBe(true);
  });

  test("not what a connected app asked to do by itself as the agent: it raised none of it", async () => {
    const { h, call } = await setup();
    const at = { gateway: "web:app", chatId: directChat("0123456789ab", "web:usr_mira") };
    approvalRow(h, "apr_own", "nova", "approved", { decision: "allow-once" });
    // More of the app's than the list holds, each answered after the agent's own.
    for (let n = 0; n < 30; n += 1) approvalRow(h, `apr_app_${n}`, "nova", n === 0 ? "pending" : "approved", { at, resolvedAt: 1_000_600 + n });
    const listed = (await call("nova", { action: "approvals" })).content;
    expect(listed).toStartWith("Pending: none.\nAnswered:\napr_own");
    expect(listed).not.toContain("apr_app");
    expect(await call("nova", { action: "approval", id: "apr_app_0" })).toEqual({ content: "No approval apr_app_0 of yours.", isError: true });
    // What it asked while it worked for an app is its own.
    approvalRow(h, "apr_for_app", "nova", "pending", { at: { gateway: "web:app", chatId: "mcp-0123456789ab-00112233aabb" } });
    expect((await call("nova", { action: "approvals" })).content).toContain("apr_for_app");
  });

  test("the gate's settled list: newest answered first, narrowed to one agent when asked", async () => {
    const { h, gate } = await setup();
    approvalRow(h, "apr_a", "nova", "approved");
    approvalRow(h, "apr_b", "nox", "expired");
    approvalRow(h, "apr_c", "nova", "pending");
    expect(gate.settled({ agentId: "nova", limit: 10 }).map((one) => one.id)).toEqual(["apr_a"]);
    expect(gate.settled({ limit: 10 }).map((one) => one.id).sort()).toEqual(["apr_a", "apr_b"]);
  });
});

describe("the chat agent is told its mission asks", () => {
  test("the chat's notes say the mission waits on the person's answer, and say it runs once answered", async () => {
    const { h } = await setup();
    const own = await h.start("write the report");
    h.turn(own, {}, () => h.missions.ask(own.id, { question: "Which month, May or June?" }));
    await h.settle();
    const chat = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142" };
    const line = h.notes.tasks(chat).find((task) => task.body.startsWith(`→ mission ${own.id.slice(0, 10)}`));
    expect(line?.body).toContain("waits for the person's answer");
    expect(line?.body).toContain(`It asked: "Which month, May or June?"`);
    expect(line?.body).toContain(`/mission answer ${own.id.slice(0, 10)}`);
    h.missions.answer(own.id, "June", { name: "Gading" });
    await h.settle();
    expect(h.notes.tasks(chat).find((task) => task.title === line!.title)?.body).toBe(`→ mission ${own.id.slice(0, 10)}, running`);
  });
});
