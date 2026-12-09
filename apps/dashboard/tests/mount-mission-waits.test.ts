/**
 * The missions that wait for the person: counted on Home, and on Work each said as what it waits for, and a mission at
 * work that asked a question: listed among them, and answered on its page while it works. On Work a question is
 * answered from its card (`mount-work-overview.test.ts` sends one).
 */

import { describe, expect, test } from "bun:test";
import { answer, buttons, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, agentId: "nix", goal: `The work of ${id}.`, status: "waiting", seen: "needs_you", waitKind: "input", checklist: null, answers: [], startedAt: 1, ...extra });
const MISSIONS = [
  row("m_question", { answers: [{ question: "Keep the old sheet?\n\nA) keep it\nB) drop it", at: 1, asked: "wait" }] }),
  row("m_result", { waitKind: "accept" }),
  row("m_limit", { waitKind: "limit" }),
  row("m_stuck", { waitKind: "stuck" }),
  row("m_cut", { waitKind: "unknown_outcome" }),
  row("m_asking", { status: "running", seen: "working", waitKind: null, answers: [{ question: "Mermaid adds 735 KB. Take it?", at: 2, asked: "meanwhile" }] }),
  // None of these waits for the reader. A draft is in the Missions board's backlog, and its chat notice offers Start.
  row("m_draft", { waitKind: "accept", startedAt: null }),
  row("m_working", { status: "running", seen: "working", waitKind: null }),
  row("m_paused", { waitKind: "retry" }),
  row("m_approval", { waitKind: "approval" }),
  row("m_theirs", { changeable: false }),
];
const LINES: Record<string, string> = {
  m_question: "Waiting for your answer: Keep the old sheet? A) keep it B) drop it",
  m_result: "Its result is ready. Accept it or send it back",
  m_limit: "Stopped at a limit. Let it go on or end it",
  m_stuck: "Stuck. See what stopped it",
  m_cut: "Cut off by a restart. Check it, then let it go on",
  m_asking: "Asks, and works on meanwhile: Mermaid adds 735 KB. Take it?",
};
const PAGES = {
  "/automations/waiting": ok({ waiting: [] }),
  "/status": ok({ status: "ready", gateways: [], providers: [], uptimeMs: 1000, orchestrator: "nix", agents: [{ id: "nix", displayName: "Nix", enabled: true, state: "running", provider: "p", model: "m", tools: [], approvals: "careful" }] }),
  "/approvals": ok({ pending: [] }),
  "/missions": ok({ missions: MISSIONS }),
  "/knowledge": ok({ collections: [] }),
};

describe("the missions that wait, as their cards say it", () => {
  /** The card among what waits, by its tag: one at work is also linked from what is moving now. */
  const card = (host: HTMLElement, id: string) => [...host.querySelectorAll<HTMLAnchorElement>(`a[href="/dashboard/missions/${id}"]`)].find((link) => link.textContent?.startsWith("Mission · Nix")) ?? null;
  const says = (host: HTMLElement, id: string, line: string) => {
    const said = card(host, id)?.querySelectorAll("p")[1];
    expect(said?.textContent, id).toBe(line);
    // A question is long: its line breaks anywhere and stops at two, the whole of it on a pointer's rest.
    expect(said?.getAttribute("title"), id).toBe(line);
    expect(said?.querySelector("span")?.className.split(" "), id).toEqual(expect.arrayContaining(["line-clamp-2", "[overflow-wrap:anywhere]"]));
  };
  const NOT_WAITING = ["m_draft", "m_working", "m_paused", "m_approval", "m_theirs"];

  test("Home: each one that waits is counted once, a mission at work that asked among them, none for what does not wait, and none has a card there", async () => {
    // Missions alone wait here: nobody asking to talk, no skill to review.
    answer({ ...PAGES, "/access": ok({ senders: [] }), "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }) });
    await renderPage("/", async (host) => {
      await eventually(() => host.querySelector('[data-home-card="waiting"] [data-count="answers"]') !== null, 3_000, "Home");
      const waiting = host.querySelector<HTMLElement>('[data-home-card="waiting"]')!;
      expect(waiting.querySelector('[data-count="answers"]')?.textContent?.replace(/\s+/g, " ").trim()).toBe(`${Object.keys(LINES).length} answers`);
      expect(waiting.querySelector("[data-asked]")?.textContent).toBe("Nix asked you something");
      for (const id of [...Object.keys(LINES), ...NOT_WAITING]) expect(card(host, id), id).toBeNull();
    });
  });

  test("Work: a question is answered from its card, the mission's own words quoted; every other wait is a card in its own words that opens the mission", async () => {
    answer(PAGES);
    await renderPage("/work", async (host) => {
      const question = (id: string) => host.querySelector<HTMLElement>(`main [data-overview="waiting"] [data-question="${id}"]`);
      await eventually(() => question("m_asking") !== null, 3_000, "Work");
      // The two that ask: one that waits on its question, and one that asked and works on.
      expect(question("m_question")?.querySelector("blockquote")?.textContent).toBe("“Keep the old sheet?\n\nA) keep it\nB) drop it”");
      expect(question("m_asking")?.querySelector("blockquote")?.textContent).toBe("“Mermaid adds 735 KB. Take it?”");
      expect(question("m_asking")?.textContent).toContain("It works on meanwhile.");
      expect(question("m_question")?.textContent).not.toContain("It works on meanwhile.");
      for (const id of ["m_question", "m_asking"]) {
        expect([...question(id)!.querySelectorAll("button")].map((button) => button.textContent?.trim()), id).toEqual(["Answer"]);
        expect(question(id)!.querySelector(`a[href="/dashboard/missions/${id}"]`)?.textContent?.trim(), id).toBe("Open the mission");
        expect(card(host, id), id).toBeNull();
      }
      // The rest wait for something decided on the mission's page.
      for (const id of ["m_result", "m_limit", "m_stuck", "m_cut"]) {
        says(host, id, LINES[id]!);
        expect(question(id), id).toBeNull();
      }
      for (const id of NOT_WAITING) {
        expect(card(host, id), id).toBeNull();
        expect(question(id), id).toBeNull();
      }
    });
  });
});

describe("a mission at work that asked a question, on its page", () => {
  const QUESTION = "Mermaid adds 735 KB for one flowchart. Take it?\n\nA) take it\nB) leave it out";
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  /** Every header's words: the app's own, and the page's with the mission's badge. */
  const headers = (host: HTMLElement) => [...host.querySelectorAll("header")].map((header) => header.textContent ?? "").join(" | ");
  const working = (answers: unknown[]) => ({ "/missions/msn_1": ok({ ...shown, mission: { ...shown.mission, status: "running", seen: "working", waitKind: null, reason: null, told: [], answers } }) });

  test("the question and the box to answer it are there, the answer is sent, and the toast says where it went", async () => {
    answer(working([{ question: QUESTION, at: 1, asked: "meanwhile" }]));
    let sent: { path: string; body: unknown }[] = [];
    let said = "";
    let badge = "";
    let toast = "";
    await renderPage("/missions/msn_1", async (host) => {
      await eventually(() => buttons(host).includes("Answer"), 2_000, "the answer box");
      // The page's own, inside `main`: the shell draws a strip of its own over every page while a save waits for a
      // restart, and one left by another file's save was read here instead.
      said = host.querySelector('main [role="status"]')?.textContent ?? "";
      badge = headers(host);
      const record = recordPosts({ "/missions/msn_1/answer": ok({ mission: { ...shown.mission, status: "running", seen: "working", answers: [{ question: QUESTION, at: 1, asked: "meanwhile", answer: "ya" }] }, said: "Answered. It reads this before its next step.", plain: "Answered. It reads this before its next step." }) });
      type(host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Your answer"]')!, "  ya, masukin  ");
      await enabled(host, "Answer");
      press(host, "Answer");
      await eventually(() => record.posts.length > 0, 2_000, "the answer");
      await eventually(() => document.body.textContent?.includes("It reads this before its next step") === true, 2_000, "the toast");
      toast = document.body.textContent ?? "";
      record.restore();
      sent = record.posts;
    });
    expect(said).toContain("It asked a question and works on meanwhile. Your answer reaches it while it works.");
    expect(said).toContain("Mermaid adds 735 KB for one flowchart. Take it?");
    expect(badge).toContain("Working · asked a question");
    expect(sent).toEqual([{ path: "/missions/msn_1/answer", body: { text: "ya, masukin" } }]);
    expect(toast).toContain("Answered. It reads this before its next step.");
  });

  test("one at work that asked nothing, or whose question is answered, has no such box", async () => {
    for (const answers of [[], [{ question: QUESTION, at: 1, asked: "meanwhile", answer: "ya" }]]) {
      answer(working(answers));
      await renderPage("/missions/msn_1", async (host) => {
        await eventually(() => host.querySelector("h1") !== null, 2_000, "the page");
        expect(host.querySelector('textarea[placeholder="Your answer"]')).toBeNull();
        expect(headers(host)).not.toContain("asked a question");
      });
    }
  });
});

describe("a mission at work that asked a question, in the list of missions", () => {
  const [first] = (WIRE["/missions"] as { missions: Record<string, unknown>[] }).missions;
  const one = (id: string, more: Record<string, unknown>) => ({ ...first, id, status: "running", seen: "working", waitKind: null, reason: null, answers: [], ...more });
  const LISTED = [
    one("msn_waits", { status: "waiting", seen: "needs_you", waitKind: "input", reason: "Which folder?" }),
    one("msn_asks", { answers: [{ question: "Mermaid adds 735 KB. Take it?", at: 2, asked: "meanwhile" }] }),
    one("msn_works", {}),
  ];
  const column = (host: HTMLElement, id: string) => [...host.querySelectorAll<HTMLElement>(`[data-board-column="${id}"] [data-mission]`)].map((card) => card.dataset.mission!);
  const count = (host: HTMLElement, id: string) => host.querySelector(`[data-board-column="${id}"] header`)?.textContent ?? "";

  test("it is in Needs you, counted there as the menu counts it, and drawn once", async () => {
    answer({ "/missions": ok({ missions: LISTED }) });
    const seen = { needs: "", works: "", columns: [] as string[][] };
    await renderPage("/missions", async (host) => {
      await eventually(() => host.querySelectorAll("[data-mission]").length === 3, 3_000, "the missions");
      seen.needs = count(host, "needs");
      seen.works = count(host, "working");
      seen.columns = [column(host, "needs"), column(host, "working")];
    });
    expect(seen).toEqual({ needs: "Needs you2", works: "Working1", columns: [["msn_waits", "msn_asks"], ["msn_works"]] });
  });
});
