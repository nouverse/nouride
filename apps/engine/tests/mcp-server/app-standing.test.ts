/**
 * How a conversation stands as its app reads it, and what ends a wait: in states a scripted model does not come to by
 * itself, so the turns, the steps and the background work are written here into the daemon's own stores.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { APP_GATEWAY_ID, sessionIdFor } from "@nouride/shared";
import { connectionOf, newAppChat } from "@/modules/gateways/app.ts";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import type { BeginTurn, FinishTurn } from "@/modules/turns/turns.store.ts";
import { eventually } from "../helpers.ts";
import { type AppBench, appBench, MIRA } from "./app-bench.ts";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

/** A conversation an app of Mira's began with nova, in which a turn is what the test writes. */
async function begun() {
  let jobs!: JobStore;
  const b: AppBench = await appBench({
    turns: [{ text: "Read." }],
    deps: ({ db, dataDir }) => ({ jobs: (jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 4 })) }),
  });
  cleanup.push(() => b.close(), () => jobs.killAll());
  const app = b.connect();
  const at = { agentId: "nova", gatewayId: APP_GATEWAY_ID, chatId: newAppChat(app.id) };
  b.bench.sessions.keepOpened(at, MIRA);
  const { turns } = b.bench;
  return {
    b,
    jobs,
    turns,
    at,
    begin: (prompt: string, more: Partial<BeginTurn> = {}) => turns.begin({ sessionId: sessionIdFor(at), ...at, senderId: MIRA, prompt, ...more }),
    read: async (args: Record<string, unknown> = {}, init?: RequestInit) => (await b.call(app.value, "conversation_read", { conversation: at.chatId, ...args }, init)).data,
    stop: async () => (await b.call(app.value, "conversation_stop", { conversation: at.chatId })).data,
  };
}

/** An agent's question, asked in a conversation: this one, or another by its id. */
const asks = (h: Awaited<ReturnType<typeof begun>>, command: string, chatId = h.at.chatId) =>
  void h.b.gate.request({ ...h.at, chatId, gateway: "web", senderId: MIRA, tool: "exec", params: { command }, grantable: false, autoCoverable: false, reason: "it deletes" });

/** How long a read took, in milliseconds. */
async function took(reading: () => Promise<unknown>): Promise<number> {
  const began = performance.now();
  await reading();
  return performance.now() - began;
}

/** A helper's work that goes on until it is stopped. */
const untilStopped = ({ signal }: { signal: AbortSignal }) => new Promise<never>((_, stop) => signal.addEventListener("abort", () => stop(new Error("stopped")), { once: true }));

describe("how it stands", () => {
  test("a turn that did not finish says how it ended, and what it had said by then", async () => {
    const h = await begun();
    const ended = async (patch: FinishTurn) => {
      h.turns.finish(h.begin("Go on"), patch);
      const { state, reply, error } = await h.read();
      return { state, reply, error };
    };
    expect(await ended({ status: "interrupted", reply: "Half of it" })).toEqual({ state: "interrupted", reply: "Half of it", error: "It was cut off before it finished. Write to it again to go on." });
    expect(await ended({ status: "failed" })).toEqual({ state: "failed", reply: undefined, error: "It failed." });
    expect(await ended({ status: "failed", error: "The model is over its limit." })).toEqual({ state: "failed", reply: undefined, error: "The model is over its limit." });
    expect(await ended({ status: "cancelled", reply: "Half of it" })).toEqual({ state: "stopped", reply: "Half of it", error: undefined });
  });

  test("a question the agent asks back comes with its choices", async () => {
    const h = await begun();
    const turn = h.begin("Book it");
    h.turns.askedQuestion(turn, { text: "Which day?", choices: ["Monday", "Tuesday"] });
    h.turns.finish(turn, { status: "done", reply: "Which day?" });
    expect(await h.read()).toMatchObject({ state: "done", question: { text: "Which day?", choices: ["Monday", "Tuesday"] } });
  });

  test("while it is at work, what is written so far is a part, and never the reply", async () => {
    const h = await begun();
    h.turns.setReply(h.begin("Write it"), "Half of it");
    const now = await h.read();
    expect([now.state, now.partial, now.reply]).toEqual(["working", "Half of it", undefined]);
  });

  test("a question shows in the conversation it was asked in alone, with what it is about", async () => {
    const h = await begun();
    h.begin("Clean up");
    asks(h, "rm -rf theirs", newAppChat("0123456789ab"));
    expect((await h.read()).state).toBe("working");
    asks(h, "rm -rf build");
    expect(await h.read()).toMatchObject({ state: "waiting_for_approval", approvals: [{ agent: "nova", tool: "exec", what: "rm -rf build", why: "it deletes" }] });
  });
});

describe("what it left running", () => {
  const helper = (h: Awaited<ReturnType<typeof begun>>) =>
    h.jobs.startHelper({ ...h.at, cwd: h.b.bench.dataDir, brief: { goal: "Count the stars", context: "", deliverable: "A number" }, senderId: MIRA, limit: 4, run: untilStopped });

  test("is counted beside the answer, and a read that has the answer waits for what comes of it", async () => {
    const h = await begun();
    h.turns.finish(h.begin("Count them"), { status: "done", reply: "A helper is counting." });
    helper(h);
    const first = await h.read({ wait: 20 });
    expect(first).toMatchObject({ state: "done", reply: "A helper is counting.", background: 1 });
    // The answer was read: only something new is worth coming back for, so the whole wait goes by.
    expect(await took(() => h.read({ wait: 1, since: first.cursor }))).toBeGreaterThan(900);
    // And what its end brings is an answer of its own.
    const read = h.read({ wait: 80, since: first.cursor });
    const [job] = h.jobs.backgroundTurns("nova");
    h.turns.finish(h.begin("The helper is done", { cause: { via: "job completion", job: job!.id } }), { status: "done", reply: "There are twelve." });
    expect(await read).toMatchObject({ state: "done", reply: "There are twelve." });
  });

  test("is stopped with the conversation, its turn over or not", async () => {
    const h = await begun();
    h.turns.finish(h.begin("Count them"), { status: "done", reply: "A helper is counting." });
    helper(h);
    expect(await h.stop()).toMatchObject({ stopped: true, state: "done" });
    await eventually(() => h.jobs.backgroundTurns("nova").length === 0);
    expect((await h.read()).background).toBeUndefined();
    expect(await h.stop()).toMatchObject({ stopped: false });
  });
});

describe("the steps", () => {
  test("are the agent's own in this conversation: none it took back, none a helper took, each a short line", async () => {
    const h = await begun();
    const turn = h.begin("Look around");
    h.turns.step(turn, "note", "a look at the door");
    const gone = h.turns.step(turn, "note", "a wrong turn");
    h.turns.unstep(turn, [gone]);
    h.turns.step(turn, "note", "↳ the helper's own look", { via: "delegate", by: "nova" });
    h.turns.step(turn, "note", `a long one ${"x".repeat(900)}`);
    // A helper's own turn runs in the chat it works for, by the same agent.
    const helpers = h.begin("Look closer", { cause: { via: "delegate", parent: turn } });
    h.turns.step(helpers, "note", "inside the helper");
    h.turns.finish(helpers, { status: "done", reply: "The helper's answer" });
    const { steps } = await h.read({ since: 0 });
    expect(steps.map((step) => step.text.slice(0, 20))).toEqual(["a look at the door", "a long one xxxxxxxxx"]);
    expect(steps[1]!.text.length).toBeLessThanOrEqual(300);
  });

  test("a cursor from before the database was put back from a copy reads from the beginning", async () => {
    const h = await begun();
    h.turns.step(h.begin("Look around"), "note", "a look at the door");
    expect((await h.read({ since: 1_000_000 })).steps.map((step) => step.text)).toEqual(["a look at the door"]);
  });
});

describe("a wait", () => {
  test("ends as the answer is written, whether or not it is time to look again", async () => {
    const h = await begun();
    const turn = h.begin("Think");
    // The look each second is taken away: a row that is written is what the wait has left to end on.
    const looks = spyOn(globalThis, "setInterval").mockImplementation((() => 0) as never);
    try {
      const read = h.read({ wait: 80 });
      await eventually(() => looks.mock.calls.length > 0);
      h.turns.finish(turn, { status: "done", reply: "Thought." });
      expect(await read).toMatchObject({ state: "done", reply: "Thought." });
    } finally {
      looks.mockRestore();
    }
  });

  test("for news ends where a message had no turn, which nothing in the stream says", async () => {
    const h = await begun();
    h.b.bench.db.prepare("INSERT INTO inbox (id, gateway_id, chat_id, received_at, sent_at, status, envelope) VALUES ('x', ?, ?, 1, 1, 'queued', '{}')").run(APP_GATEWAY_ID, h.at.chatId);
    const read = h.read({ wait: 80, until: "news" });
    await eventually(() => h.b.reach.hasWatcher());
    h.b.bench.db.exec("UPDATE inbox SET status = 'unanswered' WHERE id = 'x'");
    expect((await read).state).toBe("failed");
  });

  test("for an answer ends once at a question: the app that was told of it waits for what comes after", async () => {
    const h = await begun();
    const turn = h.begin("Clean up");
    asks(h, "rm -rf build");
    expect((await h.read({ wait: 80 })).state).toBe("waiting_for_approval");
    expect(await took(() => h.read({ wait: 1 }))).toBeGreaterThan(900);
    // The next one is news again.
    asks(h, "rm -rf dist");
    expect((await h.read({ wait: 80 })).approvals).toHaveLength(2);
    h.turns.finish(turn, { status: "done", reply: "Clean." });
  });

  test("is somebody reading what is asked here for as long as it goes on, and so is a read that does not wait", async () => {
    const h = await begun();
    const turn = h.begin("Think");
    expect(h.b.reach.hasWatcher()).toBe(false);
    await h.read();
    expect(h.b.reach.hasWatcher()).toBe(true);
    // Somebody counts as there for a while after they looked, and a wait is longer than that: it says so again.
    const said = spyOn(h.b.reach, "notePoll");
    const read = h.read({ wait: 80 });
    await eventually(() => said.mock.calls.length > 1);
    h.turns.finish(turn, { status: "done", reply: "Thought." });
    expect((await read).state).toBe("done");
  });

  test("stands beside fifteen more of its app's, and one past those is answered at once; a client that is gone gives its place up", async () => {
    const h = await begun();
    h.begin("Think");
    const waits = async () => (await took(() => h.read({ wait: 1 }))) > 900;
    const gone = new AbortController();
    const held = Array.from({ length: 16 }, () => h.read({ wait: 80 }, { signal: gone.signal }).catch(() => null));
    // Each of these loops ends only by what it is about: the test's own time limit is what says that it did not.
    while (await waits());
    gone.abort();
    await Promise.all(held);
    while (!(await waits()));
    expect(await waits()).toBe(true);
  });
});

describe("a message that nobody kept", () => {
  test("is said not to have reached the agent, rather than to be at work", async () => {
    const h = await begun();
    // As a daemon on its way down leaves one: refused before it is written down.
    h.b.apps.dispatch = () => ({ messageId: "msg_lost" });
    const { value } = h.b.connect();
    expect(await h.b.call(value, "agent_ask", { agent: "nova", message: "Hi" })).toMatchObject({ isError: true, text: "The message did not reach the agent. Send it again." });
  });
});

test("an app's conversation is told by an id as one is made, whole", () => {
  const id = newAppChat("0123456789ab");
  expect(connectionOf(id)).toBe("0123456789ab");
  for (const other of [`${id}0`, `x${id}`, id.slice(0, -1), "mcp-0123456789ab-", "web-1", ""]) expect(connectionOf(other)).toBeNull();
});
