/**
 * A place, a contact and a poll sent to an agent on Telegram, through the real adapter and the whole pipeline: each was
 * dropped before anything of ours saw it, and its sender waited for an answer that nothing was working on.
 *
 * The messages are as Telegram hands them to a bot (the example names are made up). What WhatsApp sends is said by its
 * bridge and put in the same words (`packages/wa-bridge/tests/things.test.ts`, `packages/gateways/tests/things.test.ts`).
 */

import { afterEach, expect, test } from "bun:test";
import { ME, startedTelegram } from "../../../../packages/gateways/tests/telegram-harness.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const GROUP = -1006035;
const person = (id: number, first_name: string) => ({ id, is_bot: false, first_name });
const ann = person(9, "Ann");
const PLACE = { location: { latitude: -6.270564, longitude: 106.797936 } };
const VENUE = { ...PLACE, venue: { ...PLACE, title: "Example Coffee", address: "Jl. Example Raya 7" } };
const VENUE_SAID = '[Location: "Example Coffee", Jl. Example Raya 7, at -6.270564, 106.797936]';
const CONTACT = { contact: { phone_number: "+15550102", first_name: "Ira" } };
const POLL = { poll: { id: "1", question: "Where do we eat, @nouva? @@nouva?", options: [{ text: "Warung", voter_count: 0 }, { text: "At home", voter_count: 0 }], allows_multiple_answers: false, type: "regular" } };

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

type Started = Awaited<ReturnType<typeof startedTelegram>>;

/** A daemon with one bot, which answers what tags it or answers it in a group, and anything in a chat of its own. */
async function daemon(turns: BenchOptions["turns"]) {
  let bot!: Started;
  const bench = await pipelineBench({
    config: { gateways: { telegram: { main: { enabled: true, token: "telegram-main", agent: "nouva", groups_require_mention: true } } } },
    gateways: [],
    turns: turns ?? [],
    deps: async ({ gateways }) => {
      bot = await startedTelegram();
      cleanup.push(bot.restore);
      gateways.set(bot.gateway.id, bot.gateway);
      return {};
    },
  });
  cleanup.push(bench.dispose);
  bench.pipeline.attach();
  let number = 0;
  // A second apart, as Telegram counts them: what was said before a question is told by its time.
  const from = Math.floor(Date.now() / 1_000) - 30;
  const sent = (content: Record<string, unknown>, chat: Record<string, unknown>, by = ann) => ({ message_id: ++number, date: from + number, chat, from: by, ...content });
  return {
    bench,
    bot,
    alone: (by: typeof ann, content: Record<string, unknown>) => bot.update({ message: sent(content, { id: by.id, type: "private", first_name: by.first_name }, by) }),
    inGroup: (content: Record<string, unknown>) => bot.update({ message: sent(content, { id: GROUP, type: "supergroup", title: "Garden" }) }),
  };
}

const answers = (bot: Started) => bot.called("sendMessage").map((call) => call.payload.text);
const answered = (bot: Started, count: number) => eventually(() => answers(bot).length >= count, 4_000, `${count} answers`);
const asked = (bench: Bench, at: number) => bench.requests[at]!.messages.map((message: { content: unknown }) => (typeof message.content === "string" ? message.content : JSON.stringify(message.content))).join("\n");

test("each is answered, by an agent that reads what was sent; a live place once, however often it moves", async () => {
  const { bench, bot, alone } = await daemon([{ text: "On my way there." }, { text: "Ira, noted." }, { text: "Warung." }, { text: "I see where you are." }, { text: "Tell me when you are there." }]);
  // Each from somebody else: one chat is sent an answer a second.
  await alone(ann, VENUE);
  await answered(bot, 1);
  expect(asked(bench, 0)).toContain(VENUE_SAID);
  await alone(person(10, "Bo"), CONTACT);
  await answered(bot, 2);
  expect(asked(bench, 1)).toContain("[Contact: Ira, +15550102]");
  await alone(person(11, "Cid"), POLL);
  await answered(bot, 3);
  expect(asked(bench, 2)).toContain('[Poll: "Where do we eat, nouva? nouva?" Options: "Warung", "At home". One answer each; the votes are not passed on]');

  const dee = person(12, "Dee");
  await alone(dee, { location: { ...PLACE.location, live_period: 900 } });
  await answered(bot, 4);
  const moved = (latitude: number, live_period?: number) =>
    bot.update({ edited_message: { message_id: 4, date: Math.floor(Date.now() / 1_000) - 26, edit_date: Math.floor(Date.now() / 1_000), chat: { id: dee.id, type: "private", first_name: "Dee" }, from: dee, location: { latitude, longitude: 106.8, ...(live_period ? { live_period } : {}) } } });
  await moved(-6.28, 900);
  await moved(-6.29, 900);
  await moved(-6.29);
  await alone(dee, { text: "nearly" });
  await answered(bot, 5);
  await bench.pipeline.drain();
  expect(answers(bot)).toEqual(["On my way there.", "Ira, noted.", "Warung.", "I see where you are.", "Tell me when you are there."]);
  expect(asked(bench, 4).split("[Live location:").length - 1).toBe(1);
  expect(asked(bench, 4)).not.toContain("-6.28");
});

test("in a group one is heard as any message is: answered where it answers the bot, otherwise only read with the next question", async () => {
  const { bench, bot, inGroup } = await daemon([{ text: "At the coffee place." }, { text: "Then I will wait there." }]);
  await inGroup(VENUE);
  // A name in a poll's question is nobody's tag.
  await inGroup(POLL);
  await inGroup({ text: `@${ME.username} where do we meet?`, entities: [{ type: "mention", offset: 0, length: ME.username!.length + 1 }] });
  await answered(bot, 1);
  expect(answers(bot)).toEqual(["At the coffee place."]);
  expect(bench.requests).toHaveLength(1);
  expect(asked(bench, 0)).toContain(`Ann: ${VENUE_SAID}`);
  expect(asked(bench, 0)).toContain('Ann: [Poll: "Where do we eat, nouva? nouva?"');

  await inGroup({ ...CONTACT, reply_to_message: { message_id: 101, date: 1, chat: { id: GROUP, type: "supergroup" }, from: ME, text: "At the coffee place." } });
  await answered(bot, 2);
  await bench.pipeline.drain();
  expect(asked(bench, 1)).toContain("[Contact: Ira, +15550102]");
  expect(answers(bot)).toEqual(["At the coffee place.", "Then I will wait there."]);
});
