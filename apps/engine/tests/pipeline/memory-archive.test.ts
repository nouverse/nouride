/**
 * What is said goes into memory's archive as it is said, through the real pipeline (`modules/memory/archive.ts`).
 *
 * Words were kept nowhere memory could read them later: a message steered into a running direct turn lived only as a
 * step of that turn, a message an agent sent into another chat only in its conversation there (which `/new` clears),
 * and a group's talk only in the room log, swept after `session_days`. Each is a row of the archive now, in the chat it
 * was said in, whole.
 */

import { afterEach, expect, test } from "bun:test";
import type { Tool } from "@nouride/shared";
import { bootMemory, checkMemoryVault } from "@/boot/memory.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { MemoryMessagesStore } from "@/modules/memory/memory-messages.store.ts";
import type { Memory } from "@/modules/memory/index.ts";
import { createSendMessageTool } from "@/modules/tools/builtins/send-message.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { sleep } from "../wait.ts";

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

/** A step that takes a while: the moment a message arrives in the middle of a turn. */
function slow(onStart: () => void): Tool {
  return {
    requiresApproval: false,
    definition: { name: "slow", description: "takes a while", parameters: { type: "object", properties: {} } },
    async execute() {
      onStart();
      await sleep(300);
      return { content: "done", isError: false };
    },
  };
}

async function daemon(turns: Parameters<typeof pipelineBench>[0] extends infer O ? (O extends { turns?: infer T } ? T : never) : never, options: { open?: boolean } = {}) {
  let memory!: Memory;
  const telegram = new FakeGateway("telegram:nouva", "telegram");
  const whatsapp = new FakeGateway("whatsapp:main", "whatsapp");
  const bench = await pipelineBench({
    turns,
    agents: [{ id: "nouva", configToml: `[agent]\ndisplay_name = "Nouva"\n${options.open ? 'access = "open"\n\n[open]\nmax_daily_tokens = 1000000\nmax_daily_messages_per_person = 100\n' : ""}\n[llm]\nprovider = "test"\n\n[tools]\nenabled = ["slow", "send_message"]\napproval_required = []\n` }],
    config: {
      daemon: { orchestrator: "nouva" },
      people: [{ ids: ["telegram:814"], name: "Gading", key: "gading" }],
      agents: { groups_require_mention: false },
      gateways: { telegram: { nouva: { enabled: true, token: "t1", agent: "nouva" } } },
    },
    configure: (config) => {
      config.queue.steerReply = false;
    },
    gateways: [telegram, whatsapp],
    deps: async ({ config, db, turns, providers }) => {
      const roomMessages = new RoomMessageStore(db);
      memory = await bootMemory(config, db, { turns, roomMessages, providers, vaultFormat: await checkMemoryVault(config), publicAgent: () => options.open === true });
      return { roomMessages, memory };
    },
  });
  benches.push(bench);
  let began = false;
  bench.pipeline.setTools(new Map<string, Tool>([["slow", slow(() => void (began = true))], ["send_message", createSendMessageTool(bench.pipeline.messageSender())]]));
  bench.pipeline.attach();
  const archive = new MemoryMessagesStore(bench.db);
  /** Every row of a chat, as `who: text`. */
  const rows = (chat: string) => archive.uncutSince(0).filter((row) => row.chat === chat).map((row) => `${row.agent ? row.sender : `person ${row.sender}`}: ${row.text}`);
  return { bench, telegram, whatsapp, rows, began: () => eventually(() => began, 4_000, "the slow step") };
}

const dm = (id: string, text: string) => envelope({ id, timestamp: Date.now(), gateway: "telegram", gatewayId: "telegram:nouva", chatType: "dm", chatId: "814", senderId: "814", senderName: "Gading", text });
const inGroup = (id: string, text: string) =>
  envelope({ id, timestamp: Date.now(), gateway: "whatsapp", gatewayId: "whatsapp:main", chatId: "1203@g.us", chatType: "group", senderId: "62811@s.whatsapp.net", senderName: "Mira", text });

test("a direct chat's question, a message steered into its turn, and the answer: each a row, in the order said", async () => {
  const { bench, telegram, rows, began } = await daemon([{ toolCalls: [{ id: "c1", name: "slow", args: {} }] }, { text: "Deployed to staging." }]);
  telegram.receive(dm("d1", "deploy the release"));
  await began();
  telegram.receive(dm("d2", "use staging, not production"));
  await bench.pipeline.idle();

  expect(rows("telegram:nouva:814")).toEqual(["person 814: deploy the release", "person 814: use staging, not production", "nouva: Deployed to staging."]);
});

test("a message of 20,000 characters is kept whole", async () => {
  const { bench, telegram, rows } = await daemon([{ text: "Read it." }]);
  const long = `head ${"x".repeat(19_990)} tail`;
  telegram.receive(dm("d1", long));
  await bench.pipeline.idle();

  expect(rows("telegram:nouva:814")[0]).toBe(`person 814: ${long}`);
});

test("a group's talk nobody answered is kept, and what an agent sends into the group lands there", async () => {
  const { bench, telegram, whatsapp, rows } = await daemon([
    { text: "Halo Mira." },
    { toolCalls: [{ id: "s1", name: "send_message", args: { to: "whatsapp:main:1203@g.us", text: "Rapat keluarga jam 7 malam." } }] },
    { text: "Sent." },
  ]);
  // Two messages: the agent answers the first, and the group goes on.
  whatsapp.receive(inGroup("g1", "halo nouva"));
  await bench.pipeline.idle();
  telegram.receive(dm("d1", "tell the family group: meeting at 7"));
  await bench.pipeline.idle();

  expect(rows("whatsapp:main:1203@g.us")).toEqual(["person 62811@s.whatsapp.net: halo nouva", "nouva: Halo Mira.", "nouva: Rapat keluarga jam 7 malam."]);
  expect(rows("telegram:nouva:814")).toEqual(["person 814: tell the family group: meeting at 7", "nouva: Sent."]);
});

test("nothing of an open agent's direct chat is kept", async () => {
  const { bench, telegram, rows } = await daemon([{ text: "Hello stranger." }], { open: true });
  telegram.receive(dm("d1", "hi"));
  await bench.pipeline.idle();
  expect(rows("telegram:nouva:814")).toEqual([]);
});
