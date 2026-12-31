/**
 * Home: the greeting, three cards that keep their places (what waits for you, what is on the road, the day's
 * automations), then the agents. Home answers nothing itself: each card says what there is, and what it names (a count,
 * a mission, an automation) opens where it is answered or listed whole; the card itself opens nothing and does not lift. The cat waves by day and says good night late, and rests in the first card while nothing
 * waits, another picture each visit (`home-moments.test.ts`). The menu's count and the browser tab's title are the
 * same count.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { greetingAt } from "@/modules/home/components/Hero";
import { askedLine, roadRowLine, summaryLine, waitWords } from "@/modules/home/lib/home-words";
import { QUIET } from "@/modules/home/moments";
import type { AgentSummary } from "@nouride/wire";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const agent = (id: string, extra: Partial<AgentSummary> = {}) => ({ id, displayName: id[0]!.toUpperCase() + id.slice(1), enabled: true, state: "running", provider: "p", model: "m", tools: [], approvals: "careful", ...extra });
/** No step of an automation waits: these cases say what else does, and the engine's own fixture has one waiting (`mount-waiting-steps.test.ts`). */
const NO_STEPS = { "/automations/waiting": ok({ waiting: [] }) };
const approval = { id: "ap1", agentId: "nix", chatId: "web:usr_1", tool: "exec", params: { command: "git push" }, grantable: false, requestedAt: 0, timeoutMs: 60_000 };
const mission = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, agentId: "nix", goal: `Goal ${id}`, status, seen: status === "waiting" ? "needs_you" : "working", waitKind: null, startedAt: status === "queued" ? null : 1_760_000_000_000, checklist: null, ...extra });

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

  test("a road's row says who and where it is: the step it is at of how many, held up how far, or how long with no steps", () => {
    const at = { status: "running" as const, startedAt: 1_760_000_000_000 as number | null, workedMs: 31 * 60_000, checklist: { done: 4, total: 9, active: "the CLI  matrix" } };
    expect(roadRowLine(at, "Nix")).toBe("Nix · at step 5 of 9");
    // All done and not yet ended: the last step, not a tenth of nine.
    expect(roadRowLine({ ...at, checklist: { done: 9, total: 9, active: null } }, "Nix")).toBe("Nix · at step 9 of 9");
    expect(roadRowLine({ ...at, status: "waiting" as const, checklist: { done: 3, total: 10, active: null } }, "AGP Project")).toBe("AGP Project · 3 of 10 steps");
    expect(roadRowLine({ ...at, checklist: null }, "Nix")).toBe("Nix · 31 min so far");
    expect(roadRowLine({ ...at, status: "checking" as const }, "Nix")).toBe("Nix · checking the work");
    expect(roadRowLine({ ...at, status: "queued" as const, startedAt: null }, "Nix")).toBe("Nix · starts soon");
    // Opened again after its end, it waits its turn too, and had started long before.
    expect(roadRowLine({ ...at, status: "queued" as const }, "Nix")).toBe("Nix · goes on soon");
  });

  test("an agent's chip says what it is doing with the status pill's dot, its word read aloud", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { StatusDot } = await import("@/commons/components/agents/agent-status-badge");
    const dot = (activity: AgentSummary["activity"] | undefined, extra: Partial<AgentSummary> = {}) => {
      const html = renderToStaticMarkup(createElement(StatusDot, { agent: { ...agent("nix", extra), ...(activity ? { activity } : {}) } as AgentSummary }));
      return [/data-agent-state="([a-z]+)"/.exec(html)?.[1], /class="sr-only">([^<]+)</.exec(html)?.[1]];
    };
    const base = { working: [], jobs: 0, waiting: 0, unavailable: null };
    expect(dot({ ...base, activity: "waiting" })).toEqual(["waiting", "Waiting for you"]);
    expect(dot({ ...base, activity: "working", missions: 2 })).toEqual(["working", "Working"]);
    expect(dot({ ...base, activity: "asleep" })).toEqual(["asleep", "Asleep"]);
    expect(dot({ ...base, activity: "idle", unavailable: "No key set" })).toEqual(["unavailable", "Unavailable"]);
    expect(dot(undefined, { state: "error" })).toEqual(["unavailable", "Unavailable"]);
  });
});

describe("Home's line over the office", () => {
  test("counts an agent that cannot work as unavailable, not among the asleep its cat lies beside", async () => {
    const doing = (activity: "idle" | "asleep", unavailable: string | null = null) => ({ activity: { activity, working: [], jobs: 0, waiting: 0, unavailable } });
    answer({ "/status": { status: 200, body: { ...(WIRE["/status"] as object), orchestrator: "nouva", agents: [agent("nouva", doing("idle")), agent("codey", doing("idle", "Codex is not signed in")), agent("sleepy", { state: "paused", ...doing("asleep") })] } } });
    await renderPage("/", async (host) => {
      const office = () => host.querySelector('a[aria-label^="Open the Office"]');
      await eventually(() => office() !== null, 3_000, "Home's office");
      expect(office()!.getAttribute("aria-label")).toBe("Open the Office: 1 idle · 1 asleep · 1 unavailable");
    });
  });
});

test("Home says a box up a second short of an hour as 1h, not 60m", async () => {
  answer({ "/health": { status: 200, body: { ...(WIRE["/health"] as Record<string, unknown>), uptime: 3599 } } });
  let said = "";
  await renderPage("/", async (host) => {
    await eventually(() => host.textContent?.includes("Up for") === true, 3_000, "the box's line");
    said = host.textContent ?? "";
  });
  expect(said).toContain("Up for 1h");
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
    // Nor asked for: an account that only looks was refused the answer on every visit.
    for (const role of ["operator", "viewer"]) {
      answer({ ...HOME([agent("nouva"), NIX]), "/auth/me": ok({ ...ME, role, user: { ...ME.user, role } }) });
      await renderPage("/", async (host, app) => {
        await eventually(() => host.textContent?.includes("Your agents") === true, 3_000, "Home");
        expect(badge(host)).toBeNull();
        expect(app.queryClient.getQueryState(["external-clis"])).toMatchObject({ fetchStatus: "idle", dataUpdateCount: 0, errorUpdateCount: 0 });
      });
    }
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
    let seen = { asked: "", answers: "", answersTo: "", facts: "", factsTo: "", elsewhere: [] as string[], names: [] as string[], stretched: -1, lifts: [] as boolean[], rider: "" };
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Goal m1") === true && host.textContent.includes("Your agents"), 3_000, "Home");
      html = host.innerHTML;
      title = host.ownerDocument.title;
      const waiting = card(host, "waiting")!;
      seen = {
        asked: waiting.querySelector("[data-asked]")?.textContent ?? "",
        answers: waiting.querySelector('[data-count="answers"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        answersTo: waiting.querySelector('[data-count="answers"]')?.getAttribute("href") ?? "",
        facts: waiting.querySelector('[data-count="facts"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        factsTo: waiting.querySelector('[data-count="facts"]')?.getAttribute("href") ?? "",
        elsewhere: [...waiting.querySelectorAll("[data-elsewhere]")].map((a) => `${a.getAttribute("href")}: ${a.textContent}`),
        names: [...host.querySelectorAll("[data-home-card]")].map((one) => one.getAttribute("data-home-card") ?? ""),
        // No link stretched over a card: one whose box is the card's (`after:absolute after:inset-0`), or one around it.
        stretched: [...host.querySelectorAll("[data-home-card] a")].filter((link) => /(^| )after:inset-0( |$)/.test(link.className)).length + host.querySelectorAll("a [data-home-card]").length,
        lifts: [...host.querySelectorAll<HTMLElement>("[data-home-card]")].map((one) => /hover:-translate-y/.test(one.className)),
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
    // No card is one link, and none lifts: a press opens what it names, never the whole card.
    expect(seen.stretched).toBe(0);
    expect(seen.lifts).toEqual([false, false, false]);
    // What waits: who asked, once, and two counts, each a link of its own. The approval and the mission's question are
    // Nix's; the harness's request and its skill draft are answers too, named with their own pages. The answers are
    // answered on Work; the facts are Memory's.
    expect(seen.asked).toBe("Nix asked you something");
    expect([seen.answers, seen.answersTo]).toEqual(["4 answers", "/dashboard/work"]);
    expect([seen.facts, seen.factsTo]).toEqual(["3 memory facts", "/dashboard/memories?tab=proposals"]);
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
    expect(html).toContain("1 mission on the road · 4 answers and 3 facts wait for you");
    expect(title).toBe("(7) Nouride");
  });

  /** The road card's rows as a person reads them: where each opens, its words, and whether it is marked held up. */
  const roadRows = (host: Element) =>
    [...card(host, "road")!.querySelectorAll<HTMLAnchorElement>("a[data-mission]")].map((row) => ({ opens: row.getAttribute("href"), line: row.querySelector("[data-road-line]")?.textContent ?? "", held: row.hasAttribute("data-held"), roads: row.querySelectorAll("[data-road]").length }));

  test("the road's card lists the missions on the road as rows, each its own link with its road, the held-up one marked", async () => {
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/status": ok({ status: "ready", gateways: [], providers: [], uptimeMs: 1000, orchestrator: "nouva", agents: [agent("nouva"), agent("nix")] }),
      // One queued came first and one held up last: the one at work leads, then the held-up one, then the queued.
      "/missions": ok({ missions: [mission("m3", "queued"), mission("m1", "running", { title: "The release", checklist: { done: 4, total: 9, active: "the upgrade run" } }), mission("m2", "waiting", { title: "Risk form", seen: "needs_you", waitKind: "retry", checklist: { done: 3, total: 10, active: null } })] }),
    });
    let seen = { rows: [] as ReturnType<typeof roadRows>, all: "" as string | null };
    await renderPage("/", async (host) => {
      await eventually(() => roadRows(host).length === 3, 3_000, "the road's rows");
      seen = { rows: roadRows(host), all: card(host, "road")!.querySelector("[data-all-missions]")?.getAttribute("href") ?? null };
    });
    expect(seen.rows).toEqual([
      { opens: "/dashboard/missions/m1", line: "Nix · at step 5 of 9", held: false, roads: 1 },
      { opens: "/dashboard/missions/m2", line: "Held upNix · 3 of 10 steps", held: true, roads: 1 },
      { opens: "/dashboard/missions/m3", line: "Nix · starts soon", held: false, roads: 1 },
    ]);
    expect(seen.all).toBe("/dashboard/missions");
  });

  test("two on the road are two rows; a fourth is behind All missions", async () => {
    const running = (id: string) => mission(id, "running", { checklist: { done: 1, total: 4, active: null } });
    answer({ ...NO_STEPS, "/approvals": ok({ pending: [] }), "/missions": ok({ missions: [running("m1"), running("m2")] }) });
    let two: string[] = [];
    await renderPage("/", async (host) => {
      await eventually(() => roadRows(host).length === 2, 3_000, "two rows");
      two = roadRows(host).map((row) => row.opens ?? "");
    });
    expect(two).toEqual(["/dashboard/missions/m1", "/dashboard/missions/m2"]);
    answer({ ...NO_STEPS, "/approvals": ok({ pending: [] }), "/missions": ok({ missions: ["m1", "m2", "m3", "m4"].map(running) }) });
    let four = { rows: [] as string[], all: "" as string | null, said: "" };
    await renderPage("/", async (host) => {
      await eventually(() => roadRows(host).length === 3, 3_000, "three rows");
      four = { rows: roadRows(host).map((row) => row.opens ?? ""), all: card(host, "road")!.querySelector("[data-all-missions]")?.getAttribute("href") ?? null, said: card(host, "road")!.textContent ?? "" };
    });
    expect(four.rows).toEqual(["/dashboard/missions/m1", "/dashboard/missions/m2", "/dashboard/missions/m3"]);
    expect(four.all).toBe("/dashboard/missions");
    expect(four.said).not.toContain("Goal m4");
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

  test("a card whose read failed says that, not that there is nothing", async () => {
    const quiet = { ...NO_STEPS, "/approvals": ok({ pending: [] }), "/missions": ok({ missions: [] }), "/access": ok({ senders: [] }), "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }), "/memory/proposals": ok({ proposals: [] }), "/knowledge": ok({ collections: [] }), "/automations": ok({ automations: [], timezone: "UTC" }), "/cron/runs": ok({ runs: [], timezone: "UTC" }) };
    const DOWN = { status: 500, body: { error: "the database is locked" } };
    /** The cards that say something went wrong, with these routes down. */
    const failing = async (...routes: string[]) => {
      answer({ ...quiet, ...Object.fromEntries(routes.map((route) => [route, DOWN])) });
      let failed: string[] = [];
      await renderPage("/", async (host) => {
        const said = (one: Element) => one.querySelector('[role="alert"]') !== null || one.querySelector("[data-quiet]") !== null;
        await eventually(() => host.querySelectorAll("[data-home-card]").length === 3 && [...host.querySelectorAll("[data-home-card]")].every(said) && (routes.length === 0 || host.querySelector('[data-home-card] [role="alert"]') !== null), 3_000, "the cards");
        failed = [...host.querySelectorAll("[data-home-card]")].filter((one) => one.querySelector('[role="alert"]') !== null).map((one) => one.getAttribute("data-home-card") ?? "");
      });
      return failed;
    };
    expect(await failing()).toEqual([]);
    expect(await failing("/missions")).toEqual(["waiting", "road"]);
    expect(await failing("/approvals")).toEqual(["waiting"]);
    expect(await failing("/cron/runs")).toEqual(["day"]);
    // What waits to be added to a collection is one of the things that wait: unread, it is not "nothing".
    quiet["/knowledge"] = ok({ collections: [{ id: "house", name: "House", archived: false }] });
    expect(await failing("/knowledge/house/pending")).toEqual(["waiting"]);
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

  test("past 99 the menu's count and the tab's title say 99+, and the badge's own title keeps the whole count", async () => {
    // At 95 and up a third digit widened the badge over the Memory icon in the folded menu.
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [collection("house", "House")] }),
      "/knowledge/house/pending": ok({ pending: Array.from({ length: 120 }, (_, n) => doc(`note-${n}.md`)) }),
    });
    let seen = { badge: "", label: "", title: "" };
    await renderPage("/", async (host) => {
      const badge = () => host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/memories"] .badge');
      await eventually(() => badge() !== null, 3_000, "Memory's count");
      seen = { badge: badge()!.textContent ?? "", label: badge()!.getAttribute("title") ?? "", title: host.ownerDocument.title };
    });
    expect(seen).toEqual({ badge: "99+", label: "120 waiting for your review", title: "(99+) Nouride" });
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
        missions: [...host.querySelectorAll('main [data-overview="missions"] [data-group="needs"] a[href^="/dashboard/missions/"]')].map((a) => a.getAttribute("href") ?? ""),
        road: [...host.querySelectorAll('main [data-overview="missions"] [data-group="road"] a[href^="/dashboard/missions/"]')].map((a) => a.getAttribute("href") ?? ""),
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

describe("Home's usage", () => {
  test("counts the last 24 hours and says so, never \"today\"", async () => {
    answer({ "/usage": ok({ total: { requests: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, cacheCreationInputTokens: 0, usd: 0, unpricedRequests: 0 }, routes: [] }) });
    let said = "";
    await renderPage("/", async (host) => {
      const card = () => [...host.querySelectorAll("button")].find((one) => one.textContent?.includes("AI usage and spend"));
      await eventually(() => card() !== undefined, 2_000, "the card");
      card()!.click();
      await eventually(() => host.textContent?.includes("No model calls") === true, 2_000, "its inside");
      said = host.textContent ?? "";
    });
    expect(said).toContain("cost in the last 24 hours");
    expect(said).toContain("No model calls in the last 24 hours");
  });
});
