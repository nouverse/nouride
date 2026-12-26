/**
 * A quiet job's notices behind a long turn. The watchdog says "still running" at five minutes, ten, twenty, forty, and
 * each waits until the job's agent is free: an hour of work left four of them, each a turn of its own after it, one
 * "still running" after the other, and of a job that had ended by then too.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

/** Nouva in one chat, on a coding CLI whose turns the test holds, with jobs of its own there. */
async function chat(chatType: "dm" | "group") {
  const turns: CliTurn[] = [];
  let jobs!: JobStore;
  const made = await pipelineBench({
    agentToml: ON_A_CLI,
    deps: ({ db, dataDir }) => ({ externalAgents: standInCli(turns), jobs: (jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 4 })) }),
  });
  benches.push(made);
  made.pipeline.attach();
  const at = { agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-9" };
  return {
    made,
    turns,
    say: (id: string, text: string) => made.gateway.receive(envelope({ id, chatType, chatId: at.chatId, text: `nouva: ${text}`, timestamp: Date.now() })),
    next: (nth: number, what: string) => eventually(() => turns.length === nth, 4_000, what),
    asked: (nth: number) => String(turns[nth]!.req.userMessage.content),
    started: (id: string) =>
      void made.db
        .prepare("INSERT INTO jobs (id, agent_id, gateway_id, chat_id, command, cwd, status, log_path, started_at) VALUES (?, ?, ?, ?, 'make', '/tmp', 'running', '/tmp/x.log', ?)")
        .run(id, at.agentId, at.gatewayId, at.chatId, Date.now()),
    quiet: (id: string, text: string) => made.pipeline.wakeForQuietJob(jobs.get(id)!, `[job still running] ${id}, ${text}`),
    ended: (id: string) => {
      made.db.prepare("UPDATE jobs SET status = 'succeeded', exit_code = 0, ended_at = ? WHERE id = ?").run(Date.now(), id);
      made.pipeline.wakeForJob({ job: jobs.get(id)!, tail: `${id} is built` });
    },
  };
}

for (const chatType of ["dm", "group"] as const) {
  describe(chatType === "dm" ? "in a one-to-one chat" : "in a room", () => {
    test("of the notices that came while the agent was at work, each job's newest is said, once", async () => {
      const { made, turns, say, next, asked, started, quiet } = await chat(chatType);
      say("m1", "build both");
      await next(1, "the turn");
      for (const id of ["job_1", "job_2"]) started(id);
      for (const minutes of [5, 10, 20]) quiet("job_1", `${minutes} minutes`);
      quiet("job_2", "5 minutes");
      turns[0]!.end("Both are running.");
      await next(2, "the first job's notice");
      expect(asked(1)).toContain("job_1, 20 minutes");
      turns[1]!.end("The first is still going.");
      await next(3, "the second job's");
      expect(asked(2)).toContain("job_2, 5 minutes");
      turns[2]!.end("So is the second.");
      await made.pipeline.idle();
      expect(turns).toHaveLength(3);
      // The next one comes as ever.
      quiet("job_1", "40 minutes");
      await next(4, "the notice after them");
      expect(asked(3)).toContain("job_1, 40 minutes");
      turns[3]!.end("Still going.");
      await made.pipeline.idle();
    });

    test("of a job that ended meanwhile, its end alone", async () => {
      const { made, turns, say, next, asked, started, quiet, ended } = await chat(chatType);
      say("m1", "build it");
      await next(1, "the turn");
      started("job_1");
      for (const minutes of [5, 10]) quiet("job_1", `${minutes} minutes`);
      ended("job_1");
      turns[0]!.end("It is running.");
      await next(2, "the job's end");
      expect(asked(1)).toContain("job_1 is built");
      turns[1]!.end("Built.");
      await made.pipeline.idle();
      expect(turns).toHaveLength(2);
    });

    test("one that waits behind what a person said is said as things are when its turn comes", async () => {
      const { made, turns, say, next, asked, started, quiet, ended } = await chat(chatType);
      say("m1", "build both");
      await next(1, "the turn");
      for (const id of ["job_1", "job_2"]) (started(id), quiet(id, "5 minutes"));
      // Never read by the turn: the next turn's question, ahead of both notices.
      say("m2", "and the docs");
      await eventually(() => made.gateway.sent.length === 1, 4_000, "the acknowledgement");
      turns[0]!.end("Both are running.");
      await next(2, "the person's words");
      expect(asked(1)).toContain("and the docs");
      quiet("job_1", "10 minutes");
      ended("job_2");
      turns[1]!.end("The docs too.");
      await next(3, "the first job's newest notice");
      expect(asked(2)).toContain("job_1, 10 minutes");
      turns[2]!.end("The first is still going.");
      await next(4, "the second job's end");
      expect(asked(3)).toContain("job_2 is built");
      turns[3]!.end("The second is built.");
      await made.pipeline.idle();
      expect(turns).toHaveLength(4);
    });

    test("one that came to an asleep agent is said when it wakes, unless the job has ended", async () => {
      const { made, turns, next, asked, started, quiet, ended } = await chat(chatType);
      for (const id of ["job_1", "job_2"]) started(id);
      made.registry.pause("nouva");
      for (const id of ["job_1", "job_2"]) quiet(id, "5 minutes");
      await made.pipeline.idle();
      ended("job_2");
      await made.pipeline.idle();
      made.registry.resume("nouva");
      await next(1, "the notice");
      expect(asked(0)).toContain("job_1, 5 minutes");
      turns[0]!.end("The first is still going.");
      await next(2, "the other job's end");
      expect(asked(1)).toContain("job_2 is built");
      turns[1]!.end("The second is built.");
      await made.pipeline.idle();
      expect(turns).toHaveLength(2);
    });
  });
}
