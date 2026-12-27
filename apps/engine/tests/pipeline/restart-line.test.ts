/**
 * What the line about work a restart cut off calls that work: the words its person asked it in (`askedWords`), which are
 * in the chat already.
 *
 * In a room the line is a message of its own, under the agent's name. Two agents asked one thing in one message each
 * told the room, after a restart, what they had been working on: the tag of the other was in both lines, and each ran
 * once more for what the other had said about a restart. And of a turn nobody asked for, begun when a job ended, the
 * line showed the person the daemon's words to the agent, "[System event: not a message from a person…".
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ChatMessage, Job } from "@nouride/shared";
import { recoverTurns, resumeAfterBoot } from "@/boot/durable.ts";
import { Notifier } from "@/commons/notify.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { scheduledWords, unattendedPreamble } from "@/modules/cron/prompts.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { askedWords } from "@/modules/pipeline/restart-resume.ts";
import { closeTurn, interruptionReport, type Onward, resumeQuestion, resumeSettled } from "@/modules/turns/close.ts";
import { SCHEDULED } from "@/modules/turns/turns.store.ts";
import { HOUR, MINUTE } from "../hand-clock.ts";
import type { Bench } from "../pipeline-bench.ts";
import { begun, CHANNEL, discordRoom, handOver, probing, twoBots, type DiscordBot } from "./discord-room.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const made of benches.splice(0)) made.dispose();
});

/** The next process over the same install, booted as `index.ts` boots one: what was left unfinished is closed, told and taken up. */
async function restarted(previous: Bench, bots: readonly DiscordBot[]): Promise<Bench> {
  let notifier!: Notifier;
  const next = await previous.reboot({
    gateways: [...bots],
    maxAttempts: 1,
    turns: Array.from({ length: 8 }, () => ({ text: "Compared." })),
    deps: ({ db, gateways }) => ({ roomMessages: new RoomMessageStore(db), notifier: (notifier = new Notifier({ gateways })) }),
  });
  const rooms = new RoomMessageStore(next.db);
  const recovered = recoverTurns({ ...next.durable, sessions: next.sessions, turns: next.turns, isRoom: (gatewayId, chatId) => rooms.isRoom(gatewayId, chatId), maxTurns: 200 });
  next.pipeline.setTools(probing(next, () => {}));
  next.pipeline.attach();
  await resumeAfterBoot({ recovered, orphaned: [], stores: next.durable, startedAt: Date.now(), pipeline: next.pipeline, turns: next.turns, notifier, chatEvents: { record: () => null } });
  await next.pipeline.idle();
  return next;
}

/** What a turn that was cut off told its chat. */
const lines = ({ db }: Pick<Bench, "db">): string[] => db.prepare<{ reply: string }>("SELECT reply FROM turn_records WHERE status = 'interrupted' ORDER BY started_at, rowid").all().map((turn) => turn.reply);

for (const early of [false, true]) {
  test(`two agents asked in one message go on once each, and neither runs for what the other says of the restart, its copy ${early ? "early" : "late"}`, async () => {
    const bots = twoBots(early);
    let calls = 0;
    const bench: Bench = await discordRoom(bots, { turns: Array.from({ length: 4 }, () => ({ toolCalls: [{ id: "c1", name: "probe", args: { command: "bun test '@nouva @nox'" } }] })) }, () => {
      calls += 1;
      // Both are at work: the daemon is told to stop, and each closes with what it had done.
      if (calls === 2) bench.pipeline.pause();
    });
    benches.push(bench);
    for (const bot of bots) bot.hears({ id: "m1", text: "<@bot-nouva> <@bot-nox> compare the two builds with @budi" });
    await bench.pipeline.idle();
    if (!early) await handOver(bench, bots);
    // Quoted without the tags: whoever is tagged was called on when it was asked.
    for (const line of lines(bench)) expect(line).toStartWith("⚠️ I was interrupted by a restart while working on \"compare the two builds with budi\". Done: `probe bun test '@nouva @nox'`.");
    expect(lines(bench)).toHaveLength(2);

    const after = twoBots(early);
    const next = await restarted(bench, after);
    if (!early) await handOver(next, after);
    expect(begun(next).map((turn) => `${turn.agent} ${turn.message.split(":")[0]}`).toSorted()).toEqual(["nouva m1", "nouva resume", "nox m1", "nox resume"]);
  });
}

test("lost in a crash, its report is the boot's to post, and wakes nobody either", async () => {
  const bots = twoBots();
  const bench = await discordRoom(bots, {});
  benches.push(bench);
  const at = Date.now() - 2 * MINUTE;
  const asked: ChatMessage = { role: "user", content: "<@bot-nox> compare the two builds", timestamp: at };
  const turnId = bench.turns.begin({ sessionId: `ses_nouva:discord:nouva:${CHANNEL}`, agentId: "nouva", gatewayId: "discord:nouva", chatId: CHANNEL, prompt: "<@bot-nox> compare the two builds", senderId: "user-1", messageId: "m1" });
  new RoomMessageStore(bench.db).record({ id: "m1", gatewayId: "discord:nouva", chatId: CHANNEL, senderId: "user-1", senderName: "Gading", text: "<@bot-nouva> <@bot-nox> compare the two builds" });
  const journal = bench.journal.open(turnId, { agentId: "nouva", gatewayId: "discord:nouva", chatId: CHANNEL, kind: "chat", startedAt: at }, asked);
  journal.record({ role: "assistant", content: "", toolCalls: [{ id: "e1", name: "exec", arguments: { command: "bun test --reporter '@nox'" } }], timestamp: at });
  journal.started(["e1"]);

  const after = twoBots();
  const next = await restarted(bench, after);
  await handOver(next, after);
  expect(after[0].posted[0]).toStartWith("⚠️ I was interrupted by a restart while working on \"compare the two builds\". Cut off: `exec bun test --reporter '@nox'`");
  expect(begun(next).map((turn) => turn.agent)).toEqual(["nouva", "nouva"]);
});

describe("the words", () => {
  const scheduled = (name: string, message: string): string => unattendedPreamble({ name } as Job, message);
  const byDaemon = { senderId: SYSTEM_SENDER };

  test("one to one, as they were typed; in a room, with nobody tagged; on one line, and cut at eighty", () => {
    const typed = { prompt: "ask @budi\n for  the numbers", senderId: "user-1" };
    expect(askedWords(typed, false)).toBe("ask @budi for the numbers");
    expect(askedWords(typed, true)).toBe("ask budi for the numbers");
    // The tags go before the cut, so eighty characters are of what was asked.
    expect(askedWords({ prompt: `<@812345678901234567> ${"a".repeat(100)}` }, true)).toBe(`${"a".repeat(79)}…`);
  });

  test("none of the daemon's own: a job's end, an answer that came late", () => {
    for (const prompt of ["[System event: not a message from a person. Nobody is waiting on a reply.]\n\nThe build ended.", "[system] Budi has just approved the `exec` call you asked about."]) {
      expect(askedWords({ ...byDaemon, prompt, cause: { via: "job completion" } }, false)).toBe("");
    }
  });

  test("a schedule's by its job's: on its own, and in a chat, where they stand after what every run is told", () => {
    expect(askedWords({ ...byDaemon, prompt: "Check the disk.", cause: { via: SCHEDULED, job: "j1" } }, false)).toBe("Check the disk.");
    expect(askedWords({ ...byDaemon, prompt: scheduled("Morning [disk]", "Check the disk.\n\n[Then] say so."), cause: { via: "cron dispatch", job: "j1" } }, false)).toBe("Check the disk. [Then] say so.");
    expect(scheduledWords("Check the disk.")).toBe("Check the disk.");
  });

  test("with none to quote, every line still says what happened and what comes next", () => {
    const asked = [{ message: { role: "user" as const, content: "[System event]" } }];
    const [idle, worked] = [closeTurn(asked, { kind: "restart" }), closeTurn(asked, { kind: "restart" }, { worked: true })];
    const every: Onward[] = [{ kind: "if-soon", withinMs: 15 * MINUTE }, { kind: "now" }, { kind: "asked", agoMs: HOUR }, { kind: "once" }, { kind: "kept" }];
    expect(every.map((onward) => interruptionReport(idle, "", onward, false))).toEqual([
      "⚠️ I was interrupted by a restart before I could begin. What I was to do is kept. If I'm back within 15 minutes I'll do it by myself; after that I'll ask you first.",
      "⚠️ I was interrupted by a restart before I could begin. What I was to do is kept, and I'm doing it now. If I don't, say \"continue\".",
      "⚠️ I was cut off 1 hour ago before I could begin. What I was to do is kept. I have not done it by myself, since it was a while ago. Say \"continue\" and I will.",
      "⚠️ I was interrupted by a restart before I could begin. What I was to do is kept: say \"continue\" and I will do it.",
      "⚠️ I was interrupted by a restart before I could begin. What I was to do is kept.",
    ]);
    expect(interruptionReport(worked, "", { kind: "kept" }, false)).toBe("⚠️ I was interrupted by a restart while working. Everything I did is kept.");
    expect(resumeQuestion("", HOUR, false)).toStartWith("I was cut off 1 hour ago while working. I have not carried on by myself");
    expect([resumeSettled("", true), resumeSettled("", false)]).toEqual(["I was cut off while working. Carrying on now, as asked.", "I was cut off while working. I have carried on with it already."]);
  });
});
