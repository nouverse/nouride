/**
 * The agent's own word on a mission, all the way through the pipeline: the mission ends, its agent has a turn in the chat
 * it reports to, and what it says there reaches the person. And the road that turn takes: once the agent is free, masked,
 * not run where the mission has moved on by then.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MessageEnvelope } from "@nouride/shared";
import { MISSION_WORD } from "@/modules/missions/word.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { wakeCause } from "@/modules/pipeline/job-wakes.ts";
import { WakeUps } from "@/modules/pipeline/wake-ups.ts";
import { childEnvOf } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { missionBench, type MissionBenchOptions } from "./turn-bench.ts";

const DONE = { toolCalls: [{ id: "d1", name: "mission", args: { action: "done", summary: "The gallery is in.", report: "Built both, and checked them on a phone." } }] };
const SAID = "Galerinya sudah jadi, dan enak dibuka di HP.";

const benches: Awaited<ReturnType<typeof missionBench>>[] = [];
afterEach(async () => {
  for (const bench of benches.splice(0)) await bench.dispose();
});

async function daemon(options: Omit<MissionBenchOptions, "words">) {
  const d = await missionBench({ ...options, words: true });
  benches.push(d);
  return d;
}

describe("a mission that ends, through the pipeline", () => {
  test("gives its agent one turn in the chat, whose words reach the person; its record says what it was about", async () => {
    const d = await daemon({ turns: [DONE, { text: SAID }] });
    const id = d.start();
    await eventually(() => d.chat.posted.includes(SAID), 6_000, "the agent's word in the chat");
    await d.bench.pipeline.idle();
    expect(d.chat.posted).toEqual([SAID]);
    // One request of the mission's own turn, one of the word's.
    expect(d.bench.requests).toHaveLength(2);
    const asked = JSON.stringify(d.bench.requests[1]);
    expect(asked).toContain("Its result: The gallery is in.");
    expect(asked).toContain("Built both, and checked them on a phone.");
    const [turn] = d.bench.turns.forChat("telegram:main", "chat-1");
    expect(turn).toMatchObject({ agentId: "nouva", reply: SAID, cause: { via: MISSION_WORD, mission: id, outcome: "finished" } });
    expect(d.missions().get(id)!.wordOwedAt).toBeNull();
  });

  test("an agent with nothing to add sends nothing", async () => {
    const d = await daemon({ turns: [DONE, { text: "." }] });
    const id = d.start();
    await eventually(() => d.bench.requests.length === 2, 6_000, "the agent asked for its word");
    await d.bench.pipeline.idle();
    expect(d.chat.posted).toEqual([]);
    expect(d.missions().get(id)!.status).toBe("done");
  });

  test("a word whose moment is over as it comes up has no turn; every other message of the chat has", async () => {
    const d = await daemon({ turns: [DONE, { text: SAID }] });
    const id = d.start();
    await eventually(() => d.chat.posted.includes(SAID), 6_000, "the agent's word in the chat");
    await d.bench.pipeline.idle();
    const system = (raw: unknown): MessageEnvelope => ({ id: `msg_${Math.random()}`, timestamp: Date.now(), gateway: "telegram", gatewayId: "telegram:main", chatId: "chat-1", chatType: "dm", senderId: SYSTEM_SENDER, senderName: "Nouride", mentions: ["nouva"], text: "[System event]", raw }) as MessageEnvelope;
    d.bench.pipeline.queueTurn(system({ via: MISSION_WORD, mission: id, outcome: "finished", at: 1 }));
    await d.bench.pipeline.idle();
    expect(d.bench.requests).toHaveLength(2);
    d.bench.pipeline.queueTurn(system({ via: "approval resumed", approval: "apr_1" }));
    await d.bench.pipeline.idle();
    expect(d.bench.requests).toHaveLength(3);
  });
});

/** The wake-ups over stand-ins: what is pushed into a chat's queue, and when. */
function wakes() {
  const pushed: MessageEnvelope[] = [];
  const waitedFor: string[] = [];
  let counted = 0;
  let release: () => void = () => {};
  const free = new Promise<void>((resolve) => (release = resolve));
  const secrets: Record<string, Record<string, string>> = { nouva: { API_KEY: "sekret-value-123" }, nox: { NOX_KEY: "noxs-own-key-789" } };
  const subject = new WakeUps({
    deps: { gateways: new Map([["telegram:nouva", { platform: "telegram" }]]), childEnv: (agentId: string) => childEnvOf(secrets[agentId]!)(agentId), ownSecrets: () => ({ STORE_TOKEN: "own-store-token-456" }) } as never,
    queue: { push: (envelope: MessageEnvelope) => (pushed.push(envelope), true) } as never,
    admission: { noteJobWake: () => ((counted += 1), { position: counted, limit: 3 }) } as never,
    chatTypes: { of: () => "group" } as never,
    turnContext: { waitUntilFree: (agentId: string, chatId: string, gatewayId: string) => (waitedFor.push(`${agentId} ${gatewayId} ${chatId}`), free) } as never,
  });
  return { subject, pushed, waitedFor, release, counted: () => counted };
}

describe("the road it takes", () => {
  const CHAT = { agentId: "nouva", gatewayId: "telegram:nouva", chatId: "-100team" };
  const word = { text: "Its report: sekret-value-123, noxs-own-key-789 and own-store-token-456.", raw: { via: MISSION_WORD, mission: "msn_1", outcome: "waiting", at: 5 }, outsideContent: ["what a mission of yours read"] };

  test("waits for the agent's turn there; made then, from the daemon, for that agent, with no credential in it", async () => {
    const w = wakes();
    let made = 0;
    w.subject.wakeForMission(CHAT, "nox", () => ((made += 1), word));
    // A push that merely deferred itself, rather than waiting for the agent, lands in these.
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    expect([made, w.pushed.length]).toEqual([0, 0]);
    w.release();
    await Promise.all(w.subject.pending);
    expect(w.waitedFor).toEqual(["nouva telegram:nouva -100team"]);
    expect(w.pushed).toHaveLength(1);
    const [envelope] = w.pushed;
    expect(envelope).toMatchObject({ gateway: "telegram", gatewayId: "telegram:nouva", chatId: "-100team", chatType: "group", senderId: SYSTEM_SENDER, mentions: ["nouva"], raw: word.raw, outsideContent: word.outsideContent });
    // The agent's own, those of the one whose work it tells of, and the daemon's.
    for (const secret of ["sekret-value-123", "noxs-own-key-789", "own-store-token-456"]) expect(envelope!.text).not.toContain(secret);
    expect(envelope!.text).toStartWith("Its report: ");
    expect(wakeCause(envelope!)).toEqual({ via: MISSION_WORD, mission: "msn_1", outcome: "waiting" });
    // Not one of the chat's allowance of results in a row: what it starts leads back to no mission.
    expect(w.counted()).toBe(0);
  });

  test("nothing left to say by then, or a connection that is gone: nothing is pushed", async () => {
    const w = wakes();
    w.subject.wakeForMission(CHAT, "nox", () => null);
    w.subject.wakeForMission({ ...CHAT, gatewayId: "telegram:gone" }, "nox", () => word);
    w.release();
    await Promise.all(w.subject.pending);
    expect(w.pushed).toEqual([]);
  });
});
