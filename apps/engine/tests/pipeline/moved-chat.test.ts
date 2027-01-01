/**
 * A Telegram group that becomes a supergroup, as the people in it live it: they go on talking, and the agent goes on
 * with what it was told. Through the real adapter, which Telegram's own two messages go into, the whole pipeline and
 * the next process over the same install.
 *
 * What Telegram does at a move was seen with two bots in one group: each is told twice, the numbers of the new chat
 * begin at 1 again, and nothing is sent to the old one any more.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { messageIdIn } from "@nouride/shared";
import { carryMovedChats } from "@/boot/chat-moves.ts";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { ChatMoveStore } from "@/modules/gateways/chat-moves.store.ts";
import { movedChatsOf } from "@/modules/gateways/chat-moves.ts";
import { messageAttachmentRefs } from "@/modules/attachments/chat-attachments.store.ts";
import { messageSource } from "@/modules/memory/archive.ts";
import { inboxId } from "@/modules/pipeline/inbox.store.ts";
import { sendTo } from "../helpers.ts";
import { ME, startedTelegram, type ApiAnswer, type ApiCall } from "../../../../packages/gateways/tests/telegram-harness.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const GROUP = -5100;
const SUPERGROUP = -1006035;

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

/** Telegram, before and after: what is sent to the group once it moved is refused with the new id. */
function telegram() {
  const group = { moved: false, sent: 0 };
  const answer = (call: ApiCall): ApiAnswer => {
    if (!call.method.startsWith("send")) return { result: true };
    if (group.moved && String(call.payload.chat_id) === String(GROUP)) return { refused: { code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: SUPERGROUP } } };
    return { result: call.method === "sendChatAction" ? true : { message_id: 500 + ++group.sent, date: 0, chat: { id: Number(call.payload.chat_id), type: "group" } } };
  };
  return { group, answer };
}

const CONFIG = { gateways: { telegram: { main: { enabled: true, token: "telegram-main", agent: "nouva" } } } };

type Started = Awaited<ReturnType<typeof startedTelegram>>;
const chat = (id: number) => ({ id, type: id === GROUP ? "group" : "supergroup", title: "Garden" });
const ann = { id: 9, is_bot: false, first_name: "Ann" };
/** A message to the bot, in one chat of the two. */
const say = (bot: Started, id: number, message_id: number, text: string) =>
  bot.update({ message: { message_id, date: Math.floor(Date.now() / 1_000), chat: chat(id), from: ann, text: `@${ME.username} ${text}`, entities: [{ type: "mention", offset: 0, length: ME.username!.length + 1 }] } });
/** Telegram's word of the move, each of its two messages. */
async function moves(bot: Started): Promise<void> {
  await bot.update({ message: { message_id: 1, date: 2, chat: chat(SUPERGROUP), from: { id: 1087968824, is_bot: true, first_name: "Group" }, migrate_from_chat_id: GROUP } });
  await bot.update({ message: { message_id: 88, date: 2, chat: chat(GROUP), from: ann, migrate_to_chat_id: SUPERGROUP } });
}
const answers = (bot: Started) => bot.called("sendMessage").map((call) => [call.payload.chat_id, call.payload.text]);
const answered = (bot: Started, count: number) => eventually(() => answers(bot).length >= count, 4_000, `${count} answers`);
const asked = (bench: Bench, at: number) => JSON.stringify(bench.requests[at]?.messages);
const talks = (bench: Bench) => bench.sessions.list({}).map((session) => session.chatId);

/** A daemon with one bot, in a group that is talked in, and the next process over its install once the chat has moved. */
async function daemon(turns: BenchOptions["turns"]) {
  const platform = telegram();
  let bot!: Started;
  // The connection as the daemon makes it: its list of moved chats read from the install's own database.
  const deps = async (made: Pick<Bench, "db" | "gateways">) => {
    bot = await startedTelegram(platform.answer, movedChatsOf(new ChatMoveStore(made.db))("telegram"));
    cleanup.push(bot.restore);
    made.gateways.set(bot.gateway.id, bot.gateway);
    return {};
  };
  const up = (bench: Bench) => {
    bench.pipeline.setTools(new Map([["send", sendTo({ ...bench.pipeline.messageSender(), readFiles: async () => ({ files: [] }) })]]));
    bench.pipeline.attach();
    return { bench, bot };
  };
  const first = await pipelineBench({ config: CONFIG, agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send"]\n', gateways: [], turns: turns ?? [], deps });
  cleanup.push(first.dispose);
  return {
    platform,
    ...up(first),
    /** The daemon stopped and started: what is kept moves before anything is connected. */
    restart: async (next: BenchOptions["turns"]) => {
      await first.pipeline.drain();
      const { config, db, dataDir } = first;
      const moved = await carryMovedChats({ config, configPath: join(dataDir, "config.toml"), db, state: new DaemonStateStore(db), moves: new ChatMoveStore(db), kept: { attachments: join(dataDir, "attachments"), toolOutput: join(dataDir, "tool-output") } });
      return { moved, ...up(await first.reboot({ gateways: [], turns: next ?? [], deps })) };
    },
  };
}

test("what is said in the supergroup is answered with what was said in the group, and there, at once and after the next start", async () => {
  const { platform, bench, bot, restart } = await daemon([{ text: "Noted: behind the shed." }, { text: "Behind the shed." }]);
  await say(bot, GROUP, 7, "the tap is behind the shed");
  await answered(bot, 1);
  expect(answers(bot)).toEqual([[String(GROUP), "Noted: behind the shed."]]);

  platform.group.moved = true;
  await moves(bot);
  // The new chat counts from 1 again: this is its seventh message, and not the one the bot has had.
  await say(bot, SUPERGROUP, 7, "where is the tap?");
  await answered(bot, 2);
  expect(answers(bot)[1]).toEqual([String(SUPERGROUP), "Behind the shed."]);
  expect(asked(bench, 1)).toContain("the tap is behind the shed");
  expect(talks(bench)).toEqual([String(GROUP)]);

  const next = await restart([{ text: "Still behind the shed." }]);
  expect(next.moved).toBe(1);
  expect(next.bot).not.toBe(bot);
  await say(next.bot, SUPERGROUP, 8, "and today?");
  await answered(next.bot, 1);
  expect(answers(next.bot)).toEqual([[String(SUPERGROUP), "Still behind the shed."]]);
  expect(asked(next.bench, 0)).toContain("the tap is behind the shed");
  expect(asked(next.bench, 0)).toContain("where is the tap?");
  expect(talks(next.bench)).toEqual([String(SUPERGROUP)]);
  await next.bench.pipeline.drain();
});

test("what an agent sends to the group by either of its addresses arrives in it, before the next start and after", async () => {
  const sends = (to: number, text: string) => [{ toolCalls: [{ id: "s1", name: "send", args: { to: `telegram:main:${to}`, text } }] }, { text: "Told them." }];
  const { platform, bench, bot, restart } = await daemon([{ text: "Hello." }, ...sends(SUPERGROUP, "The hose is mended.")]);
  await say(bot, GROUP, 7, "hello");
  await answered(bot, 1);
  platform.group.moved = true;
  await moves(bot);
  const fromAnn = (to: Started, message_id: number, text: string) => to.update({ message: { message_id, date: Math.floor(Date.now() / 1_000), chat: { id: ann.id, type: "private", first_name: "Ann" }, from: ann, text } });
  await fromAnn(bot, 1, "tell the garden group");
  await answered(bot, 3);
  expect(answers(bot).slice(1)).toEqual([[String(SUPERGROUP), "The hose is mended."], [String(ann.id), "Told them."]]);
  expect(talks(bench).sort()).toEqual([String(GROUP), String(ann.id)].sort());

  const next = await restart(sends(GROUP, "And the tap."));
  await fromAnn(next.bot, 2, "and the tap");
  await answered(next.bot, 2);
  expect(answers(next.bot)).toEqual([[String(SUPERGROUP), "And the tap."], [String(ann.id), "Told them."]]);
  expect(talks(next.bench).sort()).toEqual([String(SUPERGROUP), String(ann.id)].sort());
  await next.bench.pipeline.drain();
});

describe("a message is one and the same by both of its chat's ids", () => {
  const [was, now] = [String(GROUP), String(SUPERGROUP)];
  const keys: Record<string, (chatId: string, messageId: string, sentIn: string) => unknown> = {
    "in the inbox": (chatId, messageId) => inboxId("telegram:main", chatId, messageId),
    "in memory": (chatId, messageId) => messageSource("telegram:main", chatId, messageId),
    // Telegram numbers a group's messages for each bot, and a supergroup's for the chat.
    "its files": (chatId, messageId, sentIn) => messageAttachmentRefs({ gateway: "telegram", gatewayId: "telegram:main", chatId, chatType: "group", ...(sentIn === was ? { idsPerConnection: true } : {}) }, messageId, 1),
  };

  for (const [what, key] of Object.entries(keys)) {
    test(`${what}: told again after the move it is known, and two with one number are two`, () => {
      const filedUnder = (chatId: string, sentIn: string) => key(chatId, messageIdIn(chatId, sentIn, 7), sentIn);
      for (const sentIn of [was, now]) expect(filedUnder(now, sentIn)).toEqual(filedUnder(was, sentIn));
      expect(filedUnder(now, was)).not.toEqual(filedUnder(now, now));
      // A chat that never moved goes by what it always did.
      expect(filedUnder("-77", "-77")).toEqual(key("-77", "7", "-77"));
    });
  }
});
