/**
 * An agent whose own bot is not in a room answers under the bot the message came in on, and tags the agent that bot is.
 *
 * The platform hands no bot its own message, so the daemon carries such a tag itself. It took the answer to have gone
 * out on the agent's own bot all the same, left the tag to the platform, and the agent it named never heard of it.
 */

import { afterEach, expect, test } from "bun:test";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

let bench: Bench | undefined;
afterEach(() => bench?.dispose());

test("the tag reaches the agent whose bot carried the answer", async () => {
  const nouva = new FakeGateway("discord:nouva", "discord");
  const nox = new FakeGateway("discord:nox", "discord");
  // Nox's bot was never invited to this channel, which nothing in the settings says.
  nox.failSend = new Error("Missing Access");
  bench = await pipelineBench({
    turns: [{ text: "@nouva the build is green, please ship it" }, { text: "Shipping it." }],
    agents: [{ id: "nouva" }, { id: "nox" }],
    gateway: nouva,
    gateways: [nouva, nox],
    config: { gateways: { discord: { nouva: { enabled: true, token: "discord-nouva", agent: "nouva" }, nox: { enabled: true, token: "discord-nox", agent: "nox" } } } },
  });
  bench.pipeline.attach();
  nouva.receive(envelope({ gateway: "discord", gatewayId: nouva.id, chatId: "room-1", chatType: "channel", senderId: "u1", timestamp: Date.now(), text: "nox: is the build green?" }));

  // Another bot's copy of a room's message stands by for the agent's own first, so the pipeline is idle for a moment.
  await eventually(() => nouva.sent.length > 0, 4_000, "Nox's answer, under Nouva's bot");
  await eventually(() => bench!.requests.length === 2, 4_000, "Nouva's turn on the tag");
  await bench.pipeline.idle();
  expect(nouva.sent.map((message) => message.text)).toEqual(["@nouva the build is green, please ship it", "Shipping it."]);
});
