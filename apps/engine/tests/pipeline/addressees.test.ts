/**
 * Whom a message runs beyond the agent routing chose (`pipeline/addressees.ts`): every agent it names, and each whose
 * words it answers.
 *
 * A reply that also named two agents ran one of them and the one replied to, and the other named was not asked. And in
 * a chat with one agent's own bot, a reply to a line another agent had left there ran that agent beside the bot's owner.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MessageEnvelope } from "@nouride/shared";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0).reverse()) bench.dispose();
});

const AGENTS = ["nouva", "nix", "nestor"];

/** Three agents behind one connection, in a room that holds `members`; every message of an agent's there is `<agent>-said`. */
async function room(members: string[] = AGENTS) {
  let rooms!: RoomStore;
  const bench = await pipelineBench({
    turns: Array.from({ length: 6 }, () => ({ text: "on it" })),
    agents: AGENTS,
    config: { agents: { mentions_enabled: true, groups_require_mention: false }, daemon: { orchestrator: "nouva" } },
    gateway: new FakeGateway("telegram:shared", "telegram"),
    deps: ({ db }) => ({ rooms: (rooms = new RoomStore(db)) }),
  });
  benches.push(bench);
  rooms.create({ gatewayId: "telegram:shared", chatId: "room-1", agentIds: members });
  return started(bench, { gatewayId: "telegram:shared", chatType: "group", chatId: "room-1" });
}

/** The chat with Nouva's own bot, where Nix has its own too. */
async function chatWithNouva() {
  const bench = await pipelineBench({
    turns: Array.from({ length: 4 }, () => ({ text: "on it" })),
    agents: AGENTS,
    config: { gateways: { telegram: { nouva: { enabled: true, token: "t-nouva", agent: "nouva" } } } },
    gateway: new FakeGateway("telegram:nouva", "telegram"),
  });
  benches.push(bench);
  return started(bench, { gatewayId: "telegram:nouva", chatType: "dm", chatId: "814" });
}

function started(bench: Bench, at: Pick<MessageEnvelope, "gatewayId" | "chatType" | "chatId">) {
  bench.pipeline.setTools(new Map());
  bench.pipeline.attach();
  const { outbound } = (bench.pipeline as unknown as { voice: { outbound: { record(said: { platform: string; chatId: string; messageId: string; agentId: string }): void } } }).voice;
  for (const agentId of AGENTS) outbound.record({ platform: "telegram", chatId: at.chatId, messageId: `${agentId}-said`, agentId });
  /** Who took a turn on it, each by name. */
  return async (text: string, replyTo?: string): Promise<string[]> => {
    bench.gateway.receive(envelope({ id: "m1", timestamp: Date.now(), senderId: "operator", text, ...at, ...(replyTo ? { replyTo } : {}) }));
    await bench.pipeline.idle();
    return bench.db.prepare<{ agent_id: string }>("SELECT agent_id FROM turn_records ORDER BY agent_id").all().map((row) => row.agent_id);
  };
}

describe("in a room several agents share", () => {
  test("a reply with no name in it runs whoever it answers", async () => {
    expect(await (await room())("and the other one too", "nix-said")).toEqual(["nix"]);
  });

  test("a reply that names one more runs both, and one that names two runs all three", async () => {
    expect(await (await room())("@nestor what do you think?", "nix-said")).toEqual(["nestor", "nix"]);
    expect(await (await room())("@nestor @nouva what do you two think?", "nix-said")).toEqual(["nestor", "nix", "nouva"]);
  });

  test("a reply to an agent it names runs it once", async () => {
    expect(await (await room())("@nix again please", "nix-said")).toEqual(["nix"]);
  });

  test("an agent taken out of the room since is not woken by a reply to what it said: the message is as one that answers nobody", async () => {
    expect(await (await room(["nouva", "nestor"]))("and the other one too", "nix-said")).toEqual(["nouva"]);
    expect(await (await room(["nouva", "nestor"]))("@nestor can you?", "nix-said")).toEqual(["nestor"]);
  });
});

describe("where the agents have bots of their own", () => {
  test("one named is left to its own bot's copy of the message, and not run from another's", async () => {
    const bots = ["nouva", "nix"].map((id) => new FakeGateway(`telegram:${id}`, "telegram"));
    const bench = await pipelineBench({
      turns: Array.from({ length: 4 }, () => ({ text: "on it" })),
      agents: AGENTS,
      config: { agents: { mentions_enabled: true }, gateways: { telegram: Object.fromEntries(["nouva", "nix"].map((id) => [id, { enabled: true, token: `t-${id}`, agent: id }])) } },
      gateway: bots[0]!,
      gateways: bots,
    });
    benches.push(bench);
    const say = started(bench, { gatewayId: "telegram:nouva", chatType: "group", chatId: "room-1" });
    // Nestor has no bot here, and is reached through this one.
    expect(await say("@nouva @nix @nestor, who is free?")).toEqual(["nestor", "nouva"]);
  });
});

describe("in a chat with one agent's own bot", () => {
  test("a reply to a line another agent left there is the bot's owner's alone", async () => {
    expect(await (await chatWithNouva())("what does this mean?", "nix-said")).toEqual(["nouva"]);
  });

  test("a reply to what its owner said is the owner's", async () => {
    expect(await (await chatWithNouva())("go on", "nouva-said")).toEqual(["nouva"]);
  });
});
