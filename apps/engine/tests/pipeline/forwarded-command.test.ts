/**
 * A forwarded message that begins with `/`. A command acts as whoever typed it, and a forward was typed by somebody
 * else: passed on to ask what it does, a `/new` cleared the conversation it was sent into, and a `/stop` put the agent
 * to sleep. It is read, as the rest of a forward is. What the sender types is a command still, whatever they forwarded
 * just before it.
 */

import { afterEach, describe, expect, jest, test } from "bun:test";
import { sessionIdFor, type MessageEnvelope } from "@nouride/shared";
import { HookRegistry, type HookDeps } from "@/modules/hooks/registry.ts";
import { Batcher } from "@/modules/pipeline/batcher.ts";
import { commandIn } from "@/modules/pipeline/command-in.ts";
import { BATCH_WINDOW_MS } from "@/modules/pipeline/deps.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { COPIES_WAIT_IN_A_TEST_MS, pipelineBench, type Bench } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(() => {
  jest.useRealTimers();
  for (const bench of benches.splice(0)) bench.dispose();
});

const ID = sessionIdFor({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" });

describe("a forwarded message that begins with a command", () => {
  test("is read by the agent, and the conversation it was sent into goes on", async () => {
    const bench = await pipelineBench({ turns: [{ text: "hai" }, { text: "that one clears a conversation" }, { text: "and that one puts me to sleep" }] });
    benches.push(bench);
    bench.pipeline.attach();
    let n = 0;
    const say = async (text: string, over: Partial<MessageEnvelope> = {}) => {
      bench.gateway.receive(envelope({ id: `m${++n}`, text, timestamp: Date.now(), ...over }));
      await bench.pipeline.idle();
      return bench.gateway.lastText();
    };
    await say("halo");
    const conversation = bench.sessions.find(ID)?.startedAt;
    expect(await say("/new", { forwarded: true })).toBe("that one clears a conversation");
    expect(await say("/stop", { forwarded: true })).toBe("and that one puts me to sleep");
    expect(bench.sessions.find(ID)?.startedAt).toBe(conversation!);
    const asked = JSON.stringify(bench.requests.at(-1)?.messages);
    for (const words of ["halo", "/new", "/stop"]) expect(asked).toContain(words);

    // Typed, it is one: answered without the model.
    await say("/new");
    expect(bench.requests).toHaveLength(3);
  });

  test("in a group it goes to who answers there, as any message that tags nobody", async () => {
    const bots = ["nouva", "nox"].map((id) => new FakeGateway(`telegram:${id}`, "telegram"));
    const bench = await pipelineBench({
      turns: [{ text: "that one clears a conversation" }],
      agents: ["nouva", "nox"],
      config: { daemon: { orchestrator: "nox" }, gateways: { telegram: Object.fromEntries(["nouva", "nox"].map((id) => [id, { enabled: true, token: `t-${id}`, agent: id }])) } },
      deps: { copiesWaitMs: COPIES_WAIT_IN_A_TEST_MS },
      gateways: bots,
    });
    benches.push(bench);
    bench.pipeline.attach();
    for (const bot of bots) bot.receive(envelope({ id: "m1", text: "/new", timestamp: Date.now(), gatewayId: bot.id, chatType: "group", chatId: "-100", forwarded: true }));
    await bench.pipeline.idle();
    expect(bots.map((bot) => bot.sent.map((said) => said.text))).toEqual([[], ["that one clears a conversation"]]);
  });
});

describe("a burst with something forwarded in it", () => {
  const picture = (id: string, text: string, over: Partial<MessageEnvelope> = {}): MessageEnvelope =>
    envelope({ id, text, attachments: [{ type: "image", mimeType: "image/jpeg", url: `file:///tmp/${id}.jpg` }], ...over });
  const FORWARDED = { forwarded: true };

  /** The messages the burst became, each with the command it is. */
  function reached(...messages: MessageEnvelope[]): [text: string, files: number, command: string | null][] {
    jest.useFakeTimers();
    const pushed: MessageEnvelope[] = [];
    const batcher = new Batcher((held) => pushed.push(held), new HookRegistry({} as HookDeps));
    for (const message of messages) batcher.accept(message);
    jest.advanceTimersByTime(BATCH_WINDOW_MS);
    jest.useRealTimers();
    // Outside content in any of them is outside content still, whoever wrote the words.
    for (const held of pushed.filter((one) => one.attachments?.length)) expect(held.forwarded).toBe(true);
    return pushed.map((held) => [held.text, held.attachments?.length ?? 0, commandIn(held)?.command ?? null]);
  }

  test("what the sender types after a forwarded picture, or under one of their own, is their command", () => {
    expect(reached(picture("p1", "", FORWARDED), envelope({ id: "c1", text: "/btw what is this?" }))).toEqual([["/btw what is this?", 1, "/btw"]]);
    expect(reached(picture("p1", "", FORWARDED), picture("p2", "", FORWARDED), envelope({ id: "c1", text: "/btw what are these?" }))).toEqual([["/btw what are these?", 2, "/btw"]]);
    expect(reached(picture("p1", "/btw which is it?"), picture("p2", "", FORWARDED))).toEqual([["/btw which is it?", 2, "/btw"]]);
    // One that reads no files leaves the picture to its agent.
    expect(reached(picture("p1", "", FORWARDED), envelope({ id: "c1", text: "/new" }))).toEqual([["", 1, null], ["/new", 0, "/new"]]);
  });

  test("what somebody else wrote under a picture is none, whatever the sender says after it", () => {
    expect(reached(picture("p1", "/new", FORWARDED), picture("p2", ""))).toEqual([["/new", 2, null]]);
    expect(reached(picture("p1", ""), picture("p2", "/btw which?", FORWARDED))).toEqual([["/btw which?", 2, null]]);
    expect(reached(picture("p1", "/new", FORWARDED), envelope({ id: "m1", text: "what does this do?" }))).toEqual([["/new\n\nwhat does this do?", 1, null]]);
    // On its own after a picture it is one more thing said about it, as any other words are.
    expect(reached(picture("p1", "look", FORWARDED), envelope({ id: "m1", text: "/new", ...FORWARDED }))).toEqual([["look\n\n/new", 1, null]]);
    // Nor does a picture of the sender's own, before any words, make the words after it theirs.
    expect(reached(picture("p1", "", FORWARDED), picture("p2", ""), picture("p3", "/new", FORWARDED))).toEqual([["/new", 3, null]]);
  });
});
