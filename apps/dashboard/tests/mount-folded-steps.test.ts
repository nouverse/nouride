/**
 * A chat's answer carries how many steps each turn took and not the steps themselves (`ChatTurn.folded`): they are read
 * as somebody opens the list, with the record under it, in one request for both (`components/turns/Steps.tsx`).
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import type { ChatTurn, TurnRecordDetail, TurnStep } from "@nouride/wire";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { framed, shows } from "./message-harness.ts";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { chatPages, exchange, ok } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const lent = borrowedGlobals();

/** What is asked for of a turn's record, and the test's own word on how each is answered. */
let asked: { turn: string; answer: (body: unknown, status?: number) => void }[] = [];
beforeEach(() => {
  asked = [];
  const near = globalThis.fetch;
  lent.borrow({
    fetch: (input: unknown, init?: RequestInit) => {
      const turn = /^\/api\/control\/turns\/([^/]+)$/.exec(new URL(String(input), "http://localhost").pathname)?.[1];
      if (!turn) return near(input as RequestInfo, init);
      return new Promise<Response>((resolve) => asked.push({ turn, answer: (said, status = 200) => resolve(Response.json(said, { status })) }));
    },
  });
});
afterEach(() => lent.giveBack());

const STEPS: TurnStep[] = [
  { seq: 1, at: 1, kind: "tool", callId: "c1", name: "exec", text: "exec: bun run build", ms: 0 },
  { seq: 2, at: 2, kind: "tool_done", callId: "c1", name: "exec", text: "exec ok", ms: 41_000 },
  { seq: 3, at: 3, kind: "tool", callId: "c2", name: "read", text: "read: notes/plan.md", ms: 0 },
  { seq: 4, at: 4, kind: "tool_done", callId: "c2", name: "read", text: "read ok", ms: 900 },
  { seq: 5, at: 5, kind: "waiting", callId: "c3", name: "exec", text: "exec: bun run deploy", ms: 0 },
];
const recordOf = (turn: ChatTurn, steps = STEPS): TurnRecordDetail => ({
  turn: { id: turn.id, agentId: turn.agentId, status: "done", prompt: turn.prompt, reply: turn.reply },
  calls: [{ at: 5, agentId: turn.agentId, model: "gemini-3.8-flash", inputTokens: 90_000, outputTokens: 2_000, stopReason: "stop" }],
  steps,
});
const built = exchange("built", "build it", "<think>First the build, then the plan.</think>It is built.", { folded: 3, toolCalls: 2, durationMs: 42_000 });

const pillOf = (root: ParentNode | null, words: RegExp) => [...(root?.querySelectorAll<HTMLElement>("button") ?? [])].find((one) => words.test(one.textContent ?? ""));
const listOf = (root: ParentNode | null) => root?.querySelector<HTMLElement>("[data-steps]") ?? null;
const isAsked = (times: number) => eventually(() => asked.length === times, 2_000, `asked ${times} times, not ${asked.length}`);

test("the pill says how many steps a turn took, and they are read as its list is opened, with the record, once", async () => {
  answer(chatPages({ turns: [built] }));
  await renderPage("/chat/ses_1", async (host) => {
    await shows(host, "built");
    const turn = framed(host, "built")!;
    const pill = pillOf(turn, /3 steps/)!;
    expect([pill.textContent, asked.length]).toEqual(["✓3 steps·42s", 0]);
    pill.click();
    await isAsked(1);
    await eventually(() => listOf(turn)?.dataset.steps === "reading", 2_000, "said that they are being read");
    // One line says so for the list and for the record under it.
    expect([listOf(turn)!.textContent, turn.querySelectorAll(".animate-spin")]).toMatchObject(["Reading its steps", { length: 1 }]);
    asked[0]!.answer(recordOf(built));
    await eventually(() => turn.textContent!.includes("bun run build"), 2_000, "the steps");
    expect([listOf(turn), turn.textContent!.includes("notes/plan.md"), turn.textContent!.includes("First the build, then the plan."), turn.textContent!.includes("90,000 in")]).toEqual([null, true, true, true]);
    pill.click();
    await eventually(() => !turn.textContent!.includes("bun run build"), 2_000, "closed");
    pill.click();
    await eventually(() => turn.textContent!.includes("bun run build"), 2_000, "opened again, with no waiting");
    expect(asked.map((one) => one.turn)).toEqual(["built"]);
  });
});

test("steps that could not be read say so, and are read when asked again", async () => {
  answer(chatPages({ turns: [built] }));
  await renderPage("/chat/ses_1", async (host) => {
    await shows(host, "built");
    const turn = framed(host, "built")!;
    pillOf(turn, /3 steps/)!.click();
    await isAsked(1);
    asked[0]!.answer({ error: "no" }, 500);
    await eventually(() => listOf(turn)?.dataset.steps === "failed", 2_000, "said that they could not be");
    expect(listOf(turn)!.textContent).toBe("These steps could not be read.Try again");
    pillOf(listOf(turn), /^Try again$/)!.click();
    await isAsked(2);
    asked[1]!.answer(recordOf(built));
    await eventually(() => turn.textContent!.includes("bun run build"), 2_000, "the steps");
  });
});

test("a turn that took none says none, and one whose calls alone were counted says those", async () => {
  const quick = exchange("quick", "what time is it?", "Nine.", { folded: 0, durationMs: 4_000 });
  const old = exchange("old", "and before?", "Eight.", { folded: 0, toolCalls: 3, durationMs: 4_000 });
  answer(chatPages({ turns: [old, quick] }));
  await renderPage("/chat/ses_1", async (host) => {
    await shows(host, "old", "quick");
    const pill = (id: string) => pillOf(framed(host, id), /^✓/)!;
    expect([pill("quick").textContent, pill("old").textContent]).toEqual(["✓4s", "✓3 steps·4s"]);
    pill("quick").click();
    await isAsked(1);
    asked[0]!.answer(recordOf(quick, []));
    await eventually(() => framed(host, "quick")!.textContent!.includes("90,000 in"), 2_000, "what it cost, which is all there is to read of it");
    expect(listOf(framed(host, "quick"))).toBeNull();
  });
});

test("what a turn sent with its steps in it is drawn from those", async () => {
  answer(chatPages({ turns: [exchange("whole", "build it", "It is built.", { steps: STEPS, toolCalls: 2 })] }));
  await renderPage("/chat/ses_1", async (host) => {
    await shows(host, "whole");
    const turn = framed(host, "whole")!;
    pillOf(turn, /3 steps/)!.click();
    await eventually(() => turn.textContent!.includes("bun run build"), 2_000, "the steps, before any answer");
    expect(listOf(turn)).toBeNull();
  });
});

test("a mission's turn has its steps read the same way", async () => {
  const { sessionId } = WIRE["/missions/msn_1"] as { sessionId: string };
  const whole = chatPages({ turns: [{ ...built, sessionId }] })["/sessions/ses_1/turns"]!;
  answer({ [`/sessions/${sessionId}/turns`]: whole, [`/sessions/${sessionId}/live`]: ok({ turn: null, jobs: [] }) });
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => pillOf(host.querySelector("[data-turns]"), /3 steps/) !== undefined, 4_000, "its turn");
    pillOf(host.querySelector("[data-turns]"), /3 steps/)!.click();
    await isAsked(1);
    asked[0]!.answer(recordOf(built));
    await eventually(() => host.textContent!.includes("bun run build"), 2_000, "the steps");
  });
});
