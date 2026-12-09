/**
 * An agent with `ask_agent` off hands nothing over by a tag in a room either. A tag is the same hand-over the tool
 * is: with the tool off and the tag left on, an agent made to reach one project would still put work on every other
 * agent by writing a name. Through the real pipeline, a bot for each agent, on both roads a tag travels by: the
 * daemon's own hand-over, with the platform's message ids and with each connection's own, and the platform's copy of
 * the message to the other bot.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MessageEnvelope } from "@nouride/shared";
import { envelope as envelopeAt, FakeGateway } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup) dispose();
  cleanup = [];
});

const OWNER = "owner-1";
const GROUP = "room-1";
const TAG = "@nouva please run uptime on the server";

/** Nouva is the orchestrator; Nix's list is spelled out, with `ask_agent` on it or not. Each has its own Telegram bot. */
async function install(nixTools: string[], turns: string[] = [TAG, "on it"]) {
  const bots = ["nouva", "nix"] as const;
  const connections = Object.fromEntries(bots.map((id) => [id, new FakeGateway(`telegram:${id}`, "telegram")]));
  // As Telegram is: no bot is handed another bot's message, so a tag between agents is the daemon's to hand over.
  for (const connection of Object.values(connections)) connection.echoesOwnMessages = false;
  const bench = await pipelineBench({
    turns: turns.map((text) => ({ text })),
    agents: [
      { id: "nouva", configToml: '[agent]\ndisplay_name = "Nouva"\n\n[llm]\nprovider = "test"\n' },
      { id: "nix", configToml: `[agent]\ndisplay_name = "Nix"\n\n[llm]\nprovider = "test"\n\n[tools]\nenabled = ${JSON.stringify(nixTools)}\n` },
    ],
    config: {
      daemon: { orchestrator: "nouva" },
      agents: { mentions_enabled: true, groups_require_mention: true },
      security: { access: { mode: "pair", allowlist: [OWNER] } },
      gateways: { telegram: Object.fromEntries(bots.map((id) => [id, { enabled: true, token: `t-${id}`, agent: id }])) },
    },
    gateways: Object.values(connections),
  });
  cleanup.push(bench.dispose);
  bench.pipeline.setTools(new Map());
  bench.pipeline.attach();
  let sent = 0;
  return {
    ...bench,
    connections,
    /** One group message from a person on the install's list, as Telegram delivers it: a copy to every bot, Nix's told it was the one tagged. */
    async toNix(over: Partial<MessageEnvelope> = {}) {
      const message = envelopeAt({ id: `g-${++sent}`, timestamp: Date.now(), chatType: "group", chatId: GROUP, senderId: OWNER, senderName: "Gading", text: "@nix ask your colleague to run uptime", ...over });
      for (const id of bots) connections[id]!.receive({ ...message, gatewayId: `telegram:${id}`, ...(id === "nix" ? { mentionsSelf: true } : {}) });
      await bench.pipeline.idle();
    },
    said: () => Object.fromEntries(bots.map((id) => [id, connections[id]!.sent.map((message) => message.text)])),
  };
}

describe("a tag written by an agent whose list leaves `ask_agent` out", () => {
  for (const idsPerConnection of [false, true]) {
    test(`is handed to nobody, ${idsPerConnection ? "where message ids are each connection's own" : "under the platform's own message ids"}`, async () => {
      const h = await install(["read", "notes"]);
      await h.toNix({ idsPerConnection });
      // Nix answered, tagging Nouva; Nouva was given no turn and said nothing.
      expect(h.said()).toEqual({ nouva: [], nix: [TAG] });
      expect(h.requests).toHaveLength(1);
    });
  }

  test("nor is its message when the platform itself hands it to the other agent's bot", async () => {
    const h = await install(["read", "notes"]);
    await h.toNix();
    // The other bot's copy of what Nix's bot posted, as a platform that shows bots each other's messages delivers it.
    h.connections.nouva!.receive(
      envelopeAt({ id: "telegram:nix#1", timestamp: Date.now(), gatewayId: "telegram:nouva", chatId: GROUP, chatType: "group", senderId: "bot-nix", senderIsBot: true, mentionsSelf: true, text: TAG }),
    );
    await h.pipeline.idle();
    expect(h.requests).toHaveLength(1);
    expect(h.said().nouva).toEqual([]);
  });
});

describe("with `ask_agent` on its list", () => {
  for (const idsPerConnection of [false, true]) {
    test(`the same tag is handed over, and the agent it names answers, ${idsPerConnection ? "ids each connection's own" : "the platform's ids"}`, async () => {
      const h = await install(["read", "notes", "ask_agent"]);
      await h.toNix({ idsPerConnection });
      expect(h.said().nix).toEqual([TAG]);
      expect(h.said().nouva).toEqual(["on it"]);
      expect(h.requests).toHaveLength(2);
    });
  }
});
