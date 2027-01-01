/**
 * What reaches whoever asked when a model's reply stops at the output limit, through the real pipeline: a person in a
 * chat, a person reading a schedule's run, a room, a side question, and the agent that gave the work away.
 *
 * Two helpers in one evening spent all the output of a reply on thinking. Each had its tools taken away for a closing
 * message and was handed back as `success` with its work half done. And an answer cut in the middle of a sentence was
 * sent as if that were all of it, nowhere saying otherwise.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { Tool } from "@nouride/shared";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { CronStore } from "@/modules/cron/cron.store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

const CUT = 'This answer stopped at the output limit, so its end is missing. Say "continue" for the rest.';
const CUT_MESSAGE = "This message stopped at the output limit, so its end is missing.";
/** The model thought for all the room a reply has: no words, no call. */
const THINKING = { cut: true } as const;
const look = (id: string) => ({ toolCalls: [{ id, name: "look", args: { at: id } }] });

const LOOK: Tool = {
  requiresApproval: false,
  definition: { name: "look", description: "Looks at one thing.", parameters: { type: "object", properties: { at: { type: "string" } } } },
  // Another answer each time: the same one again is another rule's to stop.
  execute: async (args) => ({ content: `seen ${String(args.at)}`, isError: false }),
};

async function daemon(turns: BenchOptions["turns"], more: Partial<BenchOptions> = {}) {
  const bench = await pipelineBench({
    turns,
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["look", "delegate", "ask_agent"]\n',
    configure: (config) => {
      config.queue.steerReply = false;
    },
    ...more,
  });
  benches.push(bench);
  const tools = createBuiltinTools({
    security: bench.config.security,
    runSubagent: bench.pipeline.subagentRunner(),
    askAgent: { run: bench.pipeline.peerTurnRunner(), ...peersFrom(bench.registry, () => true) },
  });
  tools.set("look", LOOK);
  bench.pipeline.setTools(tools);
  bench.pipeline.attach();
  let n = 0;
  return {
    bench,
    /** A person's message in their own chat, and what they read back. */
    say: async (text: string): Promise<string | undefined> => {
      n += 1;
      bench.gateway.receive(envelope({ id: `m${n}`, timestamp: Date.now() + n, text }));
      await bench.pipeline.idle();
      return bench.gateway.lastText();
    },
    sent: () => bench.gateway.sent.map((message) => message.text),
    record: () => bench.turns.forChat(bench.gateway.id, "chat-1")[0]!,
    stored: () => JSON.stringify(bench.sessions.load({ agentId: "nouva", gatewayId: bench.gateway.id, chatId: "chat-1" }).messages),
  };
}

/** The last thing said to the model in its `at`-th request, whatever its kind. */
const told = (bench: Bench, at: number): string => JSON.stringify(bench.requests[at].messages);
const toolsOf = (bench: Bench, at: number): string[] => (bench.requests[at].tools ?? []).map((tool: { function: { name: string } }) => tool.function.name);

describe("in a person's chat", () => {
  test("an answer cut in the middle says so under it, and the conversation keeps the model's own words", async () => {
    const d = await daemon([{ text: "The three steps are: first, open the", cut: true }, { text: "settings page." }]);
    expect(await d.say("how do I do it?")).toBe(`The three steps are: first, open the\n\n${CUT}`);
    expect(d.record().reply).toBe(`The three steps are: first, open the\n\n${CUT}`);
    // The next request goes on from the words the model wrote, with no line of the daemon's in its mouth.
    expect(d.stored()).toContain("first, open the");
    expect(d.stored()).not.toContain("output limit");
    expect(await d.say("continue")).toBe("settings page.");
  });

  test("cut inside a block of code, the block is closed first: the line is not one more line of the code", async () => {
    const d = await daemon([{ text: "Run this:\n```sh\nbun install\nbun run", cut: true }]);
    expect(await d.say("how do I build it?")).toBe(`Run this:\n\`\`\`sh\nbun install\nbun run\n\`\`\`\n\n${CUT}`);
    // A block that was whole is left as it is.
    const whole = await daemon([{ text: "Run this:\n```sh\nbun install\n```\nand then", cut: true }]);
    expect(await whole.say("how do I build it?")).toBe(`Run this:\n\`\`\`sh\nbun install\n\`\`\`\nand then\n\n${CUT}`);
  });

  test("a line that only has code in backticks opens no block, and a block with Windows line ends is closed", async () => {
    const inline = await daemon([{ text: "```npm i``` installs it, then", cut: true }]);
    expect(await inline.say("how do I install it?")).toBe(`\`\`\`npm i\`\`\` installs it, then\n\n${CUT}`);
    const windows = await daemon([{ text: "Run this:\r\n```sh\r\nbun install", cut: true }]);
    expect(await windows.say("how do I build it?")).toBe(`Run this:\r\n\`\`\`sh\r\nbun install\n\`\`\`\n\n${CUT}`);
  });

  test("cut off while it still thought, it is asked again with its tools, and the person reads the answer alone", async () => {
    const d = await daemon([look("a"), THINKING, look("b"), { text: "Both are there." }]);
    expect(await d.say("look at both")).toBe("Both are there.");
    expect(d.sent()).toEqual(["Both are there."]);
    expect(d.bench.requests).toHaveLength(4);
    expect(toolsOf(d.bench, 2)).toContain("look");
    expect(told(d.bench, 2)).toContain("cut off at the output limit");
    // Said in that one request: the next is the conversation as it stands, and so is what is kept.
    expect(told(d.bench, 3)).not.toContain("cut off at the output limit");
    expect(d.stored()).not.toContain("cut off at the output limit");
    expect(d.record()).toMatchObject({ status: "done", reply: "Both are there.", toolCalls: 2 });
  });

  test("cut off twice with nothing done, the person is told it ran out of room, and not to rephrase", async () => {
    const d = await daemon([THINKING, THINKING, { text: "never asked for" }]);
    const said = "I ran out of room before I could answer. Try asking for a smaller piece of it.";
    expect(await d.say("think about everything")).toBe(said);
    expect(d.record().reply).toBe(said);
    expect(d.bench.requests).toHaveLength(2);
  });

  test("cut off twice after some work, its last words are asked for as a turn that is not finished", async () => {
    const d = await daemon([look("a"), THINKING, THINKING, { text: "I looked at a. b is not looked at yet." }]);
    expect(await d.say("look at both")).toBe("I looked at a. b is not looked at yet.");
    expect(told(d.bench, 3)).toContain("Do not call the work finished");
  });
});

describe("in a turn nobody asked for", () => {
  /** The end of a job, or of a helper, coming back to its chat. */
  const wake = async (d: Awaited<ReturnType<typeof daemon>>) => {
    d.bench.pipeline.queueTurn(envelope({ id: "wake-1", timestamp: Date.now(), senderId: SYSTEM_SENDER, text: "[System event: a background job finished]\nIt built the site." }));
    await d.bench.pipeline.idle();
  };

  test("cut off before its first word, it says so: the end of the job was told to nobody", async () => {
    const d = await daemon([THINKING, THINKING]);
    await wake(d);
    const said = "I had something to report here, but ran out of room before I could write it. Ask me how it went.";
    expect(d.sent()).toEqual([said]);
    expect(d.record().reply).toBe(said);
  });

  test("with nothing to add, it stays quiet as it may", async () => {
    const d = await daemon([{ text: "." }]);
    await wake(d);
    expect(d.sent()).toEqual([]);
    expect(d.record()).toMatchObject({ status: "done", reply: "" });
  });
});

describe("for the agent that gave the work away", () => {
  const brief = { goal: "Look at a and b", context: "Both are in the shop.", deliverable: "What each one is." };
  const handOver = { toolCalls: [{ id: "d1", name: "delegate", args: { tasks: [brief] } }] };

  test("a helper cut off once while it thought goes on with its tools and finishes", async () => {
    const d = await daemon([handOver, look("a"), THINKING, look("b"), { text: "a is a lamp, b is a chair." }, { text: "A lamp and a chair." }]);
    expect(await d.say("what are a and b?")).toBe("A lamp and a chair.");
    expect(toolsOf(d.bench, 3)).toContain("look");
    expect(told(d.bench, 5)).toContain("[nouva · success]");
    expect(told(d.bench, 5)).toContain("a is a lamp, b is a chair.");
  });

  test("cut off twice, what it got done comes back as incomplete, with why", async () => {
    const d = await daemon([handOver, look("a"), THINKING, THINKING, { text: "a is a lamp. I did not get to b." }, { text: "Only a so far." }]);
    expect(await d.say("what are a and b?")).toBe("Only a so far.");
    expect(told(d.bench, 5)).toContain("[nouva · incomplete]");
    expect(told(d.bench, 5)).toContain("its replies reached the output limit while it was still thinking");
    expect(told(d.bench, 5)).toContain("a is a lamp. I did not get to b.");
    expect(told(d.bench, 5)).not.toContain("[nouva · success]");
  });

  test("an answer said in the room by the agent that was asked says there that its end is missing", async () => {
    const local = new LocalGateway();
    const d = await daemon(
      [{ toolCalls: [{ id: "a1", name: "ask_agent", args: { agent: "nox", task: "Say why the build failed." } }] }, { text: "It failed at the lint step, because", cut: true }, { text: "I will look at the lint step." }],
      {
        gateways: [local],
        agents: ["nouva", "nox"],
        config: { daemon: { orchestrator: "nouva" }, agents: { mentions_enabled: true } },
        deps: ({ db }) => {
          const rooms = new RoomStore(db);
          rooms.create({ gatewayId: "web:dashboard", chatId: "room-1", agentIds: ["nouva", "nox"], title: "Build" });
          return { rooms, roomMessages: new RoomMessageStore(db) };
        },
      },
    );
    local.dispatch({ text: "@nouva why did it fail?", chatId: "room-1", chatType: "group" });
    await d.bench.pipeline.idle();
    const shown = d.bench.turns.forChat("web:dashboard", "room-1").find((turn) => turn.agentId === "nox")!;
    expect(shown.reply).toBe(`It failed at the lint step, because\n\n${CUT_MESSAGE}`);
    expect(told(d.bench, 2)).toContain("[nox · incomplete]");
    expect(told(d.bench, 2)).toContain("it ran out of output space mid-answer");
  });
});

describe("in a schedule's run", () => {
  const run = async (d: Awaited<ReturnType<typeof daemon>>) => {
    const job = new CronStore({ db: d.bench.db, config: d.bench.config.cron, timezone: "UTC" }).create({
      agentId: "nouva",
      name: "Morning digest",
      trigger: { kind: "cron", expr: "0 7 * * *", tz: "UTC" },
      payload: { kind: "agentTurn", message: "Write the digest." },
      target: { gatewayId: d.bench.gateway.id, chatId: "chat-1" },
      session: "isolated",
      createdBy: "agent:nouva",
    });
    return await d.bench.pipeline.cronExecutors().runTurn({ job, session: { gatewayId: d.bench.gateway.id, chatId: `cron:${job.id}` }, message: "Write the digest.", signal: new AbortController().signal });
  };

  test("cut off before its first word, the run failed and says why: it read as an agent with nothing to report", async () => {
    const d = await daemon([THINKING, THINKING]);
    expect(await run(d)).toEqual({ text: "", error: "it ran out of room before it could answer: its reply reached the output limit while it was still thinking" });
  });

  test("cut off in the middle, its message says that its end is missing", async () => {
    const d = await daemon([{ text: "Today: the price of oranges", cut: true }]);
    expect(await run(d)).toEqual({ text: `Today: the price of oranges\n\n${CUT_MESSAGE}` });
  });
});

test("a side question's answer that was cut says so, and does not offer to go on: nothing of it is kept", async () => {
  const d = await daemon([{ text: "It is the port the", cut: true }]);
  expect(await d.say("/btw what is 18390?")).toBe(`btw: It is the port the\n\n${CUT_MESSAGE}`);
});
