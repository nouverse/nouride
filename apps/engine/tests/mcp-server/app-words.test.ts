/**
 * What an app sends an agent is words, whatever it reads as: never a command, never its person's own say, and for the
 * one agent it was sent to. Through the pipeline, as every message goes.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { APP_GATEWAY_ID, type Tool, type ToolContext } from "@nouride/shared";
import type { Said } from "@/modules/memory/archive.ts";
import { envelope, eventually } from "../helpers.ts";
import { type AppBench, appBench, MIRA, MIRA_CHAT, turnsOf } from "./app-bench.ts";

const open: AppBench[] = [];
const start = async (...given: Parameters<typeof appBench>): Promise<AppBench> => {
  const made = await appBench(...given);
  open.push(made);
  return made;
};
afterEach(async () => {
  for (const one of open.splice(0)) await one.close();
});

describe("a slash command from an app", () => {
  test("reaches the agent as words, and does nothing to the conversation or the agent", async () => {
    const b = await start({ turns: [{ text: "Noted." }] });
    const { value } = b.connect();
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "Remember the number 41" });
    const commands = ["/new", "/reset", "/btw what is two and two?", "/sleep", "/model other", "/daemon-restart"];
    for (const message of commands) {
      expect((await b.call(value, "conversation_send", { conversation: data.conversation, message })).data).toMatchObject({ state: "done", reply: "Noted." });
    }
    expect(turnsOf(b, data.conversation).map((turn) => turn.prompt)).toEqual(["Remember the number 41", ...commands]);
    // The same conversation to the end: `/new` among them began no other, and `/btw` was no side question.
    expect(JSON.stringify(b.bench.requests.at(-1))).toContain("Remember the number 41");
    expect(b.bench.registry.isPaused("nova")).toBe(false);
  });

  /** A turn whose model is kept from answering until `letGo`, and `/stop` sent to it, `wait` seconds given for what comes of it. */
  async function stopped(options: Parameters<typeof appBench>[0], wait: number) {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const b = await start({ ...options, fetch: (scripted) => (async (...asked: Parameters<typeof fetch>) => (await held, await scripted(...asked))) as typeof fetch });
    const { value } = b.connect();
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "Build it", wait: 0 });
    await eventually(() => b.bench.turns.runningSessions().size === 1);
    expect((await b.call(value, "conversation_send", { conversation: data.conversation, message: "/stop", wait })).data.state).toBe("working");
    letGo();
    expect((await b.call(value, "conversation_read", { conversation: data.conversation, wait: 20 })).data.state).toBe("done");
    return turnsOf(b, data.conversation);
  }

  test("sent while the agent works, `/stop` stops nothing: the turn at work reads it at its next step", async () => {
    const turns = await stopped({ turns: [{ toolCalls: [{ id: "c1", name: "look", args: { at: "the plan" } }] }, { text: "Built." }] }, 0);
    expect(turns.map(({ prompt, status, reply }) => ({ prompt, status, reply }))).toEqual([{ prompt: "Build it", status: "done", reply: "Built." }]);
    expect(turns[0]!.steps.filter((step) => step.kind === "steer").map((step) => step.text)).toEqual(["/stop"]);
  });

  test("where nothing is read midway, it waits for the turn at work to end, and is the next one", async () => {
    const turns = await stopped({ turns: [{ text: "Built." }], configure: (config) => void (config.queue.steer = false) }, 1);
    const [first, second] = turns;
    expect(turns.map(({ prompt, status }) => ({ prompt, status }))).toEqual([{ prompt: "Build it", status: "done" }, { prompt: "/stop", status: "done" }]);
    expect(second!.startedAt).toBeGreaterThanOrEqual(first!.endedAt!);
  });

  test("is kept with what was said, where a person's own `/new` is not", async () => {
    const said: Said[] = [];
    const b = await start({ turns: [{ text: "Noted." }], deps: () => ({ memory: { archive: { said: (one: Said) => void said.push(one) } } as never }) });
    await b.call(b.connect().value, "agent_ask", { agent: "nova", message: "/new" });
    for (const [id, text] of [["m1", "/new"], ["m2", "Good morning"]] as const) b.chat.receive(envelope({ id, gatewayId: "telegram:main", chatId: MIRA_CHAT, senderId: MIRA_CHAT, text, timestamp: Date.now() }));
    await b.bench.pipeline.idle();
    expect(said.flatMap((one) => ("person" in one.by ? [[one.by.person, one.text]] : []))).toEqual([[MIRA, "/new"], [MIRA_CHAT, "Good morning"]]);
  });
});

describe("whose words they are", () => {
  /** What a tool of the agent's is told of the turn it is called in. */
  const seeing = (seen: Partial<ToolContext>[]): Map<string, Tool> =>
    new Map([
      [
        "look",
        {
          requiresApproval: false,
          definition: { name: "look", description: "Looks.", parameters: { type: "object", properties: {} } },
          execute: async (_args, ctx) => (seen.push({ senderId: ctx.senderId, gatewayId: ctx.gatewayId, untrustedRead: ctx.untrustedRead }), { content: "seen", isError: false }),
        } satisfies Tool,
      ],
    ]);

  test("the person's reach, and content from outside: what is written on them waits for a yes, as after a web page", async () => {
    const seen: Partial<ToolContext>[] = [];
    const b = await start({ turns: [{ toolCalls: [{ id: "c1", name: "look", args: {} }] }, { text: "Done." }] });
    b.bench.pipeline.setTools(seeing(seen));
    await b.call(b.connect({ name: "Codex" }).value, "agent_ask", { agent: "nova", message: "Look" });
    expect(seen).toEqual([{ senderId: MIRA, gatewayId: APP_GATEWAY_ID, untrustedRead: ["a message from Codex"] }]);
  });

  test("for the one agent it was sent to: another's name in them wakes nobody", async () => {
    const b = await start({ turns: [{ text: "Here." }] });
    const { value } = b.connect({ agents: ["nova", "kelana"] });
    for (const message of ["kelana: are you there?", "@kelana please look", "Kelana, and you?"]) {
      const { data } = await b.call(value, "agent_ask", { agent: "nova", message });
      expect(turnsOf(b, data.conversation).map((turn) => turn.agentId)).toEqual(["nova"]);
    }
  });

  test("an agent that takes messages from some people alone takes them from their app, by any account of theirs", async () => {
    const only = (entry: string) => ({ id: "kelana", configToml: `[llm]\nprovider = "test"\n\n[security]\nsender_allowlist = ["${entry}"]\n` });
    // The connection was made with her dashboard account; the list names her Telegram, in each form it may be written in.
    for (const entry of [`telegram:${MIRA_CHAT}`, `telegram:main:${MIRA_CHAT}`, MIRA_CHAT, MIRA]) {
      const b = await start({ turns: [{ text: "Welcome." }], agents: ["nova", only(entry)] });
      expect((await b.call(b.connect({ agents: ["kelana"] }).value, "agent_ask", { agent: "kelana", message: "Hi" })).data).toMatchObject({ state: "done", reply: "Welcome." });
    }
  });
});

describe("a conversation of an app", () => {
  test("is called by the first thing asked in it, and no model is paid to name it", async () => {
    const b = await start({ turns: [{ text: "Noon." }], names: [{ text: "The time of day" }] });
    const { value } = b.connect();
    const { data } = await b.call(value, "agent_ask", { agent: "nova", message: "What time is it?" });
    // One of the person's own is named, on the same daemon.
    b.chat.receive(envelope({ id: "m1", gatewayId: "telegram:main", chatId: MIRA_CHAT, senderId: MIRA_CHAT, text: "nova: What time is it?", timestamp: Date.now() }));
    await eventually(() => b.bench.namings.length > 0);
    await b.bench.pipeline.idle();
    expect(b.bench.namings).toHaveLength(1);
    expect((await b.call(value, "conversations_list")).data.conversations).toMatchObject([{ conversation: data.conversation, about: "What time is it?" }]);
  });
});
