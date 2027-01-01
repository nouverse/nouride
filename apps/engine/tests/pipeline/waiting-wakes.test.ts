/** The wake-ups that wait for a turn to end are waited for with it: a chat by its own, the daemon by all of them. */

import { setImmediate as tick } from "node:timers/promises";
import { expect, test } from "bun:test";
import { WaitingWakes } from "@/modules/pipeline/waiting-wakes.ts";

test("a chat waits for the wake-ups on their way to it, the daemon for every one, and nobody for one that is in", async () => {
  const wakes = new WaitingWakes();
  const mine = Promise.withResolvers<void>();
  const other = Promise.withResolvers<void>();
  wakes.add({ gatewayId: "telegram:main", chatId: "814" }, mine.promise);
  wakes.add({ gatewayId: "telegram:other", chatId: "814" }, other.promise);

  const over: string[] = [];
  const waits = (name: string, chat?: { gatewayId: string; chatId: string }) => void wakes.queued(chat).then(() => over.push(name));
  waits("mine", { gatewayId: "telegram:main", chatId: "814" });
  waits("a chat with none", { gatewayId: "telegram:main", chatId: "555" });
  waits("the daemon");
  await tick();
  expect(over).toEqual(["a chat with none"]);

  mine.resolve();
  await tick();
  expect(over).toEqual(["a chat with none", "mine"]);
  waits("mine again", { gatewayId: "telegram:main", chatId: "814" });
  await tick();
  expect(over).toEqual(["a chat with none", "mine", "mine again"]);

  other.resolve();
  await tick();
  expect(over).toEqual(["a chat with none", "mine", "mine again", "the daemon"]);
});
