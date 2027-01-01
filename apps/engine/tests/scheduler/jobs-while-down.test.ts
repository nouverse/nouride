/**
 * A command job that ended while the daemon was down, told by how it ended. It was reported "interrupted" and its
 * agent asked to explain a failure, where it had finished. Its wrapper writes its exit code beside its log
 * (`withExitFile`), and the next start reads it: done, failed with its code, or cut off; one still at work is followed
 * until it ends.
 *
 * The previous daemon is a row left `running` and what its job's wrapper left on disk; a job still at work is a real
 * wrapped process started here with no store holding it, as a `kill -9` leaves one.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { ensureDir, processCommandLine, removePath, startBackgroundCommand, type SqliteDb } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { reportInterruptedJobs } from "@/boot/jobs.ts";
import { exitPathOf } from "@/modules/jobs/ended-while-down.ts";
import { JobWakeStore } from "@/modules/jobs/wakes.store.ts";
import { JobStore, type JobCompletion } from "@/modules/jobs/jobs.store.ts";
import { jobWakeMessage } from "@/modules/jobs/wake-text.ts";
import { DEADLINE, JobDeadlines } from "@/modules/jobs/deadline.ts";
import { tempDir } from "../helpers.ts";
import { eventually } from "../wait.ts";

let dir: string;
let db: SqliteDb;
let stores: JobStore[] = [];

beforeEach(async () => {
  dir = tempDir("jobs-down");
  ensureDir(join(dir, "logs"));
  db = await openAndMigrate(join(dir, "test.db"));
});

afterEach(async () => {
  for (const s of stores.splice(0)) await s.killAll();
  db.close();
  removePath(dir);
});

function store(): JobStore {
  const s = new JobStore({ db, logDir: join(dir, "logs"), maxConcurrentPerAgent: 4 });
  stores.push(s);
  return s;
}

/** The previous daemon's row for a command job, `running`, with its log where the store writes one. */
function leftRunning(id: string, pid: number | null = null, startedAt = Date.now() - 30_000): string {
  const logPath = join(dir, "logs", `${id}.log`);
  writeFileSync(logPath, "building…\n");
  db.prepare(
    `INSERT INTO jobs (id, agent_id, gateway_id, chat_id, command, cwd, status, pid, log_path, started_at)
     VALUES (?, 'nouva', 'telegram:main', 'chat-1', 'sleep 20', ?, 'running', ?, ?, ?)`,
  ).run(id, dir, pid, logPath, startedAt);
  return logPath;
}

describe("a job that ended while the daemon was down", () => {
  test("its code written 0 is done, and its agent is told it finished, not that a restart took it", async () => {
    const log = leftRunning("job_aaaaaaaaaaaaaaaaaaaa");
    writeFileSync(exitPathOf(log), "0\n");
    const s = store();
    const woken: JobCompletion[] = [];
    const orphaned = s.interruptOrphaned();
    expect(orphaned.map((job) => [job.status, job.exitCode])).toEqual([["succeeded", 0]]);
    expect(s.get("job_aaaaaaaaaaaaaaaaaaaa")).toMatchObject({ status: "succeeded", exitCode: 0 });
    s.reportInterrupted(orphaned, (completion) => woken.push(completion));
    await eventually(() => woken.length === 1, 4_000, "the wake");
    const said = jobWakeMessage(woken[0]!);
    expect(said).toContain("finished successfully");
    expect(said).toContain("It ended while Nouride was down or restarting");
    expect(said).not.toContain("interrupted");
    expect(existsSync(exitPathOf(log))).toBe(false);
  });

  /**
   * Told once. Its row ends `succeeded` with no wake-up taken, which is also what the start's other pass reads as a
   * wake-up a restart lost: in the sandbox the agent was woken twice for it, once without the line above.
   */
  test("its agent is woken once, though its row also reads as a wake-up a restart lost", async () => {
    writeFileSync(exitPathOf(leftRunning("job_abababababababababab")), "0\n");
    const jobs = store();
    // Each way a wake-up goes out reads the job's tail first, there and then: what is read is what is woken.
    const read: string[] = [];
    const tail = jobs.tail.bind(jobs);
    jobs.tail = (id, bytes) => (read.push(id), tail(id, bytes));
    const woken: JobCompletion[] = [];
    reportInterruptedJobs({
      jobs,
      orphanedJobs: jobs.interruptOrphaned(),
      pipeline: { wakeForJob: (completion) => void woken.push(completion), startAgain: () => false },
      wakes: new JobWakeStore(db),
    });
    expect(read).toEqual(["job_abababababababababab"]);
    await eventually(() => woken.length > 0, 4_000, "the wake");
    expect(woken.map((completion) => [completion.job.id, completion.whileDown])).toEqual([["job_abababababababababab", true]]);
  });

  const HOUR = 3_600_000;
  const aged = (path: string, hours: number) => utimesSync(path, (Date.now() - hours * HOUR) / 1000, (Date.now() - hours * HOUR) / 1000);
  /** Both of a start's passes, and which jobs they woke for. */
  async function told(expected: number): Promise<string[]> {
    const jobs = store();
    const woken: string[] = [];
    reportInterruptedJobs({ jobs, orphanedJobs: jobs.interruptOrphaned(), pipeline: { wakeForJob: (completion) => void woken.push(completion.job.id), startAgain: () => false }, wakes: new JobWakeStore(db) });
    await eventually(() => woken.length >= expected, 4_000, "the wakes");
    return woken.sort();
  }

  test("is told by when it ended or was cut off, however long ago it began", async () => {
    writeFileSync(exitPathOf(leftRunning("job_a1111111111111111111", null, Date.now() - 7 * HOUR)), "0\n");
    leftRunning("job_a2222222222222222222", null, Date.now() - 8 * HOUR);
    // Ended long before this start, whenever it began: not news.
    const old = exitPathOf(leftRunning("job_a3333333333333333333", null, Date.now() - 9 * HOUR));
    writeFileSync(old, "0\n");
    aged(old, 7);
    aged(leftRunning("job_a4444444444444444444", null, Date.now() - 9 * HOUR), 7);

    expect(await told(2)).toEqual(["job_a1111111111111111111", "job_a2222222222222222222"]);
    expect(Date.now() - store().get("job_a3333333333333333333")!.endedAt!).toBeGreaterThan(6 * HOUR);
  });

  test("what it tells or passes over does not take the places of a wake-up an earlier restart lost", async () => {
    leftRunning("job_b1111111111111111111");
    db.prepare("UPDATE jobs SET status = 'succeeded', exit_code = 0, ended_at = ? WHERE id = 'job_b1111111111111111111'").run(Date.now() - 60_000);
    for (const id of ["job_b2222222222222222222", "job_b3333333333333333333", "job_b4444444444444444444"]) writeFileSync(exitPathOf(leftRunning(id)), "0\n");

    expect(await told(4)).toContain("job_b1111111111111111111");
  });

  /** One start of the daemon: both passes, with every wake-up left in the queue, which is memory. */
  async function started(expected: number, startAgain = false): Promise<string[]> {
    const jobs = store();
    const woken: string[] = [];
    const again: string[] = [];
    reportInterruptedJobs({
      jobs,
      orphanedJobs: jobs.interruptOrphaned(),
      pipeline: { wakeForJob: (completion) => void woken.push(completion.job.id), startAgain: (completion) => startAgain && again.push(completion.job.id) > 0 },
      wakes: new JobWakeStore(db),
    });
    await eventually(() => woken.length + again.length >= expected, 4_000, "the wakes");
    return [...woken, ...again].sort();
  }

  test("one another machine was at when this install was exported there is neither started again nor told, at this start or the next", async () => {
    const workFrom = Date.now();
    /** One start here. Each way a job is told or started again reads its tail first, there and then. */
    const start = (): string[] => {
      const jobs = store();
      const read: string[] = [];
      const tail = jobs.tail.bind(jobs);
      jobs.tail = (id, bytes) => (read.push(id), tail(id, bytes));
      reportInterruptedJobs({ jobs, orphanedJobs: jobs.interruptOrphaned(), pipeline: { wakeForJob: () => {}, startAgain: () => true }, wakes: new JobWakeStore(db), workFrom });
      return read;
    };
    leftRunning("job_d1111111111111111111");
    leftRunning("job_d2222222222222222222");
    db.prepare("UPDATE jobs SET status = 'succeeded', exit_code = 0, ended_at = ? WHERE id = 'job_d2222222222222222222'").run(workFrom - 1_000);
    expect(start()).toEqual([]);
    // This machine's own is, and is all the next start finds.
    leftRunning("job_d3333333333333333333", null, workFrom);
    expect(start()).toEqual(["job_d3333333333333333333"]);
  });

  test("cut off and not yet taken by its agent, it is told again after the next restart", async () => {
    leftRunning("job_c1111111111111111111");
    expect(await started(1)).toEqual(["job_c1111111111111111111"]);
    expect(await started(1)).toEqual(["job_c1111111111111111111"]);
  });

  test("started again, or passed over as one too many, it is not told at the next restart", async () => {
    leftRunning("job_d1111111111111111111");
    expect(await started(1, true)).toEqual(["job_d1111111111111111111"]);
    // Read back with the pass's own query: a second start that wakes nobody has nothing to wait for.
    expect(new JobWakeStore(db).unwoken(0, 10)).toEqual([]);
    for (const n of [1, 2, 3, 4, 5]) leftRunning(`job_e${String(n).repeat(19)}`, null, Date.now() - n * 1_000);
    expect((await started(3)).length).toBe(3);
    expect(new JobWakeStore(db).unwoken(0, 10).length).toBe(3);
  });

  test("one stopped with no process of this daemon's behind it is not reported at the next start", () => {
    const jobs = store();
    leftRunning("job_f1111111111111111111");
    expect(jobs.kill("job_f1111111111111111111", "test")).toBe(true);
    expect(new JobWakeStore(db).unwoken(0, 10)).toEqual([]);
  });

  test("its code written otherwise is failed with that code", () => {
    writeFileSync(exitPathOf(leftRunning("job_bbbbbbbbbbbbbbbbbbbb")), "3\n");
    expect(store().interruptOrphaned().map((job) => [job.status, job.exitCode])).toEqual([["failed", 3]]);
  });

  test("nothing written and nothing at work is cut off: interrupted, as before", () => {
    // A pid no process holds: the machine went down under it, or a supervisor ended it with the daemon.
    leftRunning("job_cccccccccccccccccccc", 2_147_483_000);
    expect(store().interruptOrphaned().map((job) => [job.status, job.exitCode])).toEqual([["interrupted", null]]);
  });

  test("what is no code of a wrapper's stands for none, and the jobs after it are settled: a folder, a pipe, a link, a long file", () => {
    const made: [string, (path: string) => void][] = [
      ["job_eeeeeeeeeeeeeeeeeee1", (path) => mkdirSync(path)],
      ["job_eeeeeeeeeeeeeeeeeee2", (path) => void spawnSync("mkfifo", [path])],
      ["job_eeeeeeeeeeeeeeeeeee3", (path) => symlinkSync("/dev/zero", path)],
      ["job_eeeeeeeeeeeeeeeeeee4", (path) => (writeFileSync(path, "0\n"), truncateSync(path, 1024 * 1024 * 1024))],
    ];
    for (const [id, make] of made) make(exitPathOf(leftRunning(id)));
    writeFileSync(exitPathOf(leftRunning("job_eeeeeeeeeeeeeeeeeee5")), "0\n");
    expect(store().interruptOrphaned().map((job) => [job.id.at(-1), job.status])).toEqual([["1", "interrupted"], ["2", "interrupted"], ["3", "interrupted"], ["4", "interrupted"], ["5", "succeeded"]]);
  });

  test("a pid another program holds now is not taken for the job: cut off", () => {
    // Its own pid: alive, but its command line names no job's exit file.
    leftRunning("job_dddddddddddddddddddd", process.pid);
    expect(store().interruptOrphaned().map((job) => job.status)).toEqual(["interrupted"]);
  });
});

describe("a job still at work at the start", () => {
  /**
   * A wrapped command as the previous daemon started it, its handle dropped as a `kill -9` drops it.
   *
   * Returns once its process is the wrapper that names the job's exit file, which is how a start knows a job still at
   * work. A daemon's job has been that long before the next start; started here a moment ago, on a busy machine the
   * start read its command line before the wrapper was there, and took the job for cut off.
   */
  async function startedBefore(id: string, argv: string[]): Promise<number> {
    const logPath = leftRunning(id);
    const exitPath = exitPathOf(logPath);
    const handle = startBackgroundCommand(argv, { cwd: dir, env: { PATH: process.env.PATH ?? "" }, logPath: `${logPath}.previous`, exitPath, maxLogBytes: 1_000 });
    db.prepare("UPDATE jobs SET pid = ? WHERE id = ?").run(handle.pid, id);
    await eventually(() => processCommandLine(handle.pid)?.includes(exitPath) === true, 8_000, "its wrapper's command line");
    return handle.pid;
  }

  test("stays running, and is settled by the code it writes as it ends, its agent told", async () => {
    await startedBefore("job_eeeeeeeeeeeeeeeeeeee", ["sh", "-c", "sleep 1; exit 4"]);
    const s = store();
    const woken: JobCompletion[] = [];
    s.setOnComplete((completion) => woken.push(completion));
    expect(s.interruptOrphaned()).toEqual([]);
    expect(s.get("job_eeeeeeeeeeeeeeeeeeee")?.status).toBe("running");
    await eventually(() => woken.length === 1, 8_000, "its end");
    expect(woken[0]!.job).toMatchObject({ status: "failed", exitCode: 4 });
    expect(woken[0]!.whileDown).toBe(true);
   }, 20_000);

  test("stopped from here, it is killed, its process gone", async () => {
    const pid = await startedBefore("job_ffffffffffffffffffff", ["sleep", "30"]);
    const s = store();
    const woken: JobCompletion[] = [];
    s.setOnComplete((completion) => woken.push(completion));
    s.interruptOrphaned();
    expect(s.kill("job_ffffffffffffffffffff", "test")).toBe(true);
    await eventually(() => woken.length === 1, 8_000, "its end");
    expect(woken[0]!.job.status).toBe("killed");
    expect(() => process.kill(pid, 0)).toThrow();
   }, 20_000);
});

describe("a job that outlives the daemon keeps what it was started with", () => {
  /** Started by a daemon's own store, which then only holds it: its deadlines are never reached, as a dead daemon's. */
  async function startedByADaemon(service: boolean): Promise<{ id: string; pid: number }> {
    const jobs = store();
    const job = jobs.start({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1", argv: ["sleep", "30"], sandbox: { cwd: dir, env: { PATH: process.env.PATH ?? "" } }, ...(service ? { service: true } : {}) });
    await eventually(() => processCommandLine(job.pid!)?.includes(exitPathOf(job.logPath)) === true, 8_000, "its wrapper's command line");
    return { id: job.id, pid: job.pid! };
  }

  function next(maxMs: number): { jobs: JobStore; deadlines: JobDeadlines; woken: JobCompletion[] } {
    const deadlines = new JobDeadlines();
    const jobs = new JobStore({ db, logDir: join(dir, "logs"), maxConcurrentPerAgent: 4, maxMs: () => maxMs, deadlines });
    stores.push(jobs);
    const woken: JobCompletion[] = [];
    jobs.setOnComplete((completion) => woken.push(completion));
    jobs.interruptOrphaned();
    return { jobs, deadlines, woken };
  }

  test("its deadline: stopped when its time is up, and its agent told it was the deadline", async () => {
    const { id, pid } = await startedByADaemon(false);
    const { jobs, woken } = next(1);
    await eventually(() => woken.length === 1, 8_000, "its end");
    expect(woken[0]!.stop).toEqual({ by: "deadline", limitMs: 1 });
    expect(jobs.get(id)).toMatchObject({ status: "killed", stoppedBy: DEADLINE });
    expect(() => process.kill(pid, 0)).toThrow();
  }, 20_000);

  test("its deadline is what is left of it, not a new whole one", async () => {
    await startedByADaemon(false);
    db.prepare("UPDATE jobs SET started_at = ?").run(Date.now() - 2 * 3_600_000);
    const { woken } = next(3_600_000);
    await eventually(() => woken.length === 1, 8_000, "its end");
    expect(woken[0]!.stop?.by).toBe("deadline");
  }, 20_000);

  test("its mark as a service: no deadline, and it stays one", async () => {
    const { id } = await startedByADaemon(true);
    const { jobs, deadlines } = next(1);
    expect(jobs.isService(id)).toBe(true);
    expect(deadlines.pending()).toBe(0);
  }, 20_000);

  test("one with nothing on record of which it is, from an older build, is left to run", async () => {
    await startedByADaemon(false);
    db.prepare("UPDATE jobs SET brief = NULL").run();
    expect(next(1).deadlines.pending()).toBe(0);
  }, 20_000);
});
