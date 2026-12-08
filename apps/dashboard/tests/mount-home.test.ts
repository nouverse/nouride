/**
 * Home (0.8.24, where Overview was): an inbox before a dashboard, in the design rules' order — what needs you, what is
 * moving, Quick chat, the agents — and the cat, waving by day and saying good night late, resting where the cards would
 * be when nothing waits and nothing moves and riding beside what moves: another picture each visit
 * (`home-moments.test.ts`). The menu's count and the browser tab's title are the same count.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answer, dom, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { greetingAt } from "@/modules/home/components/Hero";
import { doingNow } from "@/commons/lib/agents";
import { summaryLine } from "@/modules/home/index.page";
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

  test("the line says only what is so: nothing awake, moving or waiting is left out, not said as zero", () => {
    expect(summaryLine(4, 2, 1)).toBe("4 agents awake · 2 missions moving · 1 thing needs you");
    expect(summaryLine(1, 1, 3)).toBe("1 agent awake · 1 mission moving · 3 things need you");
    expect(summaryLine(2, 0, 0)).toBe("2 agents awake");
    expect(summaryLine(0, 0, 0)).toBe("");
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
  test("in order: the greeting, what needs you answered in place, what is moving, Quick chat, then the agents", async () => {
    answer({
      ...NO_STEPS,
      "/status": ok({ status: "ready", gateways: [], providers: [], uptimeMs: 1000, orchestrator: "nouva", agents: [agent("nouva"), agent("nix", { headline: "engineer" })] }),
      "/approvals": ok({ pending: [approval] }),
      "/missions": ok({ missions: [mission("m1", "running", { checklist: { done: 2, total: 5, active: null } }), mission("m2", "waiting", { waitKind: "input" })] }),
      "/knowledge": ok({ collections: [] }),
    });
    let html = "";
    let title = "";
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Goal m1") === true && host.textContent.includes("Your agents"), 3_000, "Home");
      html = host.innerHTML;
      title = host.ownerDocument.title;
    });
    const at = (words: string) => html.indexOf(words);
    // A tool call, answered here; a mission waiting for an answer, which opens its page.
    expect(at("Nix asks to use")).toBeGreaterThan(-1);
    expect(html).toMatch(/> ?Allow once</);
    expect(html).toContain('href="/dashboard/missions/m2"');
    // What is moving, with the checklist's real count, and no bar for a mission without one.
    expect(html).toContain('aria-valuenow="2"');
    expect(html).toContain('aria-valuemax="5"');
    expect(at("Nix asks to use")).toBeLessThan(at("Moving now"));
    expect(at("Moving now")).toBeLessThan(at("Quick chat"));
    expect(at("Quick chat")).toBeLessThan(at("Your agents"));
    // The box's state at the top, in the greeting's corner, before anything that needs you.
    expect(at("Everything is working")).toBeGreaterThan(-1);
    expect(at("Everything is working")).toBeLessThan(at("Nix asks to use"));
    // Quick chat asks the orchestrator first, and says it is the orchestrator.
    expect(html.slice(at("Quick chat"), at("Your agents"))).toMatch(/Ask Nouva<\/span><span[^>]*badge[^>]*>.*?orchestrator<\/span>/);
    // Your agents: the Office's picture, and each agent a chip with its whole name, the orchestrator crowned.
    expect(html).toContain("data-office-teaser");
    expect(html).toMatch(/<span class="min-w-0 text-sm font-semibold text-base-content \[overflow-wrap:anywhere\]">Nouva<\/span><svg[^>]*aria-label="orchestrator"/);
    // The greeting's waving or good-night cat, and nothing asleep: something waits.
    expect(html).toMatch(/01-waving|12-good-night/);
    expect(html).not.toContain("Nothing is waiting for you");
    // One cat beside the cards, the one pointing at the approval: none rides beside what is moving as well.
    expect(html).toContain("10-pointing");
    expect(html).not.toMatch(/mascot\/riding\//);
    // One count: the approval, the mission, the harness's request, its skill draft and its fact to review.
    expect(html).toContain("A fact waits for your yes or no");
    expect(html).toContain('href="/dashboard/memories?tab=proposals"');
    expect(html).toContain("5 things need you");
    expect(title).toBe("(5) Nouride");
  });

  test("missions moving and nothing to answer: the cat rides beside them", async () => {
    answer({
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [mission("m1", "running", { title: "The delivery test" })] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [] }),
    });
    let card = "";
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Moving now") === true, 3_000, "what is moving");
      card = [...host.querySelectorAll("a")].find((link) => link.textContent?.includes("Moving now"))?.innerHTML ?? "";
    });
    expect(card).toMatch(/mascot\/riding\/(01-wheelie|04-speeding|09-night-ride|19-turbo|27-zoom)/);
    expect(card.split("<img").length - 1).toBe(1);
    // Called by its title: its goal is what the agent was told, and is not on the card.
    expect(card).toContain("The delivery test");
    expect(card).not.toContain("Goal m1");
  });

  test("one mission moving: the card is the link, heading and all, as the cards beside it are", async () => {
    // Only the mission's own line opened it: a click on the card beside the words did nothing.
    answer({
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [mission("m1", "running", { title: "The delivery test" })] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [] }),
    });
    let links: { href: string | null; inside: number; heading: boolean; rounded: boolean }[] = [];
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Moving now") === true, 3_000, "what is moving");
      links = [...host.querySelectorAll("a")].filter((link) => link.textContent?.includes("The delivery test")).map((link) => ({ href: link.getAttribute("href"), inside: link.querySelectorAll("a").length, heading: link.textContent?.includes("Moving now") === true, rounded: link.className.includes("rounded-[22px]") }));
    });
    expect(links).toEqual([{ href: "/dashboard/missions/m1", inside: 0, heading: true, rounded: true }]);
  });

  test("more than one moving: each has its row for a link, and the card is not one", async () => {
    answer({
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [mission("m1", "running", { title: "The delivery test" }), mission("m2", "queued", { title: "The night sweep" })] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [] }),
    });
    let rows: (string | null)[] = [];
    let wrapped = true;
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("The night sweep") === true, 3_000, "both missions");
      const card = [...host.querySelectorAll("section")].find((section) => section.textContent?.includes("Moving now") && section.className.includes("rounded-[22px]"));
      rows = [...(card?.querySelectorAll("li > a") ?? [])].map((link) => link.getAttribute("href"));
      wrapped = card?.closest("a") !== null;
    });
    expect(rows).toEqual(["/dashboard/missions/m1", "/dashboard/missions/m2"]);
    expect(wrapped).toBe(false);
  });

  test("nothing waiting and nothing moving: the cat rests where the cards were, and not as it did last visit", async () => {
    const quiet = {
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [] }),
    };
    const PICTURES: Record<string, string> = { sleeping: "06-sleeping", meditating: "11-voice", coffee: "09-coffee", ready: "03-scooter-lean", coffeeBreak: "11-coffee-break" };
    expect(Object.keys(PICTURES).sort()).toEqual(QUIET.map((moment) => moment.pose).sort());
    /** The quiet card of one visit: which moment it drew, and what the browser now remembers as shown. */
    const visit = async () => {
      answer(quiet);
      let card = "";
      let kept = "";
      await renderPage("/", async (host) => {
        await eventually(() => host.textContent?.includes("Nothing is waiting for you") === true, 3_000, "the quiet card");
        card = [...host.querySelectorAll("section")].find((section) => section.textContent?.includes("Nothing is waiting for you"))?.innerHTML ?? "";
        kept = dom.localStorage.getItem("nouride.home.quiet") ?? "";
      });
      const at = QUIET.findIndex((moment) => card.includes(PICTURES[moment.pose]!));
      return { at, card, kept };
    };
    try {
      // Asleep was shown last: this visit shows another, with the line that goes with its picture, and remembers it.
      dom.localStorage.setItem("nouride.home.quiet", "0");
      const first = await visit();
      expect(first.at).toBeGreaterThan(0);
      expect(first.card).toContain(QUIET[first.at]!.line);
      // The cat after its words, at the card's far side: the greeting's cat over it stands before its words.
      expect(first.card.indexOf("<img")).toBeGreaterThan(first.card.indexOf(QUIET[first.at]!.line));
      expect(first.card.split("<img").length - 1).toBe(1);
      expect(first.card).not.toContain("06-sleeping");
      expect(first.kept).toBe(String(first.at));
      // And the visit after that, another again.
      const second = await visit();
      expect(second.at).toBeGreaterThanOrEqual(0);
      expect(second.at).not.toBe(first.at);
    } finally {
      dom.localStorage.removeItem("nouride.home.quiet");
      dom.localStorage.removeItem("nouride.home.moving");
    }
  });

  test("nothing waiting and nothing moving: no card of what moves, and the tab's title without a count", async () => {
    answer({
      ...NO_STEPS,
      "/approvals": ok({ pending: [] }),
      "/missions": ok({ missions: [] }),
      "/access": ok({ senders: [] }),
      "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
      "/memory/proposals": ok({ proposals: [] }),
      "/knowledge": ok({ collections: [] }),
    });
    let html = "";
    let title = "";
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Nothing is waiting for you") === true, 3_000, "the quiet card");
      html = host.innerHTML;
      title = host.ownerDocument.title;
    });
    expect(html).not.toContain("Moving now");
    expect(title).toBe("Nouride");
  });

  test("Quick chat sends to the chosen agent and opens the conversation it started", async () => {
    answer({ "/chat/send": ok({ sessionId: "ses_9", chatId: "web:usr_1", messageId: "m1", agentId: "nouva" }) });
    let sent: unknown = null;
    let landed = "";
    const harness = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(typeof input === "string" ? input : input instanceof URL ? input : input.url).endsWith("/chat/send")) sent = JSON.parse(String(init?.body));
      return harness(input, init);
    }) as typeof fetch;
    try {
      await renderPage("/", async (host, app) => {
        await eventually(() => host.querySelector('input[aria-label^="Message"]') !== null, 3_000, "Quick chat");
        type(host.querySelector('input[aria-label^="Message"]') as HTMLInputElement, "what first?");
        (host.querySelector('form button[aria-label="Send"]') as HTMLButtonElement).click();
        await eventually(() => app.location().startsWith("/chat/"), 3_000, "the conversation to open");
        landed = app.location();
      });
    } finally {
      globalThis.fetch = harness;
    }
    expect(sent).toMatchObject({ text: "what first?" });
    expect(landed).toBe("/chat/ses_9");
  });
});

describe("what waits in Memory", () => {
  const doc = (path: string) => ({ path, title: path, savedAt: 0, agent: "nouva", from: "Gading, in a chat with Nouva" });
  const collection = (id: string, name: string, archived = false) => ({ id, name, description: "", readers: "everyone", agents: null, about: [], archived, documents: 1, sections: 1 });

  test("a document an agent saved for a collection is a card on Home and a count on Memory, and opens Knowledge", async () => {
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
    let seen = { card: false, badge: "", title: "", href: "" };
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("2 documents wait to be added to House") === true, 3_000, "the documents' card");
      seen = {
        card: true,
        badge: host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/memories"] .badge')?.textContent ?? "",
        title: host.ownerDocument.title,
        href: [...host.querySelectorAll("main a")].find((a) => a.textContent?.includes("documents wait"))?.getAttribute("href") ?? "",
      };
    });
    expect(seen).toEqual({ card: true, badge: "2", title: "(2) Nouride", href: "/dashboard/memories?tab=knowledge" });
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
