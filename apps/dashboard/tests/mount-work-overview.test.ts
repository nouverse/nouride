/**
 * Work's overview, mounted over the daemon's routes: the greeting's sentence and the tab's count, what waits as a card
 * each with its answer sent from the card, a mission as a road, what is helping out, the day's automations on a line,
 * and the empty page kept for when nothing waits and nothing moves.
 *
 * Missions, a mission's checklist, the automations and the agents are the engine's own answers (`fixtures/wire.json`),
 * changed where a case needs it. The jobs, the day's runs and the approval are written here to the wire's types, which
 * the routes' answers are held to where they are sent. Times are said in the automations' own zone, so the zone here is
 * one where it is midday now: the day then has a morning behind it and an afternoon ahead whenever this runs.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ApprovalRequest, AutomationSummary, BackgroundJob, CronRunEntry, MissionDetail, MissionView } from "@nouride/wire";
import { answer, dom, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { AS_VIEWER, automation, ok } from "./automation-fixtures.ts";
import { boxIn, card } from "./floating-chat-harness.ts";
import { PAGE_ASKS } from "@/commons/components/agents/page-asks";
import { closeFloatingChat } from "@/commons/lib/floating-chat";
import { eventually } from "./wait.ts";

useMountHarness();

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.now();
const SHIFT = 12 - new Date(NOW).getUTCHours();
const ZONE = SHIFT === 0 ? "Etc/GMT" : `Etc/GMT${SHIFT > 0 ? "-" : "+"}${Math.abs(SHIFT)}`;
/** The clock in that zone, as the page says it. */
const clock = (at: number) => new Date(at + SHIFT * HOUR).toISOString().slice(11, 16);

const status = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const agent = (id: string, displayName: string) => ({ ...status.agents[0], id, displayName });
const AGENTS = [agent("nouva", "Nouva"), agent("nix", "Nix"), agent("nero", "Nero"), agent("nexa", "Nexa")];

const listed = (WIRE["/missions"] as { missions: MissionView[] }).missions[0]!;
const mission = (id: string, over: Partial<MissionView>): MissionView => ({ ...listed, id, ...over });
const ROAD = mission("msn_road", { agentId: "nix", title: "The release", goal: "Cut the release, every gate passed.", status: "running", seen: "working", workedMs: 31 * MIN, checklist: { done: 2, total: 6, active: "the CLI matrix" } });
const QUESTION = "Release without the Grok column, or wait?\n\nA) release\nB) wait";
const ASKS = mission("msn_ask", { agentId: "nix", title: "The gate", status: "waiting", seen: "needs_you", waitKind: "input", checklist: null, answers: [{ question: QUESTION, at: NOW - 5 * MIN, asked: "wait" }] });
const detail = WIRE["/missions/msn_1"] as unknown as MissionDetail;
const STOPS = ["suite", "upgrade run", "CLI matrix", "Docker", "tag", "pods"];
const planned = (names: string[], done: number): MissionDetail => ({ ...detail, mission: ROAD, plan: { ...detail.plan!, steps: names.map((text, at) => ({ text, state: at < done ? "done" : at === done ? "active" : "pending" })) } });

const APPROVAL: ApprovalRequest = { id: "ap1", agentId: "nouva", chatId: "-100200", tool: "exec", params: { command: "bun test" }, preview: { kind: "command", command: "bun test", clipped: false }, reason: "Can I run the web tests?", grantable: false, requestedAt: NOW, timeoutMs: 600_000 };

const job = (id: string, over: Partial<BackgroundJob> = {}): BackgroundJob => ({
  id, agentId: "nix", gatewayId: "telegram:main", chatId: "-100200", command: "bun test", kind: "command", cwd: "/srv/nouride/workspace", status: "running", pid: 7, exitCode: null,
  startedAt: NOW - 4 * MIN, endedAt: null, logBytes: 0, logUpdatedAt: null, brief: null, ask: null, report: null, turnId: null, processAlive: true, service: false, ...over,
});
const JOBS = [
  job("job_ci", { gatewayId: "web:mission", chatId: "msn_road", command: "gh run watch 18234" }),
  job("job_help", { agentId: "nouva", kind: "helper", command: "helper: Read three sources", brief: { goal: "Read three sources" } }),
  job("job_ask", { agentId: "nouva", kind: "ask", command: "ask nix: Review the diff", ask: { agent: "nix", task: "Review the diff" } }),
  job("job_dev", { agentId: "nero", command: "bun run dev --port 3000", service: true, startedAt: NOW - 125 * MIN }),
  // Ended, and one whose process a stopped Nouride left behind: neither is helping.
  job("job_done", { status: "succeeded", endedAt: NOW - MIN, processAlive: null }),
  job("job_gone", { processAlive: false }),
];

/** Twenty seconds past the minute, so "in 28 min" still reads so a while into the test. */
const SOON = NOW + 28 * MIN + 20_000;
const TOMORROW = NOW + 20 * HOUR;
const AUTOMATIONS: AutomationSummary[] = [
  automation({ id: "cron_backup", name: "Backup check", agentId: "nero", nextRunAt: SOON }),
  automation({ id: "cron_brief", name: "Morning brief", agentId: "nouva", nextRunAt: TOMORROW }),
];
const run = (id: string, jobId: string, jobName: string, agentId: string, startedAt: number, over: Partial<CronRunEntry> = {}): CronRunEntry => ({ id, jobId, jobName, agentId, startedAt, finishedAt: startedAt + 2000, status: "success", ...over });
const RUNS = [
  run("run_ok", "cron_report", "Server report", "nero", NOW - 3 * HOUR, { result: "All services answer." }),
  run("run_bad", "cron_ideas", "Daily content ideas", "nexa", NOW - 2 * HOUR, { status: "error", result: "sign-in ended\nthe account asks to sign in again" }),
];

/** Nothing waits and nothing moves. */
const QUIET = {
  "/status": ok({ ...status, orchestrator: "nouva", agents: AGENTS }),
  "/approvals": ok({ pending: [] }),
  "/missions": ok({ missions: [] }),
  "/automations/waiting": ok({ waiting: [] }),
  "/jobs": ok({ jobs: [] }),
  "/automations": ok({ automations: [], timezone: ZONE }),
  "/cron/runs": ok({ runs: [], timezone: ZONE }),
};
const FULL = {
  ...QUIET,
  "/approvals": ok({ pending: [APPROVAL] }),
  "/missions": ok({ missions: [ROAD, ASKS] }),
  "/missions/msn_road": ok(planned(STOPS, 2)),
  "/jobs": ok({ jobs: JOBS }),
  "/automations": ok({ automations: AUTOMATIONS, timezone: ZONE }),
  "/cron/runs": ok({ runs: RUNS, timezone: ZONE }),
};

const part = (host: HTMLElement, name: string) => host.querySelector<HTMLElement>(`main [data-overview="${name}"]`);
const classes = (element: Element | null | undefined) => (element?.getAttribute("class") ?? "").split(/\s+/);
const words = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const greeting = (host: HTMLElement) => ({ title: words(part(host, "greeting")?.querySelector("h2")), line: words(part(host, "greeting")?.querySelector("p")), cat: part(host, "greeting")?.querySelector("img")?.getAttribute("src") ?? "" });
const drawn = (host: HTMLElement) => eventually(() => part(host, "greeting") !== null, 3_000, "the overview");

describe("the greeting, and the tab's count", () => {
  test("says how many things wait and what is moving meanwhile, and the Overview tab carries the same count as the menu", async () => {
    answer(FULL);
    let seen = { title: "", line: "", cat: "", tabs: [] as string[], tab: "", menu: "", ask: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      const tabs = [...host.querySelectorAll<HTMLAnchorElement>("main a")].filter((a) => /\/dashboard\/(work|automations|missions|jobs)$/.test(a.getAttribute("href") ?? "") && a.querySelector(":scope > span") !== null);
      seen = {
        ...greeting(host),
        tabs: tabs.slice(0, 4).map((a) => a.querySelector("span")?.textContent ?? ""),
        tab: host.querySelector('main a[href="/dashboard/work"] [data-tab-badge]')?.textContent ?? "",
        menu: host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/work"] .badge')?.textContent ?? "",
        ask: words(part(host, "greeting")?.querySelector("button")),
      };
    });
    expect(seen.title).toBe("Two things are waiting for you");
    expect(seen.line).toBe(`Everyone else is busy: 1 mission on the road, 4 helpers at work, and the next automation at ${clock(SOON)}.`);
    // The cat pointing at what waits.
    expect(seen.cat).toContain("10-pointing");
    expect(seen.tabs).toEqual(["Overview", "Automations", "Missions", "Helpers"]);
    expect(seen.tab).toBe("2");
    expect(seen.menu).toBe("2");
    expect(seen.ask).toBe("Ask Nouva to take on a task");
  });

  test("one thing waiting with nothing else moving, and nothing waiting while a mission moves: the stamp, and no cards of what waits", async () => {
    answer({ ...QUIET, "/approvals": ok({ pending: [APPROVAL] }) });
    let alone = { title: "", line: "", cat: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      alone = greeting(host);
    });
    expect(alone).toMatchObject({ title: "One thing is waiting for you", line: "Nothing else is moving right now." });

    answer({ ...QUIET, "/missions": ok({ missions: [ROAD] }) });
    let moving = { title: "", line: "", cat: "", waiting: true, road: false, tab: "x" as string | null };
    await renderPage("/work", async (host) => {
      await drawn(host);
      moving = { ...greeting(host), waiting: part(host, "waiting") !== null, road: part(host, "road") !== null, tab: host.querySelector("[data-tab-badge]")?.textContent ?? null };
    });
    expect(moving.title).toBe("Nothing is waiting for you");
    expect(moving.line).toBe("Your agents are busy: 1 mission on the road.");
    expect(moving.cat).toContain("04-approved");
    expect(moving).toMatchObject({ waiting: false, road: true, tab: null });
  });

  test("the button hands the orchestrator a task in the chat over the page, and the only agent where there is one and no orchestrator", async () => {
    answer({ ...QUIET, "/missions": ok({ missions: [ROAD] }), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
    const opened: (string | null)[] = [];
    let chat = { whom: "", at: "" };
    await renderPage("/work", async (host, app) => {
      await drawn(host);
      part(host, "greeting")!.querySelector("button")!.click();
      // Written in the box for the person to finish and send, never sent from the page, and the page not left.
      await eventually(() => boxIn(card())?.value === PAGE_ASKS.work.message, 3_000, "the task in the box");
      chat = { whom: boxIn(card())!.getAttribute("placeholder") ?? "", at: app.location() };
      opened.push(part(host, "greeting")!.querySelector("button")!.getAttribute("data-ask-task"));
      closeFloatingChat();
    });
    expect(chat).toEqual({ whom: "Message Nouva…", at: "/work" });
    answer({ ...QUIET, "/status": ok({ ...status, orchestrator: null, agents: [agent("solo", "Solo")] }), "/missions": ok({ missions: [ROAD] }) });
    await renderPage("/work", async (host) => {
      await drawn(host);
      opened.push(words(part(host, "greeting")?.querySelector("button")));
    });
    // Two agents and no orchestrator named: nobody to ask, so no button that guesses one.
    answer({ ...QUIET, "/status": ok({ ...status, orchestrator: null, agents: AGENTS }), "/missions": ok({ missions: [ROAD] }) });
    await renderPage("/work", async (host) => {
      await drawn(host);
      opened.push(part(host, "greeting")!.querySelector("button")?.textContent ?? null);
    });
    // Nor for someone who only looks, who sends nothing.
    answer({ ...QUIET, ...AS_VIEWER, "/missions": ok({ missions: [ROAD] }) });
    await renderPage("/work", async (host) => {
      await drawn(host);
      opened.push(part(host, "greeting")!.querySelector("button")?.textContent ?? null);
    });
    expect(opened).toEqual(["nouva", "Ask Solo to take on a task", null, null]);
  });
});

describe("with nothing waiting and nothing moving", () => {
  test("the page is the cat with its stamp and the words it always had, with no part of the overview and no count on the tab", async () => {
    answer(QUIET);
    let seen = { text: "", parts: -1, cat: "", tab: "x" as string | null };
    await renderPage("/work", async (host) => {
      await eventually(() => host.querySelector("main")?.textContent?.includes("Nothing is waiting for you") === true, 3_000, "the empty page");
      seen = { text: words(host.querySelector("main")), parts: host.querySelectorAll("main [data-overview]").length, cat: host.querySelector("main img")?.getAttribute("src") ?? "", tab: host.querySelector("[data-tab-badge]")?.textContent ?? null };
    });
    expect(seen.text).toContain("When an agent needs your yes before it goes on, it shows here and in its chat.");
    expect(seen.parts).toBe(0);
    expect(seen.cat).toContain("04-approved");
    expect(seen.tab).toBeNull();
  });

  test("an automation still to come is something moving: the overview is drawn, and says when it runs", async () => {
    answer({ ...QUIET, "/automations": ok({ automations: AUTOMATIONS, timezone: ZONE }) });
    let seen = { title: "", line: "", cat: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      seen = greeting(host);
    });
    expect(seen).toMatchObject({ title: "Nothing is waiting for you", line: `The next automation runs at ${clock(SOON)}.` });
  });
});

describe("what waits, a card each, answered from the card", () => {
  test("an approval: Allow once and Deny are sent as that approval's answer", async () => {
    const sent: { path: string; body: unknown }[] = [];
    let labels: string[] = [];
    for (const label of ["Allow once", "Deny"]) {
      answer(FULL);
      await renderPage("/work", async (host) => {
        await drawn(host);
        const card = [...part(host, "waiting")!.children].find((one) => one.textContent?.includes("asks to use")) as HTMLElement;
        labels = [...card.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
        const record = recordPosts({ "/approvals/ap1/allow-once": ok({ ok: true, id: "ap1", decision: "allow-once" }), "/approvals/ap1/deny": ok({ ok: true, id: "ap1", decision: "deny" }) });
        ([...card.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLElement).click();
        await eventually(() => record.posts.length === 1, 2_000, label);
        record.restore();
        sent.push(...record.posts);
      });
    }
    expect(labels).toEqual(["Allow once", "Deny"]);
    expect(sent.map((post) => post.path)).toEqual(["/approvals/ap1/allow-once", "/approvals/ap1/deny"]);
  });

  test("a mission's question: who asks, from which mission, its own words quoted with their lines, and the answer sent to that mission", async () => {
    answer(FULL);
    let seen = { said: [] as string[], quote: "", keeps: [] as string[], open: "", labels: [] as string[] };
    let sent: { path: string; body: unknown }[] = [];
    await renderPage("/work", async (host) => {
      await drawn(host);
      const card = part(host, "waiting")!.querySelector<HTMLElement>('[data-question="msn_ask"]')!;
      seen = {
        said: [...card.querySelector("p")!.children].map(words),
        quote: card.querySelector("blockquote")?.textContent ?? "",
        keeps: classes(card.querySelector("blockquote")),
        open: [...card.querySelectorAll("a")].find((a) => a.textContent?.trim() === "Open the mission")?.getAttribute("href") ?? "",
        labels: [...card.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? ""),
      };
      const record = recordPosts({ "/missions/msn_ask/answer": ok({ mission: ASKS, said: "Answered.", plain: "Answered. It goes on from here." }) });
      press(card, "Answer");
      await eventually(() => card.querySelector("textarea") !== null, 2_000, "the answer box");
      type(card.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your answer"]')!, "  wait for it  ");
      await enabled(card, "Send");
      press(card, "Send");
      await eventually(() => record.posts.length === 1, 2_000, "the answer");
      await eventually(() => host.ownerDocument.body.textContent?.includes("It goes on from here") === true, 2_000, "the toast");
      record.restore();
      sent = record.posts;
    });
    expect(seen.said).toEqual(["A question", "Nix", "from the mission The gate"]);
    expect(seen.quote).toBe(`“${QUESTION}”`);
    expect(seen.keeps).toEqual(expect.arrayContaining(["whitespace-pre-line", "[overflow-wrap:anywhere]"]));
    expect(seen.open).toBe("/dashboard/missions/msn_ask");
    expect(seen.labels).toEqual(["Answer"]);
    expect(sent).toEqual([{ path: "/missions/msn_ask/answer", body: { text: "wait for it" } }]);
  });

  test("someone who only looks reads the question and opens the mission, with no answer to give", async () => {
    answer({ ...FULL, ...AS_VIEWER });
    let seen = { labels: ["x"], quote: "", open: false };
    await renderPage("/work", async (host) => {
      await drawn(host);
      const card = part(host, "waiting")!.querySelector<HTMLElement>('[data-question="msn_ask"]')!;
      seen = { labels: [...card.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? ""), quote: card.querySelector("blockquote")?.textContent ?? "", open: [...card.querySelectorAll("a")].some((a) => a.textContent?.trim() === "Open the mission") };
    });
    expect(seen).toEqual({ labels: [], quote: `“${QUESTION}”`, open: true });
  });
});

describe("on the road", () => {
  const road = (host: HTMLElement, id = "msn_road") => part(host, "road")!.querySelector<HTMLElement>(`[data-mission="${id}"]`)!;
  const read = (host: HTMLElement, id = "msn_road") => {
    const one = road(host, id);
    const bar = one.querySelector('[role="progressbar"]');
    return {
      name: one.querySelector("h3 a")?.textContent ?? "",
      opens: one.querySelector("h3 a")?.getAttribute("href") ?? "",
      line: words(one.querySelector("p")),
      rider: one.querySelector("[data-rider]")?.getAttribute("data-at") ?? "",
      place: one.querySelector("[data-rider]")?.getAttribute("style") ?? "",
      held: classes(one.querySelector("[data-rider]")),
      cat: one.querySelector("[data-rider] img")?.getAttribute("src") ?? "",
      flag: one.querySelector("[data-flag]") !== null,
      bar: `${bar?.getAttribute("aria-valuenow")} of ${bar?.getAttribute("aria-valuemax")}`,
      stops: [...one.querySelectorAll("[data-stops] [data-stop]")].map((stop) => `${stop.querySelector("span.truncate")?.textContent}:${stop.getAttribute("data-stop")}`),
    };
  };

  test("a mission at two steps of six: its name, who is on it and where, the cat a third of the way, the flag at the end, its stops by name", async () => {
    answer(FULL);
    let seen = {} as ReturnType<typeof read>;
    let all = "";
    await renderPage("/work", async (host) => {
      await drawn(host);
      await eventually(() => road(host).querySelector("[data-stops]") !== null, 3_000, "the stops");
      seen = read(host);
      all = [...part(host, "road")!.querySelectorAll("a")].find((a) => a.textContent?.trim() === "All missions")?.getAttribute("href") ?? "";
    });
    expect(seen.name).toBe("The release");
    expect(seen.opens).toBe("/dashboard/missions/msn_road");
    expect(seen.line).toBe("Nix is on it · 31 min so far · now at the CLI matrix");
    expect(seen.rider).toBe("33.3");
    // A place, given once: where the bar ends, held inside the road at both ends, and moved there by nothing.
    expect(seen.place).toContain("--at: 33.3%");
    expect(seen.held.some((name) => name.startsWith("left-[clamp(") && name.includes("var(--at)"))).toBe(true);
    expect(seen.held.filter((name) => /^(transition|animate|duration)/.test(name))).toEqual([]);
    expect(seen.cat).toContain("04-speeding");
    expect(seen.flag).toBe(true);
    expect(seen.bar).toBe("2 of 6");
    expect(seen.stops).toEqual(["suite:done", "upgrade run:done", "CLI matrix:active", "Docker:pending", "tag:pending", "pods:pending"]);
    expect(all).toBe("/dashboard/missions");
  });

  test("the stops are drawn only where the mission states its steps: none without a checklist, none where its page names no steps", async () => {
    const bare = mission("msn_bare", { agentId: "nero", title: "Tidy the logs", status: "running", seen: "working", workedMs: 0, checklist: null });
    const queued = mission("msn_queued", { agentId: "nero", title: "Sort the photos", status: "queued", seen: "working", workedMs: 0, checklist: null });
    // One still to start came first in the list: the ones at work are drawn before it, in the order they came.
    answer({ ...FULL, "/missions": ok({ missions: [queued, bare, ROAD] }) });
    let first = {} as ReturnType<typeof read>;
    let second = {} as ReturnType<typeof read>;
    let last = {} as ReturnType<typeof read>;
    await renderPage("/work", async (host) => {
      await drawn(host);
      first = read(host, "msn_bare");
      second = read(host, "msn_road");
      last = read(host, "msn_queued");
    });
    // No checklist: at the start of an empty road, and the words say what it is doing.
    expect(first).toMatchObject({ line: "Nero is on it · less than a minute so far", rider: "0", bar: "0 of 0", stops: [], flag: true });
    expect(last).toMatchObject({ line: "Nero starts it soon", rider: "0", stops: [] });
    // The second road is the smaller one: how far, and no stops, though its checklist names them.
    expect(second).toMatchObject({ rider: "33.3", bar: "2 of 6", stops: [] });

    // A checklist counted on the list, whose own page answers with no steps by name.
    answer({ ...FULL, "/missions/msn_road": ok({ ...detail, mission: ROAD, plan: null }) });
    let unnamed = {} as ReturnType<typeof read>;
    await renderPage("/work", async (host) => {
      await drawn(host);
      await eventually(() => road(host) !== null, 3_000, "the road");
      unnamed = read(host);
    });
    expect(unnamed).toMatchObject({ rider: "33.3", bar: "2 of 6", stops: [] });
  });
});

describe("helping out", () => {
  test("a job, a helper, an ask and a service are a card each, with whose it is and what it is for, and each opens its job", async () => {
    answer(FULL);
    let cards: { kind: string; opens: string; title: string; line: string; cat: string }[] = [];
    let all = "";
    await renderPage("/work", async (host) => {
      await drawn(host);
      await eventually(() => part(host, "helping") !== null, 3_000, "the helpers");
      cards = [...part(host, "helping")!.querySelectorAll<HTMLAnchorElement>("a[data-helping]")].map((card) => ({
        kind: card.dataset.helping ?? "",
        opens: card.getAttribute("href") ?? "",
        title: card.querySelector("span > span")?.textContent ?? "",
        line: words(card.querySelector("span > span:last-child")),
        cat: /\/(\d\d-[a-z-]+)[.-]/.exec(card.querySelector("img")?.getAttribute("src") ?? "")?.[1] ?? "",
      }));
      all = [...part(host, "helping")!.querySelectorAll("a")].find((a) => a.textContent?.trim() === "All helpers")?.getAttribute("href") ?? "";
    });
    expect(cards).toEqual([
      { kind: "command", opens: "/dashboard/jobs/job_ci", title: "gh run watch 18234", line: "Nix's job · for the mission · 4 min", cat: "09-coffee" },
      { kind: "helper", opens: "/dashboard/jobs/job_help", title: "Read three sources", line: "Nouva's helper · for Rumah · 4 min", cat: "05-laptop" },
      { kind: "ask", opens: "/dashboard/jobs/job_ask", title: "Review the diff", line: "Nouva asked Nix · for Rumah · 4 min", cat: "06-sent" },
      { kind: "service", opens: "/dashboard/jobs/job_dev", title: "bun run dev --port 3000", line: "Nero's service · for Rumah · up for 2 h", cat: "13-deep-work" },
    ]);
    expect(all).toBe("/dashboard/jobs");
  });
});

describe("automations today", () => {
  const beats = (host: HTMLElement) =>
    [...part(host, "day")!.querySelectorAll<HTMLElement>("[data-beat]")].map((beat) => ({ kind: beat.dataset.beat ?? "", said: [...beat.querySelectorAll("p")].map(words) }));

  test("one line: a run that went fine, one that failed with why, now, and what runs next with when", async () => {
    answer(FULL);
    let seen: ReturnType<typeof beats> = [];
    let links = { failed: "", all: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      await eventually(() => part(host, "day") !== null, 3_000, "the day's line");
      seen = beats(host);
      links = {
        failed: [...part(host, "day")!.querySelectorAll("a")].find((a) => a.textContent?.trim() === "Daily content ideas")?.getAttribute("href") ?? "",
        all: [...part(host, "day")!.querySelectorAll("a")].find((a) => a.textContent?.trim() === "All automations")?.getAttribute("href") ?? "",
      };
    });
    expect(seen.map((beat) => beat.kind)).toEqual(["fine", "failed", "now", "next", "next"]);
    expect(seen[0]!.said).toEqual([clock(NOW - 3 * HOUR), "Server report", "Nero · all fine"]);
    expect(seen[1]!.said).toEqual([clock(NOW - 2 * HOUR), "Daily content ideas", "Nexa · failed", "sign-in ended"]);
    expect(seen[2]!.said.slice(1)).toEqual(["Now"]);
    expect(seen[2]!.said[0]).toMatch(/^12:\d\d$/);
    expect(seen[3]!.said).toEqual([clock(SOON), "Backup check", "Nero · in 28 min"]);
    expect(seen[4]!.said).toEqual([clock(TOMORROW), "Morning brief", "Nouva · tomorrow"]);
    expect(links).toEqual({ failed: "/dashboard/automations/cron_ideas", all: "/dashboard/automations" });
  });

  test("an install with no scheduler has no such part, and the rest of the page is drawn", async () => {
    answer({ ...FULL, "/automations": { status: 501, body: { error: "the scheduler is not enabled" } }, "/cron/runs": { status: 501, body: { error: "the scheduler is not enabled" } } });
    let seen = { day: true, road: false, line: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      seen = { day: part(host, "day") !== null, road: part(host, "road") !== null, line: greeting(host).line };
    });
    expect(seen).toEqual({ day: false, road: true, line: "Everyone else is busy: 1 mission on the road and 4 helpers at work." });
  });
});

describe("on a phone", () => {
  afterEach(() => dom.happyDOM.setViewport({ width: 1440, height: 900 }));

  test("the same page in one column: the cards under each other, the day's line top to bottom, and a road of many stops without their names", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(FULL);
    let seen = { parts: [] as string[], greeting: [] as string[], waiting: [] as string[], helping: [] as string[], card: [] as string[], day: [] as string[], beat: [] as string[], track: [] as string[], stops: [] as string[] };
    await renderPage("/work", async (host) => {
      await drawn(host);
      await eventually(() => part(host, "road")?.querySelector("[data-stops]") != null && part(host, "day") !== null, 3_000, "the page");
      seen = {
        parts: [...host.querySelectorAll<HTMLElement>("main [data-overview]")].map((one) => one.dataset.overview ?? ""),
        greeting: classes(part(host, "greeting")),
        waiting: classes(part(host, "waiting")),
        helping: classes(part(host, "helping")!.querySelector("ul")),
        card: classes(part(host, "helping")!.querySelector("a[data-helping]")),
        day: classes(part(host, "day")!.querySelector("ol")),
        beat: classes(part(host, "day")!.querySelector("[data-beat]")),
        track: classes(part(host, "day")!.querySelector("[data-day-line] > span")),
        stops: classes(part(host, "road")!.querySelector("[data-stops]")),
      };
    });
    expect(seen.parts).toEqual(["greeting", "waiting", "road", "helping", "day"]);
    expect(seen.greeting).toContain("flex-wrap");
    // One column until a laptop's width, and each card may be narrower than its longest word.
    expect(seen.waiting).toEqual(expect.arrayContaining(["grid-cols-1", "lg:grid-cols-2", "*:min-w-0"]));
    expect(seen.helping).toEqual(expect.arrayContaining(["grid-cols-1", "md:grid-cols-2"]));
    // A helper's card is a row, its cat beside its words, and a column from a tablet up.
    expect(seen.card).toContain("md:flex-col");
    expect(seen.card).not.toContain("flex-col");
    // The day's line runs down, its line at the left of the marks, and across from a tablet up.
    expect(seen.day).toEqual(expect.arrayContaining(["flex", "flex-col", "md:grid", "md:grid-flow-col"]));
    expect(seen.beat).toEqual(expect.arrayContaining(["flex", "md:flex-col"]));
    expect(seen.track).toEqual(expect.arrayContaining(["max-md:w-px", "max-md:left-3", "md:h-px"]));
    // Six names do not fit under a phone's road: the line over it says the step at work.
    expect(seen.stops).toContain("max-sm:hidden");
  });

  test("a road of a few stops keeps their names", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer({ ...FULL, "/missions": ok({ missions: [{ ...ROAD, checklist: { done: 1, total: 3, active: "tag" } }] }), "/missions/msn_road": ok(planned(["suite", "tag", "pods"], 1)) });
    let stops: string[] = ["max-sm:hidden"];
    await renderPage("/work", async (host) => {
      await drawn(host);
      await eventually(() => part(host, "road")?.querySelector("[data-stops]") != null, 3_000, "the stops");
      stops = classes(part(host, "road")!.querySelector("[data-stops]"));
    });
    expect(stops).not.toContain("max-sm:hidden");
    expect(stops).toContain("grid");
  });
});
