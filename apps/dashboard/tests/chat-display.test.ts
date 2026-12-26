/**
 * Which exchange is drawn where.
 *
 * Every case here is a sentence from the bug report. The rule was written twice — "don't draw it live
 * if the history has it" and "don't draw it in the history if it is live" — and a finished turn that
 * was both got drawn by neither. Since that is the state *every* conversation's newest turn is in the
 * moment its transcript loads, the newest exchange vanished from every conversation, and a
 * conversation with only one exchange rendered a blank page.
 */

import { describe, expect, test } from "bun:test";
import { follow, splitForDisplay } from "../src/commons/lib/turn-display.ts";
import type { ChatTurn, LiveTurn } from "@nouride/wire";

const turn = (id: string, status: ChatTurn["status"] = "done"): ChatTurn => ({
  id,
  agentId: "nouva",
  chatId: "web-1",
  status,
  prompt: "q " + id,
  reply: "a " + id,
  toolCalls: 0,
  startedAt: 1_000,
  endedAt: 2_000,
  durationMs: 1_000,
  steps: [],
});

const asLive = (t: ChatTurn): LiveTurn => ({ ...t, cursor: 0 });
/** With no turn followed before this one: its live turn, or none. */
const split = (recorded: ChatTurn[], now: LiveTurn | null, revealing: string | null = null) => {
  const { history, live } = splitForDisplay(recorded, { now }, revealing);
  expect(live.length).toBeLessThan(2);
  return { history, live: live[0] ?? null };
};

describe("a conversation that is not doing anything", () => {
  test("draws every recorded exchange, including the newest one", () => {
    // "gw refresh yang baru ilang, yang lama keload" — this is that sentence.
    const recorded = [turn("t1"), turn("t2"), turn("t3")];
    const { history, live } = split(recorded, asLive(turn("t3")));

    expect(history.map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
    expect(live).toBeNull();
  });

  test("a conversation with exactly one exchange is not a blank page", () => {
    // "gw masuk history session, tiba2 kosong, padahal harusnya ada."
    const { history, live } = split([turn("only")], asLive(turn("only")));
    expect(history.map((t) => t.id)).toEqual(["only"]);
    expect(live).toBeNull();
  });

  test("and one with nothing recorded and nothing live is genuinely empty", () => {
    expect(split([], null)).toEqual({ history: [], live: null });
  });
});

describe("a conversation that is working", () => {
  test("the running turn is live and is not also in the history", () => {
    const running = asLive(turn("now", "running"));
    const { history, live } = split([turn("t1")], running);

    expect(history.map((t) => t.id)).toEqual(["t1"]);
    expect(live?.id).toBe("now");
  });

  test("a turn the daemon has finished but the transcript has not fetched yet stays live", () => {
    // The few hundred milliseconds between a turn ending and the refetch landing. Without this the
    // answer blinks out of existence and then comes back.
    const { history, live } = split([turn("t1")], asLive(turn("t2")));
    expect(history.map((t) => t.id)).toEqual(["t1"]);
    expect(live?.id).toBe("t2");
  });

  test("a finished turn whose answer is still being written out stays live, though the history has it", () => {
    // Its answer came whole as it ended: the history has every word a moment later, and drawn from there it was
    // nothing and then everything.
    const { history, live } = split([turn("t1"), turn("t2")], asLive(turn("t2")), "t2");
    expect(history.map((t) => t.id)).toEqual(["t1"]);
    expect(live?.id).toBe("t2");
  });

  test("and goes to the history once it has been: another turn still being shown does not hold this one", () => {
    expect(split([turn("t1"), turn("t2")], asLive(turn("t2")), null).live).toBeNull();
    const held = split([turn("t1"), turn("t2")], asLive(turn("t2")), "t1");
    expect(held.live).toBeNull();
    expect(held.history.map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  test("nothing is ever drawn twice", () => {
    const recorded = [turn("t1"), turn("t2")];
    const { history, live } = split(recorded, asLive(turn("t2", "running")));
    const ids = [...history.map((t) => t.id), ...(live ? [live.id] : [])];
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("a running turn that leaked into the transcript is still only drawn live", () => {
    // Belt and braces: the daemon withholds these, and if a future change stops withholding them the
    // frozen `… 0 steps` bubble must not come back.
    const leaked = turn("now", "running");
    const { history, live } = split([turn("t1"), leaked], asLive(leaked));
    expect(history.map((t) => t.id)).toEqual(["t1"]);
    expect(live?.id).toBe("now");
  });
});

describe("the turn another one took over from", () => {
  const ids = (turns: ChatTurn[]) => turns.map((one) => one.id);
  const answering = { ...asLive(turn("t1", "running")), reply: "almost all of it", steps: [{ seq: 1, at: 1_100, kind: "tool" as const, text: "exec ls", ms: 10 }] };
  const took = follow({ now: answering }, asLive(turn("t2", "running")), 5_000);

  test("is drawn as it was last seen, before the one at work, until the history has it: then once, as that has it", () => {
    const { history, live } = splitForDisplay([], took, null, 4_000);
    expect([history, live]).toEqual([[], [answering, asLive(turn("t2", "running"))]]);
    // Found over while it was the one followed, it was in the history before the next one took over.
    for (const readAt of [4_000, 6_000]) {
      const read = splitForDisplay([turn("t1")], took, null, readAt);
      expect([ids(read.history), ids(read.live)]).toEqual([["t1"], ["t2"]]);
    }
  });

  test("a read of the history made since that does not have it ends the wait, and one made before does not", () => {
    expect(ids(splitForDisplay([], took, null, 5_000).live)).toEqual(["t1", "t2"]);
    expect(ids(splitForDisplay([], took, null, 5_001).live)).toEqual(["t2"]);
  });

  test("the turn followed is extended by each read of it, and keeps the one before; none followed any more keeps nothing", () => {
    const step = { seq: 2, at: 1_200, kind: "tool_done" as const, text: "exec ok", ms: 5 };
    const one = follow({ now: answering }, { ...answering, reply: "all of it", steps: [step] }, 5_000);
    expect(one).toEqual({ now: { ...answering, reply: "all of it", steps: [...answering.steps, step] } });
    expect(follow(took, { ...asLive(turn("t2", "running")), steps: [step] }, 6_000)).toEqual({ ...took, now: { ...asLive(turn("t2", "running")), steps: [step] } });
    expect(follow(took, null, 6_000)).toEqual({ now: null });
    expect(follow({ now: null }, answering, 6_000)).toEqual({ now: answering });
  });
});
