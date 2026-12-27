/**
 * A line the daemon posts through an agent's bot: a step of that agent's work, an approval's question, a command's answer.
 *
 * Discord hands every bot in a channel what the others post, and such a line came to them as that agent's words do. A tag
 * in what it quotes was read as one: `gh pr comment --body '@nox please look'`, shown as a step while Nouva ran it,
 * began a turn of Nox's about Nouva's command. Each kind of line is posted here and handed on twice over: once its id is
 * on record, and while its own send is still out, since nothing orders the two. What an agent itself says still hands
 * its work on, by either.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { deliverUndelivered } from "@/boot/delivery.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import type { Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { begun, CHANNEL, discordRoom, handOver, twoBots, type DiscordBot } from "./discord-room.ts";

/** A command that tags an agent of the room, by its name and as Discord writes it. */
const COMMAND = "gh pr comment 12 --body '@nox <@bot-nox> please look'";
const NOUVA = { gatewayId: "discord:nouva", chatId: CHANNEL };

const benches: Bench[] = [];
afterEach(() => {
  for (const made of benches.splice(0)) made.dispose();
});

type Options = Parameters<typeof discordRoom>[1];

/** The room, and a person who writes in it to Nouva. */
async function room(early: boolean, options: Options = {}, probe?: (nouva: DiscordBot) => Promise<void>) {
  const bots = twoBots(early);
  const [nouva] = bots;
  const bench = await discordRoom(bots, options, () => probe?.(nouva));
  benches.push(bench);
  return {
    bench,
    nouva,
    async asks(text: string) {
      nouva.hears({ id: "m1", text: `<@bot-nouva> ${text}` });
      await bench.pipeline.idle();
    },
    /** Every message handed on by the time this returns, and the agents that began a turn by then. */
    async ran(): Promise<string[]> {
      if (!early) await handOver(bench, bots);
      await bench.pipeline.idle();
      return begun(bench).map((turn) => turn.agent);
    },
  };
}

for (const early of [false, true]) {
  describe(early ? "handed on while its send is still out" : "handed on once its id is on record", () => {
    test("a step of an agent's work, with the command it runs", async () => {
      const turns: Options["turns"] = [{ toolCalls: [{ id: "c1", name: "probe", args: { command: COMMAND } }] }, { text: "Commented." }];
      const h = await room(early, { turns, deps: { progressIntervalMs: 1 } }, (nouva) => eventually(() => nouva.posted.length === 1, 2_000, "the step's line"));
      await h.asks("comment on the pull request");
      expect(h.nouva.posted[0]).toContain(COMMAND);
      expect(await h.ran()).toEqual(["nouva"]);
    });

    test("a step of an agent that was asked and has no bot here, through the asker's", async () => {
      const turns: Options["turns"] = [
        { toolCalls: [{ id: "a1", name: "ask_agent", args: { agent: "nero", task: "comment on the pull request" } }] },
        { toolCalls: [{ id: "c1", name: "probe", args: { command: COMMAND } }] },
        { text: "Commented." },
        { text: "Nero has commented on it." },
      ];
      const steps = (nouva: DiscordBot) => nouva.posted.filter((text) => text.startsWith("[nero]"));
      const h = await room(early, { turns, deps: { progressIntervalMs: 1 } }, (nouva) => eventually(() => steps(nouva).length === 1, 2_000, "the asked agent's line"));
      await h.asks("have the pull request commented on");
      expect(steps(h.nouva)[0]).toContain(COMMAND);
      // Nero's own record is of its answer, beside the turn that asked.
      expect(new Set(await h.ran())).toEqual(new Set(["nouva", "nero"]));
    });

    test("an approval's question and a notice, by the daemon's own voice", async () => {
      const h = await room(early);
      await h.bench.notifier.ask(NOUVA, () => `nouva wants to run \`${COMMAND}\`. /approve or /deny.`, [{ label: "Approve", data: "a" }]);
      await h.bench.notifier.toChat(NOUVA, `⚠️ \`${COMMAND}\` was cut off.`);
      expect(h.nouva.posted).toHaveLength(2);
      expect(await h.ran()).toEqual([]);
    });

    test("a command's answer, with the notes the agent keeps", async () => {
      const notes: { kept?: NotesStore } = {};
      const h = await room(early, { deps: ({ dataDir }) => ({ notes: (notes.kept = new NotesStore(join(dataDir, "notes"))) }) });
      await notes.kept!.write({ agentId: "nouva", ...NOUVA }, "Release", "- Next: @nox checks the logs");
      await h.asks("/notes");
      expect(h.nouva.posted.join("\n")).toContain("@nox checks the logs");
      // The command's own record, and no turn after it.
      expect(await h.ran()).toEqual(["nouva"]);
    });

    test("an agent's own words still hand their work on", async () => {
      const h = await room(early, { turns: [{ text: "<@bot-nox> please check the logs." }, { text: "They are clean." }] });
      await h.asks("is the site up?");
      expect(await h.ran()).toEqual(["nouva", "nox"]);
    });

    test("and so does an answer the last process wrote and never sent, where the account of a turn it cut off does not", async () => {
      const h = await room(early, { turns: [{ text: "They are clean." }] });
      const { turns, durable } = h.bench;
      const left = async (status: "done" | "interrupted", reply: string) => {
        const id = turns.begin({ sessionId: `ses_nouva:${NOUVA.gatewayId}:${CHANNEL}`, agentId: "nouva", ...NOUVA, prompt: "is the site up?", senderId: "user-1", messageId: `kept-${status}` });
        turns.finish(id, { status, reply });
        durable.delivery.awaiting(id);
        expect(await deliverUndelivered({ delivery: durable.delivery, notifier: h.bench.notifier })).toBe(1);
      };
      await left("interrupted", `⚠️ I was interrupted by a restart while working on "comment on it". Done: \`probe ${COMMAND}\`.`);
      expect(await h.ran()).toEqual(["nouva"]);
      await left("done", "<@bot-nox> please check the logs.");
      expect(await h.ran()).toEqual(["nouva", "nouva", "nox"]);
    });
  });
}

test("an agent's hand-over that leaves in the same moment as a line of the daemon's is not taken for one", async () => {
  const h = await room(true, { turns: [{ text: "<@bot-nox> please check the logs." }, { text: "They are clean." }] });
  let landed = () => {};
  const slow = new Promise<void>((done) => (landed = done));
  h.nouva.held = (text) => (text.startsWith("⚠️") ? slow : undefined);
  const notice = h.bench.notifier.toChat(NOUVA, "⚠️ The disk is nearly full.");
  await h.asks("is the site up?");
  landed();
  await notice;
  expect(await h.ran()).toEqual(["nouva", "nox"]);
});
