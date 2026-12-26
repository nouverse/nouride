/**
 * What the daemon itself sends an agent that is at work in a room: a job's end, an approval answered late, work to go
 * on with, a schedule's message. A room runs several turns at once, so each came to an agent already at work there, was
 * refused as a stray message is, and was never seen again.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ApprovalRequest, MessageEnvelope } from "@nouride/shared";
import { JobWakeStore } from "@/modules/jobs/wakes.store.ts";
import { ActiveTurns, type ActiveTurn } from "@/modules/pipeline/active-turns.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

const ROOM = "room-9";
const AT = { agentId: "nouva", gatewayId: "telegram:main", chatId: ROOM };

/** A room of three agents, each on a coding CLI whose turns the test holds. */
async function inARoom() {
  const turns: CliTurn[] = [];
  const made = await pipelineBench({ agents: ["nouva", "nox", "nero"], agentToml: ON_A_CLI, deps: ({ db }) => ({ externalAgents: standInCli(turns), jobWakes: new JobWakeStore(db) }) });
  benches.push(made);
  made.pipeline.attach();
  const say = (id: string, text: string, senderId = "user-1") => made.gateway.receive(envelope({ id, chatType: "group", chatId: ROOM, text, senderId, timestamp: Date.now() }));
  const next = (nth: number, what: string) => eventually(() => turns.length === nth, 4_000, what);
  return { made, turns, say, next, asked: (at: number) => String(turns[at]!.req.userMessage.content) };
}

/** The same, with nouva at work on a person's message. */
async function atWorkInARoom() {
  const room = await inARoom();
  room.say("m1", "nouva: build it");
  await room.next(1, "the turn");
  return room;
}

/** A command of nouva's that ran in the background in the room, ended. */
function jobEnded(made: Bench, id: string, command: string): void {
  made.db
    .prepare("INSERT INTO jobs (id, agent_id, gateway_id, chat_id, command, cwd, status, log_path, started_at, ended_at) VALUES (?, ?, ?, ?, ?, '/tmp', 'succeeded', '/tmp/x.log', ?, ?)")
    .run(id, AT.agentId, AT.gatewayId, AT.chatId, command, Date.now() - 5_000, Date.now());
  made.pipeline.wakeForJob({ job: { id, ...AT, command, status: "succeeded", exitCode: 0, startedAt: Date.now() - 5_000, endedAt: Date.now(), logPath: `/tmp/${id}.log` }, tail: `${command} is done` } as never);
}

/** The jobs whose end no agent has read, as the next boot finds them. */
const owed = (made: Bench) => new JobWakeStore(made.db).unwoken(0, 10).sort();

describe("an agent at work in a room", () => {
  test("is told of each of two jobs that ended meanwhile, one after the other", async () => {
    const { made, turns, next, asked } = await atWorkInARoom();
    jobEnded(made, "job_1", "bun run build");
    jobEnded(made, "job_2", "bun test");
    turns[0]!.end("Both are running.");
    await next(2, "the first job's end");
    expect(asked(1)).toContain("bun run build is done");
    // The second is kept for its agent, which has not read it: a restart now reports it, and only it.
    await eventually(() => owed(made).join() === "job_2", 4_000, "the job still owed");
    turns[1]!.end("Built.");
    await next(3, "the second job's end");
    expect(asked(2)).toContain("bun test is done");
    expect(owed(made)).toEqual([]);
    turns[2]!.end("Tested.");
    await made.pipeline.idle();
    expect(made.gateway.sent.map((message) => message.text)).toEqual(["Both are running.", "Built.", "Tested."]);
  });

  test("hears of an approval answered meanwhile once its turn has ended", async () => {
    const { made, turns, next, asked } = await atWorkInARoom();
    const request = { id: "apr_1", agentId: "nouva", gateway: "telegram:main", chatId: ROOM, tool: "exec", params: { command: "rm -r build" }, status: "pending", requestedAt: Date.now() - 60_000 } as unknown as ApprovalRequest;
    expect(made.pipeline.resumeAfterApproval(request, "allow-once", "Mira")).toBe(true);
    turns[0]!.end("Asked for it.");
    await next(2, "the answer");
    expect(asked(1)).toContain("rm -r build");
    turns[1]!.end("Removed.");
    await made.pipeline.idle();
  });

  test("goes on with a turn that was cut off once the one it is in has ended, and after what a person said meanwhile", async () => {
    const { made, turns, say, next, asked } = await atWorkInARoom();
    expect(made.pipeline.resumeTurn({ id: "turn_9", ...AT, prompt: "port the suite" })).toBe(true);
    say("m2", "nouva: and the docs");
    await eventually(() => made.gateway.sent.length === 1, 4_000, "the acknowledgement");
    turns[0]!.end("Built.");
    await next(2, "the person's words");
    expect(asked(1)).toContain("and the docs");
    turns[1]!.end("The docs too.");
    await next(3, "the work it goes on with");
    expect(asked(2)).toContain(`while you were working on "port the suite"`);
    turns[2]!.end("Ported.");
    await made.pipeline.idle();
    // Nothing of it was said to the room, which did not ask.
    expect(made.gateway.sent.map((message) => message.text)).toEqual([expect.stringContaining("Got it"), "Built.", "The docs too.", "Ported."]);
  });

  test("runs a schedule's message once its turn has ended, one however often it came due meanwhile", async () => {
    const { made, turns, next, asked } = await atWorkInARoom();
    const job = (id: string) => ({ id, name: id, agentId: "nouva", session: "chat", target: { gatewayId: AT.gatewayId, chatId: ROOM }, delivery: { mode: "announce" } }) as never;
    const { dispatchTurn } = made.pipeline.cronExecutors();
    for (const [id, message] of [["cron_1", "the hourly look, at nine"], ["cron_2", "the backup"], ["cron_1", "the hourly look, at ten"]] as const) expect(dispatchTurn(job(id), message)).toBe(true);
    // Each through the queue and kept before the turn ends.
    await eventually(() => made.pipeline.runningTurns()[0]?.handovers?.length === 2, 4_000, "both kept");
    turns[0]!.end("Built.");
    await next(2, "the first schedule's");
    expect(asked(1)).toContain("the hourly look, at nine");
    turns[1]!.end("All is well.");
    await next(3, "the second schedule's");
    expect(asked(2)).toContain("the backup");
    turns[2]!.end("Backed up.");
    await made.pipeline.idle();
    expect(turns).toHaveLength(3);
  });
});

test("a job that ends while its agent sleeps is owed until the agent wakes and reads it, a restart meanwhile or not", async () => {
  const { made, turns, next, asked } = await inARoom();
  made.registry.pause("nouva");
  jobEnded(made, "job_1", "bun run build");
  await made.pipeline.idle();
  expect(owed(made)).toEqual(["job_1"]);
  made.registry.resume("nouva");
  await next(1, "the job's end");
  expect(asked(0)).toContain("bun run build is done");
  expect(owed(made)).toEqual([]);
  turns[0]!.end("Built.");
  await made.pipeline.idle();
});

test("a peer's turn hands back what the daemon sent its agent, in the order it came, beside another agent's work", () => {
  const turns = new ActiveTurns({} as never);
  const back: MessageEnvelope[] = [];
  turns.requeue = (one) => void back.push(one);
  const done = turns.holdPeer("nouva", ROOM, "telegram:main")!;
  const peer: ActiveTurn = turns.turnIn("nouva", ROOM, "telegram:main")!;
  const sent = (id: string, raw: unknown) => envelope({ id, chatId: ROOM, chatType: "group", senderId: SYSTEM_SENDER, raw });
  const job = sent("w1", { via: "job completion", job: "job_1" });
  const handed = envelope({ id: "m2", chatId: ROOM, chatType: "group", senderIsBot: true, fromAgent: "nox", text: "nouva: review it" });
  const resumed = sent("resume:turn_9", { via: "restart resumed", turn: "turn_9" });
  turns.keep(peer, job);
  turns.holdHandover(peer, handed, { from: "nox", hops: 1 });
  turns.keep(peer, resumed);
  expect([job, handed, resumed].map((one) => turns.holds(one))).toEqual([true, true, true]);
  done();
  expect(back).toEqual([job, handed, resumed]);
  expect(back.map((one) => turns.returned.get(one))).toEqual(["nouva", "nouva", "nouva"]);
  expect(turns.holds(job)).toBe(false);
});
