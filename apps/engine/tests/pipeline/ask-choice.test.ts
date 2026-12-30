/**
 * A question an agent asks with choices (`ask_choice`, `pipeline/choices.ts`). An agent that had to ask "which of
 * these?" wrote a numbered list and waited for a typed number, where an approval has buttons.
 *
 * Through the pipeline, as a platform drives it: the question goes out with a button for each choice, one to a row; the
 * turn that asked ends with nothing more said; a press by anybody but the person asked is told whose question it is; the
 * asker's press becomes their next message to the agent, a turn of its own, and settles the question once. Where the
 * chat has no buttons it is the numbered list. A question of an earlier turn is settled when the agent asks again.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messageText, type ButtonPress, type LoadedAgent, type MessageEnvelope, type ToolContext } from "@nouride/shared";
import { routePresses } from "@/modules/gateways/presses.ts";
import { askInChat, choicePresses, listed, OpenChoices } from "@/modules/pipeline/choices.ts";
import { lends } from "@/modules/external-agents/lent-tools.ts";
import { resolveToolset } from "@/modules/tools/registry.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { CHOICE_CHARS, CHOICES_MAX, createAskChoiceTool } from "@/modules/tools/builtins/ask-choice.ts";
import { AutoApprovalGate, conversationOf, envelope, fakeAgent, FakeGateway, type scriptedOpenAI } from "../helpers.ts";
import { toTurnPayload } from "@/modules/turns/transcript.ts";
import { pipelineBench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

const QUESTION = "Which way with the router?";
const CHOICES = ["Keep the old router", "Buy the new one", "Ask me again next week"];
const ask = (id: string, question = QUESTION, choices = CHOICES) => ({ toolCalls: [{ id, name: "ask_choice", args: { question, choices } }] });

/** A one-to-one chat on a fake Telegram with Nouva, who may ask with choices; the presses routed as the boot routes them. */
async function chat(turns: Parameters<typeof scriptedOpenAI>[0], buttons = true, progressStyle: "live" | "summary" = "live", onlyFor?: string) {
  const gateway = new FakeGateway("telegram:main");
  gateway.buttons = buttons;
  gateway.progressStyle = progressStyle;
  const bench = await pipelineBench({
    turns,
    agentToml: `[llm]\nprovider = "test"\n\n[tools]\nenabled = ["ask_choice"]\napproval_required = []\n${onlyFor ? `\n[security]\nsender_allowlist = ["${onlyFor}"]\n` : ""}`,
    config: { gateways: { telegram: { main: { enabled: true, token: "telegram-main", agent: "nouva" } } } },
    configure: (config) => void (config.queue.steerReply = false),
    gateway,
    deps: () => ({ approvals: new AutoApprovalGate() }),
  });
  cleanup.push(bench.dispose);
  bench.pipeline.setTools(new Map([["ask_choice", createAskChoiceTool({ ask: (ctx, question, choices) => bench.pipeline.askChoice(ctx, question, choices) })]]));
  bench.pipeline.attach();
  routePresses(bench.gateways.values(), [bench.pipeline.choicePresses()]);
  const say = (id: string, text: string, from: { senderId: string; senderName: string; senderAlso?: string[] } = { senderId: "100", senderName: "Gading" }) =>
    gateway.receive(envelope({ id, gatewayId: "telegram:main", chatId: "100", chatType: "dm", text, timestamp: Date.now(), ...from }));
  const press = (index: number, data: string, from: { senderId: string; senderName: string; senderAlso?: string[] } = { senderId: "100", senderName: "Gading" }) =>
    gateway.press({ chatId: "100", chatType: "dm", messageId: `telegram:main#${index + 1}`, data, ...from });
  const lastAsked = () => messageText((conversationOf(bench.requests.at(-1)!.messages).filter((message) => message.role === "user").at(-1)?.content ?? "") as never);
  /** The asking turn over: its record marked delivered, the last thing its ending does, so anything it sent is sent. */
  const askingTurnOver = () =>
    eventually(() => (bench.db.prepare<{ delivered: number | null }>("SELECT delivered_at AS delivered FROM turn_records ORDER BY started_at").get()?.delivered ?? 0) > 0, 4_000, "the asking turn's end");
  return { gateway, bench, say, press, lastAsked, askingTurnOver };
}

describe("asked where the chat has buttons", () => {
  test("a button for each choice, one to a row, its words on it; the turn that asked says nothing more; the asker's press is their next message, once", async () => {
    const h = await chat([ask("c1"), { text: "Buying it, then." }]);
    h.say("m1", "should I replace the router?");
    await eventually(() => h.gateway.sent.length === 1 && h.bench.requests.length === 1, 4_000, "the question");
    const [question] = h.gateway.sent;
    expect(question!.text).toBe(QUESTION);
    expect(question!.stacked).toBe(true);
    expect(question!.buttons!.map((button) => button.label)).toEqual(CHOICES);
    const data = question!.buttons!.map((button) => button.data);
    expect(data.every((one) => /^choice:[a-z0-9]{10}:[0-2]$/.test(one) && new TextEncoder().encode(one).length <= 64)).toBe(true);
    // The turn ends with the call: the model is not asked again to say something after the question, and the chat is
    // not told the turn said nothing.
    await h.askingTurnOver();
    expect(h.bench.requests).toHaveLength(1);
    expect(h.gateway.sent).toHaveLength(1);
    // Its record says it answered with nothing more, and owes nothing: nothing is sent again after a restart.
    expect(h.bench.db.prepare<{ reply: string; delivered: number | null }>("SELECT reply, delivered_at AS delivered FROM turn_records ORDER BY started_at").all()).toEqual([{ reply: "", delivered: expect.any(Number) }]);
    expect(h.bench.db.prepare<{ delivered: number }>("SELECT delivered_at AS delivered FROM turn_records").get()!.delivered).toBeGreaterThan(0);

    // Anybody else's press is told whose question it is, and nothing is sent or settled. A one-to-one chat's turn is
    // not given the platform's name for the person, so it is said without one.
    expect(await h.press(0, data[1]!, { senderId: "200", senderName: "Sam" })).toEqual({ notice: "That question is for the person it was asked of." });
    expect(h.gateway.settled).toEqual([]);

    // The asker's: settled with what was picked, and the agent's next turn is asked their pick, as their message.
    expect(await h.press(0, data[1]!)).toEqual({ settled: `${QUESTION}\n\n✅ Buy the new one (Gading)` });
    expect(h.gateway.sent[0]!.buttons).toBeUndefined();
    await eventually(() => h.gateway.sent.length === 2, 4_000, "the answer to the pick");
    expect(h.lastAsked()).toContain("Buy the new one");
    expect(h.gateway.sent[1]!.text).toBe("Buying it, then.");
    // The question and what was asked stay in the conversation: the call and its result, before the pick.
    expect(JSON.stringify(h.bench.requests[1]!.messages)).toContain("Asked, with a button for each answer. Their pick comes as their next message: end your turn now, and do not repeat the question.");

    // Once: the same press again, or another of its buttons, is not open any more.
    expect(await h.press(0, data[2]!)).toEqual({ notice: "That question is not open any more: answer it in words." });
    expect(h.bench.requests).toHaveLength(2);
  });

  test("an agent that answers one person alone, named by their username: their press is taken, and so is what it says", async () => {
    const h = await chat([ask("c1"), { text: "Buying it, then." }], true, "live", "@mira_k");
    const mira = { senderId: "100", senderName: "Mira", senderAlso: ["@mira_k"] };
    h.say("m1", "should I replace the router?", mira);
    await h.askingTurnOver();
    expect(await h.press(0, h.gateway.sent[0]!.buttons![1]!.data, mira)).toEqual({ settled: `${QUESTION}\n\n✅ Buy the new one (Mira)` });
    await eventually(() => h.gateway.sent.length === 2, 4_000, "the answer to the pick");
    expect(h.gateway.sent[1]!.text).toBe("Buying it, then.");
  });

  test("picked as the daemon stops: the question says it is taken, and the next process answers it, by the agent that asked, in a room where words with no tag wake nobody", async () => {
    // The pick was kept in memory alone: the question read "✅ Buy the new one", and no agent ever heard it.
    const h = await chat([ask("c1")]);
    h.bench.config.agents.groupsRequireMention = true;
    h.gateway.receive(envelope({ id: "m1", gatewayId: "telegram:main", chatId: "-814", chatType: "group", mentionsSelf: true, senderId: "100", senderName: "Gading", text: "nouva: should I replace the router?", timestamp: Date.now() }));
    await h.askingTurnOver();
    const [, buy] = h.gateway.sent[0]!.buttons!;

    // Nothing that waits is started any more: it is kept for after the restart.
    h.bench.pipeline.pause();
    expect(await h.gateway.press({ chatId: "-814", chatType: "group", messageId: "telegram:main#1", data: buy!.data, senderId: "100", senderName: "Gading" })).toEqual({ settled: `${QUESTION}\n\n✅ Buy the new one (Gading)` });
    expect(h.bench.requests).toHaveLength(1);

    const gateway = new FakeGateway("telegram:main");
    const next = await h.bench.reboot({ turns: [{ text: "Buying it, then." }], gateway });
    next.pipeline.attach();
    expect(next.pipeline.inbox.reopen(next.inbox.open(Date.now() + 1))).toEqual({ redelivered: 1, stale: 0, interrupted: 0 });
    await next.pipeline.idle();
    expect(gateway.sent.map((sent) => [sent.chatId, sent.text])).toEqual([["-814", "Buying it, then."]]);
    expect(messageText((conversationOf(next.requests[0]!.messages).filter((message) => message.role === "user").at(-1)?.content ?? "") as never)).toContain("Buy the new one");
    // Answered once: nothing of it is left for a restart after that one.
    expect(next.inbox.open(Date.now() + 1)).toEqual([]);
  });

  test("where a turn's steps are summed up in one line at its end, none is posted under the question: it stays the last thing in the chat", async () => {
    const h = await chat([ask("c1"), { text: "Buying it, then." }], true, "summary");
    h.say("m1", "should I replace the router?");
    await eventually(() => h.gateway.sent.length >= 1, 4_000, "the question");
    await h.askingTurnOver();
    expect(h.gateway.sent.map((message) => message.text)).toEqual([QUESTION]);
  });

  test("a question of an earlier turn, still open, is settled when the agent asks again: its buttons would answer what is no longer asked", async () => {
    const h = await chat([ask("c1"), ask("c2", "And when?", ["Today", "Tomorrow"])]);
    h.say("m1", "should I replace the router?");
    await eventually(() => h.gateway.sent.length === 1 && h.bench.requests.length === 1, 4_000, "the first question");
    const first = h.gateway.sent[0]!.buttons!.map((button) => button.data);
    // They answered in words; the agent asks the next thing.
    h.say("m2", "the new one");
    await eventually(() => h.gateway.sent.length === 2 && h.bench.requests.length === 2, 4_000, "the second question");
    await eventually(() => h.gateway.settled.length === 1, 2_000, "the first settled");
    expect(h.gateway.settled).toEqual([{ messageId: "telegram:main#1", text: `${QUESTION}\n\n(Not answered here: a later question took its place.)` }]);
    expect(await h.press(0, first[0]!)).toEqual({ notice: "That question is not open any more: answer it in words." });
    expect(h.gateway.sent[1]!.buttons!.map((button) => button.label)).toEqual(["Today", "Tomorrow"]);
  });
  test("two questions asked in one turn both stay open: only an earlier turn's are settled", async () => {
    const both = { toolCalls: [...ask("c1").toolCalls, ...ask("c2", "And when?", ["Today", "Tomorrow"]).toolCalls] };
    const h = await chat([both, { text: "Noted." }]);
    h.say("m1", "should I replace the router?");
    await eventually(() => h.gateway.sent.length === 2, 4_000, "both questions");
    await h.askingTurnOver();
    expect(h.gateway.settled).toEqual([]);
    const first = h.gateway.sent[0]!.buttons!.map((button) => button.data);
    expect(await h.press(0, first[0]!)).toEqual({ settled: `${QUESTION}\n\n✅ Keep the old router (Gading)` });
  });
});

describe("asked where the chat has no buttons", () => {
  test("the choices numbered under the question; the turn says nothing more; a typed answer is the next message as any is", async () => {
    const h = await chat([ask("c1"), { text: "Buying it, then." }], false);
    h.say("m1", "should I replace the router?");
    await eventually(() => h.gateway.sent.length === 1 && h.bench.requests.length === 1, 4_000, "the question");
    expect(h.gateway.sent[0]).toMatchObject({ text: `${QUESTION}\n\n1. Keep the old router\n2. Buy the new one\n3. Ask me again next week` });
    expect(h.gateway.sent[0]!.buttons).toBeUndefined();
    await h.askingTurnOver();
    expect(h.gateway.sent).toHaveLength(1);
    h.say("m2", "2");
    await eventually(() => h.gateway.sent.length === 2, 4_000, "the answer");
    expect(h.lastAsked()).toContain("2");
    expect(JSON.stringify(h.bench.requests[1]!.messages)).toContain("Asked, with the answers numbered: this chat has no buttons.");
  });
});

describe("kept on the turn that asked", () => {
  test("its words and choices on the record, which is what the dashboard reads; the turn after asked nothing", async () => {
    // The dashboard's connection keeps nothing it sends: the question was in no conversation there, only what the
    // agent said after it ("Waiting for your choice.").
    const h = await chat([ask("c1"), { text: "Buying it, then." }], false);
    h.say("m1", "should I replace the router?");
    await h.askingTurnOver();
    h.say("m2", "2");
    await eventually(() => h.gateway.sent.length === 2, 4_000, "the answer");
    await eventually(() => h.bench.turns.forChat("telegram:main", "100").every((turn) => turn.status !== "running"), 4_000, "both turns over");
    const [asked, answered] = h.bench.turns.forChat("telegram:main", "100");
    expect(asked!.question).toEqual({ text: QUESTION, choices: CHOICES });
    expect(toTurnPayload(asked!).question).toEqual({ text: QUESTION, choices: CHOICES });
    expect(answered!.question).toBeUndefined();
    expect("question" in toTurnPayload(answered!)).toBe(false);
  });
});

describe("the tool", () => {
  const tool = createAskChoiceTool({ ask: async () => ({ buttons: true }) });
  const ctx = { agentId: "nouva", gatewayId: "telegram:main", chatId: "100", chatType: "dm", senderId: "100" } as ToolContext;
  const run = (args: Record<string, unknown>) => tool.execute(args, ctx);

  test("tells a model when to use it, and to end its turn after", () => {
    expect(tool.definition.description).toBe(
      "Ask the person here a question with two to five answers to pick: buttons where the chat has them, else a numbered list. Their pick comes as their next message: end your turn after asking, without repeating the question. A question with open answers goes in your reply.",
    );
    expect(tool.requiresApproval).toBe(false);
  });

  test("refuses what a button cannot carry, before anything is sent", async () => {
    let sent = 0;
    const counted = createAskChoiceTool({ ask: async () => ((sent += 1), { buttons: true }) });
    const refused = async (args: Record<string, unknown>) => {
      const result = await counted.execute(args, ctx);
      expect(result.isError).toBe(true);
      return String(result.content);
    };
    expect(await refused({ choices: ["a", "b"] })).toBe("`question` is what you ask.");
    expect(await refused({ question: "Which?", choices: ["only one"] })).toBe(`\`choices\` holds two to ${CHOICES_MAX} answers. For a question with no fixed answers, ask it in your reply.`);
    expect(await refused({ question: "Which?", choices: ["a", "b", "c", "d", "e", "f"] })).toContain("two to 5 answers");
    expect(await refused({ question: "Which?", choices: ["a", "x".repeat(CHOICE_CHARS + 1)] })).toBe(`"${"x".repeat(CHOICE_CHARS + 1)}" is longer than a button holds (${CHOICE_CHARS} characters): a few words each, and the detail in the question.`);
    expect(await refused({ question: "Which?", choices: ["Yes", " yes "] })).toBe("two choices say the same.");
    expect(await refused({ question: "Which?", choices: ["Yes", "   "] })).toBe("a choice cannot be empty.");
    expect(await refused({ question: "Which?", choices: "Yes, No" })).toBe("`choices` is a list of the answers to pick from, each a few words.");
    expect(await refused({ question: "x".repeat(1_001), choices: ["a", "b"] })).toContain("at most 1000 characters");
    expect(sent).toBe(0);
    // Exactly at the limits it goes.
    expect((await counted.execute({ question: "Which?", choices: ["x".repeat(CHOICE_CHARS), "b", "c", "d", "e"] }, ctx)).isError).toBe(false);
  });

  test("a refusal to send is the call's error, not an answer", async () => {
    const refusing = createAskChoiceTool({ ask: async () => ({ refused: "this chat's connection is not there now: ask in your reply" }) });
    expect(await refusing.execute({ question: "Which?", choices: ["a", "b"] }, ctx)).toEqual({ content: "Not asked: this chat's connection is not there now: ask in your reply.", isError: true });
    expect((await run({ question: "Which?", choices: ["a", "b"] })).isError).toBe(false);
  });
});

describe("what a press needs", () => {
  const agentOf = (id: string) => ({ config: { id } }) as LoadedAgent;
  const owner = (choices: OpenChoices, mayAsk = true) => {
    const back: MessageEnvelope[] = [];
    const to: string[] = [];
    const ctx = { choices, pressed: (one: MessageEnvelope, agentId: string) => void (back.push(one), to.push(agentId)) };
    const presses = choicePresses({ ctx, agent: (id) => (id === "nouva" ? agentOf(id) : undefined), mayAsk: () => mayAsk, platform: () => "telegram", now: () => 7 });
    return { back, to, presses };
  };
  const press = (data: string, over: Partial<ButtonPress> = {}): ButtonPress => ({ gatewayId: "telegram:main", chatId: "100", chatType: "group", messageId: "m", data, senderId: "100", senderName: "Gading", ...over });
  const asked = (over: Record<string, unknown> = {}) => ({ agentId: "nouva", gatewayId: "telegram:main", chatId: "100", turnId: "t1", question: QUESTION, choices: CHOICES, of: { id: "100", name: "Gading" }, messageId: "m", ...over });

  test("the pick goes to the agent that asked, as the presser's message there, in the presser's name", async () => {
    const choices = new OpenChoices();
    const { back, to, presses } = owner(choices);
    const key = choices.keep(asked());
    expect(presses.owns(`choice:${key}:0`)).toBe(true);
    expect(presses.owns("chain:go:x")).toBe(false);
    await presses.press(press(`choice:${key}:2`));
    expect(back).toEqual([{ id: `choice:${key}`, gateway: "telegram", gatewayId: "telegram:main", chatId: "100", chatType: "group", senderId: "100", senderName: "Gading", text: "Ask me again next week", timestamp: 7, raw: null }]);
    expect(to).toEqual(["nouva"]);
  });

  test("not open: another chat, another connection, a choice it does not have, an agent gone, a restart", async () => {
    const choices = new OpenChoices();
    const key = choices.keep(asked());
    const gone = { notice: "That question is not open any more: answer it in words." };
    expect(await owner(choices).presses.press(press(`choice:${key}:0`, { chatId: "999" }))).toEqual(gone);
    expect(await owner(choices).presses.press(press(`choice:${key}:0`, { gatewayId: "telegram:other" }))).toEqual(gone);
    expect(await owner(choices).presses.press(press(`choice:${key}:3`))).toEqual(gone);
    const otherAgent = new OpenChoices();
    expect(await owner(otherAgent).presses.press(press(`choice:${otherAgent.keep(asked({ agentId: "nox" }))}:0`))).toEqual(gone);
    // A restart begins with nothing kept.
    expect(await owner(new OpenChoices()).presses.press(press(`choice:${key}:0`))).toEqual(gone);
    // None of those took it: the person asked still can.
    const { back, presses } = owner(choices);
    await presses.press(press(`choice:${key}:0`));
    expect(back).toHaveLength(1);
  });

  test("asked of nobody (a scheduled job's turn): whoever may talk to the agent there, and nobody the door would not let in", async () => {
    const choices = new OpenChoices();
    const key = choices.keep(asked({ of: null }));
    expect(await owner(choices, false).presses.press(press(`choice:${key}:0`, { senderId: "300" }))).toEqual({ notice: "Only someone who may talk to that agent here can answer it." });
    const { back, presses } = owner(choices);
    await presses.press(press(`choice:${key}:0`, { senderId: "300", senderName: "Ann" }));
    expect(back.map((one) => [one.senderId, one.text])).toEqual([["300", "Keep the old router"]]);
    // The person asked, let in no more, is refused as anybody would be; a turn that had no name for them says so.
    const again = new OpenChoices();
    expect(await owner(again, false).presses.press(press(`choice:${again.keep(asked())}:0`))).toEqual({ notice: "That question is for Gading to answer." });
    expect(await owner(again).presses.press(press(`choice:${again.keep(asked({ of: { id: "100", name: "" } }))}:0`, { senderId: "200" }))).toEqual({ notice: "That question is for the person it was asked of." });
  });

  test("what is kept is bounded: the oldest question goes, and so does the oldest turn that asked", () => {
    const choices = new OpenChoices();
    const first = choices.keep(asked());
    for (let n = 0; n < 100; n += 1) choices.keep(asked());
    expect(choices.get(first)).toBeUndefined();
    choices.asks("first");
    expect(choices.hasAsked("first")).toBe(true);
    expect(choices.hasAsked(undefined)).toBe(false);
    for (let n = 0; n < 100; n += 1) choices.asks(`t${n}`);
    expect(choices.hasAsked("first")).toBe(false);
    expect(choices.hasAsked("t0")).toBe(true);
    expect(choices.hasAsked("t99")).toBe(true);
  });

  test("the turn counts as asking before the question is sent, so no progress line begins under it while it goes out", async () => {
    const choices = new OpenChoices();
    const gateway = new FakeGateway("telegram:main");
    gateway.buttons = true;
    const seen: boolean[] = [];
    const send = gateway.send.bind(gateway);
    gateway.send = async (msg) => (seen.push(choices.hasAsked("t1")), send(msg));
    const turns = { deps: { gateways: new Map([["telegram:main", gateway]]) }, voice: { voiceGatewayId: (_: string, id: string) => id }, choices } as never;
    expect(await askInChat(turns, { agentId: "nouva", gatewayId: "telegram:main", chatId: "100", senderId: "100", turnId: "t1" } as ToolContext, QUESTION, CHOICES)).toEqual({ buttons: true });
    expect(seen).toEqual([true]);
    expect(choices.hasAsked("t1")).toBe(true);
  });

  test("a question the connection refused is not kept, and the turn did not ask", async () => {
    const choices = new OpenChoices();
    const gateway = new FakeGateway("telegram:main");
    gateway.buttons = true;
    gateway.failSend = new Error("Forbidden: bot was blocked by the user");
    const turns = { deps: { gateways: new Map([["telegram:main", gateway]]) }, voice: { voiceGatewayId: (_: string, id: string) => id }, choices } as never;
    const ctx = { agentId: "nouva", gatewayId: "telegram:main", chatId: "100", senderId: "100", turnId: "t1" } as ToolContext;
    expect(await askInChat(turns, ctx, QUESTION, CHOICES)).toEqual({ refused: "the question could not be sent: Forbidden: bot was blocked by the user" });
    expect(choices.earlier({ agentId: "nouva", gatewayId: "telegram:main", chatId: "100", turnId: "t2" })).toEqual([]);
    expect(choices.hasAsked("t1")).toBe(false);
  });

  test("it comes with send, and is lent to an agent on a coding CLI", () => {
    const sendFile = { requiresApproval: false, definition: { name: "send", description: "", parameters: {} }, execute: async () => ({ content: "", isError: false }) };
    const registry = new Map([["send", sendFile], ["ask_choice", createAskChoiceTool({ ask: async () => ({ buttons: true }) })]]);
    const agent = fakeAgent({ config: { ...fakeAgent().config, tools: { enabled: ["send"], approvalRequired: [], blocked: [] } } });
    expect(resolveToolset(agent, registry as never, DEFAULT_CONFIG.security).definitions.map((tool) => tool.name).sort()).toEqual(["ask_choice", "send"]);
    expect(lends("ask_choice")).toBe(true);
  });

  test("in a mission it is not asked: the mission's own question waits for its answer", async () => {
    const turns = { deps: { gateways: new Map() }, voice: { voiceGatewayId: (_: string, id: string) => id }, choices: new OpenChoices() } as never;
    expect(await askInChat(turns, { agentId: "nouva", gatewayId: "web:mission", chatId: "msn_1", senderId: "100" } as ToolContext, QUESTION, CHOICES)).toEqual({
      refused: "In a mission, ask with `mission` (action `ask`) and its `options`: the mission waits for the answer.",
    });
    expect(listed("Which?", ["a", "b"])).toBe("Which?\n\n1. a\n2. b");
  });
});

describe("the skills that ask a fixed choice before they start", () => {
  const skill = (name: string) => readFileSync(join(import.meta.dir, "../../../../content/skills", name, "SKILL.md"), "utf8").replace(/\s+/g, " ");

  test("ask it with the tool when it is the one thing left, each choice short enough for a button", () => {
    expect(skill("motion-graphics")).toContain(
      'When where it is watched is the one thing left to ask, ask it with `ask_choice` ("A screen or YouTube (16:9)", "Reels, TikTok or Shorts (9:16)", "A feed post (4:5)"): where the chat has buttons they press one.',
    );
    // Every choice it names fits a button.
    const said = skill("motion-graphics");
    const named = said.slice(said.indexOf("ask it with `ask_choice`"), said.indexOf("they press one"));
    const choices = [...named.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
    expect(choices.length).toBeGreaterThanOrEqual(2);
    expect(choices.every((choice) => choice.length <= CHOICE_CHARS)).toBe(true);
  });

  test("a page's skills ask no form first: a mockup, a deck, a diagram and a chart are made at once, as a page, and the person turns it after", () => {
    // Asked for a mockup, an agent asked how it should be delivered, and the page reached the dashboard only when the
    // person asked where it was: the form is no question of theirs now. A diagram and a chart are pages too.
    for (const name of ["mockup-design", "slides", "diagrams", "data-sheets"]) expect(skill(name), name).not.toContain("ask_choice");
    expect(skill("diagrams")).toContain("Ask nothing before the first one: what the request leaves open you choose, and say what in a line.");
    expect(skill("data-sheets")).toContain("Ask nothing about how to deliver it.");
  });
});
