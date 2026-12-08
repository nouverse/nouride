/**
 * What an agent has running, seen from its chat (`JobStrip`), at a phone's width: the conversation's live read hands
 * the rows, and the strip above the message box lists each by its line.
 *
 * A chat's header said "Working" and no more, while the Agents page counted a background job and a mission. Held
 * here, through the whole app: nothing running draws no line; a command, a helper, an ask, a server and a mission are
 * each a row that says what it is, how it stands and since when, and opens its own page; what the agent runs from
 * another chat is a number with a way to Work, and no row; one that ends is gone by the next read, with no reload;
 * and Stop asks once, then posts the stop its row names, and is not drawn where the daemon says it would be refused.
 *
 * A mission nobody started was once written "needs you needs you: proposed by nix, not started". Its row says draft.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { RunningJob } from "@nouride/wire";
import { waitLine } from "../src/commons/components/chat/Jobs.tsx";
import { answer, dom, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
beforeEach(() => dom.happyDOM.setViewport({ width: 390, height: 844 }));
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const TURN = (WIRE["/sessions/ses_1/live"] as { turn: Record<string, unknown> }).turn;
const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const status = { ...STATUS, agents: [STATUS.agents[0]!, { ...STATUS.agents[0]!, id: "nox", displayName: "Nox" }] };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.now();

const ASK: RunningJob = { id: "job_ask", kind: "ask", command: "ask nox: And the deploy?", agentId: "nox", task: "And the deploy?", state: "needs you", startedAt: NOW - 12_000 };
const HELPER: RunningJob = { id: "job_help", kind: "helper", command: "helper: Read the build log", agentId: "nouva", task: "Read the build log", state: "working", startedAt: NOW - 12_000 };
const COMMAND: RunningJob = { id: "job_cmd", kind: "command", command: "bun run build", startedAt: NOW - 12_000 };
const SERVER: RunningJob = { id: "job_srv", kind: "command", command: "bun run dev --port 5173", service: true, startedAt: NOW - 74 * HOUR - MINUTE };
const MISSION: RunningJob = { id: "msn_w", kind: "mission", command: "Tidy the old logs", agentId: "nouva", state: "working", startedAt: NOW - 2 * HOUR - 5 * MINUTE - 2_000 };
const ASKING: RunningJob = { id: "msn_q", kind: "mission", command: "Renew the certificate", agentId: "nouva", state: "needs you", startedAt: NOW - 12_000 };
const DRAFT: RunningJob = { id: "msn_d", kind: "mission", command: "Renumber the ai-engine container", agentId: "nix", draft: true, startedAt: NOW - 12_000 };
/** Still a step of the turn that asked: no job, and so no page, yet. */
const WAITED: RunningJob = { id: "wait_1", kind: "ask", command: "ask nox: Which step failed?", agentId: "nox", task: "Which step failed?", state: "working", startedAt: NOW - 12_000, waited: true };
const ROWS = [WAITED, ASK, HELPER, COMMAND, SERVER, MISSION, ASKING, DRAFT];

/** What the conversation's live read answers from now on: the next poll reads it. */
const running = (jobs: RunningJob[], elsewhere?: number) =>
  answer({ "/status": { status: 200, body: status }, "/sessions/ses_1/live": { status: 200, body: { turn: TURN, jobs, ...(elsewhere ? { elsewhere } : {}) } } });

const strip = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-waiting-strip]");
const line = (host: HTMLElement) => host.querySelector<HTMLButtonElement>("[data-waiting-strip] > button")?.textContent ?? "";
const rows = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-waiting]")];
const row = (host: HTMLElement, id: string) => rows(host).find((one) => one.dataset.waiting === id)!;
const stopOf = (one: HTMLElement) => one.querySelector<HTMLButtonElement>("button[aria-label^='Stop']");
/** The strip's own question, while it is asked, and an answer to it by its button. */
const question = (host: HTMLElement) => host.querySelector<HTMLDialogElement>("[data-waiting-strip] dialog");
const asked = (host: HTMLElement) => (question(host)?.open ? (question(host)!.querySelector("h3")?.textContent ?? "") : "");
const say = (host: HTMLElement, label: string) => [...question(host)!.querySelectorAll("button")].find((button) => button.textContent?.trim() === label)!.click();
/** A row's words with its seconds left out: they count on while the test runs. Hours and days stand still for it. */
const words = (one: HTMLElement) => (one.textContent ?? "").replace(/\d+s$/, "");
/** The live read has been drawn: the step its turn is on is on the page, which only that read carries. */
const drawn = (host: HTMLElement) => eventually(() => (host.textContent ?? "").includes("waiting for approval: exec"), 3_000, "the conversation's live read");

describe("what an agent has running, from its chat", () => {
  test("nothing running here or elsewhere: no line", async () => {
    running([]);
    let there = true;
    await renderPage("/chat/ses_1", async (host) => {
      await drawn(host);
      there = strip(host) !== null;
    });
    expect(there).toBe(false);
  });

  test("a command, a helper, an ask, a server and a mission are each a row: what it is, how it stands, since when, and its own page", async () => {
    running(ROWS);
    const seen = { line: "", rows: {} as Record<string, { text: string; state: string; opens: string | null; stop: string | null }> };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => rows(host).length === ROWS.length, 3_000, "the strip's rows");
      seen.line = line(host);
      for (const one of rows(host)) {
        seen.rows[one.dataset.waiting!] = { text: words(one), state: one.dataset.state!, opens: one.querySelector("a")?.getAttribute("href") ?? null, stop: stopOf(one)?.getAttribute("aria-label") ?? null };
      }
    });
    expect(seen.line).toBe("Waiting for 3 answers, 1 background job running, 1 server running, 3 missions· 2 need you");
    expect(seen.rows).toEqual({
      // One the turn still waits on is a step of that turn: nothing to open yet.
      wait_1: { text: "NoxworkingWhich step failed?", state: "working", opens: null, stop: "Stop Nox" },
      job_ask: { text: "Noxneeds youAnd the deploy?", state: "needs you", opens: "/dashboard/jobs/job_ask", stop: "Stop Nox" },
      job_help: { text: "HelperworkingRead the build log", state: "working", opens: "/dashboard/jobs/job_help", stop: "Stop Helper" },
      job_cmd: { text: "bun run build", state: "working", opens: "/dashboard/jobs/job_cmd", stop: "Stop this job" },
      // A server is there until someone stops it, for days: its row says so, and counts in days.
      job_srv: { text: "Serverserves until stoppedbun run dev --port 51733d 2h", state: "working", opens: "/dashboard/jobs/job_srv", stop: "Stop this server" },
      msn_w: { text: "MissionworkingTidy the old logs2h 5m", state: "working", opens: "/dashboard/missions/msn_w", stop: "Stop this mission" },
      msn_q: { text: "Missionneeds youRenew the certificate", state: "needs you", opens: "/dashboard/missions/msn_q", stop: "Stop this mission" },
      // By its name, as a draft: it is neither at work nor a question.
      msn_d: { text: "Missiondraft, not startedRenumber the ai-engine container", state: "draft", opens: "/dashboard/missions/msn_d", stop: "Stop this mission" },
    });
  });

  test("what the agent runs from another chat is counted in the line and in one row at the foot, with a way to Work, and is no row", async () => {
    running([COMMAND], 2);
    const seen = { line: "", rows: 0, foot: "", opens: "" as string | null, alone: "", aloneFoot: "", aloneRows: -1 };
    await renderPage("/chat/ses_1", async (host) => {
      const foot = () => host.querySelector<HTMLAnchorElement>("a[data-elsewhere]");
      await eventually(() => foot() !== null, 3_000, "the row of what runs elsewhere");
      seen.line = line(host);
      seen.rows = rows(host).length;
      seen.foot = foot()!.textContent ?? "";
      seen.opens = foot()!.getAttribute("href");
      // Nothing of this chat's own left: the count stays, and says it alone.
      running([], 3);
      await eventually(() => line(host) === "3 running from other chats", 3_000, "the line of what runs elsewhere alone");
      seen.alone = line(host);
      seen.aloneFoot = foot()?.textContent ?? "";
      seen.aloneRows = rows(host).length;
    });
    expect(seen).toEqual({ line: "1 background job running· 2 more from other chats", rows: 1, foot: "2 more from other chatsOpen Work", opens: "/dashboard/work", alone: "3 running from other chats", aloneFoot: "3 running from other chatsOpen Work", aloneRows: 0 });
  });

  test("one that ends leaves the list at the next read, with no reload; the last one takes the line with it", async () => {
    running([COMMAND, MISSION]);
    const seen: string[][] = [];
    let gone = false;
    await renderPage("/chat/ses_1", async (host) => {
      const ids = () => rows(host).map((one) => one.dataset.waiting!);
      await eventually(() => ids().length === 2, 3_000, "both rows");
      seen.push(ids());
      running([MISSION]);
      await eventually(() => ids().length === 1, 3_000, "the command gone");
      seen.push(ids());
      running([]);
      await eventually(() => strip(host) === null, 3_000, "the strip gone");
      gone = true;
    });
    expect(seen).toEqual([["job_cmd", "msn_w"], ["msn_w"]]);
    expect(gone).toBe(true);
  });

  test("Stop asks once, and stops nothing on a no; on a yes it posts the stop its row names: a job's, a mission's", async () => {
    running([COMMAND, SERVER, MISSION]);
    const record = recordPosts({ "/jobs/job_cmd/kill": { status: 200, body: { ok: true, id: "job_cmd" } }, "/missions/msn_w/stop": { status: 200, body: { mission: {} } } });
    const stops = () => record.posts.map((post) => post.path).filter((path) => /stop|kill/.test(path));
    const seen = { questions: [] as string[], afterNo: [] as string[], waits: false };
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => rows(host).length === 3, 3_000, "the strip's rows");
        const ask = async (id: string, question: string) => {
          stopOf(row(host, id))!.click();
          await eventually(() => asked(host) === question, 2_000, `the question "${question}"`);
          seen.questions.push(asked(host));
        };
        await ask("job_srv", "Stop this server?");
        say(host, "Cancel");
        await eventually(() => asked(host) === "", 2_000, "the question closed");
        seen.afterNo = stops();
        await ask("job_cmd", "Stop this command?");
        say(host, "Stop it");
        await eventually(() => stops().includes("/jobs/job_cmd/kill"), 2_000, "the job's stop");
        // Pressed and answered: it waits for the row to go rather than asking again.
        seen.waits = stopOf(row(host, "job_cmd"))!.disabled && !stopOf(row(host, "job_srv"))!.disabled;
        await ask("msn_w", "Stop this mission?");
        say(host, "Stop it");
        await eventually(() => stops().includes("/missions/msn_w/stop"), 2_000, "the mission's stop");
      });
    } finally {
      record.restore();
    }
    expect(seen).toEqual({ questions: ["Stop this server?", "Stop this command?", "Stop this mission?"], afterNo: [], waits: true });
    expect(stops()).toEqual(["/jobs/job_cmd/kill", "/missions/msn_w/stop"]);
  });

  test("no Stop where the daemon says it would be refused: another person's mission, every row for an account that only reads", async () => {
    running([COMMAND, { ...MISSION, stoppable: false }, { ...SERVER, stoppable: false }]);
    let stops: (string | null)[] = [];
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => rows(host).length === 3, 3_000, "the strip's rows");
      stops = ["job_cmd", "msn_w", "job_srv"].map((id) => stopOf(row(host, id))?.getAttribute("aria-label") ?? null);
    });
    expect(stops).toEqual(["Stop this job", null, null]);
  });

  test("the strip's line: each kind counted in its own words, then what needs the person, then the other chats", () => {
    expect(waitLine([COMMAND, { ...COMMAND, id: "job_2" }, SERVER]).words).toBe("2 background jobs running, 1 server running");
    expect(waitLine([MISSION]).words).toBe("1 mission");
    // A draft is no question: it is not among what needs the person.
    expect(waitLine([DRAFT, ASKING])).toEqual({ words: "2 missions", needsYou: 1, more: "" });
    expect(waitLine([COMMAND], 1).more).toBe("1 more from other chats");
    expect(waitLine([], 2)).toEqual({ words: "", needsYou: 0, more: "2 running from other chats" });
  });
});
