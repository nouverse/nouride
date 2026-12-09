/**
 * What a background job is, in words, wherever one is drawn: the Helpers page's rows, and the cards of what is helping
 * out on Work's overview. Pure, so each answer is tested without a page.
 */

import type { BackgroundJob } from "@nouride/wire";

export type JobKind = "helper" | "command" | "ask";

export const kindOf = (job: BackgroundJob): JobKind => job.kind ?? "command";

/** What it was asked to do: a helper's goal, an ask's agent and task, a command as it was run. */
export function jobTitle(job: BackgroundJob): string {
  if (job.brief?.goal) return job.brief.goal;
  if (job.ask) return `${job.ask.agent}: ${job.ask.task}`;
  return job.command.replace(/^helper: /, "");
}

/** How long it ran, or has run so far. */
export const ranFor = (job: BackgroundJob, now = Date.now()): number => (job.endedAt ?? now) - job.startedAt;

export const anyRunning = (jobs: readonly BackgroundJob[]): boolean => jobs.some((job) => job.status === "running");

/** Running, with a process behind it: a row a stopped Nouride left saying "running" is helping nobody. */
export function runningNow(jobs: readonly BackgroundJob[]): BackgroundJob[] {
  return jobs.filter((job) => job.status === "running" && job.processAlive !== false);
}
