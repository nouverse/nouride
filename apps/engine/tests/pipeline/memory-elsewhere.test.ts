/**
 * What a person said in a group earlier today, in the prompt of their direct chat with the same agent, before any cut:
 * through the pipeline, on an install's defaults (no nightly pass, no facts kept, no notes on the person), where the
 * memory block's other parts are empty.
 *
 * Asked in a direct chat what was decided in a group an hour before, an agent said it could not see the group. And
 * with nothing else to recall, the block that would have named the group's talk was dropped from the prompt whole.
 */

import { afterEach, expect, test } from "bun:test";
import { bootMemory, checkMemoryVault } from "@/boot/memory.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import type { Memory } from "@/modules/memory/index.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope as envelopeAt, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

const OWNER = "814";
const GROUP = "-100777";

test("the group's talk is named in the direct chat's prompt, by its first line, with the id that opens it", async () => {
  let memory!: Memory;
  const bot = new FakeGateway("telegram:nouva", "telegram");
  const bench = await pipelineBench({
    turns: [{ text: "Dalang: it has a CLI." }, { text: "From the group: Dalang." }],
    agents: [{ id: "nouva", configToml: '[agent]\ndisplay_name = "Nouva"\n\n[llm]\nprovider = "test"\n' }],
    config: {
      daemon: { orchestrator: "nouva" },
      people: [{ ids: [`telegram:${OWNER}`], name: "Gading", key: "gading" }],
      security: { access: { mode: "pair", allowlist: [OWNER] } },
      gateways: { telegram: { nouva: { enabled: true, token: "t1", agent: "nouva" } } },
    },
    configure: (config) => {
      config.queue.steerReply = false;
    },
    gateway: bot,
    deps: async ({ config, db, turns, providers }) => {
      const roomMessages = new RoomMessageStore(db);
      memory = await bootMemory(config, db, { turns, roomMessages, providers, vaultFormat: await checkMemoryVault(config) });
      return { roomMessages, memory };
    },
  });
  benches.push(bench);
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, memory }));
  bench.pipeline.attach();

  bot.receive(envelopeAt({ id: "g1", timestamp: Date.now() - 60_000, gatewayId: "telegram:nouva", chatType: "group", chatId: GROUP, senderId: OWNER, senderName: "Gading", text: "nouva, which provider for the client pods? dalang or sumopod?", mentionsSelf: true }));
  await bench.pipeline.idle();
  bot.receive(envelopeAt({ id: "d1", timestamp: Date.now(), gatewayId: "telegram:nouva", chatType: "dm", chatId: OWNER, senderId: OWNER, senderName: "Gading", text: "what did we decide in the group?" }));
  await bench.pipeline.idle();

  expect(bench.requests).toHaveLength(2);
  const asked = JSON.stringify((bench.requests[1] as { messages: unknown[] }).messages);
  expect(asked).toContain("Conversations since the last nightly pass, not summarized yet");
  expect(asked).toContain("nouva, which provider for the client pods? dalang or sumopod?");
  expect(asked).toMatch(/⟨live-[a-z0-9-]+⟩/);
});

test("a conversation that begins in another chat moves no byte of this one's system prompt while its cache is warm", async () => {
  // The list sits in a block a provider caches with the conversation behind it. It moved whenever any chat began to
  // talk, and this conversation's next request paid for all of itself again: held as it last read until the cache is
  // gone anyway (`llm/recall-still.ts`). What began in between is found by a search, and named from the next cold start.
  let memory!: Memory;
  const bot = new FakeGateway("telegram:nouva", "telegram");
  const bench = await pipelineBench({
    turns: [{ text: "Dalang: it has a CLI." }, { text: "From the group: Dalang." }, { text: "Half past three." }, { text: "I have not read that one." }],
    agents: [{ id: "nouva", configToml: '[agent]\ndisplay_name = "Nouva"\n\n[llm]\nprovider = "test"\n' }],
    config: {
      daemon: { orchestrator: "nouva" },
      people: [{ ids: [`telegram:${OWNER}`], name: "Gading", key: "gading" }],
      security: { access: { mode: "pair", allowlist: [OWNER] } },
      gateways: { telegram: { nouva: { enabled: true, token: "t1", agent: "nouva" } } },
    },
    configure: (config) => {
      config.queue.steerReply = false;
    },
    gateway: bot,
    deps: async ({ config, db, turns, providers }) => {
      const roomMessages = new RoomMessageStore(db);
      memory = await bootMemory(config, db, { turns, roomMessages, providers, vaultFormat: await checkMemoryVault(config) });
      return { roomMessages, memory };
    },
  });
  benches.push(bench);
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, memory }));
  bench.pipeline.attach();
  const said = async (id: string, chatType: "group" | "dm", chatId: string, text: string) => {
    bot.receive(envelopeAt({ id, timestamp: Date.now(), gatewayId: "telegram:nouva", chatType, chatId, senderId: OWNER, senderName: "Gading", text }));
    await bench.pipeline.idle();
  };
  const systemOf = (index: number) => (bench.requests[index] as { messages: { content: string }[] }).messages[0]!.content;

  await said("g1", "group", GROUP, "nouva, which provider for the client pods? dalang or sumopod?");
  await said("d1", "dm", OWNER, "what did we decide in the group?");
  // Another group begins to talk, and the direct chat is asked again a moment later.
  await said("g2", "group", "-100888", "nouva, what time is the school pickup?");
  await said("d2", "dm", OWNER, "and anything from the other group?");

  expect(bench.requests).toHaveLength(4);
  expect(systemOf(1)).toContain("nouva, which provider for the client pods? dalang or sumopod?");
  expect(systemOf(3)).toBe(systemOf(1));
  expect(systemOf(3)).not.toContain("school pickup");
  // Not lost: the agent's own search lists it, in the same turn if it looks.
  const listed = await memory.search({ agentId: "nouva", gatewayId: "telegram:nouva", senderId: OWNER, chatId: OWNER, chatType: "dm" }, { query: "" });
  expect(listed.map((hit) => (hit.kind === "episode" ? hit.episode.preview : ""))).toContain("nouva, what time is the school pickup?");
});

test("talk in a fifth chat, named to nobody, is found by the agent's own search and read, in the direct chat's turn", async () => {
  // Six chats spoke today. The prompt names the newest four, and the oldest held what is asked about: with the search
  // held to those four it could not be found until the night's pass. Sam's group is one this person never spoke in.
  let memory!: Memory;
  const bot = new FakeGateway("telegram:nouva", "telegram");
  const SAM = "777";
  const said: [chat: string, sender: string, name: string, text: string][] = [
    ["-100101", OWNER, "Gading", "nouva, the rambutan order is forty kilos"],
    ["-100102", OWNER, "Gading", "nouva, book the badminton court for saturday"],
    ["-100103", OWNER, "Gading", "nouva, the plumber comes on tuesday"],
    ["-100104", OWNER, "Gading", "nouva, remind everyone about the vaccine"],
    ["-100105", OWNER, "Gading", "nouva, the greenhouse invoice is paid"],
    ["-100106", SAM, "Sam", "nouva, the durian stays a surprise"],
  ];
  // The answer in each group, then the direct chat's turn: the list, the read of the one it found, and its answer.
  const read = { toolCalls: [{ id: "call_read", name: "memory_read", args: { conversation: "(the id the list gives)" } }] };
  const turns = [
    { text: "Forty kilos of rambutan, noted." }, { text: "Booked." }, { text: "Tuesday." }, { text: "I will." }, { text: "Paid." }, { text: "Not a word." },
    { toolCalls: [{ id: "call_list", name: "memory_search", args: { query: "" } }] },
    read,
    { text: "Forty kilos." },
  ];
  const bench = await pipelineBench({
    turns,
    // The id is the list's to give: read from the tool's answer as the model would, never built here.
    fetch: (scripted) => (async (url: string | URL | Request, init?: RequestInit) => {
      const line = /- [^\n]*begins: \\"nouva, the rambutan order is forty kilos\\" ⟨(live-[a-z0-9-]+)⟩/.exec(String(init?.body ?? ""));
      if (line) read.toolCalls[0]!.args = { conversation: line[1]! };
      return scripted(url, init);
    }) as typeof fetch,
    agents: [{ id: "nouva", configToml: '[agent]\ndisplay_name = "Nouva"\n\n[llm]\nprovider = "test"\n' }],
    config: {
      daemon: { orchestrator: "nouva" },
      people: [{ ids: [`telegram:${OWNER}`], name: "Gading", key: "gading" }, { ids: [`telegram:${SAM}`], name: "Sam", key: "sam" }],
      security: { access: { mode: "pair", allowlist: [OWNER, SAM] } },
      gateways: { telegram: { nouva: { enabled: true, token: "t1", agent: "nouva" } } },
    },
    configure: (config) => {
      config.queue.steerReply = false;
    },
    gateway: bot,
    deps: async ({ config, db, turns: log, providers }) => {
      const roomMessages = new RoomMessageStore(db);
      memory = await bootMemory(config, db, { turns: log, roomMessages, providers, vaultFormat: await checkMemoryVault(config) });
      return { roomMessages, memory };
    },
  });
  benches.push(bench);
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security, memory }));
  bench.pipeline.attach();

  const began = Date.now() - 10 * 60_000;
  for (const [at, [chat, sender, name, text]] of said.entries()) {
    bot.receive(envelopeAt({ id: `g${at}`, timestamp: began + at * 60_000, gatewayId: "telegram:nouva", chatType: "group", chatId: chat, senderId: sender, senderName: name, text, mentionsSelf: true }));
    await bench.pipeline.idle();
  }
  bot.receive(envelopeAt({ id: "d1", timestamp: Date.now(), gatewayId: "telegram:nouva", chatType: "dm", chatId: OWNER, senderId: OWNER, senderName: "Gading", text: "how many kilos of rambutan did I order?" }));
  await bench.pipeline.idle();

  expect(bench.requests).toHaveLength(9);
  const sent = (at: number) => JSON.stringify((bench.requests[at] as { messages: unknown[] }).messages);
  // The prompt of the direct chat's turn: four named, the oldest of this person's five not among them.
  expect(sent(6)).toContain("nouva, the greenhouse invoice is paid");
  expect(sent(6)).toContain("nouva, book the badminton court for saturday");
  expect(sent(6)).not.toContain("rambutan order");
  // The list the search gave: all five of this person's, and nothing of the group they were never in.
  const listed = sent(7);
  expect(listed).toContain("Talk of the last day in other chats, not filed yet, newest first.");
  for (const [, sender, , text] of said) expect(listed.includes(text)).toBe(sender === OWNER);
  // The read, by the id the list gave: what was answered there, which no first line holds.
  expect(read.toolCalls[0]!.args.conversation).toMatch(/^live-\d+$/);
  expect(sent(8)).toContain("Forty kilos of rambutan, noted.");
  expect(bot.lastText()).toBe("Forty kilos.");
  // Nothing was written for it: no conversation was cut, and memory holds none.
  expect(await memory.search({ agentId: "nouva", gatewayId: "telegram:nouva", chatId: OWNER, senderId: OWNER, chatType: "dm" }, { query: "", until: "2000-01-01" })).toEqual([]);
});
