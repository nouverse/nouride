/**
 * A turn that works on while its platform is away.
 *
 * Every step was a message held for the connection: a turn of forty steps through ten minutes without a network came
 * as forty messages when it was back, each still saying ⏳, and past what is held they pushed out replies people waited
 * for. A step is news while the turn is on it, so it is sent now or not at all. What is held is what was said.
 */

import { afterEach, expect, test } from "bun:test";
import type { OutboundMessage } from "@nouride/shared";
import { ChatProgress } from "@/modules/pipeline/chat-progress.ts";
import { BaseGateway } from "../../../../packages/gateways/src/commons/resilience.ts";
import { eventually } from "../wait.ts";

/** A platform through the real `send`, buffer and probe, that keeps what reached it as it now reads. */
class Platform extends BaseGateway {
  readonly shown: string[] = [];
  /** Sends asked for, whatever became of them. */
  asked = 0;
  failures = 0;
  constructor() {
    super({ id: "telegram:main", platform: "telegram" });
  }
  protected async connect() {}
  protected async disconnect() {}
  protected async ping() {
    return true;
  }
  override async send(msg: OutboundMessage) {
    const ids = await super.send(msg);
    this.asked += 1;
    return ids;
  }
  protected async deliver(msg: OutboundMessage) {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error("the socket was closed");
    }
    return [String(this.shown.push(msg.text) - 1)];
  }
  override async editMessage(_chatId: string, messageId: string, text: string) {
    this.shown[Number(messageId)] = text;
    return true;
  }
}

let platform: Platform;
afterEach(() => platform.stop());

const say = (text: string) => platform.send({ gatewayId: platform.id, chatId: "1", text });

/** The steps of a turn, each let go of on its way before the next: none replaces another on the throttle's timer. */
async function work(progress: ChatProgress, ...steps: string[]) {
  for (const step of steps) {
    const before = platform.asked;
    progress.step(step);
    await eventually(() => platform.asked > before, 4_000, `"${step}" to be sent`);
  }
}

test("its steps are not sent one by one when the platform is back: the reply is, and the step it is on then", async () => {
  platform = new Platform();
  const progress = new ChatProgress({ gateway: platform, chatId: "1", minIntervalMs: 0 });
  await work(progress, "read a.md", "read b.md", "exec bun test");
  await say("Here is what I found so far.");

  await platform.start();
  expect(platform.shown).toEqual(["Here is what I found so far."]);

  await work(progress, "exec bun run build");
  await progress.finish("ok");
  expect(platform.shown).toHaveLength(2);
  expect(platform.shown[1]).toStartWith("✓ 4 steps");
});

test("one request that fails leaves no line saying ⏳ for good", async () => {
  platform = new Platform();
  await platform.start();
  const progress = new ChatProgress({ gateway: platform, chatId: "1", minIntervalMs: 0 });
  platform.failures = 1;
  await work(progress, "read a.md", "read b.md");
  await progress.finish("ok");
  await say("Done.");
  expect(platform.shown).toHaveLength(2);
  expect(platform.shown[0]).toStartWith("✓ 2 steps");
});
