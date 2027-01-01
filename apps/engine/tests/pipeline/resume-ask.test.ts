/**
 * A turn cut off longer ago than one is taken up unasked is asked about, once (`modules/pipeline/resume-ask.ts`).
 *
 * A turn a restart cut off told its person "I'll carry on once I'm back", and was taken up by itself only when the
 * daemon was back within a quarter of an hour. Past that nothing happened, ever: on a box in a shop a power cut of an
 * hour is ordinary, and whoever was waiting does not know to say "continue". Each case here is a process stopped or
 * lost and the next one booted the way `index.ts` boots it: the journals closed, the gateways up, then what the restart
 * owes (`boot/durable.ts`), with the words a chat reads asserted whole.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { openDatabase } from "@nouride/runtime";
import type { ChatMessage, MessageEnvelope, Tool } from "@nouride/shared";
import { recoverTurns, resumeAfterBoot } from "@/boot/durable.ts";
import { stopTurns } from "@/boot/interrupted.ts";
import { Notifier } from "@/commons/notify.ts";
import { migrate } from "@/db/index.ts";
import { MIGRATIONS } from "@/db/migrations.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { carryingOnOwed, providerResumesOwed } from "@/modules/pipeline/provider-resume.ts";
import { ASK_WITHIN_MS, continuePresses } from "@/modules/pipeline/resume-ask.ts";
import { carryingOnSentence, closeTurn, interruptionReport, resumeQuestion, retrySentence, sayContinueSentence } from "@/modules/turns/close.ts";
import { cutAsksSentence } from "@/modules/turns/cut-calls.ts";
import { SCHEDULED } from "@/modules/turns/turns.store.ts";
import { envelope, FakeGateway, type scriptedOpenAI } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const BOT = "telegram:nouva";
const CHAT = "814";

const benches: Bench[] = [];
afterEach(() => {
  for (const made of benches.splice(0)) made.dispose();
});

const QUESTION = `I have not carried on by myself, since it was a while ago. Say "continue" and I will pick it up.`;

/** The first process of an install: one agent with a tool, on a Telegram bot. */
async function install(options: { turns?: Parameters<typeof scriptedOpenAI>[0]; duringTool?: (bench: Bench) => void } = {}): Promise<Bench> {
  const bench = await pipelineBench({
    turns: options.turns ?? [],
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["probe"]\n',
    gateway: new FakeGateway(BOT),
    maxAttempts: 1,
    deps: roomLog,
  });
  benches.push(bench);
  bench.pipeline.setTools(probing(() => options.duringTool?.(bench)));
  bench.pipeline.attach();
  return bench;
}

/** What a room was heard to say, on disk: it is what tells a room from a one-to-one chat after a restart. */
const roomLog = ({ db }: Pick<Bench, "db">) => ({ roomMessages: new RoomMessageStore(db) });

/** Its one tool, and what happens as it runs. */
function probing(during: () => void): Map<string, Tool> {
  let runs = 0;
  const probe: Tool = {
    requiresApproval: false,
    definition: { name: "probe", description: "checks a thing", parameters: { type: "object", properties: {} } },
    async execute() {
      runs += 1;
      during();
      return { content: `probe ${runs} ok`, isError: false };
    },
  };
  return new Map([["probe", probe]]);
}

/** A person's message in the bot's one-to-one chat, answered or cut off before this returns. */
async function says(bench: Bench, text: string, id = "m1", over: Partial<MessageEnvelope> = {}): Promise<void> {
  bench.gateway.receive(envelope({ id, gatewayId: BOT, chatId: CHAT, senderId: CHAT, text, timestamp: Date.now(), ...over }));
  await bench.pipeline.idle();
}

/** A turn the shutdown stopped after its first step, as the daemon stops one: asked to stop, closed, its chat told. */
async function stoppedMidWork(over: Partial<MessageEnvelope> = {}): Promise<{ bench: Bench; turnId: string }> {
  const bench = await install({ turns: [{ toolCalls: [{ id: "c1", name: "probe", args: {} }] }, { text: "never asked for" }], duringTool: (made) => made.pipeline.pause() });
  await says(bench, "deploy the site", "m1", over);
  const turnId = bench.db.prepare<{ id: string }>("SELECT id FROM turn_records WHERE message_id = 'm1'").get()!.id;
  return { bench, turnId };
}

/** Move a turn into the past: it began and ended `ms` earlier than it did. */
function aged(bench: Bench, turnId: string, ms: number): void {
  bench.db.prepare("UPDATE turn_records SET started_at = started_at - ?, ended_at = ended_at - ? WHERE id = ?").run(ms, ms, turnId);
}

/** What the last boot put on its chats' timelines, as the dashboard reads them. */
let timeline: { chatId: string; text: string }[] = [];

/** The next process over the same install, booted as `index.ts` boots one. Its gateway carries buttons unless told not to. */
async function restart(previous: Bench, options: { answers?: string[]; buttons?: boolean; workFrom?: number; gateways?: FakeGateway[]; turns?: Parameters<typeof scriptedOpenAI>[0]; duringTool?: (bench: Bench) => void } = {}): Promise<Bench> {
  previous.pipeline.pause();
  timeline = [];
  const gateway = new FakeGateway(BOT);
  if (options.buttons !== false) gateway.buttons = true;
  const next = await previous.reboot({
    turns: options.turns ?? (options.answers ?? ["deployed"]).map((text) => ({ text })),
    maxAttempts: 1,
    deps: roomLog,
    ...(options.gateways ? { gateways: [gateway, ...options.gateways] } : { gateway }),
  });
  // Before anything listens: what the last process left unfinished is closed (`boot/stores.ts`).
  const log = new RoomMessageStore(next.db);
  const recovered = recoverTurns({ ...next.durable, sessions: next.sessions, turns: next.turns, isRoom: (gatewayId, chatId) => log.isRoom(gatewayId, chatId), maxTurns: 200, ...(options.workFrom ? { workFrom: options.workFrom } : {}) });
  next.pipeline.setTools(options.duringTool ? probing(() => options.duringTool!(next)) : new Map());
  next.pipeline.attach();
  routePresses(next.gateways.values(), [continuePresses({ turns: next.turns, resume: (turn, why) => next.pipeline.resumeTurn(turn, why), isAdmin: () => false })]);
  await resumeAfterBoot({
    recovered, orphaned: [], stores: next.durable, startedAt: Date.now(), pipeline: next.pipeline, turns: next.turns,
    notifier: new Notifier({ gateways: next.gateways }), chatEvents: { record: (event) => (timeline.push({ chatId: event.chatId, text: event.text }), null) },
    ...(options.workFrom ? { workFrom: options.workFrom } : {}),
  });
  await next.pipeline.idle();
  // The gateway the bench made is the one the test reads, whichever list it went in by.
  return { ...next, gateway };
}

const resumptions = (bench: Bench): string[] =>
  bench.db.prepare<{ message_id: string }>("SELECT message_id FROM turn_records WHERE message_id LIKE 'resume:%' ORDER BY started_at").all().map((row) => row.message_id);
const askedAt = (bench: Bench, turnId: string): number | null =>
  bench.db.prepare<{ resume_asked_at: number | null }>("SELECT resume_asked_at FROM turn_records WHERE id = ?").get(turnId)?.resume_asked_at ?? null;
const said = (bench: Bench): string[] => bench.gateway.sent.map((message) => message.text);

/** A turn the last process's shutdown closed, written as its record holds it — for the turns no chat would start. */
function closedByShutdown(bench: Bench, over: { gatewayId?: string; chatId?: string; cause?: { via: string; job: string }; messageId?: string } = {}): string {
  const gatewayId = over.gatewayId ?? BOT;
  const chatId = over.chatId ?? CHAT;
  const id = bench.turns.begin({
    sessionId: `ses_nouva:${gatewayId}:${chatId}`, agentId: "nouva", gatewayId, chatId, prompt: "deploy the site", senderId: CHAT,
    ...(over.messageId ? { messageId: over.messageId } : {}),
    ...(over.cause ? { cause: over.cause } : {}),
  });
  bench.turns.finish(id, { status: "interrupted", reply: "⚠️ I was interrupted by a restart…", error: "the daemon restarted while this turn was running" });
  return id;
}

/** A turn lost in a crash `ago` before now: its record still running, its journal open with a call that was running. */
function lostInCrash(bench: Bench, ago: number, over: { chatId?: string; messageId?: string; prompt?: string } = {}): string {
  const at = Date.now() - ago;
  const chatId = over.chatId ?? CHAT;
  const turnId = bench.turns.begin({ sessionId: `ses_nouva:${BOT}:${chatId}`, agentId: "nouva", gatewayId: BOT, chatId, prompt: over.prompt ?? "deploy the site", senderId: CHAT, messageId: over.messageId ?? "m1" });
  bench.db.prepare("UPDATE turn_records SET started_at = ? WHERE id = ?").run(at, turnId);
  const question: ChatMessage = { role: "user", content: "deploy the site", timestamp: at };
  const journal = bench.journal.open(turnId, { agentId: "nouva", gatewayId: BOT, chatId, kind: "chat", startedAt: at }, question);
  journal.record({ role: "assistant", content: "", toolCalls: [{ id: "r1", name: "read", arguments: { path: "site.toml" } }], timestamp: at });
  journal.started(["r1"]);
  journal.record({ role: "tool", toolCallId: "r1", content: "[site] name = x", timestamp: at });
  journal.record({ role: "assistant", content: "", toolCalls: [{ id: "e1", name: "exec", arguments: { command: "./deploy.sh" } }], timestamp: at });
  journal.started(["e1"]);
  return turnId;
}

/**
 * A coding CLI's turn lost in a crash: begun `begun` ago, its last step `lastStep` ago. Its journal holds the question
 * alone, since the CLI runs its own tools, and its steps are in the event stream.
 */
function cliLostInCrash(bench: Bench, begun: number, lastStep: number): string {
  const at = Date.now() - begun;
  const turnId = bench.turns.begin({ sessionId: `ses_nouva:${BOT}:${CHAT}`, agentId: "nouva", gatewayId: BOT, chatId: CHAT, prompt: "deploy the site", senderId: CHAT, messageId: "m1" });
  bench.journal.open(turnId, { agentId: "nouva", gatewayId: BOT, chatId: CHAT, kind: "chat", startedAt: at }, { role: "user", content: "deploy the site", timestamp: at });
  bench.turns.step(turnId, "tool", "npm run build", { callId: "c1", name: "Bash" });
  bench.db.prepare("UPDATE turn_records SET started_at = ? WHERE id = ?").run(at, turnId);
  bench.db.prepare("UPDATE events SET at = CASE kind WHEN 'turn' THEN ? ELSE ? END WHERE turn_id = ?").run(at, Date.now() - lastStep, turnId);
  return turnId;
}

describe("as the daemon stops", () => {
  test("the notice says what each case brings, and promises neither", async () => {
    const { bench } = await stoppedMidWork();
    expect(said(bench).at(-1)).toBe(
      '⚠️ I was interrupted by a restart while working on "deploy the site". Done: `probe`. Everything I did is kept. ' +
        "If I'm back within 15 minutes I'll carry on by myself; after that I'll ask you first.",
    );
  });

  test("a reply is named by the words of its own, not by those it answers, as it stops and at the next boot", async () => {
    const { bench, turnId } = await stoppedMidWork({ replyTo: "q1", quotedText: "The site is ready. Shall I?", quotedSender: "Nouva" });
    expect(said(bench).at(-1)).toContain('I was interrupted by a restart while working on "deploy the site".');
    aged(bench, turnId, HOUR);
    const next = await restart(bench);
    expect(said(next)).toEqual([`I was cut off 1 hour ago while working on "deploy the site". ${QUESTION}`]);
  });

  test("a turn stopped before it did anything says the same of its answer", () => {
    const closed = closeTurn([{ message: { role: "user", content: "what is this?" } }], { kind: "restart" });
    expect(interruptionReport(closed, "what is this?", { kind: "if-soon", withinMs: 15 * MINUTE }, false)).toBe(
      `⚠️ I was interrupted by a restart before I could answer "what is this?". Your message is kept. If I'm back within 15 minutes I'll answer it by myself; after that I'll ask you first.`,
    );
  });
});

describe("a turn the shutdown stopped, at the next boot", () => {
  test("five minutes on: carried on by itself, and nobody is asked", async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, 5 * MINUTE);
    const next = await restart(bench);

    expect(resumptions(next)).toEqual([`resume:${turnId}`]);
    expect(said(next)).toEqual(["deployed"]);
    expect(askedAt(next, turnId)).toBeNull();
  });

  test("an hour on: its chat is asked, with Continue under the question, and nothing is carried on", async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, HOUR);
    const next = await restart(bench);

    expect(said(next)).toEqual([`I was cut off 1 hour ago while working on "deploy the site". ${QUESTION}`]);
    expect(next.gateway.sent[0]?.buttons).toEqual([{ label: "Continue", data: `carry-on:${turnId}`, style: "positive" }]);
    expect(next.gateway.sent[0]?.chatId).toBe(CHAT);
    // And on the chat's timeline, which is where the dashboard reads what no turn said.
    expect(timeline).toEqual([{ chatId: CHAT, text: `I was cut off 1 hour ago while working on "deploy the site". ${QUESTION}` }]);
    // Asked, not done: no turn took it up, and the model was asked nothing.
    expect(resumptions(next)).toEqual([]);
    expect(next.requests).toEqual([]);
    expect(askedAt(next, turnId)).toBeGreaterThan(0);
  });

  test("asked once: a second boot, and a third, say nothing more and take nothing up", async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, HOUR);
    const second = await restart(bench);
    expect(said(second)).toHaveLength(1);

    const third = await restart(second);
    expect(said(third)).toEqual([]);
    const fourth = await restart(third);
    expect(said(fourth)).toEqual([]);
    expect(resumptions(fourth)).toEqual([]);
  });

  test("where the connection carries no buttons, the same words alone", async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, 20 * MINUTE);
    const next = await restart(bench, { buttons: false });
    expect(said(next)).toEqual([`I was cut off 20 minutes ago while working on "deploy the site". ${QUESTION}`]);
    expect(next.gateway.sent[0]?.buttons).toBeUndefined();
  });

  test("a question that could not be said is asked at the next boot, not marked as asked", async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, HOUR);
    bench.pipeline.pause();
    const down = new FakeGateway(BOT);
    down.failSend = new Error("the platform is unreachable");
    const second = await bench.reboot({ gateway: down, maxAttempts: 1 });
    second.pipeline.attach();
    await resumeAfterBoot({
      recovered: [], orphaned: [], stores: second.durable, startedAt: Date.now(), pipeline: second.pipeline, turns: second.turns,
      notifier: new Notifier({ gateways: second.gateways }), chatEvents: { record: () => null },
    });
    expect(askedAt(second, turnId)).toBeNull();

    const third = await restart(second);
    expect(said(third)).toEqual([`I was cut off 1 hour ago while working on "deploy the site". ${QUESTION}`]);
  });
});

describe("brought to another machine by an import, moments after it was cut off", () => {
  test("a turn stopped there and one lost there are asked about, and neither is taken up", async () => {
    const stopped = await stoppedMidWork();
    const first = await restart(stopped.bench, { workFrom: Date.now() + 1 });
    expect(said(first)).toEqual([`I was cut off 1 minute ago while working on "deploy the site". ${QUESTION}`]);
    expect([first.requests, resumptions(first)]).toEqual([[], []]);

    const bench = await install();
    const turnId = lostInCrash(bench, 2 * MINUTE);
    const next = await restart(bench, { workFrom: Date.now() - MINUTE });
    expect(said(next)).toHaveLength(1);
    expect(said(next)[0]).toStartWith('⚠️ I was cut off 2 minutes ago while working on "deploy the site".');
    expect(said(next)[0]).toEndWith(QUESTION);
    expect([next.requests, resumptions(next)]).toEqual([[], []]);
    expect(askedAt(next, turnId)).toBeGreaterThan(0);
    // Not at a later start either, once this install is on its own.
    expect(said(await restart(next))).toEqual([]);
  });

  test("a message nobody had answered yet is not answered here as well, and a turn that was to go on there does not go on", async () => {
    const bench = await install();
    const sent = envelope({ id: "m9", gatewayId: BOT, chatId: CHAT, senderId: CHAT, text: "transfer the rent", timestamp: Date.now() - MINUTE });
    bench.durable.inbox.receive(sent, Date.now() - MINUTE);
    const ended = (prompt: string, end: Partial<Parameters<Bench["turns"]["finish"]>[1]>) =>
      bench.turns.finish(bench.turns.begin({ sessionId: `ses_nouva:${BOT}:${CHAT}`, agentId: "nouva", gatewayId: BOT, chatId: CHAT, prompt, senderId: CHAT }), { status: "failed", reply: "I will get back to this.", error: "503", ...end });
    ended("book the room", { retryPromised: true });
    ended("pay the bill", { retryPromised: true, retryAt: Date.now() + HOUR });
    ended("call the shop", { retryPromised: "now" });
    const owed = (workFrom?: number) => [providerResumesOwed(bench.turns, Date.now(), workFrom).length, carryingOnOwed(bench.turns, Date.now(), workFrom).length];
    expect([owed(), owed(Date.now() + 1)]).toEqual([[2, 1], [0, 0]]);

    const next = await restart(bench, { workFrom: Date.now() + 1 });
    expect(next.requests).toEqual([]);
    // Closed as one that came too late, which its chat is told (`inbox-desk.ts`): not left for the next start either.
    expect(next.db.prepare("SELECT status, reason FROM inbox WHERE id LIKE '%:m9'").get()).toEqual({ status: "unanswered", reason: "stale" });
  });
});

describe("after the question", () => {
  test('"continue" carries on from what was kept: the model is sent the step that ran and the note that it was cut off', async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, HOUR);
    const next = await restart(bench, { answers: ["deployed"] });
    expect(said(next)).toHaveLength(1);

    await says(next, "continue", "m2");
    expect(said(next).at(-1)).toBe("deployed");
    const sent = JSON.stringify(next.requests.at(-1));
    expect(sent).toContain("deploy the site");
    expect(sent).toContain("probe 1 ok");
    expect(sent).toContain("I was interrupted here by a restart, before I finished");
    // Their own word, their own turn: not a turn the daemon began.
    expect(resumptions(next)).toEqual([]);
  });

  test("a press on Continue takes the turn up, once, and the question reads as settled", async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, HOUR);
    const next = await restart(bench, { answers: ["deployed"] });
    const press = { chatId: CHAT, chatType: "dm" as const, messageId: `${BOT}#1`, data: `carry-on:${turnId}`, senderId: CHAT, senderName: "Gading" };

    expect(await next.gateway.press(press)).toEqual({ notice: "Carrying on.", settled: 'I was cut off while working on "deploy the site". Carrying on now, as asked.' });
    await next.pipeline.idle();
    expect(resumptions(next)).toEqual([`resume:${turnId}`]);
    expect(said(next).at(-1)).toBe("deployed");
    // The question's message says what became of it, and its button is gone.
    expect(next.gateway.sent[0]).toMatchObject({ text: 'I was cut off while working on "deploy the site". Carrying on now, as asked.' });
    expect(next.gateway.sent[0]?.buttons).toBeUndefined();
    // What the agent is told names the work, says who asked, and to check what was cut off.
    const told = next.db.prepare<{ prompt: string }>("SELECT prompt FROM turn_records WHERE message_id = ?").get(`resume:${turnId}`)!.prompt;
    expect(told).toContain('The daemon restarted a while ago while you were working on "deploy the site", and they have now asked you to carry on.');
    expect(told).toContain("check what a cut-off step did before you repeat it");
    expect(JSON.stringify(next.requests.at(-1))).toContain("probe 1 ok");

    // A second press, on a copy of the message somewhere else: nothing more is taken up.
    expect((await next.gateway.press(press)).notice).toBe("I have carried on with that already.");
    await next.pipeline.idle();
    expect(resumptions(next)).toHaveLength(1);
  });

  test("in a room, only the person whose turn it was may press it; a button for a turn that is gone says so", async () => {
    const { bench, turnId } = await stoppedMidWork();
    aged(bench, turnId, HOUR);
    const next = await restart(bench);
    const press = { chatId: CHAT, chatType: "group" as const, messageId: `${BOT}#1`, data: `carry-on:${turnId}`, senderName: "Rani" };

    expect(await next.gateway.press({ ...press, senderId: "902" })).toEqual({ notice: "Only the person who asked for it, or an admin, can say that here." });
    expect(resumptions(next)).toEqual([]);
    expect((await next.gateway.press({ ...press, senderId: CHAT })).notice).toBe("Carrying on.");
    await next.pipeline.idle();
    expect(resumptions(next)).toEqual([`resume:${turnId}`]);

    expect(await next.gateway.press({ ...press, senderId: CHAT, data: "carry-on:turn_gone" })).toEqual({ notice: "That is not waiting any more." });
    // Pressed from another chat than the turn's: not that chat's to take up.
    expect(await next.gateway.press({ ...press, senderId: CHAT, chatId: "999" })).toEqual({ notice: "That is not waiting any more." });
  });
});

describe("who is not asked", () => {
  /** An install with one turn the shutdown closed, aged, and the next boot's messages. */
  async function bootedWith(make: (bench: Bench) => string, ago: number, before?: (bench: Bench, turnId: string) => void | Promise<void>, gateways?: FakeGateway[]) {
    const bench = await install();
    const turnId = make(bench);
    aged(bench, turnId, ago);
    await before?.(bench, turnId);
    const next = await restart(bench, gateways ? { gateways } : {});
    return { next, turnId };
  }

  test("the same turn in a person's chat is asked about: what the cases below take away", async () => {
    const { next, turnId } = await bootedWith((bench) => closedByShutdown(bench), HOUR);
    expect(said(next)).toEqual([`I was cut off 1 hour ago while working on "deploy the site". ${QUESTION}`]);
    expect(askedAt(next, turnId)).toBeGreaterThan(0);
  });

  test("a scheduled run in the chat whose history it keeps, and a schedule's own session", async () => {
    const inChat = await bootedWith((bench) => closedByShutdown(bench, { cause: { via: SCHEDULED, job: "job_1" } }), HOUR);
    expect(said(inChat.next)).toEqual([]);
    expect(askedAt(inChat.next, inChat.turnId)).toBeNull();

    const own = await bootedWith((bench) => closedByShutdown(bench, { chatId: "cron:job_1" }), HOUR);
    expect(said(own.next)).toEqual([]);
  });

  test("a turn cut off longer ago than the upper age: two days, as long as the inbox remembers a chat", async () => {
    expect(ASK_WITHIN_MS).toBe(2 * 24 * HOUR);
    const old = await bootedWith((bench) => closedByShutdown(bench), ASK_WITHIN_MS + HOUR);
    expect(said(old.next)).toEqual([]);
    // Just inside it, it is: the age is the only difference.
    const inside = await bootedWith((bench) => closedByShutdown(bench), ASK_WITHIN_MS - HOUR);
    expect(said(inside.next)).toEqual([`I was cut off 2 days ago while working on "deploy the site". ${QUESTION}`]);
  });

  test("a chat where the person wrote again after the cut: they have moved on", async () => {
    const moved = await bootedWith((bench) => closedByShutdown(bench), HOUR, (bench) => {
      const later = bench.turns.begin({ sessionId: `ses_nouva:${BOT}:${CHAT}`, agentId: "nouva", gatewayId: BOT, chatId: CHAT, prompt: "never mind, what time is it?", senderId: CHAT, messageId: "m2" });
      bench.turns.finish(later, { status: "done", reply: "Nine." });
      aged(bench, later, 30 * MINUTE);
    });
    expect(said(moved.next)).toEqual([]);
    expect(resumptions(moved.next)).toEqual([]);
  });

  test("a chat with a message waiting from before the restart: that is answered, and the turn before it is left", async () => {
    const waiting = await bootedWith((bench) => closedByShutdown(bench), HOUR, (bench) => {
      bench.inbox.receive(envelope({ id: "m9", gatewayId: BOT, chatId: CHAT, senderId: CHAT, text: "are you there?", timestamp: Date.now() }), Date.now() - 1_000);
    });
    expect(said(waiting.next).join("\n")).not.toContain("I was cut off");
    expect(askedAt(waiting.next, waiting.turnId)).toBeNull();
  });

  test("a turn already taken up, and a turn that was itself taking one up", async () => {
    const taken = await bootedWith((bench) => closedByShutdown(bench), HOUR, (bench, turnId) => {
      // Taken up by the boot before this one, in a chat of its own so only the mark says so.
      const resumed = bench.turns.begin({ sessionId: "ses_x", agentId: "nouva", gatewayId: BOT, chatId: "elsewhere", prompt: "[system] carry on", messageId: `resume:${turnId}` });
      bench.turns.finish(resumed, { status: "done", reply: "deployed" });
    });
    expect(said(taken.next)).toEqual([]);

    const second = await bootedWith((bench) => closedByShutdown(bench, { messageId: "resume:turn_earlier" }), HOUR);
    expect(said(second.next)).toEqual([]);
  });

  test("a mission's turn: it goes on from its page", async () => {
    const page = new FakeGateway(MISSION_GATEWAY_ID, "web");
    page.buttons = true;
    const mission = await bootedWith((bench) => closedByShutdown(bench, { gatewayId: MISSION_GATEWAY_ID, chatId: "mission_1" }), HOUR, undefined, [page]);
    expect(page.sent).toEqual([]);
    expect(said(mission.next)).toEqual([]);
    expect(askedAt(mission.next, mission.turnId)).toBeNull();
  });

  test("a helper's own turn, which its job reports to the agent that started it", async () => {
    const helper = await bootedWith((bench) => closedByShutdown(bench, { cause: { via: "delegate", job: "job_2" } }), HOUR);
    expect(said(helper.next)).toEqual([]);
  });
});

describe("a turn lost without a shutdown: a power cut, a kill", () => {
  test("an hour on: its report is the question, with what it had done, and it is not taken up, at this boot or the next", async () => {
    const bench = await install();
    const turnId = lostInCrash(bench, HOUR);
    const next = await restart(bench);

    expect(said(next)).toEqual([
      '⚠️ I was cut off 1 hour ago while working on "deploy the site". Done: `read site.toml`. Cut off: `exec ./deploy.sh` (it may have partly run). ' +
        `Everything I did is kept. ${QUESTION}`,
    ]);
    expect(next.gateway.sent[0]?.buttons).toEqual([{ label: "Continue", data: `carry-on:${turnId}`, style: "positive" }]);
    expect(resumptions(next)).toEqual([]);
    expect(askedAt(next, turnId)).toBeGreaterThan(0);

    // A boot minutes later finds the turn closed minutes ago. Closed is not cut off: it stays its person's to take up.
    const again = await restart(next);
    expect(said(again)).toEqual([]);
    expect(resumptions(again)).toEqual([]);
  });

  test("five minutes on: taken up by itself, and its report says so", async () => {
    const bench = await install();
    const turnId = lostInCrash(bench, 5 * MINUTE);
    const next = await restart(bench);

    expect(said(next)[0]).toBe(
      '⚠️ I was interrupted by a restart while working on "deploy the site". Done: `read site.toml`. Cut off: `exec ./deploy.sh` (it may have partly run). ' +
        `Everything I did is kept, and I'm carrying on now. If I don't, say "continue".`,
    );
    expect(next.gateway.sent[0]?.buttons).toBeUndefined();
    expect(resumptions(next)).toEqual([`resume:${turnId}`]);
    expect(askedAt(next, turnId)).toBeNull();
  });

  test("a coding CLI's turn hours long, cut off a minute after a step: as recent as that step, and taken up by itself", async () => {
    const bench = await install();
    const turnId = cliLostInCrash(bench, 3 * HOUR, MINUTE);
    const next = await restart(bench);

    // It was at work, whatever its journal holds: not a message nobody had begun on.
    expect(said(next)[0]).toBe(`⚠️ I was interrupted by a restart while working on "deploy the site". Everything I did is kept, and I'm carrying on now. If I don't, say "continue".`);
    expect(resumptions(next)).toEqual([`resume:${turnId}`]);
    expect(askedAt(next, turnId)).toBeNull();
    // Its record says when it was cut off: three hours of work, less the last minute.
    const { startedAt, endedAt } = next.turns.get(turnId)!;
    expect(Math.round((endedAt! - startedAt) / MINUTE)).toBe(179);
  });

  test("a coding CLI's turn whose last step was 40 minutes ago is asked about, as cut off then and not when it began", async () => {
    const bench = await install();
    const turnId = cliLostInCrash(bench, 3 * HOUR, 40 * MINUTE);
    const next = await restart(bench);

    expect(said(next)).toEqual([
      `⚠️ I was cut off 40 minutes ago while working on "deploy the site". Everything I did is kept. ${QUESTION}`,
    ]);
    expect(resumptions(next)).toEqual([]);
    expect(askedAt(next, turnId)).toBeGreaterThan(0);
  });

  test("what a coding CLI had said by then stays on its record and in its conversation, and is not said twice", async () => {
    const bench = await install();
    const turnId = cliLostInCrash(bench, HOUR, MINUTE);
    bench.turns.setReply(turnId, "Building it first.");
    const next = await restart(bench);

    const report = `⚠️ I was interrupted by a restart while working on "deploy the site". Everything I did is kept, and I'm carrying on now. If I don't, say "continue".`;
    expect(said(next)).toEqual([report, "deployed"]);
    expect(next.turns.get(turnId)!.reply).toBe(`Building it first.\n\n${report}`);
    expect(JSON.stringify(next.requests.at(-1)!.messages)).toContain("Building it first.\\n\\n[harness] I was interrupted here by a restart, before I finished.");

    // Its report owed until it lands, and alone: what it had said is in the chat.
    const unsent = await install();
    unsent.turns.setReply(cliLostInCrash(unsent, HOUR, MINUTE), "Building it first.");
    recoverTurns({ isRoom: () => false, ...unsent.durable, sessions: unsent.sessions, turns: unsent.turns, maxTurns: 200 });
    expect(unsent.durable.delivery.undelivered(0).map((owed) => owed.reply)).toEqual([report]);
  });

  test("three days on: told what happened and that it is kept, with no question", async () => {
    const bench = await install();
    const turnId = lostInCrash(bench, 3 * 24 * HOUR);
    const next = await restart(bench);

    expect(said(next)).toEqual([
      '⚠️ I was cut off 3 days ago while working on "deploy the site". Done: `read site.toml`. Cut off: `exec ./deploy.sh` (it may have partly run). Everything I did is kept.',
    ]);
    expect(next.gateway.sent[0]?.buttons).toBeUndefined();
    expect(askedAt(next, turnId)).toBeNull();
    expect(resumptions(await restart(next))).toEqual([]);
  });

  test("an hour on, with a message of theirs waiting from before it: told what happened, not asked", async () => {
    const bench = await install();
    const turnId = lostInCrash(bench, HOUR);
    bench.inbox.receive(envelope({ id: "m9", gatewayId: BOT, chatId: CHAT, senderId: CHAT, text: "are you there?", timestamp: Date.now() - HOUR }), Date.now() - HOUR);
    const next = await restart(bench);

    const report = said(next).find((text) => text.includes("deploy the site"));
    expect(report).toEndWith("Everything I did is kept.");
    expect(askedAt(next, turnId)).toBeNull();
  });

  /** Its agent was deleting the old site two minutes ago, as the process died. */
  function lostInADelete(bench: Bench, gatewayId = BOT, chatId = CHAT): string {
    const at = Date.now() - 2 * MINUTE;
    const turnId = bench.turns.begin({ sessionId: `ses_nouva:${gatewayId}:${chatId}`, agentId: "nouva", gatewayId, chatId, prompt: "clean the old site", senderId: CHAT, messageId: "m1" });
    const journal = bench.journal.open(turnId, { agentId: "nouva", gatewayId, chatId, kind: "chat", startedAt: at }, { role: "user", content: "clean the old site", timestamp: at });
    journal.record({ role: "assistant", content: "", toolCalls: [{ id: "e1", name: "exec", arguments: { command: "rm -rf /srv/site-old" } }], timestamp: at });
    journal.started(["e1"]);
    return turnId;
  }

  test("cut off in a call the gate asks about, minutes ago: left for its person once, and no later boot asks again", async () => {
    const bench = await install();
    const turnId = lostInADelete(bench);
    const next = await restart(bench);

    const LEFT = 'Everything I did is kept. I ask before `exec rm -rf /srv/site-old`, so I leave it to you: check what it did, then say "continue" if it should go on.';
    expect(said(next)).toHaveLength(1);
    expect(said(next)[0]).toEndWith(LEFT);
    expect(next.gateway.sent[0]?.buttons).toEqual([{ label: "Continue", data: `carry-on:${turnId}`, style: "positive" }]);
    // On the turn's record too, which is where the dashboard reads it: a message of its own reached nobody there.
    expect(next.turns.get(turnId)!.reply).toEndWith(LEFT);
    expect(resumptions(next)).toEqual([]);
    expect(askedAt(next, turnId)).toBeGreaterThan(0);

    // Twenty minutes later it is past the window, and has been asked about already.
    aged(next, turnId, 20 * MINUTE);
    const later = await restart(next);
    expect(said(later)).toEqual([]);
    expect(resumptions(later)).toEqual([]);
  });

  test("a mission's turn cut off in one: its record says that it is kept, with nothing to press, since the mission waits for its person itself", async () => {
    const page = Object.assign(new FakeGateway(MISSION_GATEWAY_ID, "web"), { buttons: true });
    const bench = await install();
    const turnId = lostInADelete(bench, MISSION_GATEWAY_ID, "msn_1");
    const next = await restart(bench, { gateways: [page] });
    expect(next.turns.get(turnId)!.reply).toEndWith("Cut off: `exec rm -rf /srv/site-old` (it may have partly run). Everything I did is kept.");
    expect(page.sent.map((message) => message.buttons)).toEqual([undefined]);
    expect(askedAt(next, turnId)).toBeNull();
  });
});

/**
 * A delete or a send cut off half way is not done again by the daemon's own doing, however the process ended. After a
 * planned restart it was: only a crash's turns were read for the call they were cut off in. And after a crash the words
 * that leave it to its person were a message of their own, which the dashboard's connection hands to nobody.
 */
describe("a turn cut off in a call the gate asks about", () => {
  const SEND = "send reports/december.pdf";
  const LEFT = `Cut off: \`${SEND}\` (it may have partly run). Everything I did is kept. I ask before \`${SEND}\`, so I leave it to you: check what it did, then say "continue" if it should go on.`;
  const reply = (bench: Bench, turnId: string) => bench.turns.get(turnId)!.reply;

  /** Its agent is sending a file as the daemon goes down, which stops it. */
  async function stoppedInASend(over: Partial<MessageEnvelope> = {}): Promise<{ bench: Bench; turnId: string }> {
    const bench = await pipelineBench({
      turns: [{ toolCalls: [{ id: "s1", name: "send", args: { path: "reports/december.pdf" } }] }, { text: "never asked for" }],
      agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send"]\n',
      gateway: Object.assign(new FakeGateway(BOT), { buttons: true }),
      maxAttempts: 1,
      deps: roomLog,
    });
    benches.push(bench);
    const send: Tool = {
      requiresApproval: false,
      definition: { name: "send", description: "sends a file", parameters: { type: "object", properties: {} } },
      execute: (_args, { signal }) => {
        void stopTurns({ pipeline: bench.pipeline, pauseMs: 0, abortMs: 5_000 });
        return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true }));
      },
    };
    bench.pipeline.setTools(new Map([["send", send]]));
    bench.pipeline.attach();
    await says(bench, "mail the report to the team", "m1", over);
    return { bench, turnId: bench.db.prepare<{ id: string }>("SELECT id FROM turn_records WHERE message_id = 'm1'").get()!.id };
  }

  test("by a planned restart: left to its person as it stops, with Continue, and no boot takes it up or asks again", async () => {
    const { bench, turnId } = await stoppedInASend();
    expect(said(bench)).toEqual([`⚠️ I was interrupted by a restart while working on "mail the report to the team". ${LEFT}`]);
    expect(bench.gateway.sent[0]?.buttons).toEqual([{ label: "Continue", data: `carry-on:${turnId}`, style: "positive" }]);
    // On the turn's record, which is where the dashboard reads it.
    expect(reply(bench, turnId)).toBe(said(bench)[0]!);
    expect(askedAt(bench, turnId)).toBeGreaterThan(0);

    const next = await restart(bench);
    expect({ said: said(next), taken: resumptions(next) }).toEqual({ said: [], taken: [] });
    aged(next, turnId, HOUR);
    const later = await restart(next);
    expect({ said: said(later), taken: resumptions(later) }).toEqual({ said: [], taken: [] });
    // Its person has checked, and says so.
    expect(await later.gateway.press({ chatId: CHAT, chatType: "dm", messageId: `${BOT}#1`, data: `carry-on:${turnId}`, senderId: CHAT, senderName: "Gading" })).toMatchObject({ notice: "Carrying on." });
    await later.pipeline.idle();
    expect(resumptions(later)).toEqual([`resume:${turnId}`]);
  });

  test("in a room, it says to tag the agent", async () => {
    const { bench } = await stoppedInASend({ chatType: "group", text: "nouva: mail the report to the team" });
    expect(said(bench)[0]).toEndWith('so I leave it to you: check what it did, then tag me with "continue" if it should go on.');
  });
});

/**
 * Work is taken up by itself once. A turn that was itself taking another up, cut off by a restart, was promised "I'll
 * carry on by myself", and no boot ever did.
 */
describe("a turn that was itself taking another up", () => {
  const ONCE = `Everything I did is kept: say "continue" and I will pick up from there.`;

  test("cut off by a shutdown: it says how to go on, with Continue, and no boot takes it up or asks", async () => {
    const { bench, turnId } = await stoppedMidWork();
    const second = await restart(bench, { turns: [{ toolCalls: [{ id: "c2", name: "probe", args: {} }] }, { text: "never asked for" }], duringTool: (made) => made.pipeline.pause() });
    const again = second.db.prepare<{ id: string }>("SELECT id FROM turn_records WHERE message_id = ?").get(`resume:${turnId}`)!.id;
    // By what its person asked: its own words are the daemon's.
    expect(said(second).at(-1)).toBe(`⚠️ I was interrupted by a restart while working on "deploy the site". Done: \`probe\`. ${ONCE}`);
    expect(second.gateway.sent.at(-1)?.buttons).toEqual([{ label: "Continue", data: `carry-on:${again}`, style: "positive" }]);

    for (const id of [turnId, again]) aged(second, id, HOUR);
    const third = await restart(second);
    expect(said(third)).toEqual([]);
    expect(resumptions(third)).toEqual([`resume:${turnId}`]);
    // The button is on a message of the last process's, and works all the same: for the person whose work it is.
    const press = { chatId: CHAT, chatType: "group" as const, messageId: `${BOT}#1`, data: `carry-on:${again}`, senderName: "Gading" };
    expect(await third.gateway.press({ ...press, senderId: "902" })).toEqual({ notice: "Only the person who asked for it, or an admin, can say that here." });
    expect(await third.gateway.press({ ...press, senderId: CHAT })).toEqual({ notice: "Carrying on.", settled: 'I was cut off while working on "deploy the site". Carrying on now, as asked.' });
    await third.pipeline.idle();
    expect(resumptions(third)).toEqual([`resume:${turnId}`, `resume:${again}`]);
    expect(third.db.prepare<{ prompt: string }>("SELECT prompt FROM turn_records WHERE message_id = ?").get(`resume:${again}`)!.prompt).toContain('while you were working on "deploy the site"');
  });

  test("lost in a crash minutes ago: told the same, once, and not that it is carried on", async () => {
    const bench = await install();
    const first = closedByShutdown(bench, { messageId: "m0" });
    const turnId = lostInCrash(bench, 2 * MINUTE, { messageId: `resume:${first}`, prompt: "[system] The daemon restarted while you were working" });
    const next = await restart(bench);
    expect(said(next)).toEqual([
      `⚠️ I was interrupted by a restart while working on "deploy the site". Done: \`read site.toml\`. Cut off: \`exec ./deploy.sh\` (it may have partly run). ${ONCE}`,
    ]);
    expect(next.gateway.sent[0]?.buttons).toEqual([{ label: "Continue", data: `carry-on:${turnId}`, style: "positive" }]);
    expect(resumptions(next)).toEqual([`resume:${first}`]);
    expect(askedAt(next, turnId)).toBeGreaterThan(0);

    for (const id of [first, turnId]) aged(next, id, HOUR);
    const later = await restart(next);
    expect(said(later)).toEqual([]);
    expect(resumptions(later)).toEqual([`resume:${first}`]);
  });
});

describe("a turn its own clock or its CLI's end cut off, in a process that ended before it went on", () => {
  test("goes on at the next boot, as its chat was told, once", async () => {
    for (const [status, why] of [["cancelled", 'You were stopped while you were working on "deploy the site"'], ["failed", 'Your CLI stopped while you were working on "deploy the site"']] as const) {
      const bench = await install();
      const turnId = bench.turns.begin({ sessionId: `ses_nouva:${BOT}:${CHAT}`, agentId: "nouva", gatewayId: BOT, chatId: CHAT, prompt: "deploy the site", senderId: CHAT, messageId: "m1" });
      bench.turns.finish(turnId, { status, reply: "⚠️ I'm carrying on now.", retryPromised: "now" });
      const next = await restart(bench);
      expect(said(next)).toEqual(["deployed"]);
      expect(resumptions(next)).toEqual([`resume:${turnId}`]);
      expect(next.db.prepare<{ prompt: string }>("SELECT prompt FROM turn_records WHERE message_id = ?").get(`resume:${turnId}`)!.prompt).toContain(why);
      const later = await restart(next);
      expect(said(later)).toEqual([]);
      expect(resumptions(later)).toHaveLength(1);
    }
  });
});

/**
 * In a room a message that tags nobody goes to another agent, or to nobody. Told to say "continue" there, a person did,
 * and the front desk, which had cut nothing off, had nothing to say to it.
 */
describe("in a room, it says to tag the agent", () => {
  const ROOM: Partial<MessageEnvelope> = { chatType: "group", text: "nouva: deploy the site @budi asked for" };

  test("lost in a crash minutes ago, its report", async () => {
    const bench = await install();
    const at = Date.now() - 2 * MINUTE;
    new RoomMessageStore(bench.db).record({ id: "m1", gatewayId: BOT, chatId: CHAT, senderId: CHAT, senderName: "Gading", text: "nouva: deploy the site" });
    const turnId = bench.turns.begin({ sessionId: `ses_nouva:${BOT}:${CHAT}`, agentId: "nouva", gatewayId: BOT, chatId: CHAT, prompt: "deploy the site", senderId: CHAT, messageId: "m1" });
    bench.journal.open(turnId, { agentId: "nouva", gatewayId: BOT, chatId: CHAT, kind: "chat", startedAt: at }, { role: "user", content: "deploy the site", timestamp: at });
    expect(said(await restart(bench))[0]).toEndWith(`Your message is kept, and I'm answering it now. If I don't, tag me with "continue".`);
  });

  test("stopped by a shutdown an hour ago, the question about it", async () => {
    const { bench, turnId } = await stoppedMidWork(ROOM);
    aged(bench, turnId, HOUR);
    // Its words with nobody tagged in them: the question calls on nobody, and nor does what it reads once answered.
    const work = 'while working on "deploy the site budi asked for"';
    const question = `I was cut off 1 hour ago ${work}. I have not carried on by myself, since it was a while ago. Tag me with "continue" and I will pick it up.`;
    const next = await restart(bench);
    expect(said(next)).toEqual([question]);
    // And on the chat's timeline, which is where the dashboard reads it.
    expect(timeline).toContainEqual({ chatId: CHAT, text: question });
    const pressed = await next.gateway.press({ chatId: CHAT, chatType: "group", messageId: `${BOT}#1`, data: `carry-on:${turnId}`, senderId: CHAT, senderName: "Gading" });
    expect(pressed.settled).toBe(`I was cut off ${work}. Carrying on now, as asked.`);
    await next.pipeline.idle();
  });

  test("cut off by its own clock in a call the gate asks about", () => {
    expect(cutAsksSentence({ name: "exec", arguments: { command: "rm -rf /srv/site-old" } }, true)).toEndWith(`Check, then tag me with "continue" if it should go on.`);
  });

  test("every other way a turn ends", () => {
    const asked = [{ message: { role: "user" as const, content: "what is this?" } }];
    const [idle, worked] = [closeTurn(asked, { kind: "restart" }), closeTurn(asked, { kind: "restart" }, { worked: true })];
    const report = (closed: typeof idle, onward: Parameters<typeof interruptionReport>[2]) => interruptionReport(closed, "what is this?", onward, true);
    const lines = [
      ...[idle, worked].flatMap((closed) => [report(closed, { kind: "once" }), report(closed, { kind: "now" }), report(closed, { kind: "asked", agoMs: HOUR })]),
      ...[idle, worked].flatMap((closed) => [sayContinueSentence(closed, true), carryingOnSentence(closed, true), retrySentence(closed, false, true), retrySentence(closed, true, true)]),
      resumeQuestion("what is this?", HOUR, true),
    ];
    for (const line of lines) {
      expect(line).toMatch(/[Tt]ag me with "continue"/);
      expect(line).not.toMatch(/say "continue"/i);
    }
  });
});

describe("the words, by how long ago", () => {
  const closed = closeTurn([{ message: { role: "user", content: "what is this?" } }], { kind: "restart" });

  test("minutes, hours and days as a person says them", () => {
    const opens = (agoMs: number) => interruptionReport(closed, "what is this?", { kind: "kept", agoMs }, false).split(" before")[0];
    expect(opens(30_000)).toBe("⚠️ I was cut off 1 minute ago");
    expect(opens(16 * MINUTE)).toBe("⚠️ I was cut off 16 minutes ago");
    expect(opens(59 * MINUTE)).toBe("⚠️ I was cut off 59 minutes ago");
    expect(opens(90 * MINUTE)).toBe("⚠️ I was cut off 2 hours ago");
    expect(opens(23 * HOUR)).toBe("⚠️ I was cut off 23 hours ago");
    expect(opens(24 * HOUR)).toBe("⚠️ I was cut off 1 day ago");
    expect(opens(47 * HOUR)).toBe("⚠️ I was cut off 2 days ago");
  });

  test("a turn that had done nothing is asked about its answer", () => {
    expect(interruptionReport(closed, "what is this?", { kind: "asked", agoMs: HOUR }, false)).toBe(
      `⚠️ I was cut off 1 hour ago before I could answer "what is this?". Your message is kept. I have not answered it by myself, since it was a while ago. Say "continue" and I will.`,
    );
    expect(interruptionReport(closed, "what is this?", { kind: "now" }, false)).toBe(
      `⚠️ I was interrupted by a restart before I could answer "what is this?". Your message is kept, and I'm answering it now. If I don't, say "continue".`,
    );
  });
});

/** The mark's column (`082_resume_asked.sql`), on a database the schema before it left. */
describe("a database at the schema before the question", () => {
  test("gains the column with every turn as it was, and a turn cut off an hour ago in it is asked about", async () => {
    const db = openDatabase(":memory:");
    await migrate(db, {}, MIGRATIONS.filter((one) => one.version <= 81));
    const now = Date.now();
    db.prepare(
      `INSERT INTO turn_records (id, session_id, agent_id, gateway_id, chat_id, message_id, status, prompt, reply, error, started_at, ended_at)
       VALUES ('turn_cut', 'ses_nouva:telegram:nouva:814', 'nouva', 'telegram:nouva', '814', 'm1', 'interrupted', 'deploy the site', '⚠️ I was interrupted by a restart…', 'restart', ?, ?)`,
    ).run(now - HOUR - MINUTE, now - HOUR);
    const before = db.prepare<Record<string, unknown>>("SELECT * FROM turn_records").all();

    await migrate(db, {}, MIGRATIONS.filter((one) => one.version <= 82));
    expect(db.userVersion()).toBe(82);
    expect(db.prepare<Record<string, unknown>>("SELECT * FROM turn_records").all()).toEqual(before.map((row) => ({ ...row, resume_asked_at: null })));
    db.close();
  });
});
