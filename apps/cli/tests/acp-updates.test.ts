/**
 * A conversation's rows as an editor's ACP updates, as a table: each kind of row and what it sends,
 * calls paired by `callId`, the answer sent as the chunks that extend it, a delegate's own turn left out, and every
 * kind of the contract mapped without throwing.
 */

import { describe, expect, test } from "bun:test";
import type { SessionUpdate } from "@nouride/acp";
import { EVENT_EXAMPLES, SYSTEM_SENDER } from "@nouride/shared";
import { askedIn, type EventRow, TurnUpdates } from "../src/acp/updates.ts";

const row = (kind: string, data: Record<string, unknown>, turnId: string | null = "t1"): EventRow => ({ turnId, kind, data });
const chunk = (kind: "agent_message_chunk" | "agent_thought_chunk", text: string): SessionUpdate => ({ sessionUpdate: kind, content: { type: "text", text } });
const said = (text: string): SessionUpdate => chunk("agent_message_chunk", text);
const end = (reply: string, turnId = "t1", more: Record<string, unknown> = {}): EventRow => row("turn", { phase: "end", status: "done", reply, ...more }, turnId);

describe("rows as session updates", () => {
  test("each kind sends what the RFC's table says", () => {
    const turn = new TurnUpdates();
    expect(turn.read(row("reasoning", { step: 1, text: "Checking the fixture." })).updates).toEqual([chunk("agent_thought_chunk", "Checking the fixture.")]);
    expect(turn.read(row("tool", { step: 2, text: "exec bun test", callId: "c1", name: "exec" })).updates).toEqual([
      { sessionUpdate: "tool_call", toolCallId: "c1", title: "exec bun test", kind: "execute", status: "in_progress" },
    ]);
    expect(turn.read(row("audit", { callId: "c1", tool: "exec", args: { command: "bun test" }, ms: 5 })).updates).toEqual([
      { sessionUpdate: "tool_call_update", toolCallId: "c1", rawInput: { command: "bun test" } },
    ]);
    expect(turn.read(row("tool_done", { step: 3, text: "exec exit 1 · 2.1s", callId: "c1", name: "exec", error: true })).updates).toEqual([
      { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "failed", content: [{ type: "content", content: { type: "text", text: "exec exit 1 · 2.1s" } }] },
    ]);
    expect(turn.read(row("note", { step: 4, text: "2 calls at once" })).updates).toEqual([chunk("agent_thought_chunk", "2 calls at once")]);
    expect(turn.read(row("waiting", { step: 5, text: "waiting for approval: write", callId: "c2", name: "write", approvalId: "apr_9" }))).toEqual({
      updates: [],
      waiting: { approvalId: "apr_9", text: "waiting for approval: write", callId: "c2", name: "write" },
    });
    expect(turn.read(end("All green."))).toEqual({ updates: [said("All green.")], ended: { status: "done", reply: "All green." } });
  });

  test("a tool is the protocol's coarser kind by its name, and a coding CLI's own by the tool of Nouride's it is like", () => {
    const kinds = [["read"], ["grep"], ["write"], ["web_fetch"], ["web_search"], ["send"], ["Bash", "exec"], ["Read", "read"], ["Grep", "search"], ["WebFetch", "web_fetch"], ["Task", "a kind of a later day"]].map(([name, like], index) => {
      const [update] = new TurnUpdates().read(row("tool", { step: 1, text: name, callId: `c${index}`, name, ...(like ? { like } : {}) })).updates;
      return (update as { kind: string }).kind;
    });
    expect(kinds).toEqual(["read", "search", "edit", "fetch", "search", "other", "execute", "read", "search", "fetch", "other"]);
  });

  test("the answer is sent as the chunks that extend it; one rewritten under them is put right once, at the end", () => {
    const turn = new TurnUpdates();
    expect(turn.read(row("reply", { from: 0, text: "Hel" })).updates).toEqual([chunk("agent_message_chunk", "Hel")]);
    expect(turn.read(row("reply", { from: 3, text: "lo" })).updates).toEqual([chunk("agent_message_chunk", "lo")]);
    expect(turn.finish("Hello world")).toEqual([chunk("agent_message_chunk", " world")]);
    expect(turn.finish("Hello world")).toEqual([]);

    const rewritten = new TurnUpdates();
    rewritten.read(row("reply", { from: 0, text: "Draft" }));
    expect(rewritten.read(row("reply", { from: 0, text: "Final" })).updates).toEqual([]);
    expect(rewritten.finish("Final answer")).toEqual([chunk("agent_message_chunk", "\n\n(corrected)\nFinal answer")]);
  });

  test("a word before a tool is part of what was written: the reply, which is the end of it, is not said again", () => {
    const turn = new TurnUpdates();
    turn.read(row("reply", { from: 0, text: "Let me look." }));
    turn.read(row("tool", { step: 1, text: "look", callId: "c1", name: "look" }));
    expect(turn.read(row("reply", { from: 12, text: "\n\nIt is blue.\n" })).updates).toEqual([chunk("agent_message_chunk", "\n\nIt is blue.\n")]);
    expect(turn.finish("It is blue.")).toEqual([]);
  });

  test("what the editor lacks of the reply is sent at the end, wherever in what was written it begins", () => {
    const after = (...written: string[]) => {
      const turn = new TurnUpdates();
      let from = 0;
      for (const said of written) turn.read(row("reply", { from: (from += said.length) - said.length, text: said }));
      return turn.finish("It is blue.\n\nAnd so is the sea.");
    };
    expect(after("Let me look.\n\nIt is bl")).toEqual([chunk("agent_message_chunk", "ue.\n\nAnd so is the sea.")]);
    expect(after("Let me look.", "\n\n")).toEqual([chunk("agent_message_chunk", "It is blue.\n\nAnd so is the sea.")]);
    expect(after("It is blue.\n\nAnd")).toEqual([chunk("agent_message_chunk", " so is the sea.")]);
    expect(after()).toEqual([chunk("agent_message_chunk", "It is blue.\n\nAnd so is the sea.")]);
    // Words that only end as the reply begins are no beginning of it.
    expect(after("Orbit")).toEqual([chunk("agent_message_chunk", "\n\n(corrected)\nIt is blue.\n\nAnd so is the sea.")]);
    expect(after("Look\n\nIt was I")).toEqual([chunk("agent_message_chunk", "\n\n(corrected)\nIt is blue.\n\nAnd so is the sea.")]);
  });

  test("each turn's answer is a text of its own, the second a paragraph after the first", () => {
    const turn = new TurnUpdates();
    turn.read(row("reply", { from: 0, text: "The build is done." }, "t1"));
    expect(turn.read(row("reply", { from: 0, text: "It is" }, "t2")).updates).toEqual([chunk("agent_message_chunk", "\n\nIt is")]);
    expect(turn.read(row("reply", { from: 5, text: " noon" }, "t2")).updates).toEqual([chunk("agent_message_chunk", " noon")]);
    expect(turn.finish("It is noon.", "t2")).toEqual([chunk("agent_message_chunk", ".")]);
    // One that was never written as it came, only at its end.
    expect(turn.finish("Restarted.", "t3")).toEqual([chunk("agent_message_chunk", "\n\nRestarted.")]);
  });

  test("a delegate's own turn is no turn of this conversation, in the prompts after the one that began it too", () => {
    const turn = new TurnUpdates();
    turn.read(row("turn", { phase: "start", via: "delegate", by: "nox" }, "helper"));
    expect(turn.read(row("tool", { step: 1, text: "exec ls", callId: "h1", name: "exec" }, "helper")).updates).toEqual([]);
    turn.next();
    expect(turn.read(row("reply", { from: 0, text: "Mine to the agent" }, "helper")).updates).toEqual([]);
    expect(turn.read(end("Mine to the agent", "helper"))).toEqual({ updates: [] });
  });

  test("the next prompt's answer begins a message of its own, and one still being written goes on in it", () => {
    const turn = new TurnUpdates();
    turn.read(row("reply", { from: 0, text: "First." }, "t1"));
    turn.next();
    expect(turn.read(row("reply", { from: 6, text: " And more." }, "t1")).updates).toEqual([said(" And more.")]);
    turn.next();
    expect(turn.read(row("reply", { from: 0, text: "Second." }, "t2")).updates).toEqual([said("Second.")]);
    expect(turn.read(row("reply", { from: 0, text: "Third." }, "t3")).updates).toEqual([said("\n\nThird.")]);
  });

  test("a command is its answer, in the one row it has", () => {
    expect(new TurnUpdates().read(row("turn", { phase: "note", prompt: "/model", reply: "The model is haiku." }))).toEqual({ updates: [said("The model is haiku.")], ended: { status: "done", reply: "The model is haiku." } });
  });

  test("a turn that did not get done ends on words about that: they correct nothing, and stand apart from what it said", () => {
    const failing = (status: string) => {
      const turn = new TurnUpdates();
      turn.read(row("reply", { from: 0, text: "Let me look." }));
      return turn.read(end("Something went wrong here.", "t1", { status, error: "HTTP 500" }));
    };
    for (const status of ["failed", "cancelled", "interrupted"]) {
      expect(failing(status)).toEqual({ updates: [said("\n\nSomething went wrong here.")], ended: { status, reply: "Something went wrong here.", error: "HTTP 500" } });
    }
    expect(failing("done").updates).toEqual([said("\n\n(corrected)\nSomething went wrong here.")]);
  });

  test("a reply put together with other spaces than it was written with is the same reply", () => {
    const turn = new TurnUpdates();
    turn.read(row("reply", { from: 0, text: "Let me look.\nIt is  blue.\n" }));
    expect(turn.read(end("Let me look.\n\nIt is blue.")).updates).toEqual([]);
  });

  test("a question it ends on is told with its answers numbered, after what it said", () => {
    const question = { text: "Which one? ", choices: ["Staging", "Production"] };
    const turn = new TurnUpdates();
    turn.read(row("reply", { from: 0, text: "Two are there." }));
    expect(turn.read(end("", "t1", { question }))).toEqual({ updates: [said("\n\nWhich one?\n\n1. Staging\n2. Production")], ended: { status: "done", reply: "", question } });
    expect(new TurnUpdates().read(end("", "t1", { question })).updates).toEqual([said("Which one?\n\n1. Staging\n2. Production")]);
  });

  test("what this program adds is a paragraph of its own, and so is what the agent says after it", () => {
    const turn = new TurnUpdates();
    expect(turn.aside("[a.txt](a)")).toEqual([said("[a.txt](a)")]);
    expect(turn.read(row("reply", { from: 0, text: "It is there" })).updates).toEqual([said("\n\nIt is there")]);
    expect(turn.read(row("reply", { from: 11, text: ".\n" })).updates).toEqual([said(".\n")]);
    // The breaks that are there already are counted, on either side.
    expect(turn.aside("Waiting.")).toEqual([said("\nWaiting.")]);
    expect(turn.read(row("reply", { from: 13, text: "\n\nDone." })).updates).toEqual([said("\n\nDone.")]);
  });

  test("every kind of the contract maps without throwing, and a kind newer than this is passed over", () => {
    for (const [kind, data] of Object.entries(EVENT_EXAMPLES)) expect(() => new TurnUpdates().read(row(kind, data as Record<string, unknown>))).not.toThrow();
    expect(new TurnUpdates().read(row("signal", { text: "new" }))).toEqual({ updates: [] });
  });
});

describe("what a person said, in a conversation read again", () => {
  test("is a turn's question, a command and what was told to one at work; not the daemon's own words, nor a delegate's work", () => {
    const start = (data: Record<string, unknown>) => askedIn(row("turn", { phase: "start", prompt: "what changed?", senderId: "web:admin", ...data }));
    expect(start({})).toBe("what changed?");
    expect(askedIn(row("turn", { phase: "note", prompt: "/model", reply: "haiku" }))).toBe("/model");
    expect(askedIn(row("steer", { step: 3, text: "the staging one" }))).toBe("the staging one");
    expect(start({ senderId: SYSTEM_SENDER })).toBe("");
    expect(start({ via: "delegate", by: "nox" })).toBe("");
    expect(start({ prompt: undefined })).toBe("");
    expect(askedIn(row("turn", { phase: "end", prompt: "what changed?", reply: "Two files." }))).toBe("");
    expect(askedIn(row("reply", { from: 0, text: "Two files." }))).toBe("");
  });
});
