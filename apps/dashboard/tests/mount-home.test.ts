/**
 * Home: the greeting, three cards that keep their places (what waits for you, what is on the road, the day's
 * automations), then the agents. Home answers nothing itself: each card says what there is and opens where it is
 * answered or listed whole. The cat waves by day and says good night late, and rests in the first card while nothing
 * waits, another picture each visit (`home-moments.test.ts`). The menu's count and the browser tab's title are the
 * same count.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { greetingAt } from "@/modules/home/components/Hero";
import { doingNow } from "@/commons/lib/agents";
import { askedLine, roadCardLine, summaryLine, waitWords } from "@/modules/home/lib/home-words";
import { QUIET } from "@/modules/home/moments";
import type { AgentSummary } from "@nouride/wire";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const agent = (id: string, extra: Partial<AgentSummary> = {}) => ({ id, displayName: id[0]!.toUpperCase() + id.slice(1), enabled: true, state: "running", provider: "p", model: "m", tools: [], approvals: "careful", ...extra });
/** No step of an automation waits: these cases say what else does, and the engine's own fixture has one waiting (`mount-waiting-steps.test.ts`). */
const NO_STEPS = { "/automations/waiting": ok({ waiting: [] }) };
const approval = { id: "ap1", agentId: "nix", chatId: "web:usr_1", tool: "exec", params: { command: "git push" }, grantable: false, requestedAt: 0, timeoutMs: 60_000 };
const mission = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, agentId: "nix", goal: `Goal ${id}`, status, seen: status === "waiting" ? "needs_you" : "working", waitKind: null, checklist: null, ...extra });

describe("the words", () => {
  test("the greeting follows the hour, and late is the night's, with its own cat", () => {
    expect([6, 11, 12, 17, 18, 21, 22, 4].map((hour) => greetingAt(hour).words)).toEqual([
      "Good morning",
      "Good morning",
      "Good afternoon",
      "Good afternoon",
      "Good evening",
      "Good evening",
      "Good night",
      "Good night",
    ]);
    expect(greetingAt(23).night).toBe(true);
    expect(greetingAt(9).night).toBe(false);
  });

  test("the line says only what is so, and what waits by its kind: nothing awake, on the road or waiting is left out, not said as zero", () => {
    expect(summaryLine(7, 1, 2, 12)).toBe("7 agents awake · 1 mission on the road · 2 answers and 12 facts wait for you");
    expect(summaryLine(1, 2, 1, 0)).toBe("1 agent awake · 2 missions on the road · 1 answer waits for you");
    expect(summaryLine(2, 0, 0, 0)).toBe("2 agents awake");
    expect(summaryLine(0, 0, 0, 0)).toBe("");
    expect(waitWords(0, 12)).toBe("12 facts wait for you");
    expect(waitWords(0, 1)).toBe("1 fact waits for you");
    expect(waitWords(1, 1)).toBe("1 answer and 1 fact wait for you");
    expect(waitWords(0, 0)).toBeNull();
  });

  test("who asked is said by name, each once, and what has no agent behind it is said as what it is", () => {
    expect(askedLine(["Claude"], 1, 0)).toBe("Claude asked you something");
    expect(askedLine(["Claude", "Nix", "Claude"], 3, 12)).toBe("Claude and Nix each asked you something");
    expect(askedLine(["Claude", "Nix", "Nero"], 3, 0)).toBe("Claude, Nix and Nero each asked you something");
    expect(askedLine(["Claude", "Nix", "Nero", "Nexa", "Nova"], 5, 0)).toBe("Claude, Nix and 3 others each asked you something");
    // Someone asking to talk, a skill to review: an answer no agent asked for.
    expect(askedLine([], 1, 0)).toBe("Something needs your answer");
    expect(askedLine([], 3, 2)).toBe("3 things need your answer");
    expect(askedLine([], 0, 1)).toBe("A fact waits for your yes or no");
    expect(askedLine([], 0, 12)).toBe("12 facts wait for your yes or no");
  });

  test("the road's line is the step at work where one is named, then what runs alongside and how many more are on the road", () => {
    const at = { status: "running" as const, workedMs: 31 * 60_000, checklist: { done: 2, total: 6, active: "the CLI  matrix" } };
    expect(roadCardLine(at, "Nix", 3, 0)).toBe("at the CLI matrix · 3 helpers alongside");
    expect(roadCardLine(at, "Nix", 1, 2)).toBe("at the CLI matrix · 1 helper alongside · 2 more on the road");
    expect(roadCardLine({ ...at, checklist: null }, "Nix", 0, 0)).toBe("Nix is on it · 31 min so far");
    expect(roadCardLine({ ...at, status: "queued" }, "Nix", 0, 0)).toBe("Nix starts it soon");
  });

  test("an agent's line is what it is doing, waiting on you first and missions before plain work", () => {
    const doing = (activity: AgentSummary["activity"] | undefined, extra: Partial<AgentSummary> = {}) => doingNow({ ...agent("nix", extra), ...(activity ? { activity } : {}) } as AgentSummary);
    const base = { working: [], jobs: 0, waiting: 0, unavailable: null };
    expect(doing({ ...base, activity: "waiting" })).toEqual({ words: "Waiting for you", tone: "accent" });
    expect(doing({ ...base, activity: "working", missions: 2 })).toEqual({ words: "2 missions running", tone: "success" });
    expect(doing({ ...base, activity: "working" })).toEqual({ words: "Working", tone: "success" });
    expect(doing({ ...base, activity: "asleep" })).toEqual({ words: "Asleep", tone: "muted" });
    expect(doing(undefined, { enabled: false })).toEqual({ words: "Switched off", tone: "muted" });
    expect(doing(undefined, { state: "error" })).toEqual({ words: "Not running", tone: "muted" });
  });
});

describe("a coding CLI's update, on Home", () => {
  const CLIS = { room: { enough: true, bytes: 0, needs: 0 }, clis: [{ id: "claude-code", name: "Claude Code", command: "claude-agent-acp", install: "", login: true, installed: true, version: "0.100.0", standing: { standing: "update", offer: "0.107.0" } }] };
  const HOME = (agents: unknown[]) => ({ ...NO_STEPS, "/status": ok({ status: "ready", gateways: [], providers: [], uptimeMs: 1000, orchestrator: "nouva", agents }), "/approvals": ok({ pending: [] }), "/missions": ok({ missions: [] }), "/knowledge": ok({ collections: [] }), "/external-clis": ok(CLIS) });
  const ME = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
  const NIX = agent("nix", { external: { cli: "claude-code", profile: "rina" } });
  const badge = (host: HTMLElement) => host.querySelector<HTMLAnchorElement>("[data-cli-update]");

  test("an admin is told beside Nouride's own update, with the way to the CLI's card", async () => {
    // "Up to date" everywhere while a Claude Code with a newer model was out: it was learned of from the missing model.
    answer(HOME([agent("nouva"), NIX]));
    await renderPage("/", async (host) => {
      await eventually(() => badge(host) !== null, 3_000, "the CLI's update on Home");
      expect(badge(host)!.textContent).toBe("Claude Code update out");
      // To the Coding CLIs, on that CLI's own row: the list is closed until one is opened, and this one is the news.
      expect(badge(host)!.getAttribute("href")).toEndWith("/models?tab=clis&cli=claude-code");
      // A finger's height on a phone, as Nouride's own badge beside it.
      expect(badge(host)!.className.split(" ")).toContain("max-sm:min-h-8");
    });
  });

  test("with updates out for several, it leads to the list, where each row says its own", async () => {
    const codex = { ...CLIS.clis[0]!, id: "codex", name: "Codex" };
    answer({ ...HOME([agent("nouva"), NIX, agent("kuro", { external: { cli: "codex", profile: "work" } })]), "/external-clis": ok({ ...CLIS, clis: [...CLIS.clis, codex] }) });
    await renderPage("/", async (host) => {
      await eventually(() => badge(host) !== null, 3_000, "the CLIs' updates on Home");
      expect(badge(host)!.textContent).toBe("2 updates out");
      expect(badge(host)!.getAttribute("href")).toEndWith("/models?tab=clis");
    });
  });

  test("not where no agent works in that CLI, and not to someone who cannot have it updated", async () => {
    answer(HOME([agent("nouva")]));
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Your agents") === true, 3_000, "Home");
      expect(badge(host)).toBeNull();
    });
    answer({ ...HOME([agent("nouva"), NIX]), "/auth/me": ok({ ...ME, role: "operator", user: { ...ME.user, role: "operator" } }) });
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Your agents") === true, 3_000, "Home");
      expect(badge(host)).toBeNull();
    });
  });
});

describe("the page", () => {
  const card = (host: Element, name: string) => host.querySelector(`[data-home-card="${name}"]`);
  const NOW = Date.now();
  // A zone where NOW is about noon, so runs an hour or three ago fall on its today whenever the suite runs: the
  // harness's own zone put them on yesterday for three hours of every night.
  const NOON = `Etc/GMT${12 - new Date(NOW).getUTCHours() >= 0 ? "-" : "+"}${Math.abs(12 - new Date(NOW).getUTCHours())}`;
  const run = (id: string, jobName: string, agentId: string, ago: number, over: Record<string, unknown> = {}) => ({ id, jobId: `cron_${id}`, jobName, agentId, startedAt: NOW - ago, finishedAt: NOW - ago + 2000, status: "success", ...over });

  test("in order: the greeting, the three cards each in its place, then the agents; nothing is answered on Home", async () => {
    answer({
      ...NO_STEPS,
      "/status": ok({ status: "ready", gateways: [], providers: [], uptimeMs: 1000, orchestrator: "nouva", agents: [agent("nouva"), agent("nix", { headline: "engineer" })] }),
      "/approvals": ok({ pending: [approval] }),
      "/missions": ok({ missions: [mission("m1", "running", { checklist: { done: 2, total: 5, active: null } }), mission("m2", "waiting", { waitKind: "input" })] }),
      "/knowledge": ok({ collections: [] }),
    });
    let html = "";
    let title = "";
    let seen = { asked: "", answers: "", answersTag: "", facts: "", factsTo: "", elsewhere: [] as string[], names: [] as string[], opens: [] as string[], rider: "" };
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Goal m1") === true && host.textContent.includes("Your agents"), 3_000, "Home");
      html = host.innerHTML;
      title = host.ownerDocument.title;
      const waiting = card(host, "waiting")!;
      seen = {
        asked: waiting.querySelector("[data-asked]")?.textContent ?? "",
        answers: waiting.querySelector('[data-count="answers"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        answersTag: waiting.querySelector('[data-count="answers"]')?.tagName.toLowerCase() ?? "",
        facts: waiting.querySelector('[data-count="facts"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        factsTo: waiting.querySelector('[data-count="facts"]')?.getAttribute("href") ?? "",
        elsewhere: [...waiting.querySelectorAll("[data-elsewhere]")].map((a) => `${a.getAttribute("href")}: ${a.textContent}`),
        names: [...host.querySelectorAll("[data-home-card]")].map((one) => one.getAttribute("data-home-card") ?? ""),
        opens: [...host.querySelectorAll("[data-home-card] > h2 > a")].map((link) => `${link.textContent}: ${link.getAttribute("href")} ${/(^| )after:absolute( |$)/.test(link.className) && /(^| )after:inset-0( |$)/.test(link.className) ? "whole" : "words"}`),
        rider: card(host, "road")?.querySelector("[data-rider]")?.getAttribute("data-at") ?? "",
      };
    });
    const at = (words: string) => html.indexOf(words);
    // Three cards, always these three, in this order, between the greeting and the agents.
    expect(seen.names).toEqual(["waiting", "road", "day"]);
    expect(at("Everything is working")).toBeGreaterThan(-1);
    expect(at("Everything is working")).toBeLessThan(at("Waiting for you"));
    expect(at("Waiting for you")).toBeLessThan(at("On the road"));
    expect(at("On the road")).toBeLessThan(at("Automations today"));
    expect(at("Automations today")).toBeLessThan(at("Your agents"));
    // Each card opens Work, whole: its name is the link, stretched over the card.
    expect(seen.opens).toEqual(["Waiting for you: /dashboard/work whole", "On the road: /dashboard/work whole", "Automations today: /dashboard/work whole"]);
    // What waits: who asked, once, and two counts. The approval and the mission's question are Nix's; the harness's
    // request and its skill draft are answers too, named with their own pages. The answers are the card's own way,
    // Work; the facts are Memory's, so their count is a link of its own.
    expect(seen.asked).toBe("Nix asked you something");
    expect([seen.answers, seen.answersTag]).toEqual(["4 answers", "span"]);
    expect([seen.facts, seen.factsTo]).toEqual(["1 memory fact", "/dashboard/memories?tab=proposals"]);
    expect(seen.elsewhere).toEqual(["/dashboard/access: 1 person asks to talk to your agents", "/dashboard/skills: 1 new skill waits for your review"]);
    // Home says it and answers none of it: no button of an approval, no card of a mission's question.
    expect(html).not.toMatch(/> ?Allow once</);
    expect(html).not.toContain("Nix asks to use");
    // On the road: the mission at work, with its checklist's real count and the cat where the count puts it.
    expect(html).toContain('href="/dashboard/missions/m1"');
    expect(html).toContain('aria-valuenow="2"');
    expect(html).toContain('aria-valuemax="5"');
    expect(seen.rider).toBe("40");
    // No card to start a chat from: the greeting's own button and the chat that floats over the page do that.
    expect(html).not.toContain("Quick chat");
    expect(html).not.toMatch(/aria-label="Message /);
    // Your agents: the Office's picture, and each agent a chip with its whole name, the orchestrator crowned.
    expect(html).toContain("data-office-teaser");
    expect(html).toMatch(/<span class="min-w-0 text-sm font-semibold text-base-content \[overflow-wrap:anywhere\]">Nouva<\/span><svg[^>]*aria-label="orchestrator"/);
    // The greeting's waving or good-night cat, the one pointing at what waits, and nothing asleep.
    expect(html).toMatch(/01-waving|12-good-night/);
    expect(html).toContain("10-pointing");
    expect(html).not.toContain("Nothing is waiting for you");
    // One count, said by its kind in the greeting and whole in the tab's title.
    expect(html).toContain("1 mission on the road · 4 answers and 1 fact wait for you");
    expect(title).toBe("(5) Nouride");
  });

  test("the road's card says the step at work, the helpers alongside and how many more are on the road", async () => {
    const job = (id: string, extra: Record<string, unknown> = {}) => ({ id, agentId: "nix", gatewayId: "web:mission", chatId: "m1", command: "bun test", kind: "command", cwd: "/w", status: "running", pid: 7, exitCode: null, startedAt: NOW - 60_000, endedAt: null, logBytes: 0, logUpdatedAt: null, brief: null, ask: null, report: null, turnId: null, processAlive: true, ...extra });
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      // One still to start came first: the one at work is the card's.
      "/missions": ok({ missions: [mission("m3", "queued"), mission("m1", "running", { title: "The release", checklist: { done: 3, total: 6, active: "the upgrade run" } })] }),
      "/jobs": ok({ jobs: [job("j1"), job("j2", { kind: "helper" }), job("j3", { status: "succeeded", endedAt: NOW }), job("j4", { processAlive: false })] }),
    });
    let seen = { name: "", line: "", open: "" };
    await renderPage("/", async (host) => {
      await eventually(() => card(host, "road")?.querySelector("[data-road-line]") != null, 3_000, "the road's card");
      const road = card(host, "road")!;
      seen = { name: road.querySelector("[data-mission] a")?.textContent ?? "", line: road.querySelector("[data-road-line]")?.textContent ?? "", open: road.querySelector("[data-mission] a")?.getAttribute("href") ?? "" };
    });
    // Its name opens its own page, above the card's way to Work.
    expect(seen).toEqual({ name: "The release", line: "at the upgrade run · 2 helpers alongside · 1 more on the road", open: "/dashboard/missions/m1" });
  });

  test("the day's card is the last one that ran with how it went, now, and the next one, top to bottom", async () => {
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/status": ok({ status: "ready", gateways: [], providers: [], uptimeMs: 1000, orchestrator: "nouva", agents: [agent("nouva"), agent("nix")] }),
      "/missions": ok({ missions: [] }),
      "/automations": ok({ automations: [], timezone: NOON }),
      "/cron/runs": ok({ timezone: NOON, runs: [run("old", "Server report", "nouva", 3 * 3_600_000), run("bad", "Daily content ideas", "nix", 2 * 3_600_000, { status: "error", result: "sign-in ended" })] }),
    });
    let seen = { way: "", beats: [] as string[], said: "" };
    await renderPage("/", async (host) => {
      await eventually(() => card(host, "day")?.querySelector("[data-day-line]") != null, 3_000, "the day's card");
      const day = card(host, "day")!;
      seen = { way: day.querySelector("[data-day-line]")?.getAttribute("data-day-line") ?? "", beats: [...day.querySelectorAll("[data-beat]")].map((beat) => beat.getAttribute("data-beat") ?? ""), said: day.textContent ?? "" };
    });
    expect(seen.way).toBe("upright");
    // The run before the last is Work's to show: here the last one, and now. (The harness's automations have no next run today.)
    expect(seen.beats.slice(0, 2)).toEqual(["failed", "now"]);
    expect(seen.said).toContain("Daily content ideas");
    expect(seen.said).toContain("Nix · failed");
    expect(seen.said).toContain("sign-in ended");
    expect(seen.said).not.toContain("Server report");
  });

  test("a run with no agent behind it still says how it went, in words", async () => {
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [] }),
      "/automations": ok({ automations: [], timezone: NOON }),
      "/cron/runs": ok({ timezone: NOON, runs: [run("solo", "Backup check", "nouva", 3_600_000, { agentId: undefined })] }),
    });
    let said: (string | null)[] = [];
    await renderPage("/", async (host) => {
      await eventually(() => card(host, "day")?.querySelector("[data-day-line]") != null, 3_000, "the day's card");
      said = [...card(host, "day")!.querySelectorAll("[data-beat]")].slice(0, 2).map((beat) => beat.querySelector("[data-said]")?.textContent ?? null);
    });
    // The run says it, with no name and no dot before it; "Now" has nothing to say of itself.
    expect(said).toEqual(["all fine", null]);
  });

  test("with nothing to say each card keeps its place and says so: the cat rests in the first, and not as it did last visit", async () => {
    const quiet = {
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [] }),
      "/jobs": ok({ jobs: [] }),
      "/automations": ok({ automations: [], timezone: "UTC" }),
      "/cron/runs": ok({ runs: [], timezone: "UTC" }),
    };
    const PICTURES: Record<string, string> = { sleeping: "06-sleeping", meditating: "11-voice", coffee: "09-coffee", ready: "03-scooter-lean", coffeeBreak: "11-coffee-break" };
    expect(Object.keys(PICTURES).sort()).toEqual(QUIET.map((moment) => moment.pose).sort());
    /** One visit: what each card said, which moment the first drew, and what the browser now remembers as shown. */
    const visit = async () => {
      answer(quiet);
      let said = { names: [] as string[], waiting: "", road: "", day: "", title: "", html: "" };
      let kept = "";
      await renderPage("/", async (host) => {
        await eventually(() => host.textContent?.includes("Nothing is waiting for you") === true && host.textContent.includes("No automation runs today"), 3_000, "the quiet cards");
        said = {
          names: [...host.querySelectorAll("[data-home-card]")].map((one) => one.getAttribute("data-home-card") ?? ""),
          waiting: card(host, "waiting")?.innerHTML ?? "",
          road: card(host, "road")?.textContent ?? "",
          day: card(host, "day")?.textContent ?? "",
          title: host.ownerDocument.title,
          html: host.innerHTML,
        };
        kept = dom.localStorage.getItem("nouride.home.quiet") ?? "";
      });
      const moment = QUIET.findIndex((one) => said.waiting.includes(one.line));
      return { said, kept, moment };
    };
    try {
      dom.localStorage.setItem("nouride.home.quiet", "0");
      const first = await visit();
      // The three cards are there, each saying what it has not.
      expect(first.said.names).toEqual(["waiting", "road", "day"]);
      expect(first.said.road).toContain("Nothing is on the road");
      expect(first.said.day).toContain("No automation runs today");
      expect(first.said.html).not.toContain("data-count");
      // Its own cat for the moment it drew, not the one shown last, and remembered for the next visit.
      expect(first.moment).toBeGreaterThan(0);
      expect(first.said.waiting).toContain(PICTURES[QUIET[first.moment]!.pose]!);
      expect(first.kept).toBe(String(first.moment));
      // No count in the greeting or the tab's title.
      expect(first.said.html).not.toContain("wait for you");
      expect(first.said.title).toBe("Nouride");
      const second = await visit();
      expect(second.moment).not.toBe(first.moment);
    } finally {
      dom.localStorage.removeItem("nouride.home.quiet");
    }
  });
});

describe("what waits in Memory", () => {
  const doc = (path: string) => ({ path, title: path, savedAt: 0, agent: "nouva", from: "Gading, in a chat with Nouva" });
  const collection = (id: string, name: string, archived = false) => ({ id, name, description: "", readers: "everyone", agents: null, about: [], archived, documents: 1, sections: 1 });

  test("a document an agent saved for a collection is counted and named on Home's first card and a count on Memory, and opens Knowledge", async () => {
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [collection("house", "House"), collection("old", "Old", true)] }),
      "/knowledge/house/pending": ok({ pending: [doc("boiler.md"), doc("roof.md")] }),
      // Archived: kept, never searched, and nothing in it is asked about.
      "/knowledge/old/pending": ok({ pending: [doc("stale.md")] }),
    });
    let seen = { answers: "", badge: "", title: "", href: "" };
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("2 documents wait to be added to House") === true, 3_000, "the documents' line");
      seen = {
        answers: host.querySelector('[data-home-card="waiting"] [data-count="answers"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        badge: host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/memories"] .badge')?.textContent ?? "",
        title: host.ownerDocument.title,
        href: [...host.querySelectorAll("main a")].find((a) => a.textContent?.includes("documents wait"))?.getAttribute("href") ?? "",
      };
    });
    expect(seen).toEqual({ answers: "2 answers", badge: "2", title: "(2) Nouride", href: "/dashboard/memories?tab=knowledge" });
  });

  test("the Memory page opens on the tab its address names", async () => {
    let selected = "";
    await renderPage("/memories?tab=proposals", async (host) => {
      await eventually(() => host.querySelector('[aria-selected="true"]') !== null, 3_000, "a tab chosen");
      selected = host.querySelector('[aria-selected="true"]')?.textContent?.trim() ?? "";
    });
    expect(selected).toContain("Proposals");
  });
});

describe("Work's first tab", () => {
  test("lists every thing its badge counts: a tool call to answer, and a mission waiting for an answer", async () => {
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [approval] }),
      "/missions": ok({ missions: [mission("m2", "waiting", { waitKind: "input" }), mission("m3", "waiting", { waitKind: "approval" }), mission("m1", "running")] }),
    });
    let seen = { badge: "", tab: "", greeting: "", answerable: 0, missions: [] as string[], road: [] as string[] };
    await renderPage("/work", async (host) => {
      await eventually(() => host.querySelector('main a[href="/dashboard/missions/m2"]') !== null, 3_000, "the waiting mission");
      seen = {
        badge: host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/work"] .badge')?.textContent ?? "",
        tab: host.querySelector('main a[href="/dashboard/work"] [data-tab-badge]')?.textContent ?? "",
        greeting: host.querySelector('main [data-overview="greeting"] h2')?.textContent ?? "",
        answerable: [...host.querySelectorAll("main button")].filter((button) => button.textContent?.includes("Allow once")).length,
        missions: [...host.querySelectorAll('main [data-overview="waiting"] a[href^="/dashboard/missions/"]')].map((a) => a.getAttribute("href") ?? ""),
        road: [...host.querySelectorAll('main [data-overview="road"] a[href^="/dashboard/missions/"]')].map((a) => a.getAttribute("href") ?? ""),
      };
    });
    // The mission waiting on a tool's approval is that approval, counted and answered once. The menu, the tab and the
    // greeting say the one count, and the mission at work is on the road, not among what waits.
    expect(seen).toEqual({ badge: "2", tab: "2", greeting: "Two things are waiting for you", answerable: 1, missions: ["/dashboard/missions/m2"], road: ["/dashboard/missions/m1"] });
  });
});

test("an agent's name is never the part cut short, and what it does is kept for a pointer (seen on the box)", () => {
  // Seven agents with long lines about them read "N…" on Home's cards; the chips carry the whole name, the line in their title.
  const source = readFileSync(join(import.meta.dir, "../src/modules/home/components/YourAgents.tsx"), "utf8");
  const name = /<span className="([^"]+)">\{name\}<\/span>/.exec(source)?.[1] ?? "";
  // Longer than the card, it breaks onto another line, whole: kept from shrinking, it ran past the card's edge.
  expect(name.split(" ")).toContain("[overflow-wrap:anywhere]");
  expect(name.split(" ")).not.toContain("truncate");
  expect(source).toContain("title={agent.headline ? `${name}: ${agent.headline}` : name}");
});
