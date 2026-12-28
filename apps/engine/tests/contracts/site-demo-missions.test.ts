/**
 * The Missions page's demo: the night it lets a reader drag through is a night a mission can have.
 *
 * What the chat is sent and how the board has it are the product's words, kept once more because the page is static. So
 * the engine's own cards and the dashboard's own board write them here for a mission in each state, and they are held
 * to be the same, in both languages.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { buttonsFor } from "@/modules/missions/actions.ts";
import { askCard, type Card, cardText, doneCard, draftCard, pressedCard, startedCard } from "@/modules/missions/cards.ts";
import { progressNotice } from "@/modules/missions/notices.ts";
import { optionButtons, optionsOf, questionAlone, withOptions } from "@/modules/missions/options.ts";
import { ProgressLines } from "@/modules/missions/progress-line.ts";
import { openLink } from "@/modules/missions/telling.ts";
import { leavePage, type Locale, openPage, ROOT, site, wordsOf } from "./site-demo/page.ts";

type Name = "asked" | "draft" | "started" | "working" | "asks" | "restart" | "answered" | "failed" | "reviewed" | "done";
type Moment = { name: Name; at: string; sign: string; column: string; badge: string; done: number };
type Words = { ask: string; gist: string; question: string; options: string[]; own: string[]; moments: Record<Name, string>; you: string };
type Message = { text: string; buttons?: { press: string; label: string }[] };
const demo = await site<{
  CHECKS: string[];
  COLUMNS: string[];
  ID: string;
  MOMENTS: Moment[];
  STEPS: string[];
  SUMMARY: string[];
  TITLE: string;
  chatAt: (at: number, picked: number, words: Words) => Message[];
  chatMarkup: (at: number, picked: number, words: Words) => string;
  checksAt: (name: Name) => string[];
  indexOf: (name: Name) => number;
  lineOf: (moment: Moment, words: Words) => [string, string] | null;
  openMissions: (root: unknown) => void;
  pageMarkup: (at: number, words: Words) => string;
}>("demos/missions.mjs");
const { CHECKS, MOMENTS, STEPS, SUMMARY, TITLE, indexOf } = demo;
const { PERSON } = await site<{ PERSON: string }>("demos/approvals.mjs");
const LOCALES: Locale[] = ["en", "id"];
/** The dashboard's board. By its path, since its own imports are the dashboard's and not the engine's. */
type View = Record<string, unknown>;
const board = (await import(join(ROOT, "apps/dashboard/src/modules/missions/lib/board.ts"))) as {
  COLUMNS: { id: string; label: string }[];
  columnOf: (view: View) => string;
  badgeOf: (view: View) => string;
  cardLine: (view: View) => { label: string; text: string } | null;
};

/** A mission as the engine keeps it, as far as its notices read it. */
const missionOf = (words: Words, summary = "") => ({ id: `${demo.ID}0123456789`, title: TITLE, goal: "", gist: words.gist, agentId: "nouva", byAgent: "nouva", byApp: null, checks: CHECKS, summary, reviewed: true, reason: null, workdir: "/srv/site", branch: null });
/** A card as the chat gets it, where the chat draws its buttons. */
const sent = (card: Card) => cardText(card, card.answer?.(true) ?? "");
/** What is under every card: the way to its page. */
const OPEN = openLink("https://box.example").map(({ label }) => label);

describe("what the chat is sent", () => {
  /** The lines that say how far it is, at each moment, as the engine's own sender leaves them in a chat that can edit. */
  async function progressAt(): Promise<Record<string, string[]>> {
    const chat: string[] = [];
    const ends = { send: async (_: object, text: string) => String(chat.push(text) - 1), edit: async (_: object, id: string, text: string) => ((chat[Number(id)] = text), true) };
    let lines = new ProgressLines(ends);
    let told = 0;
    const by: Record<string, string[]> = {};
    for (const { name, done } of MOMENTS) {
      if (done > told) await lines.say(demo.ID, { gatewayId: "telegram", chatId: "1" }, progressNotice({ id: demo.ID, title: TITLE }, { steps: STEPS.map((text, i) => ({ text, state: i < done ? "done" : "pending" })) } as Parameters<typeof progressNotice>[1]));
      told = done;
      // What it had sent is kept in memory.
      if (name === "restart") lines = new ProgressLines(ends);
      by[name] = [...chat];
    }
    return by;
  }

  test("how far it is, is one line written over, and a new one after the restart", async () => {
    const words = await wordsOf<Words>("missions", "en");
    const by = await progressAt();
    for (const { name } of MOMENTS) expect([name, demo.chatAt(indexOf(name), 0, words).map(({ text }) => text).filter((text) => text.startsWith("…"))]).toEqual([name, by[name]!]);
    expect(["started", "working", "asks", "restart", "answered", "failed", "done"].map((name) => by[name]!.map((line) => Number(/(\d) of 5/.exec(line)![1])))).toEqual([[], [2], [3], [4], [4], [4, 5], [4, 5]]);
  });

  test("each card is the engine's, in both languages and with either answer", async () => {
    for (const locale of LOCALES) {
      const words = await wordsOf<Words>("missions", locale);
      const question = withOptions(words.question, words.options);
      const asked = { question, options: words.options, at: 0 };
      const mission = missionOf(words);
      // Pressed, the draft's card says so.
      const draft = cardText(pressedCard(mission, "▶", `Started by ${PERSON}`));
      const started = sent(startedCard(mission, { stronger: false }, null, false));
      // Among them the lines that say how far it is, which the test above has.
      const texts = (at: number, picked = 0) => demo.chatAt(at, picked, words).map(({ text }) => (text.startsWith("…") ? "…" : text));
      const under = (at: number) => demo.chatAt(at, 0, words).map(({ buttons }) => buttons?.map(({ label }) => label) ?? []);
      expect(texts(indexOf("draft"))).toEqual([sent(draftCard(mission, (id) => id))]);
      expect(under(indexOf("draft"))).toEqual([[...buttonsFor({ id: mission.id, status: "waiting", waitKind: "accept", answers: [], startedAt: null })!.map(({ label }) => label), ...OPEN]]);
      expect(texts(indexOf("asks"))).toEqual([draft, started, "…", sent(askCard(mission, question, true))]);
      expect(under(indexOf("asks"))).toEqual([OPEN, OPEN, [], [...optionButtons(mission.id, optionsOf(asked), asked).map(({ label }) => label), ...OPEN]]);
      for (const picked of [0, 1]) {
        const answered = cardText(pressedCard(mission, "❓", `Answered by ${PERSON}: ${words.options[picked]}`, questionAlone(asked)));
        const done = sent(doneCard(missionOf(words, SUMMARY[picked]), false, { files: [], goes: "" }));
        expect(texts(indexOf("done"), picked)).toEqual([draft, started, "…", answered, "…", done, words.own[picked]!]);
      }
    }
  });

  test("it hears nothing of a restart, a failed check or the reviewer", async () => {
    const words = await wordsOf<Words>("missions", "en");
    const count = (name: Name) => demo.chatAt(indexOf(name), 0, words).filter(({ text }) => !text.startsWith("…")).length;
    expect([count("asked"), count("restart") - count("asks"), count("reviewed") - count("answered")]).toEqual([0, 0, 0]);
  });
});

describe("how it stands on the dashboard", () => {
  /** The mission's state at each moment, as the daemon would answer it. */
  const stateAt = ({ name, done }: Moment, words: Words): View => {
    const base = { checks: CHECKS, reviewOn: true, answers: [], startedAt: 1, waitKind: null, seen: "working", status: "running", checklist: { done, total: STEPS.length, active: STEPS[done] ?? null } };
    const open = { answers: [{ question: withOptions(words.question, words.options), options: words.options, at: 0, asked: "meanwhile" }] };
    const states: Partial<Record<Name, View>> = {
      draft: { status: "waiting", waitKind: "accept", startedAt: null, seen: "needs_you" },
      started: { checklist: null },
      asks: open,
      restart: open,
      reviewed: { status: "checking" },
      done: { status: "done", seen: "done" },
    };
    return { ...base, ...states[name] };
  };

  test("its column, its badge and its line are the board's own at every moment", async () => {
    expect(demo.COLUMNS).toEqual(board.COLUMNS.map(({ label }) => label));
    for (const locale of LOCALES) {
      const words = await wordsOf<Words>("missions", locale);
      for (const moment of MOMENTS.slice(1)) {
        const view = stateAt(moment, words);
        const line = board.cardLine(view);
        const column = board.COLUMNS.find(({ id }) => id === board.columnOf(view))!.label;
        expect([moment.name, moment.column, moment.badge, demo.lineOf(moment, words)]).toEqual([moment.name, column, board.badgeOf(view), line && [line.label, line.text]]);
      }
    }
  });

  test("the night goes one way: later each time, no step undone, and signed off only once every check passed", () => {
    const minutes = MOMENTS.map(({ at }) => (Number(at.slice(0, 2)) * 60 + Number(at.slice(3)) + 12 * 60) % (24 * 60));
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
    expect(MOMENTS.map(({ done }) => done)).toEqual([...MOMENTS.map(({ done }) => done)].sort((a, b) => a - b));
    expect(MOMENTS.map(({ name }) => demo.checksAt(name).filter((state) => state === "yes").length)).toEqual([0, 0, 0, 0, 0, 0, 0, 2, 3, 3]);
    expect(demo.checksAt("failed")).toHaveLength(CHECKS.length);
  });
});

describe("the demo on its page", () => {
  afterEach(leavePage);
  async function page(at = 0) {
    const words = await wordsOf<Words>("missions", "en");
    const body = `<input type="range" min="0" max="${MOMENTS.length - 1}" value="${at}" data-time><span data-knob></span><button data-back></button><b data-clock></b><span data-tells></span><button data-on></button>
      <ol data-chat tabindex="0">${demo.chatMarkup(0, 0, words)}</ol><div data-page tabindex="-1">${demo.pageMarkup(0, words)}</div>`;
    const on = await openPage("missions", body, { words });
    demo.openMissions(on.root);
    const time = on.find("[data-time]");
    return {
      ...on,
      words,
      now: () => MOMENTS[Number(time.value)]!.name,
      drag: (name: Name) => on.set(time, { value: String(indexOf(name)) }, "input"),
      press: (found: string) => on.find(found).click(),
      badge: () => on.root.querySelector(".demo-badge")?.textContent ?? "",
      focused: () => on.window.document.activeElement,
      said: () => on.all("[data-chat] .demo-said").map((one) => one.textContent),
    };
  }

  test("started from the chat or from its page, answered from the chat, and through to the end", async () => {
    const at = await page();
    expect([at.now(), at.badge(), at.find("[data-back]").getAttribute("aria-disabled")]).toEqual(["asked", "", "true"]);
    at.press("[data-back]");
    at.press("[data-on]");
    expect([at.now(), at.badge()]).toEqual(["draft", "Draft"]);
    // Dropped, there is no draft any more; what moves the night on makes it again.
    at.press('[data-chat] [data-press="drop"]');
    expect([at.now(), at.badge(), at.said().length, at.focused() === at.find("[data-on]")]).toEqual(["asked", "", 1, true]);
    at.press("[data-on]");
    // Open page leads to the page, where it can be started too.
    at.press('[data-press="open"]');
    expect(at.focused()).toBe(at.find("[data-page]"));
    for (const where of ["[data-page]", "[data-chat]"]) {
      at.drag("draft");
      at.press(`${where} [data-press="start"]`);
      expect([at.now(), at.focused() === at.find("[data-on]"), at.said()[1]!]).toEqual(["started", true, expect.stringContaining("Started by Mira")]);
    }
    at.drag("asks");
    at.press('[data-press="pick-1"]');
    expect([at.now(), at.said().at(-1)!.includes("Answered by Mira: The older one")]).toEqual(["answered", true]);
    for (const step of ["failed", "reviewed"]) {
      at.press("[data-on]");
      expect([at.now(), at.cheers()]).toEqual([step as Name, 0]);
    }
    at.press("[data-on]");
    expect([at.now(), at.said().at(-1), at.cheers()]).toEqual(["done", at.words.own[1]!.replaceAll("`", ""), 1]);
    // Past the end there is nothing.
    at.press("[data-on]");
    expect([at.now(), at.find("[data-on]").getAttribute("aria-disabled")]).toEqual(["done", "true"]);
    expect(at.find("[data-time]").getAttribute("aria-valuetext")).toStartWith("07:15, Done.");
  });

  test("the slider says each moment itself, and a press is said beside it", async () => {
    const at = await page();
    at.drag("failed");
    expect(at.find("[data-time]").getAttribute("aria-valuetext")).toBe(`06:50, Working. ${at.words.moments.failed}`);
    expect([at.find("[data-live]").textContent, at.find("[data-clock]").textContent]).toEqual(["", "06:50"]);
    at.press("[data-back]");
    expect(at.find("[data-live]").textContent).toBe(`06:30, Working. ${at.words.moments.answered}`);
  });

  test("a page come back to is where its slider was", async () => {
    const at = await page(indexOf("working"));
    expect([at.badge(), at.said().length, at.cheers()]).toEqual(["Working", 4, 0]);
  });

  test("how each step and check stands is said, not only drawn", async () => {
    const at = await page(indexOf("failed"));
    const lines = at.all('[data-page] li[data-state]:not([data-state=""])').map((line) => line.textContent);
    expect(lines.slice(-3)).toEqual(["Done: bun test", "Done: bun run count-posts 48", "Failed: bun run old-addresses"]);
    expect(lines.slice(0, STEPS.length)).toEqual(STEPS.map((step) => `Done: ${step}`));
  });
});
