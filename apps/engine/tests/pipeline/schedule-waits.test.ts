/**
 * A schedule's message into the chat of an agent at work there. It waits for the turn to end; due again meanwhile, the
 * same words would be the same work twice over, and a job of every ten minutes behind a turn of two hours was twelve
 * turns in a row. What a webhook or a command brings is other words each time, and each is news.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

const CHAT = "chat-9";
const OTHER = "chat-10";

/** Nouva at work on what a person asked, and a schedule of hers that comes due there. */
async function atWork(chatType: "dm" | "group") {
  const turns: CliTurn[] = [];
  const made = await pipelineBench({ agentToml: ON_A_CLI, deps: { externalAgents: standInCli(turns) } });
  benches.push(made);
  made.pipeline.attach();
  const next = (nth: number, what: string) => eventually(() => turns.length === nth, 4_000, what);
  const { dispatchTurn } = made.pipeline.cronExecutors();
  const due = (id: string, message: string, chatId = CHAT) =>
    dispatchTurn({ id, name: id, agentId: "nouva", session: "chat", target: { gatewayId: "telegram:main", chatId }, delivery: { mode: "announce" } } as never, message);
  /** Until the messages sent to the chat wait for the turn: in a room each goes through the queue to be kept on it. */
  const waiting = (count: number) => eventually(() => (chatType === "dm" ? made.pipeline.stats().waiting : (made.pipeline.runningTurns()[0]?.handovers?.length ?? 0)) === count, 4_000, `${count} waiting`);
  made.gateway.receive(envelope({ id: "m1", chatType, chatId: CHAT, text: "nouva: build it", timestamp: Date.now() }));
  await next(1, "the turn");
  return { made, turns, next, due, waiting, asked: (nth: number) => String(turns[nth]!.req.userMessage.content) };
}

for (const chatType of ["dm", "group"] as const) {
  describe(chatType === "dm" ? "in a one-to-one chat" : "in a room", () => {
    test("one waits however often it comes due, and it is sent again once that one has run", async () => {
      const { made, turns, next, due, waiting, asked } = await atWork(chatType);
      expect(due("cron_1", "the hourly look")).toBe("sent");
      await waiting(1);
      for (let hour = 0; hour < 3; hour += 1) expect(due("cron_1", "the hourly look")).toBe("waiting");
      turns[0]!.end("Built.");
      await next(2, "the schedule's turn");
      expect(asked(1)).toContain("the hourly look");
      // At work on it, and due again: that one is not waiting any more.
      expect(due("cron_1", "the hourly look")).toBe("sent");
      await waiting(1);
      expect(due("cron_1", "the hourly look")).toBe("waiting");
      turns[1]!.end("All is well.");
      await next(3, "the next one");
      turns[2]!.end("Still well.");
      await made.pipeline.idle();
      expect(turns).toHaveLength(3);
    });

    test("other words wait beside it: another call of its webhook, another schedule, and its own in another chat", async () => {
      const { made, turns, next, due, waiting, asked } = await atWork(chatType);
      expect(due("cron_1", "an order came in: 41")).toBe("sent");
      expect(due("cron_1", "an order came in: 42")).toBe("sent");
      expect(due("cron_2", "an order came in: 42")).toBe("sent");
      await waiting(3);
      expect(due("cron_1", "an order came in: 42", OTHER)).toBe("sent");
      await next(2, "the turn in the other chat");
      expect(turns[1]!.req.chatId).toBe(OTHER);
      turns[1]!.end("Seen there.");
      for (const [nth, order] of [[2, "41"], [3, "42"], [4, "42"]] as const) {
        turns[nth === 2 ? 0 : nth - 1]!.end("Seen.");
        await next(nth + 1, `the message that waits, ${nth}`);
        expect(asked(nth)).toContain(`an order came in: ${order}`);
      }
      turns[4]!.end("Seen.");
      await made.pipeline.idle();
      expect(turns).toHaveLength(5);
    });
  });
}
