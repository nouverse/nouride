/**
 * A message sent while the agent works, as the conversation hook polls for it.
 *
 * Reported from the dashboard: the agent read the message, and the page showed nothing of it but a step quoting
 * its first 120 characters. The daemon now draws it on the running turn's record before the send returns, so what
 * is left here is asking soon enough to see it — and folding the turn into the history when the message, never
 * read, starts the next one between two polls.
 */

import { describe, expect, test } from "bun:test";
import type { ChatTurn, LiveTurn, TurnStep } from "@nouride/wire";
import { saidWhileWorking } from "@/commons/lib/steps";
import { json, useConversationHook } from "./conversation-hook.ts";
import { eventually, sleep } from "./wait.ts";

const mount = useConversationHook();

const ACK = "↪ Got it, I'll read that before my next step.";

function turnOf(id: string, prompt: string, steps: TurnStep[], status: ChatTurn["status"] = "running"): ChatTurn {
  return { id, agentId: "ren", chatId: "dev-1", sessionId: "s1", status, prompt, reply: "", toolCalls: 1, startedAt: 1_000, steps };
}

interface FakeDaemon {
  /** The session's newest turn, read when a poll arrives — as the daemon reads it. */
  live: () => ChatTurn | null;
  /** The transcript's turns. */
  recorded: () => ChatTurn[];
  /** Called before the send answers: the daemon draws a steer on the turn before it returns. */
  onSend?: () => void;
  liveMs: number;
  sendMs: number;
  liveCalls: number;
}

/** The three routes the hook calls, with the per-turn cursor the live route keeps. */
function serve(daemon: FakeDaemon): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/chat/send")) {
      await sleep(daemon.sendMs);
      daemon.onSend?.();
      return json({ sessionId: "s1", chatId: "dev-1", messageId: "m2", agentId: "ren", text: "" });
    }
    if (url.pathname.endsWith("/sessions/s1/live")) {
      daemon.liveCalls += 1;
      const turn = daemon.live();
      const after = Number(url.searchParams.get("after") ?? 0);
      const steps = turn && url.searchParams.get("turn") === turn.id ? turn.steps.filter((step) => step.seq > after) : (turn?.steps ?? []);
      const body = { turn: turn ? ({ ...turn, steps, cursor: steps.length ? steps[steps.length - 1]!.seq : after } satisfies LiveTurn) : null, jobs: [] };
      await sleep(daemon.liveMs);
      return json(body);
    }
    if (url.pathname.endsWith("/sessions/s1/turns")) {
      const session = { id: "s1", agentId: "ren", chatId: "dev-1", gatewayId: "local:dev", updatedAt: 1, writable: true };
      return json({ session, earlier: [], turns: daemon.recorded(), events: [], messages: [] });
    }
    return json({});
  }) as typeof fetch;
}

/**
 * From here on, no poll of the page's own schedule: a timer as long as its shortest interval is never reached. What is
 * asked after that was asked at once. Timed by the clock instead, a machine busy with other work was late for both.
 */
function withoutSchedule(): () => void {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((body: () => void, ms?: number) => real((ms ?? 0) >= 400 ? () => {} : body, ms)) as typeof setTimeout;
  return () => {
    globalThis.setTimeout = real;
  };
}

describe("a message sent while the agent works", () => {
  test("is on screen one round trip after the send returns — not a poll interval later", async () => {
    const steps: TurnStep[] = [{ seq: 1, at: 1_100, kind: "tool", text: "web_search deepseek flash v4", ms: 100 }];
    const daemon: FakeDaemon = {
      live: () => turnOf("turn_1", "lu bisa cari deepseek flash v4?", steps),
      recorded: () => [],
      onSend: () =>
        steps.push(
          { seq: 2, at: 1_500, kind: "steer", text: "cari juga haiku 5.5 deh", ms: 400, messageId: "m2" },
          { seq: 3, at: 1_501, kind: "steer_reply", text: ACK, ms: 1 },
        ),
      liveMs: 80,
      sendMs: 40,
      liveCalls: 0,
    };
    serve(daemon);
    const view = await mount();
    let schedule = () => {};
    try {
      await eventually(() => view.latest()?.liveTurns[0]?.status === "running", 10_000);
      schedule = withoutSchedule();

      view.latest()!.send("cari juga haiku 5.5 deh");
      // The poll `send` wakes goes out before the daemon has the message, and is still out when the send
      // answers: that wake has to be kept, not dropped as a second loop.
      await eventually(() => saidWhileWorking(view.latest()?.liveTurns[0]?.steps ?? []).length === 2, 10_000, "the steer shown with no scheduled poll");
      expect(saidWhileWorking(view.latest()!.liveTurns[0]!.steps).map((step) => step.text)).toEqual(["cari juga haiku 5.5 deh", ACK]);
      // Drawn from the turn that read it, and no more as it was sent: it waits for no turn of its own.
      expect(view.waits()).toEqual([]);
    } finally {
      schedule();
      view.unmount();
    }
  });

  test("never read, it starts the next turn — and the one before is folded into the history all the same", async () => {
    // Between two polls: the first turn finishes, and the message it never read starts the next one.
    let newest = turnOf("turn_1", "lu bisa cari deepseek flash v4?", []);
    let recorded: ChatTurn[] = [];
    const daemon: FakeDaemon = { live: () => newest, recorded: () => recorded, liveMs: 5, sendMs: 5, liveCalls: 0 };
    serve(daemon);
    const view = await mount();
    try {
      await eventually(() => view.latest()?.liveTurns[0]?.id === "turn_1", 2_000);
      recorded = [{ ...turnOf("turn_1", "lu bisa cari deepseek flash v4?", [], "done"), reply: "DeepSeek is cheaper." }];
      newest = turnOf("turn_2", "cari juga haiku 5.5 deh", []);

      await eventually(() => view.latest()?.liveTurns[0]?.id === "turn_2", 2_000);
      await eventually(() => Boolean(view.latest()?.turns.some((turn) => turn.id === "turn_1")), 1_000);
    } finally {
      view.unmount();
    }
  });
});

describe("a message of files alone", () => {
  const FILES = [
    { path: "/uploads/a.png", mimeType: "image/png", filename: "a.png" },
    { path: "/uploads/b.png", mimeType: "image/png", filename: "b.png" },
  ];

  test("its placeholder says how many, and goes when its turn comes: a turn of files alone holds none of the placeholder's words", async () => {
    // The conversation's last turn had words; the one the files begin has none, as the daemon records it.
    let newest: ChatTurn | null = { ...turnOf("turn_1", "an earlier question", [], "done"), reply: "An earlier answer." };
    const daemon: FakeDaemon = { live: () => newest, recorded: () => (newest && newest.id === "turn_1" ? [newest] : []), liveMs: 5, sendMs: 5, liveCalls: 0 };
    serve(daemon);
    const view = await mount();
    try {
      await eventually(() => Boolean(view.latest()?.turns.some((turn) => turn.id === "turn_1")), 2_000, "the conversation as it was");
      view.latest()!.send("", { files: FILES });
      await eventually(() => view.waits()[0] === "2 files", 1_000, "the placeholder");
      // The turn before is not its turn, however long it stays the newest.
      const calls = daemon.liveCalls;
      await eventually(() => daemon.liveCalls > calls + 1, 2_000, "two more polls");
      expect(view.waits()).toEqual(["2 files"]);
      // Its turn: files, and the daemon's stand-in where words would be, known by the id the send answered with. Matched
      // by a placeholder's words it never was, and half a minute on the page said no agent had started on the message.
      newest = { ...turnOf("turn_2", "(attachment)", []), messageId: "m2", attachments: FILES.map((file) => ({ name: file.filename, mimeType: file.mimeType, kind: "image", direction: "in" as const })) };
      await eventually(() => view.waits().length === 0, 2_000, "the placeholder gone");
      expect(view.latest()!.error).toBeNull();
    } finally {
      view.unmount();
    }
  });
});

