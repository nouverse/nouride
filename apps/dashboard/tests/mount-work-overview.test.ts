/**
 * Work's overview, mounted over the daemon's routes: the greeting's sentence and the tab's count, an approval as a card
 * with its answer sent from the card, the missions by state as rows that each open their mission, a mission as a road,
 * what is helping out, the day's automations on a line, and the empty page kept for when nothing waits and nothing
 * moves.
 *
 * Missions, a mission's checklist, the automations and the agents are the engine's own answers (`fixtures/wire.json`),
 * changed where a case needs it. The jobs, the day's runs and the approval are written here to the wire's types, which
 * the routes' answers are held to where they are sent. Times are said in the automations' own zone, so the zone here is
 * one where it is midday now: the day then has a morning behind it and an afternoon ahead whenever this runs.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ApprovalRequest, AutomationSummary, BackgroundJob, CronRunEntry, MissionView } from "@nouride/wire";
import { answer, dom, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { AS_VIEWER, automation, ok } from "./automation-fixtures.ts";
import { boxIn, card } from "./floating-chat-harness.ts";
import { PAGE_ASKS } from "@/commons/components/agents/page-asks";
import { closeFloatingChat } from "@/commons/lib/floating-chat";
import { eventually } from "./wait.ts";
import { finishedLine, roadRowLine } from "@/modules/work/lib/overview-missions";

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

const APPROVAL: ApprovalRequest = { id: "ap1", agentId: "nouva", gateway: "telegram:main", chatId: "-100200", tool: "exec", params: { command: "bun test" }, preview: { kind: "command", command: "bun test", clipped: false }, reason: "Can I run the web tests?", grantable: false, requestedAt: NOW, timeoutMs: 600_000 };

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
      moving = { ...greeting(host), waiting: part(host, "waiting") !== null, road: part(host, "missions") !== null, tab: host.querySelector("[data-tab-badge]")?.textContent ?? null };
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

  test("missions or waiting steps that could not be read are said to be, never taken for nothing waiting; a part that is not on here is nothing", async () => {
    const DOWN = { status: 500, body: { error: "the database is locked" } };
    const shown = async (answers: typeof QUIET | Record<string, { status: number; body: unknown }>) => {
      answer(answers as typeof QUIET);
      let seen = { alert: false, quiet: false, title: "" };
      await renderPage("/work", async (host) => {
        const main = () => host.querySelector("main");
        await eventually(() => main()?.querySelector('[role="alert"]') != null || part(host, "greeting") !== null || main()?.textContent?.includes("Nothing is waiting for you") === true, 3_000, "the page");
        seen = { alert: main()?.querySelector('[role="alert"]') != null, quiet: main()?.textContent?.includes("Nothing is waiting for you") === true, title: greeting(host).title };
      });
      return seen;
    };
    for (const route of ["/missions", "/automations/waiting"]) expect(await shown({ ...QUIET, [route]: DOWN })).toEqual({ alert: true, quiet: false, title: "" });
    // With something moving or waiting beside it, that is drawn too, and nobody is told that nothing waits.
    expect(await shown({ ...QUIET, "/missions": DOWN, "/automations": ok({ automations: AUTOMATIONS, timezone: ZONE }) })).toEqual({ alert: true, quiet: false, title: "" });
    expect(await shown({ ...QUIET, "/missions": DOWN, "/approvals": ok({ pending: [APPROVAL] }) })).toEqual({ alert: true, quiet: false, title: "One thing is waiting for you" });
    expect(await shown({ ...QUIET, "/missions": { status: 501, body: { error: "missions are not on" } } })).toEqual({ alert: false, quiet: true, title: "" });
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
});

describe("the missions, by state", () => {
  const DAY_START = new Date(NOW).setHours(0, 0, 0, 0);
  /** Ended a few minutes ago, or at the day's first minute: both today, wherever the clock is. */
  const today = (minutes: number) => Math.max(DAY_START + 60_000, NOW - minutes * MIN);
  const HELD = mission("msn_held", { agentId: "nero", title: "Risk questionnaire", status: "waiting", seen: "needs_you", waitKind: "retry", retryAt: NOW + 20 * MIN, workedMs: HOUR, checklist: { done: 3, total: 10, active: null } });
  const DONE = mission("msn_done", { agentId: "nix", title: "Nouride Home 0.2.3", status: "done", seen: "done", endedAt: today(5), checks: ["true"], reviewed: true });
  const EARLIER = mission("msn_earlier", { agentId: "nix", title: "Earlier today", status: "failed", seen: "ended", endedAt: today(90), reason: "its checks failed" });
  const YESTERDAY = mission("msn_old", { agentId: "nix", title: "Yesterday's", status: "done", seen: "done", endedAt: DAY_START - HOUR });
  const draft = (id: string, days: number) => mission(id, { agentId: "nix", title: `Draft ${id}`, status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null, createdAt: NOW - days * 24 * HOUR, changeable: true });
  const PAUSED = mission("msn_paused", { agentId: "nix", title: "Paused one", status: "waiting", seen: "needs_you", waitKind: "paused", workedMs: 10 * MIN });
  const EVERY = { ...FULL, "/missions": ok({ missions: [ROAD, ASKS, HELD, DONE, EARLIER, YESTERDAY, draft("d1", 4), draft("d2", 3), draft("d3", 1), PAUSED] }) };

  const missionsCard = (host: HTMLElement) => part(host, "missions")!;
  const rows = (host: HTMLElement, group: string) =>
    [...missionsCard(host).querySelectorAll<HTMLAnchorElement>(`[data-group="${group}"] a[data-mission]`)].map((row) => ({
      id: row.dataset.mission,
      opens: row.getAttribute("href"),
      line: words(row.querySelector("[data-line]")),
      held: row.hasAttribute("data-held"),
      buttons: row.querySelectorAll("button").length,
    }));

  test("in order: what needs you, on the road with the held-up one marked, the one finished last today, and two drafts", async () => {
    answer(EVERY);
    let seen = { groups: [] as string[], needs: [] as ReturnType<typeof rows>, road: [] as ReturnType<typeof rows>, finished: [] as ReturnType<typeof rows>, backlog: [] as ReturnType<typeof rows>, more: [] as string[], buttons: -1, all: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      seen = {
        groups: [...missionsCard(host).querySelectorAll<HTMLElement>("[data-group]")].map((one) => one.dataset.group ?? ""),
        needs: rows(host, "needs"),
        road: rows(host, "road"),
        finished: rows(host, "finished"),
        backlog: rows(host, "backlog"),
        more: [...missionsCard(host).querySelectorAll<HTMLAnchorElement>("[data-group] > a:not([data-mission])")].map((a) => `${words(a)}: ${a.getAttribute("href")}`),
        buttons: missionsCard(host).querySelectorAll("[data-group] button").length,
        all: [...missionsCard(host).querySelectorAll("a")].find((a) => words(a) === "All missions →")?.getAttribute("href") ?? "",
      };
    });
    expect(seen.groups).toEqual(["needs", "road", "finished", "backlog"]);
    // The question is read in the row, and answered on the mission's page: the row opens it, and holds no button.
    expect(seen.needs).toEqual([{ id: "msn_ask", opens: "/dashboard/missions/msn_ask", line: "Nix asks: “Release without the Grok column, or wait?” · asked 5 min ago", held: false, buttons: 0 }]);
    expect(seen.road).toEqual([
      { id: "msn_road", opens: "/dashboard/missions/msn_road", line: "Nix · 31 min so far · at step 3 of 6: the CLI matrix", held: false, buttons: 0 },
      { id: "msn_held", opens: "/dashboard/missions/msn_held", line: `Held upNero · its model did not answer, it tries again at ${new Date(NOW + 20 * MIN).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · 3 of 10 steps`, held: true, buttons: 0 },
    ]);
    expect(seen.finished).toEqual([{ id: "msn_done", opens: "/dashboard/missions/msn_done", line: `Nix · done at ${new Date(today(5)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · checks passed, reviewed`, held: false, buttons: 0 }]);
    // One a person closed while its check kept failing says so, and never that its checks passed.
    const asItStood = finishedLine({ ...mission("msn_stood", { status: "done", seen: "done", checks: ["test -f out.txt"], endedAt: today(5), reason: "accepted by gading as it stood, without its checks passing" }) }, "Nix");
    expect(asItStood).toEndWith("· accepted by gading as it stood, without its checks passing");
    expect(asItStood).not.toContain("checks passed");
    // One that ran and was stopped, and one dropped before any of it had run.
    const over = [1, null].map((startedAt) => finishedLine(mission("msn_over", { status: "stopped", seen: "ended", startedAt, endedAt: today(5) }), "Nix"));
    expect(over.map((line) => line.split(" at ")[0])).toEqual(["Nix · stopped", "Nix · dropped"]);
    // The newest drafts first, two of them, and the rest a press away.
    expect(seen.backlog).toEqual([
      { id: "d3", opens: "/dashboard/missions/d3", line: "Nix · drafted 1 day ago · waits for you to start it", held: false, buttons: 0 },
      { id: "d2", opens: "/dashboard/missions/d2", line: "Nix · drafted 3 days ago · waits for you to start it", held: false, buttons: 0 },
    ]);
    expect(seen.more).toEqual(["1 more finished today: /dashboard/missions?tab=finished", "and 1 more in the backlog: /dashboard/missions?tab=backlog"]);
    // Nothing on the card starts, stops or answers a mission.
    expect(seen.buttons).toBe(0);
    expect(seen.all).toBe("/dashboard/missions");
  });

  test("a count for each state over them, each opening the board on its column; none at zero", async () => {
    answer(EVERY);
    let counts: string[] = [];
    await renderPage("/work", async (host) => {
      await drawn(host);
      counts = [...missionsCard(host).querySelectorAll<HTMLAnchorElement>("nav a[data-count]")].map((a) => `${words(a)}: ${a.getAttribute("href")}`);
    });
    expect(counts).toEqual([
      "1 needs you: /dashboard/missions?tab=needs",
      "1 held up: /dashboard/missions?tab=working",
      "2 on the road: /dashboard/missions?tab=working",
      "3 in the backlog: /dashboard/missions?tab=backlog",
      "2 finished today: /dashboard/missions?tab=finished",
    ]);
    answer({ ...FULL, "/missions": ok({ missions: [ROAD] }) });
    await renderPage("/work", async (host) => {
      await drawn(host);
      counts = [...missionsCard(host).querySelectorAll<HTMLAnchorElement>("nav a[data-count]")].map((a) => words(a));
    });
    expect(counts).toEqual(["1 on the road"]);
  });

  test("someone who only looks reads the same rows, each opening its mission", async () => {
    answer({ ...EVERY, ...AS_VIEWER });
    let needs: ReturnType<typeof rows> = [];
    await renderPage("/work", async (host) => {
      await drawn(host);
      needs = rows(host, "needs");
    });
    expect(needs.map((row) => [row.opens, row.buttons])).toEqual([["/dashboard/missions/msn_ask", 0]]);
  });
});

describe("on the road", () => {
  const road = (host: HTMLElement, id = "msn_road") => part(host, "missions")!.querySelector<HTMLElement>(`[data-group="road"] [data-mission="${id}"]`)!;
  const read = (host: HTMLElement, id = "msn_road") => {
    const one = road(host, id);
    const bar = one.querySelector('[role="progressbar"]');
    return {
      line: words(one.querySelector("[data-line]")),
      rider: one.querySelector("[data-rider]")?.getAttribute("data-at") ?? "",
      place: one.querySelector("[data-rider]")?.getAttribute("style") ?? "",
      held: classes(one.querySelector("[data-rider]")),
      cat: one.querySelector("[data-rider] img")?.getAttribute("src") ?? "",
      flag: one.querySelector("[data-flag]") !== null,
      bar: `${bar?.getAttribute("aria-valuenow")} of ${bar?.getAttribute("aria-valuemax")}`,
    };
  };

  test("a mission at two steps of six: its name, who is on it and where, the cat a third of the way, the flag at the end", async () => {
    answer(FULL);
    let seen = {} as ReturnType<typeof read>;
    let name = "";
    await renderPage("/work", async (host) => {
      await drawn(host);
      seen = read(host);
      name = words(road(host).querySelector(".line-clamp-2"));
    });
    expect(name).toBe("The release");
    expect(seen.line).toBe("Nix · 31 min so far · at step 3 of 6: the CLI matrix");
    expect(seen.rider).toBe("33.3");
    // A place, given once: where the bar ends, held inside the road at both ends, and moved there by nothing.
    expect(seen.place).toContain("--at: 33.3%");
    expect(seen.held.some((name) => name.startsWith("left-[clamp(") && name.includes("var(--at)"))).toBe(true);
    expect(seen.held.filter((name) => /^(transition|animate|duration)/.test(name))).toEqual([]);
    expect(seen.cat).toContain("04-speeding");
    expect(seen.flag).toBe(true);
    expect(seen.bar).toBe("2 of 6");
  });

  test("the ones at work in the order they came, then the queued; three at most, the rest a press away", async () => {
    const bare = mission("msn_bare", { agentId: "nero", title: "Tidy the logs", status: "running", seen: "working", workedMs: 0, checklist: null });
    // Queued behind the one at work, and told why: the row says it, as the mission's page and its chat do.
    const queued = mission("msn_queued", { agentId: "nero", title: "Sort the photos", status: "queued", seen: "working", workedMs: 0, checklist: null, queuedFor: 'Nero works on one mission at a time and is on "Tidy the notes"' });
    const fourth = mission("msn_fourth", { agentId: "nero", title: "A fourth", status: "queued", seen: "working", startedAt: null, workedMs: 0, checklist: null });
    answer({ ...FULL, "/missions": ok({ missions: [queued, bare, ROAD, fourth] }) });
    let seen = { ids: [] as string[], bare: {} as ReturnType<typeof read>, queued: {} as ReturnType<typeof read>, more: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      seen = {
        ids: [...part(host, "missions")!.querySelectorAll<HTMLElement>('[data-group="road"] [data-mission]')].map((one) => one.dataset.mission ?? ""),
        bare: read(host, "msn_bare"),
        queued: read(host, "msn_queued"),
        more: [...part(host, "missions")!.querySelectorAll<HTMLAnchorElement>('[data-group="road"] > a:not([data-mission])')].map((a) => `${words(a)}: ${a.getAttribute("href")}`).join(),
      };
    });
    expect(seen.ids).toEqual(["msn_bare", "msn_road", "msn_queued"]);
    // No checklist: at the start of an empty road, and the words say what it is doing.
    expect(seen.bare).toMatchObject({ line: "Nero · less than a minute so far", rider: "0", bar: "0 of 0", flag: true });
    // Named once: the reason says who.
    expect(seen.queued).toMatchObject({ line: 'queued: Nero works on one mission at a time and is on "Tidy the notes"', rider: "0" });
    // One nothing holds back yet (the daemon has said no reason) keeps its short word.
    expect(roadRowLine(fourth, "Nero")).toBe("Nero · starts soon");
    // Opened again after its end, it had started long before.
    expect(roadRowLine({ ...fourth, startedAt: 1_760_000_000_000 }, "Nero")).toBe("Nero · goes on soon");
    expect(seen.more).toBe("and 1 more on the road: /dashboard/missions?tab=working");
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
      all = [...part(host, "helping")!.querySelectorAll("a")].find((a) => a.textContent?.trim() === "All helpers →")?.getAttribute("href") ?? "";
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
        all: [...part(host, "day")!.querySelectorAll("a")].find((a) => a.textContent?.trim() === "All automations →")?.getAttribute("href") ?? "",
      };
    });
    expect(seen.map((beat) => beat.kind)).toEqual(["fine", "failed", "now", "next", "next"]);
    expect(seen[0]!.said).toEqual([clock(NOW - 3 * HOUR), "Server report", "Nero · all fine"]);
    expect(seen[1]!.said).toEqual([clock(NOW - 2 * HOUR), "Daily content ideas", "Nexa · failed", "sign-in ended"]);
    expect(seen[2]!.said.slice(1)).toEqual(["Now"]);
    // Read as the page was drawn: this file's first line may have been a minute earlier, and on the other side of the hour.
    const now = seen[2]!.said[0]!;
    expect([clock(NOW), now, clock(Date.now())]).toEqual([clock(NOW), now, clock(Date.now())].sort());
    expect(seen[3]!.said).toEqual([clock(SOON), "Backup check", "Nero · in 28 min"]);
    expect(seen[4]!.said).toEqual([clock(TOMORROW), "Morning brief", "Nouva · tomorrow"]);
    expect(links).toEqual({ failed: "/dashboard/automations/cron_ideas", all: "/dashboard/automations" });
  });

  test("an install with no scheduler has no such part, and the rest of the page is drawn", async () => {
    answer({ ...FULL, "/automations": { status: 501, body: { error: "the scheduler is not enabled" } }, "/cron/runs": { status: 501, body: { error: "the scheduler is not enabled" } } });
    let seen = { day: true, road: false, line: "" };
    await renderPage("/work", async (host) => {
      await drawn(host);
      seen = { day: part(host, "day") !== null, road: part(host, "missions") !== null, line: greeting(host).line };
    });
    expect(seen).toEqual({ day: false, road: true, line: "Everyone else is busy: 1 mission on the road and 4 helpers at work." });
  });
});

describe("on a phone", () => {
  afterEach(() => dom.happyDOM.setViewport({ width: 1440, height: 900 }));

  test("the same page in one column: the cards under each other, the day's line top to bottom", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(FULL);
    let seen = { parts: [] as string[], greeting: [] as string[], waiting: [] as string[], helping: [] as string[], card: [] as string[], day: [] as string[], beat: [] as string[], track: [] as string[], counts: [] as string[] };
    await renderPage("/work", async (host) => {
      await drawn(host);
      await eventually(() => part(host, "missions") !== null && part(host, "day") !== null, 3_000, "the page");
      seen = {
        parts: [...host.querySelectorAll<HTMLElement>("main [data-overview]")].map((one) => one.dataset.overview ?? ""),
        greeting: classes(part(host, "greeting")),
        waiting: classes(part(host, "waiting")),
        helping: classes(part(host, "helping")!.querySelector("ul")),
        card: classes(part(host, "helping")!.querySelector("a[data-helping]")),
        day: classes(part(host, "day")!.querySelector("ol")),
        beat: classes(part(host, "day")!.querySelector("[data-beat]")),
        track: classes(part(host, "day")!.querySelector("[data-day-line] > span")),
        counts: classes(part(host, "missions")!.querySelector("nav")),
      };
    });
    expect(seen.parts).toEqual(["greeting", "waiting", "missions", "helping", "day"]);
    expect(seen.greeting).toContain("flex-wrap");
    // One column until a laptop's width, and each card may be narrower than its longest word.
    expect(seen.waiting).toEqual(expect.arrayContaining(["grid-cols-1", "lg:grid-cols-2", "*:min-w-0"]));
    expect(seen.helping).toEqual(expect.arrayContaining(["grid-cols-1", "md:grid-cols-2"]));
    // The counts wrap onto as many lines as a phone needs.
    expect(seen.counts).toContain("flex-wrap");
    // A helper's card is a row, its cat beside its words, and a column from a tablet up.
    expect(seen.card).toContain("md:flex-col");
    expect(seen.card).not.toContain("flex-col");
    // The day's line runs down, its line at the left of the marks, and across from a tablet up.
    expect(seen.day).toEqual(expect.arrayContaining(["flex", "flex-col", "md:grid", "md:grid-flow-col"]));
    expect(seen.beat).toEqual(expect.arrayContaining(["flex", "md:flex-col"]));
    expect(seen.track).toEqual(expect.arrayContaining(["max-md:w-px", "max-md:left-3", "md:h-px"]));
  });
});
