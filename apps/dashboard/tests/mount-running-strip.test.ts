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
 * A mission's row has a mark and a clock of its own for each state, and no button: the whole row opens it (`MissionRow`).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { RunningJob } from "@nouride/wire";
import { waitLine } from "../src/commons/components/chat/Jobs.tsx";
import { missionClock } from "../src/commons/components/chat/MissionRow.tsx";
import { formatDuration } from "../src/commons/lib/steps.ts";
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
// Its clock is the daemon's reading of its time at work, never the time since the page opened or since it started.
const MISSION: RunningJob = { id: "msn_w", kind: "mission", command: "Tidy the old logs", agentId: "nouva", state: "working", startedAt: NOW - 12_000, mission: { state: "working", workedMs: 2 * HOUR + 5 * MINUTE } };
const ASKING: RunningJob = { id: "msn_q", kind: "mission", command: "Renew the certificate", agentId: "nouva", state: "needs you", startedAt: NOW - 12_000, mission: { state: "needs you", workedMs: 3 * HOUR } };
const DRAFT: RunningJob = { id: "msn_d", kind: "mission", command: "Renumber the ai-engine container", agentId: "nix", draft: true, startedAt: NOW - 12_000, mission: { state: "draft" } };
/** Still a step of the turn that asked: no job, and so no page, yet. */
const WAITED: RunningJob = { id: "wait_1", kind: "ask", command: "ask nox: Which step failed?", agentId: "nox", task: "Which step failed?", state: "working", startedAt: NOW - 12_000, waited: true };
const ROWS = [WAITED, ASK, HELPER, COMMAND, SERVER, MISSION, ASKING, DRAFT];

/** What the conversation's live read answers from now on: the next poll reads it. */
const running = (jobs: RunningJob[], elsewhere?: number) =>
  answer({ "/status": { status: 200, body: status }, "/sessions/ses_1/live": { status: 200, body: { turn: TURN, jobs, ...(elsewhere ? { elsewhere } : {}) } } });

const strip = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-waiting-strip]");
const line = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-waiting-strip] > button, [data-waiting-strip] > a")?.textContent ?? "";
/** A person's press on the strip's line where it is folded: the strip starts folded, and its rows are read once opened. */
function unfold(host: HTMLElement): void {
  const fold = host.querySelector<HTMLButtonElement>("[data-waiting-strip] > button");
  if (fold?.getAttribute("aria-expanded") === "false") fold.click();
}
function rows(host: HTMLElement): HTMLElement[] {
  unfold(host);
  return [...host.querySelectorAll<HTMLElement>("[data-waiting]")];
}
const row = (host: HTMLElement, id: string) => rows(host).find((one) => one.dataset.waiting === id)!;
/** Where a row goes: the row itself where the whole of it is the link, else the link in it. */
const opensOf = (one: HTMLElement) => (one.tagName === "A" ? one.getAttribute("href") : (one.querySelector("a")?.getAttribute("href") ?? null));
const stopOf = (one: HTMLElement) => one.querySelector<HTMLButtonElement>("button[aria-label^='Stop']");
/** The strip's own question, while it is asked, and an answer to it by its button. */
const question = (host: HTMLElement) => host.querySelector<HTMLDialogElement>("[data-waiting-strip] dialog");
const asked = (host: HTMLElement) => (question(host)?.open ? (question(host)!.querySelector("h3")?.textContent ?? "") : "");
const say = (host: HTMLElement, label: string) => [...question(host)!.querySelectorAll("button")].find((button) => button.textContent?.trim() === label)!.click();
/** A row's words with its seconds left out: they count on while the test runs. Hours and days stand still for it. */
const words = (one: HTMLElement) => (one.textContent ?? "").replace(/\d+s(?=Asked: |$)/, "");
/** The live read has been drawn: the step its turn is on is on the page, which only that read carries. */
const drawn = (host: HTMLElement) => eventually(() => (host.textContent ?? "").includes("du -sh cache"), 3_000, "the conversation's live read");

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
        seen.rows[one.dataset.waiting!] = { text: words(one), state: one.dataset.state!, opens: opensOf(one), stop: stopOf(one)?.getAttribute("aria-label") ?? null };
      }
    });
    expect(seen.line).toBe("Waiting for 3 answers, 1 background job running, 1 server running, 3 missions· 2 need you");
    expect(seen.rows).toEqual({
      // One the turn still waits on is a step of that turn: nothing to open yet.
      // What it was asked is under the row's line, folded to its first (`AskBrief`).
      wait_1: { text: "NoxworkingAsked: Which step failed?", state: "working", opens: null, stop: "Stop Nox" },
      job_ask: { text: "Noxneeds youAsked: And the deploy?", state: "needs you", opens: "/dashboard/jobs/job_ask", stop: "Stop Nox" },
      job_help: { text: "HelperworkingRead the build log", state: "working", opens: "/dashboard/jobs/job_help", stop: "Stop Helper" },
      job_cmd: { text: "bun run build", state: "working", opens: "/dashboard/jobs/job_cmd", stop: "Stop this job" },
      // A server is there until someone stops it, for days: its row says so, and counts in days.
      job_srv: { text: "Serverserves until stoppedbun run dev --port 51733d 2h", state: "working", opens: "/dashboard/jobs/job_srv", stop: "Stop this server" },
      // A mission's whole row opens it, and has no Stop: that is its page's.
      msn_w: { text: "Missionat workTidy the old logs2h 5m", state: "working", opens: "/dashboard/missions/msn_w", stop: null },
      msn_q: { text: "Missionneeds youRenew the certificate3h 0m", state: "needs you", opens: "/dashboard/missions/msn_q", stop: null },
      // By its name, as a draft: it is neither at work nor a question, and has no clock.
      msn_d: { text: "Missiondraft, not startedRenumber the ai-engine container", state: "draft", opens: "/dashboard/missions/msn_d", stop: null },
    });
  });

  test("what the agent runs from another chat is counted in the line and in one row at the foot, with a way to Work, and is no row", async () => {
    running([COMMAND], 2);
    const seen = { line: "", rows: 0, foot: "", opens: "" as string | null, alone: "", aloneFoot: "", aloneRows: -1 };
    await renderPage("/chat/ses_1", async (host) => {
      const foot = () => {
        unfold(host);
        return host.querySelector<HTMLAnchorElement>("a[data-elsewhere]");
      };
      await eventually(() => foot() !== null, 3_000, "the row of what runs elsewhere");
      seen.line = line(host);
      seen.rows = rows(host).length;
      seen.foot = foot()!.textContent ?? "";
      seen.opens = foot()!.getAttribute("href");
      // Nothing of this chat's own left: the count stays, says it alone, and is itself the way to Work: nothing unfolds.
      running([], 3);
      await eventually(() => line(host) === "3 running from other chats· Open Work", 3_000, "the line of what runs elsewhere alone");
      seen.alone = line(host);
      seen.aloneFoot = foot()?.textContent ?? "";
      seen.aloneRows = rows(host).length;
    });
    expect(seen).toEqual({ line: "1 background job running· 2 more from other chats", rows: 1, foot: "2 more from other chatsOpen Work", opens: "/dashboard/work", alone: "3 running from other chats· Open Work", aloneFoot: "3 running from other chats· Open Work", aloneRows: 0 });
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

  test("Stop asks once, and stops nothing on a no; on a yes it posts the stop its row names; a mission's row has no button", async () => {
    running([COMMAND, SERVER, MISSION]);
    const record = recordPosts({ "/jobs/job_cmd/kill": { status: 200, body: { ok: true, id: "job_cmd" } } });
    const stops = () => record.posts.map((post) => post.path).filter((path) => /stop|kill/.test(path));
    const seen = { questions: [] as string[], afterNo: [] as string[], waits: false, missionButtons: -1 };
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
        seen.missionButtons = row(host, "msn_w").querySelectorAll("button").length;
      });
    } finally {
      record.restore();
    }
    expect(seen).toEqual({ questions: ["Stop this server?", "Stop this command?"], afterNo: [], waits: true, missionButtons: 0 });
    expect(stops()).toEqual(["/jobs/job_cmd/kill"]);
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

describe("what one agent asked another, in its row while it waits", () => {
  test("is folded to its first line and read whole on a press, at a phone's width", async () => {
    const brief = "Which step of the build failed?\nRead the CI log of run 4412 first.\nThen say which commit broke it.";
    running([{ ...ASK, task: brief, command: `ask nox: ${brief}` }]);
    const seen = { folded: "", whole: "", opens: "" as string | null };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => rows(host).length === 1, 3_000, "the ask's row");
      const asked = () => row(host, "job_ask").querySelector<HTMLElement>("[data-ask-brief]")!;
      seen.folded = asked().textContent ?? "";
      // Its press is its own: the row's link to the job's page is beside it, not around it.
      seen.opens = asked().closest("a")?.getAttribute("href") ?? null;
      asked().querySelector<HTMLButtonElement>("button")!.click();
      await eventually(() => asked().dataset.askBrief === "open", 2_000, "the ask opened");
      seen.whole = asked().querySelector("[data-ask-whole]")?.textContent ?? "";
    });
    expect(seen.folded).toBe("Asked: Which step of the build failed?");
    expect(seen.opens).toBeNull();
    for (const part of ["Which step of the build failed?", "Read the CI log of run 4412 first.", "Then say which commit broke it."]) expect(seen.whole).toContain(part);
  });
});

describe("a mission in its chat's strip", () => {
  const of = (id: string, state: NonNullable<RunningJob["mission"]>["state"], more: Partial<NonNullable<RunningJob["mission"]>> = {}): RunningJob => ({ id, kind: "mission", command: `The ${id}`, agentId: "nouva", startedAt: NOW - 12_000, mission: { state, ...more } });
  const EACH: RunningJob[] = [
    of("draft", "draft"),
    of("queued", "queued", { queuedFor: "waits for The gate" }),
    of("working", "working", { workedMs: 2 * HOUR }),
    of("paused", "paused", { workedMs: 3 * HOUR }),
    of("held", "held up", { workedMs: HOUR, retryInMs: 9 * MINUTE }),
    of("asking", "needs you", { workedMs: 4 * HOUR }),
    of("done", "done", { workedMs: 5 * HOUR }),
    of("failed", "failed", { workedMs: 6 * HOUR }),
    of("stopped", "stopped", { workedMs: 7 * HOUR }),
  ];

  test("each state has its own mark and words, its clock is the daemon's, and no row has a button", async () => {
    running(EACH);
    const seen: Record<string, { state: string; mark: string; words: string; clock: string | null; buttons: number }> = {};
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => rows(host).length === EACH.length, 3_000, "every mission's row");
      for (const one of rows(host)) {
        const clock = one.querySelector<HTMLElement>("[data-clock]");
        seen[one.dataset.waiting!] = {
          state: one.dataset.state!,
          mark: one.querySelector("svg")?.getAttribute("aria-label") ?? "",
          words: (one.textContent ?? "").replace(clock?.textContent ?? "", ""),
          clock: clock ? `${clock.dataset.clock} ${clock.textContent}` : null,
          buttons: one.querySelectorAll("button").length,
        };
      }
    });
    expect(seen).toEqual({
      draft: { state: "draft", mark: "draft, not started", words: "Missiondraft, not startedThe draft", clock: null, buttons: 0 },
      queued: { state: "queued", mark: "queued", words: "Missionqueued: waits for The gateThe queued", clock: null, buttons: 0 },
      working: { state: "working", mark: "at work", words: "Missionat workThe working", clock: expect.stringMatching(/^runs 2h 0m$/), buttons: 0 },
      paused: { state: "paused", mark: "paused", words: "MissionpausedThe paused", clock: "still 3h 0m", buttons: 0 },
      held: { state: "held up", mark: "held up", words: expect.stringMatching(/^Missionheld up, tries again in (9m|8m \d+s)The held$/), clock: "still 1h 0m", buttons: 0 },
      asking: { state: "needs you", mark: "needs you", words: "Missionneeds youThe asking", clock: "still 4h 0m", buttons: 0 },
      done: { state: "done", mark: "done", words: "MissiondoneThe done", clock: "still 5h 0m", buttons: 0 },
      failed: { state: "failed", mark: "failed", words: "MissionfailedThe failed", clock: "still 6h 0m", buttons: 0 },
      stopped: { state: "stopped", mark: "stopped", words: "MissionstoppedThe stopped", clock: "still 7h 0m", buttons: 0 },
    });
  });

  test("a clock at work runs on from the daemon's reading; a paused one stands; held up counts down to its try", () => {
    const working = of("w", "working", { workedMs: 5 * MINUTE });
    const paused = of("p", "paused", { workedMs: 5 * MINUTE });
    const held = of("h", "held up", { workedMs: 5 * MINUTE, retryInMs: 2 * MINUTE });
    expect([0, 65_000].map((since) => missionClock(working, since, formatDuration).clock)).toEqual(["5m", "6m 5s"]);
    expect([0, 65_000].map((since) => missionClock(paused, since, formatDuration).clock)).toEqual(["5m", "5m"]);
    expect([0, 60_000, 3 * MINUTE].map((since) => missionClock(held, since, formatDuration))).toEqual([
      { more: ", tries again in 2m", clock: "5m" },
      { more: ", tries again in 1m", clock: "5m" },
      { more: ", tries again now", clock: "5m" },
    ]);
    // A draft has none; from a daemon before the reading, a row says what its older fields do.
    expect(missionClock(of("d", "draft"), 10_000, formatDuration)).toEqual({ more: "", clock: "" });
  });
});
