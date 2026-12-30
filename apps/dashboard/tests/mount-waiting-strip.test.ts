/**
 * What the conversation waits on, above the composer (`JobStrip`): the agents and helpers a turn asked, from the first
 * second, beside the background jobs. Through the whole app, on a conversation whose live read hands the rows: each
 * row's face or icon, who, how it stands and what it was asked; the strip's line; and each Stop, to the route its row
 * names once the person has said yes, absent on one that has ended. A server, a mission and what runs from other chats
 * are `mount-running-strip.test.ts`.
 */

import { describe, expect, setSystemTime, test } from "bun:test";
import type { RunningJob } from "@nouride/wire";
import { waitLine } from "../src/commons/components/chat/Jobs.tsx";
import { answer, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

/** The conversation's turn at work, with nothing of its agent's running elsewhere: this file is about its own rows. */
const LIVE = { turn: (WIRE["/sessions/ses_1/live"] as { turn: Record<string, unknown> }).turn };
const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const nouva = STATUS.agents[0]!;
const status = { ...STATUS, agents: [nouva, { ...nouva, id: "nox", displayName: "Nox" }, { ...nouva, id: "nera", displayName: "Nera" }] };
const AT = Date.now() - 12_000;

const ROWS: RunningJob[] = [
  { id: "wait_1", kind: "ask", command: "ask nox: Which step failed?", agentId: "nox", task: "Which step failed?", state: "working", startedAt: AT, waited: true },
  { id: "wait_2", kind: "ask", command: "ask nera: Did the tests pass?", agentId: "nera", task: "Did the tests pass?", state: "needs you", startedAt: AT, waited: true },
  { id: "wait_3", kind: "helper", command: "helper: Read the build log", agentId: "nouva", task: "Read the build log", state: "done", startedAt: AT, waited: true },
  { id: "wait_4", kind: "ask", command: "ask nox: And the deploy?", agentId: "nox", task: "And the deploy?", state: "failed", startedAt: AT, waited: true },
  { id: "job_1", kind: "command", command: "bun run build", startedAt: AT },
];

/** A person's press on the strip's line where it is folded: the strip starts folded, and its rows are read once opened. */
function unfold(host: HTMLElement): void {
  const fold = host.querySelector<HTMLButtonElement>("[data-waiting-strip] > button");
  if (fold?.getAttribute("aria-expanded") === "false") fold.click();
}
function rows(host: HTMLElement): HTMLElement[] {
  unfold(host);
  return [...host.querySelectorAll<HTMLElement>("[data-waiting]")];
}
const stopOf = (row: HTMLElement) => row.querySelector<HTMLButtonElement>("button[aria-label^='Stop']");
/** The strip's own question, and a yes to it. */
const question = (host: HTMLElement) => host.querySelector<HTMLDialogElement>("[data-waiting-strip] dialog");
const yes = (host: HTMLElement) => [...question(host)!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Stop it")!.click();

describe("what the conversation waits on", () => {
  test("a job a moment short of an hour says an hour, not 60 minutes", async () => {
    // The clock held still, so the row's age is exactly this.
    setSystemTime(new Date(AT));
    try {
      answer({ "/status": { status: 200, body: status }, "/sessions/ses_1/live": { status: 200, body: { ...LIVE, jobs: [{ ...ROWS[4]!, startedAt: AT - 3_599_600 }] } } });
      let said = "";
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => rows(host).length === 1, 3_000, "the job's row");
        said = rows(host)[0]!.textContent ?? "";
      });
      expect(said).toContain("1h 0m");
    } finally {
      setSystemTime();
    }
  });

  test("each row: who, how it stands, what it was asked; a face for an agent asked; Stop only on one still at work", async () => {
    answer({ "/status": { status: 200, body: status }, "/sessions/ses_1/live": { status: 200, body: { ...LIVE, jobs: ROWS } } });
    const seen = { line: "", rows: [] as { id: string; text: string; state: string; face: boolean; stop: string | null }[] };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => rows(host).length === ROWS.length, 3_000, "the strip's rows");
      seen.line = host.querySelector("[data-waiting-strip] > button")?.textContent ?? "";
      seen.rows = rows(host).map((row) => ({
        id: row.dataset.waiting!,
        text: row.textContent ?? "",
        state: row.dataset.state!,
        face: row.querySelector('span[aria-hidden="true"] canvas') !== null,
        stop: stopOf(row)?.getAttribute("aria-label") ?? null,
      }));
    });
    expect(seen.line).toBe("Waiting for 2 answers, 1 background job running· 1 needs you");
    const byId = Object.fromEntries(seen.rows.map((row) => [row.id, row]));
    expect(byId.wait_1).toMatchObject({ state: "working", face: true, stop: "Stop Nox" });
    // An agent asked: what it was asked under its line, after its clock, folded to its first line (`AskBrief`).
    expect(byId.wait_1!.text).toMatch(/^Noxworking\d+sAsked: Which step failed\?$/);
    expect(byId.wait_2).toMatchObject({ state: "needs you", face: true, stop: "Stop Nera" });
    expect(byId.wait_2!.text).toMatch(/^Neraneeds you\d+sAsked: Did the tests pass\?$/);
    expect(byId.wait_3).toMatchObject({ state: "done", face: false, stop: null });
    expect(byId.wait_3!.text).toStartWith("HelperdoneRead the build log");
    expect(byId.wait_4).toMatchObject({ state: "failed", stop: null });
    expect(byId.wait_4!.text).toMatch(/^Noxfailed\d+sAsked: And the deploy\?$/);
    expect(byId.job_1).toMatchObject({ face: false, stop: "Stop this job" });
    expect(byId.job_1!.text).toStartWith("bun run build");
  });

  test("Stop, once the person says yes, sends the row's own stop: a waited one to its wait, a job to its job", async () => {
    answer({ "/status": { status: 200, body: status }, "/sessions/ses_1/live": { status: 200, body: { ...LIVE, jobs: ROWS } } });
    const record = recordPosts({ "/waits/wait_1/stop": { status: 200, body: { ok: true, id: "wait_1" } }, "/jobs/job_1/kill": { status: 200, body: { ok: true, id: "job_1" } } });
    let disabled = false;
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => rows(host).length === ROWS.length, 3_000, "the strip's rows");
        const nox = rows(host).find((row) => row.dataset.waiting === "wait_1")!;
        stopOf(nox)!.click();
        await eventually(() => (question(host)?.textContent ?? "").includes("Stop Nox?"), 2_000, "the question about Nox");
        yes(host);
        await eventually(() => record.posts.some((post) => post.path === "/waits/wait_1/stop"), 2_000, "the wait's stop");
        disabled = stopOf(nox)!.disabled;
        stopOf(rows(host).find((row) => row.dataset.waiting === "job_1")!)!.click();
        await eventually(() => (question(host)?.textContent ?? "").includes("Stop this command?"), 2_000, "the question about the command");
        yes(host);
        await eventually(() => record.posts.some((post) => post.path === "/jobs/job_1/kill"), 2_000, "the job's stop");
      });
    } finally {
      record.restore();
    }
    // Pressed once: it waits for the row to go rather than sending again.
    expect(disabled).toBe(true);
    expect(record.posts.filter((post) => post.path.includes("stop") || post.path.includes("kill")).map((post) => post.path)).toEqual(["/waits/wait_1/stop", "/jobs/job_1/kill"]);
  });

  test("the strip's line", () => {
    expect(waitLine([ROWS[0]!]).words).toBe("Waiting for 1 answer");
    expect(waitLine([ROWS[4]!, { ...ROWS[4]!, id: "job_2" }]).words).toBe("2 background jobs running");
    // Every answer in and the turn still writing: the rows are still there, and the line says they are in.
    expect(waitLine([ROWS[2]!, ROWS[3]!]).words).toBe("Answers in");
    expect(waitLine(ROWS).needsYou).toBe(1);
  });
});
