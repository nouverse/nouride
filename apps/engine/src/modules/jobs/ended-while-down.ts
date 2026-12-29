/**
 * How a command job the previous daemon started ended, read at this one's start.
 *
 * A job is the daemon's child, and its exit code was the daemon's to read: one that ended while the daemon was down (a
 * `kill -9`, a crash) was reported "interrupted", and its agent woken to explain a failure, where it had finished. Its
 * wrapper writes the code to a file beside its log as it ends (`withExitFile`), and the start reads it.
 */

import { processCommandLine, readPlainTextFile, removePath, statFile } from "@nouride/runtime";
import { contained, createLogger } from "@nouride/shared";
import type { JobRecord, JobStatus } from "./jobs.store.ts";

const log = createLogger("jobs");

/** How often a command the previous daemon started, still at work at this one's start, is looked at. */
const LOOK_MS = 1_000;

/** What the start found of a job left `running`: its code, still at work, or ended with nothing written. */
type WhileDown = { kind: "ended"; exitCode: number } | { kind: "running" } | { kind: "cut-off" };

/** Where a job's wrapper writes its exit code: beside its log, under the job's id. */
export function exitPathOf(logPath: string): string {
  return `${logPath.replace(/\.log$/, "")}.exit`;
}

/** The code in it. None, and what is no file of a wrapper's, is no number: one of those kept the daemon from starting. */
function codeIn(path: string): number {
  try {
    return Number.parseInt(readPlainTextFile(path, 1_024) ?? "", 10);
  } catch {
    return Number.NaN;
  }
}

/**
 * A code written is how it ended. With none, it is still at work only where its pid is the wrapper that names this
 * job's file: a pid is reused after a reboot, and a zombie's command line is empty. Anything else was cut off: the
 * machine went down under it, or a supervisor ended it with the daemon.
 */
function howItEnded(job: { pid: number | null; logPath: string }, commandLineOf: (pid: number) => string | null = processCommandLine): WhileDown {
  const path = exitPathOf(job.logPath);
  const code = codeIn(path);
  if (Number.isInteger(code)) return { kind: "ended", exitCode: code };
  if (job.pid !== null && commandLineOf(job.pid)?.includes(path)) return { kind: "running" };
  return { kind: "cut-off" };
}

/** When a cut-off job's work stopped, as near as it is on record: its log's last line, or its start when it wrote none. */
export function cutAtOf(job: Pick<JobRecord, "logPath" | "startedAt">): number {
  return Math.max(job.startedAt, statFile(job.logPath)?.mtimeMs ?? job.startedAt);
}

/**
 * How a row the previous daemon left `running` is settled at this start, its exit file taken: done, failed with its
 * code, or cut off. Null for a command still at work, which is followed instead. A helper's or an ask's turn was that
 * process's, and is cut off with it. `endedAt`: when its code was written, which is when it ended.
 */
export function settledAtStart(job: Pick<JobRecord, "kind" | "pid" | "logPath">): { status: JobStatus; exitCode: number | null; endedAt?: number } | null {
  const how = job.kind === "command" ? howItEnded(job) : ({ kind: "cut-off" } as const);
  if (how.kind === "running") return null;
  const written = statFile(exitPathOf(job.logPath))?.mtimeMs;
  void removePath(exitPathOf(job.logPath));
  if (how.kind !== "ended") return { status: "interrupted", exitCode: null };
  return { status: how.exitCode === 0 ? "succeeded" : "failed", exitCode: how.exitCode, ...(written ? { endedAt: Math.round(written) } : {}) };
}

/**
 * A command still at work that the previous daemon started: its pipes went with that daemon, so it is followed by its
 * exit file, a look a second, until it ends or `closed` says the store is gone. Returns how to stop following it.
 */
export function followUntilEnded(
  job: Pick<JobRecord, "id" | "pid" | "logPath">,
  closed: () => boolean,
  ended: (how: Exclude<WhileDown, { kind: "running" }>) => void,
): () => void {
  const timer = setInterval(
    contained(log, "could not follow a job the previous daemon started", () => {
      const how = closed() ? null : howItEnded(job);
      if (how?.kind === "running") return;
      clearInterval(timer);
      if (!how) return;
      void removePath(exitPathOf(job.logPath));
      ended(how);
    }, { job: job.id }),
    LOOK_MS,
  );
  timer.unref?.();
  return () => clearInterval(timer);
}
