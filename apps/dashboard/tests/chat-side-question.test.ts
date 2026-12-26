/**
 * `/btw` sent while the agent works, as the conversation hook reads it.
 *
 * Reported from the dashboard: the running turn went from the screen at once and the question was drawn as an ordinary
 * exchange where it had been. The daemon records the answer as a finished turn that starts after the running one and
 * keeps the live read on the turn at work (`live-side-question.test.ts`, engine), naming the finished one as `newer`.
 * What is left here is the page: the turn at work stays what is drawn live and what Stop reaches, the answer is read
 * from the history beside it, and the question sent is not drawn twice or held while the agent works.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ChatTurn, LiveTurn, TurnStep } from "@nouride/wire";
import { json, useConversationHook, type View } from "./conversation-hook.ts";
import { eventually } from "./wait.ts";

const mount = useConversationHook();

const STEPS: TurnStep[] = [
  { seq: 1, at: 1_100, kind: "reasoning", text: "checking the build", ms: 100 },
  { seq: 2, at: 1_200, kind: "tool", text: "exec bun test", ms: 100, callId: "c1", name: "exec" },
];

const running: ChatTurn = { id: "turn_1", agentId: "ren", chatId: "dev-1", sessionId: "s1", status: "running", prompt: "build the release", reply: "Building it now.", toolCalls: 1, startedAt: 1_000, steps: STEPS };
/** What the daemon writes for the side question: a finished record with no model in it, started after the running turn. */
const aside: ChatTurn = { id: "turn_2", agentId: "ren", chatId: "dev-1", sessionId: "s1", status: "done", prompt: "/btw how long is left?", reply: "btw: about ten minutes", toolCalls: 0, startedAt: 1_500, endedAt: 1_500, messageId: "m2", steps: [] };

interface FakeDaemon {
  /** Whether the side question's answer has been written. */
  answered: boolean;
  stops: number;
}

function serve(daemon: FakeDaemon): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/chat/send")) return json({ sessionId: "s1", chatId: "dev-1", messageId: "m2", agentId: "ren", text: "/btw how long is left?" });
    if (url.pathname.endsWith("/stop") && init?.method === "POST") {
      daemon.stops += 1;
      return json({ stopped: 1 });
    }
    if (url.pathname.endsWith("/sessions/s1/live")) {
      const after = Number(url.searchParams.get("after") ?? 0);
      const same = url.searchParams.get("turn") === running.id;
      const steps = same ? STEPS.filter((step) => step.seq > after) : STEPS;
      const turn = { ...running, steps, cursor: STEPS[STEPS.length - 1]!.seq } satisfies LiveTurn;
      return json({ turn, jobs: [], ...(daemon.answered ? { newer: aside.id } : {}) });
    }
    if (url.pathname.endsWith("/sessions/s1/turns")) {
      const session = { id: "s1", agentId: "ren", chatId: "dev-1", gatewayId: "local:dev", updatedAt: 1, writable: true };
      return json({ session, earlier: [], turns: daemon.answered ? [aside] : [], events: [], messages: [] });
    }
    return json({});
  }) as typeof fetch;
}

describe("a side question sent while a turn runs", () => {
  test("the turn keeps its place, and the question and its answer come from the history beside it, once", async () => {
    const daemon: FakeDaemon = { answered: false, stops: 0 };
    serve(daemon);
    const view = await mount();
    try {
      await eventually(() => view.latest()?.liveTurns[0]?.id === "turn_1", 2_000, "the turn at work");

      view.latest()!.send("/btw how long is left?");
      await eventually(() => view.waits()[0] === "/btw how long is left?", 1_000, "the question as sent");
      daemon.answered = true;

      // The answer is read from the history, and the question sent is that record now: not drawn a second time.
      await eventually(() => Boolean(view.latest()?.turns.some((turn) => turn.id === "turn_2")), 3_000, "the answer in the history");
      await eventually(() => view.waits().length === 0, 1_000, "the placeholder gone");

      // The turn at work is as it was: live, running, every step, still what Stop is for.
      const shown = view.latest()!;
      expect(shown.liveTurns.map((turn) => turn.id)).toEqual(["turn_1"]);
      expect(shown.liveTurns[0]!.status).toBe("running");
      expect(shown.liveTurns[0]!.steps.map((step) => step.text)).toEqual(["checking the build", "exec bun test"]);
      expect(shown.busy).toBe(true);
      expect(shown.turns.map((turn) => turn.id)).toEqual(["turn_2"]);
      expect(shown.error).toBeNull();

      shown.stop();
      await eventually(() => daemon.stops === 1, 1_000, "Stop sent for the conversation");
    } finally {
      view.unmount();
    }
  });
});

describe("a side question whose answer takes longer than the wait for a turn to start", () => {
  // The page waits half a minute for a sent message to start a turn, then says none did. A side question's answer is a
  // turn only once it is written, up to a minute on: reported as "no agent started" half a minute into an answer that
  // then came. The daemon says one is in flight (`aside`). The half minutes are not waited here: the clock is moved.
  interface Slow {
    /** The turn that was at work when the question was sent: still running, ended, or there was none. */
    main: "running" | "done" | "none";
    /** The daemon is answering the side question. */
    aside: boolean;
    /** Its answer is written. */
    answered: boolean;
    /** Live reads asked for: one is asked once the one before is taken in, so two more means one more was read. */
    lives: number;
  }
  const ended: ChatTurn = { ...running, status: "done", reply: "Built.", endedAt: 1_400 };
  const clock = Date.now;
  let moved = 0;
  beforeEach(() => {
    moved = 0;
    Date.now = () => clock() + moved;
  });
  afterEach(() => {
    Date.now = clock;
  });

  function serveSlow(daemon: Slow): void {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname.endsWith("/chat/send")) return json({ sessionId: "s1", chatId: "dev-1", messageId: "m2", agentId: "ren", text: "/btw how long is left?" });
      if (url.pathname.endsWith("/sessions/s1/live")) {
        daemon.lives += 1;
        const here = { jobs: [], ...(daemon.aside ? { aside: true } : {}) };
        // As the daemon reads it: the turn at work, or the newest one, which the written answer is.
        if (daemon.main === "running") return json({ ...here, turn: { ...running, steps: [], cursor: 2 } satisfies LiveTurn, ...(daemon.answered ? { newer: aside.id } : {}) });
        if (daemon.answered) return json({ ...here, turn: { ...aside, cursor: 0 } satisfies LiveTurn });
        return json({ ...here, turn: daemon.main === "done" ? ({ ...ended, steps: [], cursor: 2 } satisfies LiveTurn) : null });
      }
      if (url.pathname.endsWith("/sessions/s1/turns")) {
        const session = { id: "s1", agentId: "ren", chatId: "dev-1", gatewayId: "local:dev", updatedAt: 1, writable: true };
        return json({ session, earlier: [], turns: [...(daemon.main === "done" ? [ended] : []), ...(daemon.answered ? [aside] : [])], events: [], messages: [] });
      }
      return json({});
    }) as typeof fetch;
  }
  /** The page has taken in `more` live reads since now. */
  const read = async (daemon: Slow, more = 2) => {
    const from = daemon.lives;
    await eventually(() => daemon.lives >= from + more + 1, 4_000, `${more} more live reads`);
  };
  const said = (view: View) => view.latest()?.error?.message ?? null;

  test("the turn at work ended and the answer is still on its way: the page waits on, however long, and the answer takes the question's place", async () => {
    const daemon: Slow = { main: "running", aside: false, answered: false, lives: 0 };
    serveSlow(daemon);
    const view = await mount();
    try {
      await eventually(() => view.latest()?.liveTurns[0]?.id === "turn_1", 2_000, "the turn at work");
      view.latest()!.send("/btw how long is left?");
      await eventually(() => view.waits()[0] === "/btw how long is left?", 1_000, "the question as sent");
      daemon.aside = true;
      daemon.main = "done";
      await eventually(() => view.latest()?.busy === true && view.latest()?.liveTurns[0]?.status !== "running", 3_000, "the turn ended, the question still held");
      // Past the half minute, and past it again: no turn runs and none is recorded for the question.
      for (const _ of [1, 2]) {
        moved += 31_000;
        await read(daemon);
        expect(said(view)).toBeNull();
        expect(view.waits()).toEqual(["/btw how long is left?"]);
      }
      daemon.answered = true;
      daemon.aside = false;
      await eventually(() => view.waits().length === 0 && Boolean(view.latest()?.turns.some((turn) => turn.id === "turn_2")), 3_000, "the answer in the question's place");
      expect(said(view)).toBeNull();
    } finally {
      view.unmount();
    }
  }, 20_000);

  test("asked with nothing running: the same, though no turn was ever at work", async () => {
    const daemon: Slow = { main: "none", aside: true, answered: false, lives: 0 };
    serveSlow(daemon);
    const view = await mount();
    try {
      await eventually(() => daemon.lives > 0, 2_000, "the first live read");
      view.latest()!.send("/btw how long is left?");
      await eventually(() => view.waits()[0] === "/btw how long is left?", 1_000, "the question as sent");
      moved += 31_000;
      await read(daemon);
      expect(said(view)).toBeNull();
      daemon.answered = true;
      daemon.aside = false;
      await eventually(() => view.waits().length === 0, 3_000, "the placeholder gone");
      expect(said(view)).toBeNull();
    } finally {
      view.unmount();
    }
  }, 20_000);

  test("with none in flight and no turn the page still says nothing started; and one that was in flight and left no turn is said half a minute after it stopped", async () => {
    const daemon: Slow = { main: "none", aside: false, answered: false, lives: 0 };
    serveSlow(daemon);
    const view = await mount();
    try {
      await eventually(() => daemon.lives > 0, 2_000, "the first live read");
      view.latest()!.send("/btw how long is left?");
      await eventually(() => view.waits()[0] === "/btw how long is left?", 1_000, "the question as sent");
      await read(daemon);
      expect(said(view)).toBeNull();
      moved += 31_000;
      await eventually(() => said(view) !== null, 3_000, "the notice");
      expect(said(view)).toContain("no agent started on it");
      expect(view.waits()).toEqual([]);

      // Sent again, and taken this time: in flight past the half minute, then gone with nothing written.
      daemon.aside = true;
      view.latest()!.send("/btw how long is left?");
      await eventually(() => view.waits()[0] === "/btw how long is left?" && said(view) === null, 1_000, "the question as sent again");
      moved += 31_000;
      await read(daemon);
      expect(said(view)).toBeNull();
      daemon.aside = false;
      await read(daemon);
      // The wait began again when it was last said in flight: not out yet.
      expect(said(view)).toBeNull();
      moved += 31_000;
      await eventually(() => said(view) !== null, 3_000, "the notice, half a minute after it stopped");
      expect(said(view)).toContain("no agent started on it");
    } finally {
      view.unmount();
    }
  }, 20_000);
});
