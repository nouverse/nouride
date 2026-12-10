/**
 * What an asked agent answered, as a line of its own in the chat (`AskAnswers`): its face and name, closed until opened,
 * then what it was asked and its own words. Through the whole app, on a conversation the daemon hands with
 * `ChatTurn.answers`: one asked and waited for, several asked in one call, one that came back from the background on
 * the turn it woke, and one that could not answer.
 */

import { describe, expect, test } from "bun:test";
import type { AskAnswer, ChatTurn } from "@nouride/wire";
import { answerHeading } from "../src/commons/lib/turn-display.ts";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const transcript = WIRE["/sessions/ses_1/turns"] as { turns: ChatTurn[] } & Record<string, unknown>;
const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const nouva = STATUS.agents[0]!;
/** Nox and Nera beside Nouva, each with its own name and look, as the status read hands them. */
const status = { ...STATUS, agents: [nouva, { ...nouva, id: "nox", displayName: "Nox" }, { ...nouva, id: "nera", displayName: "Nera" }] };

const ANSWER = "It failed at **lint**: an unused import in the router.";
const said = (agentId: string, over: Partial<AskAnswer> = {}): AskAnswer => ({ turnId: `turn_${agentId}`, agentId, task: "Which step of the build failed?", text: ANSWER, status: "done", endedAt: 1_760_000_000_000, ...over });

/** The conversation, its one turn carrying these answers (and, given, a turn before it). */
function conversation(turns: ChatTurn[]) {
  answer({ "/status": { status: 200, body: status }, "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns } } });
}
const asking = (answers: AskAnswer[], over: Partial<ChatTurn> = {}): ChatTurn => ({ ...transcript.turns[0]!, prompt: "why did the build fail?", reply: "Nox found it: an unused import.", answers, ...over });

const lines = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-answer-from]")];
const toggle = (line: HTMLElement) => line.querySelector<HTMLButtonElement>("button[aria-expanded]")!;

describe("an asked agent's answer, in the chat", () => {
  test("closed: its face, 'Answer from' its name, and none of its words; opened: what it was asked and its words", async () => {
    conversation([asking([said("nox")])]);
    const seen = { closed: "", expanded: "", words: true, opened: "", bold: false, face: false, reply: false };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => lines(host).length === 1, 3_000, "the answer's line");
      const line = lines(host)[0]!;
      seen.closed = line.textContent ?? "";
      seen.expanded = toggle(line).getAttribute("aria-expanded") ?? "";
      seen.words = host.textContent?.includes("an unused import in the router") === true;
      seen.face = line.querySelector('button > span[aria-hidden="true"] > span.grid') !== null;
      seen.reply = host.textContent?.includes("Nox found it: an unused import.") === true;
      toggle(line).click();
      await eventually(() => toggle(line).getAttribute("aria-expanded") === "true", 2_000, "opened");
      seen.opened = line.textContent ?? "";
      seen.bold = line.querySelector("strong")?.textContent === "lint";
    });
    expect(seen.closed).toBe("Answer from Nox");
    expect(seen.expanded).toBe("false");
    expect(seen.words).toBe(false);
    expect(seen.face).toBe(true);
    // The asking agent's own answer is drawn as it was, the line beside it.
    expect(seen.reply).toBe(true);
    expect(seen.opened).toContain("Asked: Which step of the build failed?");
    expect(seen.opened).toContain("It failed at lint: an unused import in the router.");
    // Its words are its answer as written, read as Markdown like any answer.
    expect(seen.bold).toBe(true);
  });

  test("what it was asked is folded to its first line, and read whole on a press, at a phone's width too", async () => {
    const brief = "Review the deploy plan for 0.8.64.\n\n- Read docs/deploy.md first.\n- Check the rollback step against the runbook.\n\nAnswer with what would break.";
    conversation([asking([said("nox", { task: brief })])]);
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    const seen = { folded: "", foldedState: "", whole: "", wholeState: "", refolded: "" };
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => lines(host).length === 1, 3_000, "the answer's line");
        const line = lines(host)[0]!;
        toggle(line).click();
        const asked = () => line.querySelector<HTMLElement>("[data-ask-brief]");
        await eventually(() => asked() !== null, 2_000, "the card opened");
        seen.folded = asked()!.textContent ?? "";
        seen.foldedState = asked()!.dataset.askBrief!;
        asked()!.querySelector<HTMLButtonElement>("button")!.click();
        await eventually(() => asked()!.dataset.askBrief === "open", 2_000, "the ask opened");
        seen.whole = asked()!.querySelector("[data-ask-whole]")?.textContent ?? "";
        seen.wholeState = asked()!.querySelector("button")!.getAttribute("aria-expanded") ?? "";
        asked()!.querySelector<HTMLButtonElement>("button")!.click();
        await eventually(() => asked()!.dataset.askBrief === "folded", 2_000, "folded again");
        seen.refolded = asked()!.textContent ?? "";
      });
    } finally {
      dom.happyDOM.setViewport({ width: 1024, height: 768 });
    }
    // Folded: its first line, and nothing of the rest.
    expect([seen.foldedState, seen.folded]).toEqual(["folded", "Asked: Review the deploy plan for 0.8.64."]);
    // Opened: every line of it.
    expect(seen.wholeState).toBe("true");
    for (const part of ["Review the deploy plan for 0.8.64.", "Read docs/deploy.md first.", "Check the rollback step against the runbook.", "Answer with what would break."]) expect(seen.whole).toContain(part);
    expect(seen.refolded).toBe("Asked: Review the deploy plan for 0.8.64.");
  });

  test("several asked in one call: one line each, each opened alone", async () => {
    conversation([asking([said("nox"), said("nera", { text: "The tests passed." })])]);
    const seen = { headings: [] as string[], openedNera: "", noxStillClosed: "" };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => lines(host).length === 2, 3_000, "two lines");
      seen.headings = lines(host).map((line) => line.textContent ?? "");
      toggle(lines(host)[1]!).click();
      await eventually(() => lines(host)[1]!.textContent?.includes("The tests passed.") === true, 2_000, "Nera's opened");
      seen.openedNera = lines(host)[1]!.textContent ?? "";
      seen.noxStillClosed = toggle(lines(host)[0]!).getAttribute("aria-expanded") ?? "";
    });
    expect(seen.headings).toEqual(["Answer from Nox", "Answer from Nera"]);
    expect(seen.openedNera).toContain("The tests passed.");
    expect(seen.noxStillClosed).toBe("false");
  });

  test("one from the background is on the turn it woke, under the daemon's note, and the turn that asked has none", async () => {
    const before = { ...asking([]), id: "turn_0", reply: "Nox is looking; I will tell you." };
    const woke = asking([said("nox")], { id: "turn_9", system: true, prompt: "[System event] nox answered", cause: { via: "job completion", job: "job_1", outcome: "finished", asked: "nox" }, reply: "Nox is back: lint." });
    conversation([before, woke]);
    const seen = { order: [] as string[] };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => lines(host).length === 1, 3_000, "the answer's line");
      const text = host.textContent ?? "";
      seen.order = ["Nox is looking", "nox answered from the background", "Answer from Nox", "Nox is back: lint."].sort((a, b) => text.indexOf(a) - text.indexOf(b));
      expect(text.indexOf("Nox is looking")).toBeGreaterThan(-1);
    });
    expect(seen.order).toEqual(["Nox is looking", "nox answered from the background", "Answer from Nox", "Nox is back: lint."]);
  });

  test("a later word it sent is drawn as its update, on the turn it woke, under the daemon's note", async () => {
    const woke = asking([said("nox", { text: "Correction: the Fokus list does not exist.", update: true })], {
      id: "turn_9",
      system: true,
      prompt: "[System event] an update from nox",
      cause: { via: "ask update", asked: "nox", update: "update_1" },
      reply: "Nox meralat: list Fokus tidak ada.",
    });
    conversation([woke]);
    const seen = { closed: "", text: "" };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => lines(host).length === 1, 3_000, "the update's line");
      seen.closed = lines(host)[0]!.textContent ?? "";
      seen.text = host.textContent ?? "";
    });
    expect(seen.closed).toBe("Update from Nox");
    expect(seen.text).toContain("an update from nox");
    expect(seen.text.indexOf("an update from nox")).toBeLessThan(seen.text.indexOf("Update from Nox"));
  });

  test("one that could not answer says so, and opened, why", async () => {
    conversation([asking([said("nox", { status: "failed", text: "", error: "the model is out of quota" })])]);
    const seen = { closed: "", opened: "" };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => lines(host).length === 1, 3_000, "the line");
      seen.closed = lines(host)[0]!.textContent ?? "";
      toggle(lines(host)[0]!).click();
      await eventually(() => lines(host)[0]!.textContent?.includes("out of quota") === true, 2_000, "why");
      seen.opened = lines(host)[0]!.textContent ?? "";
    });
    expect(seen.closed).toBe("Nox could not answer");
    expect(seen.opened).toContain("the model is out of quota");
  });

  test("on a turn still at work, as soon as the answer is back, before the turn's own answer", async () => {
    const live = WIRE["/sessions/ses_1/live"] as { turn: ChatTurn } & Record<string, unknown>;
    answer({ "/status": { status: 200, body: status }, "/sessions/ses_1/live": { status: 200, body: { ...live, turn: { ...live.turn, answers: [said("nox")] } } } });
    const seen = { closed: "" };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => lines(host).length === 1, 3_000, "the line on the turn at work");
      seen.closed = lines(host)[0]!.textContent ?? "";
    });
    expect(seen.closed).toBe("Answer from Nox");
  });

  test("a turn that asked nobody, and one from a daemon older than the field, draw no line", async () => {
    conversation([{ ...transcript.turns[0]! }, asking([])]);
    const seen = { lines: -1 };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.textContent?.includes("Nox found it") === true, 3_000, "the turns");
      seen.lines = lines(host).length;
    });
    expect(seen.lines).toBe(0);
  });
});

test("the words around the name, by how its turn ended", () => {
  expect(answerHeading("done")).toEqual({ before: "Answer from ", after: "" });
  expect(answerHeading("failed")).toEqual({ before: "", after: " could not answer" });
  expect(answerHeading("cancelled")).toEqual({ before: "", after: " was stopped before it answered" });
  expect(answerHeading("interrupted")).toEqual({ before: "", after: " was cut off by a restart" });
  // A later word is an update, however the turn that sent it ended.
  expect(answerHeading("done", true)).toEqual({ before: "Update from ", after: "" });
  expect(answerHeading("failed", true)).toEqual({ before: "Update from ", after: "" });
});
