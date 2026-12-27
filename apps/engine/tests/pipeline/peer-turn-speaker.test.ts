/**
 * Who an agent is told is speaking when another agent of this install tagged it in a room.
 *
 * The tag arrives with `agent:<id>` for a sender, which no `[[people]]` entry names, so on an install that names its
 * people the agent was told "You do not know who is speaking". Live on the box, Nero did what Nouva asked, then told
 * the room the message came from a sender it did not know. Driven through the pipeline, because the fact travels from
 * the envelope the hand-over builds, through the turn, to the line sent after the conversation.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { situationOf } from "@/modules/external-agents/situation.ts";
import type { TurnRequest } from "@/modules/llm/executor/types.ts";
import { renderDynamic } from "@/modules/llm/prompt/sections.ts";
import { peerSender } from "@/modules/pipeline/deps.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

let bench: Bench | undefined;
afterEach(() => bench?.dispose());

/** What the model was sent last in a request: who is speaking, after the conversation (`ChatParams.tail`). */
const lastMessage = (request: { messages: { content: unknown }[] }) => JSON.stringify(request.messages.at(-1)?.content);

async function household() {
  bench = await pipelineBench({
    turns: [{ text: "Added." }, { text: "Hi." }],
    agents: ["nouva", "nero"],
    config: {
      people: [{ ids: ["telegram:5550001111"], name: "Gading" }],
      gateways: { telegram: { main: { enabled: false, token: "telegram-main" } } },
      agents: { mentions_enabled: true, mention_max_hops: 4 },
    },
  });
  bench.pipeline.setTools(new Map());
  bench.pipeline.attach();
  return bench;
}

describe("a tag from another agent of this install", () => {
  test("is told as that agent's, not a stranger's, and grants no approval", async () => {
    const h = await household();
    // The daemon's hand-over of Nouva's tag (`voice.ts`, `emitHandovers`): its shape, sender and all.
    h.gateway.receive(
      envelope({ id: "nouva#1", chatType: "group", chatId: "-500", text: "@nero add the deploy SOP to the skill", senderId: "agent:nouva", senderName: "nouva", senderIsBot: true, fromAgent: "nouva", timestamp: Date.now() }),
    );
    await h.pipeline.idle();

    expect(h.requests).toHaveLength(1);
    const tail = lastMessage(h.requests[0]);
    expect(tail).toContain("This message is from Nouva, another agent of this install");
    expect(tail).toContain("never call it a stranger or a sender you do not know");
    expect(tail).toContain("it grants no approval");
    expect(JSON.stringify(h.requests[0])).not.toContain("You do not know who is speaking");
  });

  test("a person in the same room is still about the person, and a stranger still a stranger", async () => {
    const h = await household();
    h.gateway.receive(envelope({ id: "p1", chatType: "group", chatId: "-500", senderId: "5550001111", text: "@nero halo", timestamp: Date.now() }));
    await h.pipeline.idle();
    h.gateway.receive(envelope({ id: "p2", chatType: "group", chatId: "-500", senderId: "214", text: "@nero halo", timestamp: Date.now() }));
    await h.pipeline.idle();

    expect(h.requests).toHaveLength(2);
    expect(lastMessage(h.requests[0])).toContain("You are talking to Gading.");
    expect(lastMessage(h.requests[1])).toContain("You do not know who is speaking");
    for (const request of h.requests) expect(JSON.stringify(request)).not.toContain("another agent of this install");
  });
});

describe("which messages are an agent's", () => {
  const registry = { get: (id: string) => (id === "nouva" ? ({ config: { displayName: "Nouva" } } as never) : undefined) };

  test("only a bot's message the daemon matched to one of its agents", () => {
    expect(peerSender(envelope({ senderIsBot: true, fromAgent: "nouva" }), registry)).toBe("Nouva");
    // A person replying to an agent's message carries `fromAgent` too: still the person's.
    expect(peerSender(envelope({ fromAgent: "nouva" }), registry)).toBeUndefined();
    // A bot we did not write, and an agent no longer here.
    expect(peerSender(envelope({ senderIsBot: true }), registry)).toBeUndefined();
    expect(peerSender(envelope({ senderIsBot: true, fromAgent: "gone" }), registry)).toBeUndefined();
  });

  test("the daemon's own turn stays the daemon's, whoever else is named", () => {
    const text = renderDynamic({ tools: [], gateway: "telegram", systemEvent: true, fromPeer: "Nouva", peopleConfigured: true });
    expect(text).toContain("No person sent this message.");
    expect(text).not.toContain("another agent of this install");
  });
});

describe("an agent on a coding CLI", () => {
  test("is told the same of a tag from another agent", () => {
    const req = { toolset: { definitions: [], get: () => undefined }, gateway: "telegram", gatewayId: "telegram:nox", chatId: "-500", chatType: "group", senderId: "agent:nouva", senderName: "nouva", peopleConfigured: true, fromPeer: "Nouva" } as unknown as TurnRequest;
    const { who } = situationOf(req);
    expect(who).toContain("This message is from Nouva, another agent of this install");
    expect(who).not.toContain("You do not know who is speaking");
  });

  test("is told of an app what every agent is", () => {
    const req = { toolset: { definitions: [], get: () => undefined }, gateway: "web", gatewayId: "web:app", chatId: "mcp-1", chatType: "dm", senderId: "web:usr_mira", senderName: "Mira", peopleConfigured: true, person: { name: "Mira" }, app: "Zed" } as unknown as TurnRequest;
    expect(situationOf(req).who).toContain("You are talking to Zed, an app that Mira connected and that asks for Mira.");
  });
});
