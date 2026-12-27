/**
 * What an agent is doing now (0.7.18): waiting for you, working, paused or idle, worked out from what the daemon
 * holds — and why it could not work if asked. `/status` said `running` for an agent mid-answer, one stuck on an
 * approval and one with nothing to do alike.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { agentsCommand } from "../../../cli/src/commands/agents.ts";
import { plain } from "../cli-harness.ts";
import { agentStatus, describeStatus } from "@/modules/pipeline/agent-status.ts";
import { envelope, eventually } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const idle = { state: "running" as const, enabled: true, turns: [], jobs: 0, missions: { atWork: 0, waiting: 0, paused: 0 }, waiting: 0, credential: true };
const chat = (chatId: string) => ({ gatewayId: "telegram:bot", chatId });

describe("which status wins", () => {
  test("working over asleep over waiting for you over idle: what waits is counted beside the work, and hides none of it", () => {
    expect(agentStatus(idle).activity).toBe("idle");
    expect(agentStatus({ ...idle, state: "paused" }).activity).toBe("asleep");
    expect(agentStatus({ ...idle, state: "paused", jobs: 1 }).activity).toBe("working");
    expect(agentStatus({ ...idle, turns: [chat("1")] }).activity).toBe("working");
    expect(agentStatus({ ...idle, waiting: 1 }).activity).toBe("waiting");
    expect(agentStatus({ ...idle, turns: [chat("1")], jobs: 2, waiting: 1 })).toMatchObject({ activity: "working", waiting: 1 });
    expect(agentStatus({ ...idle, state: "paused", waiting: 1 })).toMatchObject({ activity: "asleep", waiting: 1 });
  });

  test("work that stands still until a person answers is not work going on", () => {
    expect(agentStatus({ ...idle, turns: [chat("1")], waiting: 1, held: 1 }).activity).toBe("waiting");
    expect(agentStatus({ ...idle, turns: [chat("1")], jobs: 1, waiting: 2, held: 2 }).activity).toBe("waiting");
    expect(agentStatus({ ...idle, turns: [chat("1"), chat("2")], waiting: 1, held: 1 }).activity).toBe("working");
    expect(agentStatus({ ...idle, state: "paused", turns: [chat("1")], waiting: 1, held: 1 }).activity).toBe("asleep");
  });

  test("a mission somebody paused waits on nobody: the agent is what it would be without it", () => {
    const paused = { atWork: 0, waiting: 0, paused: 2 };
    expect(agentStatus({ ...idle, missions: paused })).toMatchObject({ activity: "idle", missionsPaused: 2, missionsWaiting: 0 });
    expect(agentStatus({ ...idle, turns: [chat("1")], missions: paused })).toMatchObject({ activity: "working", missionsPaused: 2 });
  });

  test("a mission at work is working, between its turns too; one waiting for a person is waiting for you (0.8.15)", () => {
    const at = (atWork: number, waiting = 0) => ({ atWork, waiting, paused: 0 });
    expect(agentStatus({ ...idle, missions: at(1) }).activity).toBe("working");
    expect(agentStatus({ ...idle, state: "paused", missions: at(1) }).activity).toBe("working");
    expect(agentStatus({ ...idle, missions: at(1), waiting: 1 }).activity).toBe("working");
    expect(agentStatus({ ...idle, missions: at(0, 1) })).toMatchObject({ activity: "waiting", missionsWaiting: 1, waiting: 0 });
    expect(agentStatus({ ...idle, turns: [chat("1")], missions: at(1, 1) })).toMatchObject({ activity: "working", missionsWaiting: 1 });
  });

  test("where it works is one entry per conversation", () => {
    expect(agentStatus({ ...idle, turns: [chat("1"), chat("1"), chat("2")] }).working).toEqual([chat("1"), chat("2")]);
  });
});

describe("for how long, and since when", () => {
  test("it has worked since its oldest running turn began, and last worked when it was told; neither is made up", () => {
    expect(agentStatus(idle)).toMatchObject({ workingSince: null, lastWorkedAt: null });
    // A second chat does not start the count again.
    expect(agentStatus({ ...idle, turns: [{ ...chat("1"), startedAt: 5_000 }, { ...chat("2"), startedAt: 3_000 }] }).workingSince).toBe(3_000);
    // A job with no turn has no start to count from.
    expect(agentStatus({ ...idle, jobs: 1 })).toMatchObject({ activity: "working", workingSince: null });
    expect(agentStatus({ ...idle, lastWorkedAt: 9_000 }).lastWorkedAt).toBe(9_000);
  });
});

describe("unavailable", () => {
  test("is a reason beside a status, never a status: off in its pack, a pack that failed, a provider with no key", () => {
    expect(agentStatus({ ...idle, enabled: false })).toMatchObject({ activity: "idle", unavailable: "switched off in its pack" });
    expect(agentStatus({ ...idle, state: "error" }).unavailable).toBe("its pack failed to load");
    expect(agentStatus({ ...idle, credential: false }).unavailable).toBe("its model's provider has no credential");
    // Not known is not a fault.
    expect(agentStatus({ ...idle, credential: null }).unavailable).toBeNull();
  });

  test("an external agent's is its CLI's — not installed, not signed in — and its model profile's key is not asked about", () => {
    expect(agentStatus({ ...idle, credential: null, cli: "Claude Code is not signed in. Sign in on the agent's Brain tab" }).unavailable).toBe(
      "Claude Code is not signed in. Sign in on the agent's Brain tab",
    );
    expect(agentStatus({ ...idle, credential: null, cli: null }).unavailable).toBeNull();
    // A pack that is off is still off, whatever its CLI says.
    expect(agentStatus({ ...idle, enabled: false, cli: "omp is not installed here" }).unavailable).toBe("switched off in its pack");
  });
});

describe("in words", () => {
  test("the same line for /status and `nouride agents`", () => {
    expect(describeStatus(agentStatus(idle))).toBe("idle");
    expect(describeStatus(agentStatus({ ...idle, waiting: 2 }))).toBe("waiting for you (2 approvals)");
    expect(describeStatus(agentStatus({ ...idle, turns: [chat("1"), chat("2")], jobs: 1 }))).toBe("working (in 2 chats, 1 job)");
    expect(describeStatus(agentStatus({ ...idle, jobs: 1, missions: { atWork: 2, waiting: 0, paused: 0 } }))).toBe("working (1 job, 2 missions)");
    expect(describeStatus(agentStatus({ ...idle, waiting: 1, missions: { atWork: 0, waiting: 2, paused: 0 } }))).toBe("waiting for you (1 approval, 2 missions)");
    expect(describeStatus(agentStatus({ ...idle, missions: { atWork: 0, waiting: 1, paused: 0 } }))).toBe("waiting for you (1 mission)");
    expect(describeStatus(agentStatus({ ...idle, jobs: 1, credential: false }))).toBe("working (1 job) · unavailable: its model's provider has no credential");
    // What waits for a person beside the work, then what is paused, each after what it does.
    expect(describeStatus(agentStatus({ ...idle, jobs: 1, waiting: 1, missions: { atWork: 0, waiting: 1, paused: 2 } }))).toBe("working (1 job) · 1 approval, 1 mission waiting for you · 2 missions paused");
    expect(describeStatus(agentStatus({ ...idle, missions: { atWork: 0, waiting: 0, paused: 1 } }))).toBe("idle · 1 mission paused");
  });
});

describe("what the pipeline reads it from", () => {
  let bench: Bench | undefined;
  afterEach(() => bench?.dispose());

  test("this agent's approvals and jobs, not another's", async () => {
    const waitingFor = new Set(["nouva"]);
    bench = await pipelineBench({
      agents: ["nouva", "nox"],
      deps: {
        approvals: { pending: (agentId?: string) => (agentId && waitingFor.has(agentId) ? [{ id: "a1" }] : []) } as never,
        jobs: { runningWith: (agentId: string) => (agentId === "nox" ? [{ id: "j1" }, { id: "j2" }] : []) } as never,
      },
    });
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "waiting", waiting: 1, jobs: 0, unavailable: null });
    expect(bench.pipeline.agentStatus("nox")).toMatchObject({ activity: "working", waiting: 0, jobs: 2 });
    waitingFor.clear();
    expect(bench.pipeline.agentStatus("nouva").activity).toBe("idle");
  });

  test("a job stopped at its own approval holds nothing else up: the job counts as standing still, and a turn beside it goes on", async () => {
    let asking: { id: string; agentId: string; gateway: string; chatId: string; reason?: string }[] = [];
    let jobs: { id: string; agentId: string; chatId: string; ask?: { agent: string } }[] = [];
    bench = await pipelineBench({
      agents: ["nouva"],
      deps: { approvals: { pending: () => asking } as never, jobs: { runningWith: () => jobs } as never },
    });
    const question = { id: "a1", agentId: "nouva", gateway: "telegram:bot", chatId: "1" };
    jobs = [{ id: "job_1", agentId: "nouva", chatId: "1" }];
    asking = [{ ...question, reason: "for job_1, in the background" }];
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "waiting", jobs: 1, waiting: 1 });
    // A second job goes on: the agent is at work, with one thing waiting.
    jobs.push({ id: "job_2", agentId: "nouva", chatId: "1" });
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "working", jobs: 2, waiting: 1 });
    // One asked for in another chat is no word on this job.
    jobs = jobs.slice(0, 1);
    asking = [{ ...question, chatId: "9", reason: "for job_1, in the background" }];
    expect(bench.pipeline.agentStatus("nouva").activity).toBe("working");
  });

  test("a turn stopped at an approval in its own chat is waiting, one in another chat goes on", async () => {
    let asking: { id: string; agentId: string; gateway: string; chatId: string; reason?: string }[] = [];
    let jobs: { id: string; agentId: string; chatId: string; ask?: { agent: string } }[] = [];
    // A store with nothing in it but what this test puts there.
    const quiet = new Proxy({}, { get: (_store, call) => () => (call === "runningWith" ? jobs : []) });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    bench = await pipelineBench({
      agents: ["nouva"],
      turns: [{ text: "done" }],
      deps: { approvals: { pending: () => asking, onResolved: () => () => {} } as never, jobs: quiet as never },
      fetch: (scripted) => (async (...args: Parameters<typeof fetch>) => (await held, scripted(...args))) as unknown as typeof fetch,
    });
    bench.pipeline.setTools(new Map());
    bench.pipeline.attach();
    const at = bench;
    bench.gateway.receive(envelope({ text: "go", mentions: ["nouva"], timestamp: Date.now() }));
    await eventually(() => at.pipeline.agentStatus("nouva").activity === "working");
    const [place] = bench.pipeline.agentStatus("nouva").working;
    asking = [{ id: "a1", agentId: "nouva", gateway: place!.gatewayId, chatId: place!.chatId }];
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "waiting", waiting: 1 });
    asking = [{ id: "a1", agentId: "nouva", gateway: place!.gatewayId, chatId: "elsewhere" }];
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "working", waiting: 1 });
    // Asked in this chat for a job of its own in the background: the job stands still, and the turn beside it goes on.
    const job = { id: "job_1", agentId: "nouva", chatId: place!.chatId };
    asking = [{ id: "a1", agentId: "nouva", gateway: place!.gatewayId, chatId: place!.chatId, reason: "for job_1, in the background" }];
    jobs = [job];
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "working", jobs: 1, waiting: 1 });
    // The same job, but what another agent asked of this one: the turn is the one that does it, and both stand still.
    jobs = [{ ...job, agentId: "nox", ask: { agent: "nouva" } }];
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "waiting", jobs: 1, waiting: 1 });
    jobs = [];
    asking = [];
    release();
    await bench.pipeline.drain();
  });

  test("a command its coding CLI left running, and a mission at work, are working (0.8.15)", async () => {
    // Nix, on Claude Code, ran `sleep 30` in the CLI's own background: no turn, no job of Nouride's, and the Office put
    // it on the lobby's sofa until the CLI woke it (2026-11-03).
    let left = [{ agentId: "nix", cli: "Claude Code", group: 11, line: "sleep 30", startedAt: 0 }];
    let atWork = new Map([["nox", { atWork: 1, waiting: 0, paused: 0 }], ["nouva", { atWork: 0, waiting: 1, paused: 0 }]]);
    bench = await pipelineBench({
      agents: ["nix", "nox", "nouva"],
      deps: {
        externalAgents: { runnerFor: () => null, leftNow: (agentId: string) => left.filter((one) => one.agentId === agentId) } as never,
        missionCommands: { load: () => ({ running: 0, atOnce: 2 }), forStatus: (agentId: string) => atWork.get(agentId) ?? { atWork: 0, waiting: 0, paused: 0 } } as never,
      },
    });
    expect(bench.pipeline.agentStatus("nix")).toMatchObject({ activity: "working", jobs: 1, missions: 0 });
    expect(bench.pipeline.agentStatus("nox")).toMatchObject({ activity: "working", jobs: 0, missions: 1 });
    expect(bench.pipeline.agentStatus("nouva")).toMatchObject({ activity: "waiting", missions: 0, missionsWaiting: 1 });
    left = [];
    atWork = new Map();
    expect(bench.pipeline.agentStatus("nix").activity).toBe("idle");
    expect(bench.pipeline.agentStatus("nox").activity).toBe("idle");
    expect(bench.pipeline.agentStatus("nouva").activity).toBe("idle");
  });
});

describe("when it began and when it last worked, from the pipeline", () => {
  let bench: Bench | undefined;
  let again: Bench | undefined;
  afterEach(async () => {
    await again?.pipeline.drain();
    await bench?.pipeline.drain();
    again?.dispose();
    bench?.dispose();
    again = bench = undefined;
  });

  test("a turn at work says when it began; ended, its agent says when; a daemon started again reads that from the records", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    bench = await pipelineBench({
      agents: ["nouva", "nox"],
      turns: [{ text: "done" }],
      fetch: (scripted) => (async (...args: Parameters<typeof fetch>) => (await held, scripted(...args))) as unknown as typeof fetch,
    });
    bench.pipeline.setTools(new Map());
    bench.pipeline.attach();
    const status = (b: Bench, agentId = "nouva") => b.pipeline.agentStatus(agentId);
    expect(status(bench)).toMatchObject({ activity: "idle", workingSince: null, lastWorkedAt: null });
    const before = Date.now();
    bench.gateway.receive(envelope({ text: "go", mentions: ["nouva"], timestamp: Date.now() }));
    const at = bench;
    await eventually(() => status(at).activity === "working");
    const since = status(bench).workingSince!;
    expect(since).toBeGreaterThanOrEqual(before);
    expect(since).toBeLessThanOrEqual(Date.now());
    // Still at work, it has not "last worked" yet.
    expect(status(bench).lastWorkedAt).toBeNull();
    release();
    await eventually(() => status(at).activity === "idle");
    const ended = status(bench);
    expect(ended.workingSince).toBeNull();
    expect(ended.lastWorkedAt).toBeGreaterThanOrEqual(since);
    expect(ended.lastWorkedAt).toBeLessThanOrEqual(Date.now());
    // The other agent did nothing.
    expect(status(bench, "nox").lastWorkedAt).toBeNull();
    await bench.pipeline.drain();
    // A daemon started again holds nothing in memory: the turn's own record says when it ended.
    const recorded = bench.db.prepare<{ at: number }>("SELECT MAX(ended_at) AS at FROM turn_records WHERE agent_id = 'nouva'").get()!.at;
    expect(recorded).toBeGreaterThanOrEqual(since);
    again = await bench.reboot({ turns: [] });
    expect(status(again)).toMatchObject({ activity: "idle", workingSince: null, lastWorkedAt: recorded });
    expect(status(again, "nox").lastWorkedAt).toBeNull();
  });
});

describe("`nouride agents`", () => {
  test("says what each agent is doing, and the pack's state from a daemon too old to say", async () => {
    const lines: string[] = [];
    const log = spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(plain(String(line ?? ""))));
    const row = { displayName: "N", enabled: true, state: "running", provider: "gate", model: "m", tools: [], skills: [] };
    const status = { failures: [], agents: [{ ...row, id: "nouva", activity: agentStatus({ ...idle, waiting: 1 }) }, { ...row, id: "old" }] };
    try {
      await agentsCommand({ get: async () => status } as unknown as Client, []);
    } finally {
      log.mockRestore();
    }
    expect(lines).toContain("    waiting for you (1 approval) · gate/m");
    expect(lines).toContain("    state running · gate/m");
  });

  test("an external agent is shown by its CLI, the CLI's model and its profile, where another shows its model", async () => {
    const lines: string[] = [];
    const log = spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(plain(String(line ?? ""))));
    const row = { id: "coder", displayName: "Coder", enabled: true, state: "running", provider: "gate", model: "m", tools: [], skills: [], external: { cli: "omp", profile: "work" } };
    try {
      await agentsCommand({ get: async () => ({ failures: [], agents: [{ ...row, activity: agentStatus(idle) }] }) } as unknown as Client, []);
    } finally {
      log.mockRestore();
    }
    expect(lines).toContain("    idle · omp · its default model · profile work");
    // The CLI's own model, not the agent's `[llm]` (0.8.1).
    lines.length = 0;
    const named = { ...row, external: { cli: "claude-code", name: "Claude Code", profile: "work", model: null, cliDefault: "Opus 5.5" } };
    const set = { ...row, external: { cli: "codex", name: "Codex", profile: "work", model: "gpt-5.6-luna", cliDefault: "gpt-6-luna" } };
    const again = spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(plain(String(line ?? ""))));
    try {
      await agentsCommand({ get: async () => ({ failures: [], agents: [named, set].map((agent) => ({ ...agent, activity: agentStatus(idle) })) }) } as unknown as Client, []);
    } finally {
      again.mockRestore();
    }
    expect(lines).toContain("    idle · Claude Code · Opus 5.5 (default) · profile work");
    expect(lines).toContain("    idle · Codex · gpt-5.6-luna · profile work");
  });
});
