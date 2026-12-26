/**
 * A background job's title (`job-name.ts`): what the Helpers page lists it by. Each job is started as the daemon starts
 * it, in the real store, and named by the agent's small model as the pipeline's own calls reach it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addLogSink } from "@nouride/shared";
import type { TurnCause } from "@nouride/wire";
import { wireJobs } from "@/boot/jobs.ts";
import { JobStore, type JobRecord } from "@/modules/jobs/jobs.store.ts";
import type { HelperOutcome } from "@/modules/jobs/helper-jobs.ts";
import { UsageStore } from "@/modules/llm/usage.store.ts";
import { JOB_NAMING_ASK } from "@/modules/pipeline/job-name.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const AT = { agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" };
const BRIEF = { goal: "Find every broken link on the docs site", context: "The site is in /srv/docs.", deliverable: "A list of links." };

let bench: Bench;
let jobs: JobStore;
let watchdog: ReturnType<typeof wireJobs>;
afterEach(async () => {
  clearInterval(watchdog);
  await jobs.killAll();
  bench.dispose();
});

/** The daemon's jobs as boot joins them (`boot/jobs.ts`), each named as it starts by what `names` answers in turn. */
async function wired(names: { text?: string; refuse?: number }[]) {
  bench = await pipelineBench({ names, maxAttempts: 1 });
  jobs = new JobStore({ db: bench.db, logDir: join(bench.dataDir, "jobs"), maxConcurrentPerAgent: 4 });
  const pipeline = { wakeForJob: () => undefined, wakeForQuietJob: () => undefined };
  watchdog = wireJobs({ jobs, registry: bench.registry, config: () => bench.config, pipeline: pipeline as never, naming: { providers: bench.providers, usage: new UsageStore(bench.db), turns: bench.turns } });
}

/** A turn's work that goes on until the store stops it. */
const running = (job: { signal: AbortSignal }) =>
  new Promise<HelperOutcome>((resolve) => job.signal.addEventListener("abort", () => resolve({ report: { agentId: "nouva", status: "incomplete", summary: "", files: [], spills: [], metrics: { toolCalls: 0, steps: 0, ms: 0 } } }), { once: true }));

const turnJob = { ...AT, senderId: "u1", limit: 4, run: running };
const startedOf = (start: ReturnType<JobStore["startHelper"]>): JobRecord => {
  if (!("started" in start)) throw new Error("refused");
  return start.started;
};
const helper = (over: { again?: string; turnId?: string } = {}) => startedOf(jobs.startHelper({ ...turnJob, cwd: bench.dataDir, brief: BRIEF, ...over }));
const command = (over: { turnId?: string; onComplete?: string } = {}) =>
  jobs.start({ ...AT, argv: ["sleep", "600"], sandbox: { cwd: bench.dataDir, env: { PATH: process.env.PATH ?? "" } }, ...over });
const titled = (id: string, title: string) => eventually(() => jobs.get(id)?.title === title, 4_000, `the title of ${id}`);
/** What the n-th naming call was asked, its own question left out. */
const read = (n: number) => JSON.stringify(bench.namings[n]!.messages!.filter((message) => (message as { role: string }).role === "user"));

describe("a job's title", () => {
  test("a helper's, an ask's and a command's each say what the work is for, as the small model was told it", async () => {
    await wired([{ text: '"Find the broken links in the docs."' }, { text: "Check who may sign in" }, { text: "Test the API" }]);
    const first = helper();
    await titled(first.id, "Find the broken links in the docs");
    expect(JSON.stringify(bench.namings[0]!.messages)).toContain(JSON.stringify(JOB_NAMING_ASK).slice(1, -1));
    expect(read(0)).toContain("Find every broken link on the docs site");
    expect(read(0)).toContain("/srv/docs");

    const asked = startedOf(jobs.startAsk({ ...turnJob, cwd: bench.dataDir, startedAt: Date.now(), ask: { agent: "nox", task: "Read the sign-in code and say who may get in." } }));
    await titled(asked.id, "Check who may sign in");
    expect(read(1)).toContain("say who may get in");

    const turnId = bench.turns.begin({ sessionId: "s", ...AT, prompt: "are the API tests green?" });
    const ran = command({ turnId, onComplete: "say which test failed" });
    await titled(ran.id, "Test the API");
    for (const words of ["sleep 600", "are the API tests green?", "say which test failed"]) expect(read(2)).toContain(words);
    // Metered under the turn that ran it, as a title.
    expect(bench.db.prepare<{ purpose: string; turn_id: string | null }>("SELECT purpose, turn_id FROM llm_usage ORDER BY rowid DESC LIMIT 1").get()).toEqual({ purpose: "title", turn_id: turnId });
  });

  test("a command run for a reply is named with what the reply answered: its own words may be two", async () => {
    await wired([{ text: "Restart the staging cache" }]);
    const ran = command({ turnId: bench.turns.begin({ sessionId: "s", ...AT, prompt: "yes, that one", quoted: [{ id: "q1", name: "Nouva", text: "Shall I restart the staging cache?" }] }) });
    await titled(ran.id, "Restart the staging cache");
    for (const words of ["Shall I restart the staging cache?", "yes, that one"]) expect(read(0)).toContain(words);
  });

  test("of a long brief the small model reads the start of each part", async () => {
    await wired([{ text: "Check every page" }]);
    const goal = `Check every page of the docs. ${"One by one, from the first. ".repeat(100)}The last words of it.`;
    const job = startedOf(jobs.startHelper({ ...turnJob, cwd: bench.dataDir, brief: { goal, context: "The site is in /srv/docs.", deliverable: "The broken links." } }));
    await titled(job.id, "Check every page");
    expect(read(0)).toContain("Check every page of the docs.");
    expect(read(0)).toContain("/srv/docs");
    expect(read(0)).not.toContain("The last words of it.");
  });

  test("a command run by a turn the daemon started is named without that turn's words: they are the daemon's", async () => {
    await wired([{ text: "Test the API" }]);
    const cause: TurnCause = { via: "job completion" };
    const ran = command({ turnId: bench.turns.begin({ sessionId: "s", ...AT, prompt: "[system] a job ended", cause }) });
    await titled(ran.id, "Test the API");
    expect(read(0)).not.toContain("a job ended");
  });

  test("a call that fails, or says nothing, leaves the job without one; the work goes on", async () => {
    await wired([{ refuse: 401 }, { text: "  " }]);
    const said: unknown[] = [];
    addLogSink((entry) => void (entry.data?.job && entry.level === "warn" && said.push([entry.message, entry.data.job])));
    const first = helper();
    await eventually(() => said.some((line) => String(line).startsWith("job not named")), 4_000, "the failed call");
    const second = command();
    await eventually(() => said.some((line) => String(line).startsWith("job name came back empty")), 4_000, "the empty answer");
    expect(said).toContainEqual(["job not named", first.id]);
    expect(said).toContainEqual(["job name came back empty", second.id]);
    for (const { id } of [first, second]) expect(jobs.get(id)).toMatchObject({ status: "running" });
    expect([jobs.get(first.id)?.title, jobs.get(second.id)?.title]).toEqual([undefined, undefined]);
  });

  test("work started again after a restart keeps its title, with no second call; a title once made stays", async () => {
    await wired([{ text: "Find the broken links" }, { text: "Another name" }]);
    const first = helper();
    await titled(first.id, "Find the broken links");
    jobs.kill(first.id, "a restart");
    await eventually(() => jobs.get(first.id)?.status === "killed", 4_000, "the first one's end");
    const again = helper({ again: first.id });
    expect(jobs.get(again.id)?.title).toBe("Find the broken links");
    jobs.entitle(again.id, "Another name");
    expect(jobs.get(again.id)?.title).toBe("Find the broken links");
    expect(bench.namings).toHaveLength(1);
  });

  test("the daemon names every job as it starts", () => {
    const boot = readFileSync(join(import.meta.dir, "../../src/boot/turn-machine.ts"), "utf8");
    expect(boot).toContain("wireJobs({ jobs, registry, config: () => ctx.config, pipeline, naming: stores,");
  });
});
