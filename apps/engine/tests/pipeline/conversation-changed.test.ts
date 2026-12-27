/**
 * A conversation that is started over, put in short or deleted while its agent works in it.
 *
 * A turn reads its conversation as it begins and writes it as it ends, and a command is answered beside the turn at work,
 * not after it. So the turn wrote back what the command had taken away: "New conversation started. Cleared 1 turn", and
 * the next message was answered with all of it in front of the agent again; a chat deleted from the dashboard was there
 * again with the words its person had deleted. What a turn said goes on what its conversation holds as it ends.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { messageText, sessionIdFor } from "@nouride/shared";
import { conversationOf, envelope, eventually, isNaming } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

const LONG = "word ".repeat(400);

/** Who said a line, and how it begins: when it was sent is said under it. */
const line = (role: string, words: string): string => `${role}: ${words.split("\n")[0]!.slice(0, 40).trim()}`;

/** A private chat with one agent, whose model can be held at its next request until it is let go. */
async function chat(turns: BenchOptions["turns"], options: BenchOptions = {}) {
  const holds: { reached: PromiseWithResolvers<void>; go: PromiseWithResolvers<void> }[] = [];
  const bench = await pipelineBench({
    ...options,
    turns,
    fetch: (scripted) =>
      (async (url: string | URL | Request, init?: RequestInit) => {
        const held = isNaming(String(init?.body ?? "")) ? undefined : holds.shift();
        const answer = await scripted(url, init);
        if (!held) return answer;
        held.reached.resolve();
        const stopped = Promise.withResolvers<never>();
        init?.signal?.addEventListener("abort", () => stopped.reject(init.signal!.reason));
        await Promise.race([held.go.promise, stopped.promise]);
        return answer;
      }) as typeof fetch,
  });
  benches.push(bench);
  bench.pipeline.attach();
  const key = { agentId: "nouva", gatewayId: bench.gateway.id, chatId: "chat-1" };
  let n = 0;
  const receive = (text: string) => bench.gateway.receive(envelope({ id: `m${(n += 1)}`, text, timestamp: Date.now() }));
  return {
    bench,
    key,
    receive,
    say: async (text: string) => {
      receive(text);
      await bench.pipeline.idle();
    },
    holdNext: () => {
      const held = { reached: Promise.withResolvers<void>(), go: Promise.withResolvers<void>() };
      holds.push(held);
      return { reached: held.reached.promise, go: () => held.go.resolve() };
    },
    said: (words: string) => eventually(() => bench.gateway.sent.some((message) => message.text.includes(words)), 4_000, `"${words}" said`),
    /** The conversation as it is stored: who said each line, and how it begins. */
    kept: () => bench.sessions.load(key).messages.map((message) => line(message.role, messageText(message.content))),
    /** What the agent was last asked with: the conversation in front of it. */
    read: () => conversationOf(bench.requests.at(-1)?.messages ?? []).filter((message) => message.role !== "system").map((message) => line(message.role, String(message.content))),
  };
}

describe("a conversation started over while its agent works in it", () => {
  for (const [command, answer] of [["/new", "New conversation started. Cleared 1 turn"], ["/reset", "Reset. Context cleared (1 turn"]] as const) {
    test(`${command}: what the agent goes on to say begins the new one`, async () => {
      const it = await chat([{ text: "At ten." }, { text: "At six." }, { text: "Soto." }]);
      await it.say("when does the boat leave?");
      const working = it.holdNext();
      it.receive("and when does it come back?");
      await working.reached;
      it.receive(command);
      await it.said(answer);
      working.go();
      await it.bench.pipeline.idle();
      expect(it.kept()).toEqual(["user: and when does it come back?", "assistant: At six."]);
      await it.say("what is for lunch?");
      expect(it.read()).toEqual(["user: and when does it come back?", "assistant: At six.", "user: what is for lunch?"]);
    });

    test(`${command}: and stopped after it, nothing from before is there again`, async () => {
      const it = await chat([{ text: "At ten." }, { hang: true }, { text: "Soto." }]);
      await it.say("when does the boat leave?");
      it.receive("and when does it come back?");
      await eventually(() => it.bench.requests.length === 2, 4_000, "at work");
      it.receive(command);
      await it.said(answer);
      it.bench.pipeline.cancelTurnFor("nouva", "chat-1");
      await it.bench.pipeline.idle();
      expect(it.kept().join("\n")).not.toContain("boat");
      await it.say("what is for lunch?");
      expect(it.read().join("\n")).not.toContain("boat");
    });
  }

  test("by the person a scheduled run works beside: only what the run said is there", async () => {
    const it = await chat([{ text: "At ten." }, { text: "The report." }]);
    await it.say("when does the boat leave?");
    const working = it.holdNext();
    const job = {
      id: "job_report", name: "report", agentId: "nouva", session: "chat", trigger: { kind: "cron", expr: "0 7 * * *" },
      payload: { kind: "agentTurn", message: "send the daily report" }, target: { gatewayId: it.key.gatewayId, chatId: "chat-1" }, delivery: { mode: "none" }, enabled: true,
    };
    const run = it.bench.pipeline.cronExecutors().runTurn({ job, session: { gatewayId: it.key.gatewayId, chatId: "chat-1" }, message: "send the daily report", signal: new AbortController().signal } as never);
    await working.reached;
    it.receive("/new");
    await it.said("New conversation started. Cleared 1 turn");
    working.go();
    expect((await run).text).toBe("The report.");
    expect(it.kept().join("\n")).not.toContain("boat");
    expect(it.kept().at(-1)).toBe("assistant: The report.");
  });
});

describe("a conversation put in short", () => {
  const four = Array.from({ length: 4 }, (_, i) => ({ text: `Answer ${i + 1}. ${LONG}` }));
  const longChat = async (after: NonNullable<BenchOptions["turns"]>) => {
    const it = await chat([...four, ...after]);
    for (let i = 1; i <= 4; i += 1) await it.say(`question ${i} ${"more ".repeat(200)}`);
    return it;
  };

  test("while its agent works in it: the summary stays, and what the agent says goes after it", async () => {
    const it = await longChat([{ text: "Answer 5." }, { text: "The sum of it." }]);
    const working = it.holdNext();
    it.receive("question 5");
    await working.reached;
    it.receive("/compact");
    await it.said("Compacted 2 earlier turns");
    const short = it.kept();
    expect(short.join("\n")).not.toContain("question 1");
    working.go();
    await it.bench.pipeline.idle();
    expect(it.kept()).toEqual([...short, "user: question 5", "assistant: Answer 5."]);
  });

  test("while something is answered beside it: that is there after the summary", async () => {
    const it = await longChat([{ text: "The sum of it." }, { text: "Answer 5." }]);
    const summing = it.holdNext();
    it.receive("/compact");
    await summing.reached;
    it.receive("question 5");
    await it.said("Answer 5.");
    await eventually(() => it.kept().at(-1) === "assistant: Answer 5.", 4_000, "kept");
    summing.go();
    await it.said("Compacted 2 earlier turns");
    await it.bench.pipeline.idle();
    expect(it.kept().slice(-2)).toEqual(["user: question 5", "assistant: Answer 5."]);
    expect(it.kept().join("\n")).not.toContain("question 1");
  });

  test("and started over before the summary was written: it stays empty, and nobody is told it was put in short", async () => {
    const it = await longChat([{ text: "The sum of it." }]);
    const summing = it.holdNext();
    it.receive("/compact");
    await summing.reached;
    it.receive("/new");
    await it.said("New conversation started. Cleared 4 turns");
    summing.go();
    await it.said("Nothing to compact: this conversation is empty.");
    await it.bench.pipeline.idle();
    expect(it.kept()).toEqual([]);
  });

  test("by itself after an answer, and started over meanwhile: it stays empty, and the work it was is said to have ended", async () => {
    const it = await chat([four[0]!, { text: `Answer 2. ${LONG.repeat(24)}` }, { text: "The sum of it." }], {
      agentToml: '[llm]\nprovider = "test"\ncontext_window = 16000\n',
      config: { providers: { test: { kind: "openai", base_url: "https://fake.test/v1", api_key: "testkey" } }, llm: { defaults: { provider: "test", model: "test-model" }, context: { preserve_recent_turns: 1, compact_at_ratio: 0.1 } } },
    });
    await it.say(`question 1 ${"more ".repeat(200)}`);
    const steps = () => it.bench.turns.forChat(it.key.gatewayId, "chat-1").flatMap((turn) => turn.steps.filter((step) => step.kind === "compact").map((step) => step.text));
    const answering = it.holdNext();
    const summing = it.holdNext();
    it.receive(`question 2 ${"more ".repeat(200)}`);
    await answering.reached;
    answering.go();
    await summing.reached;
    it.receive("/new");
    await it.said("New conversation started. Cleared 2 turns");
    summing.go();
    await it.bench.pipeline.idle();
    expect(it.kept()).toEqual([]);
    expect(steps()).toEqual([expect.stringContaining("compacting the conversation: summarizing 1 earlier turn(s)"), "compaction failed: the conversation was changed meanwhile"]);
  });
});

test("deleted while its agent works in it, with a word it had not read yet: nothing of it is there again, and that word begins no other", async () => {
  const it = await chat([{ text: "At ten." }, { hang: true }, { text: "Soto." }]);
  await it.say("when does the boat leave?");
  it.receive("and when does it come back?");
  await eventually(() => it.bench.requests.length === 2, 4_000, "at work");
  it.receive("what is for lunch?");
  await it.said("Got it");
  await it.bench.pipeline.endConversation(it.key, "delete");
  await it.bench.pipeline.idle();
  expect([it.bench.sessions.find(sessionIdFor(it.key)), it.bench.turns.forChat(it.key.gatewayId, "chat-1")]).toEqual([null, []]);
});
