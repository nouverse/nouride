/**
 * An e-mail address or a package name is not a tag: its `@` is part of the word it stands in.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { AgentRegistry } from "@nouride/persona";
import { mentionedAgents, routeMessage } from "@/modules/router/index.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const all = ["nova", "claude"].map((id) => ({ config: { id, displayName: id, channels: {} } }));
const registry = { enabled: () => all } as unknown as AgentRegistry;
const read = (text: string) => {
  const message = envelope({ gatewayId: "telegram:nova", chatType: "dm", text });
  return { answers: routeMessage(message, registry, { gatewayOwner: "nova" }).agent?.config.id, asked: mentionedAgents(message, all as never).map((agent) => agent.config.id) };
};

describe("what a typed @ addresses", () => {
  test.each(["forward the invoice to billing@claude.com", "write to me+x@claude.io", "first_@claude.com", "100%@claude", "install left-pad-@claude", "surat ke josé@claude.fr"])("nobody in %p", (text) => {
    expect(read(text)).toEqual({ answers: "nova", asked: [] });
  });

  test.each(["@claude look", "ask (@claude) about it", "请@claude 看一下", "ให้@claude ดู", "-@claude look", "done.@claude your turn"])("claude in %p", (text) => {
    expect(read(text).asked).toEqual(["claude"]);
  });
});

describe("an address in an agent's reply in a room", () => {
  let bench: Bench | undefined;
  afterEach(() => bench?.dispose());

  test.each([
    ["Sent it to billing@nero.com.", 0],
    ["@nero can you check it?", 1],
  ])("%p hands over %i time(s)", async (reply, times) => {
    bench = await pipelineBench({
      turns: [{ text: reply }, { text: "Ok." }],
      agents: ["nouva", "nero"],
      config: {
        gateways: { telegram: { main: { enabled: false, token: "telegram-main" } } },
        agents: { mentions_enabled: true, mention_max_hops: 4 },
      },
    });
    bench.pipeline.setTools(new Map());
    bench.pipeline.attach();
    const handed: string[] = [];
    bench.pipeline["voice"].onInternalHandover((message) => void handed.push(message.text));
    bench.gateway.receive(envelope({ id: "p1", chatType: "group", chatId: "-500", text: "@nouva send the invoice", timestamp: Date.now() }));
    await bench.pipeline.idle();

    expect(handed).toHaveLength(times);
  });
});
