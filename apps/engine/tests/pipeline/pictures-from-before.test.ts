/**
 * A picture posted before the message that asks about it, through a whole turn: what the model is told of it.
 *
 * Every picture found from before was said to be "in your context", one over `[media] max_image_bytes` too, which a
 * request leaves out: the model was told to read from it what it needed, with only a line in its place.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "@nouride/runtime";
import type { Attachment, Gateway } from "@nouride/shared";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

let bench: Bench | undefined;
afterEach(() => bench?.dispose());

/** A PNG by its first bytes, `size` bytes long. */
const png = (size: number): Uint8Array => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
};
const SMALL: Attachment = { type: "image", mimeType: "image/png", filename: "small.png", url: "small" };
const HEAVY: Attachment = { type: "image", mimeType: "image/png", filename: "heavy.png", url: "heavy" };

/** What the model is asked when `pictures` were posted in the group untagged, and the next message is for the agent. */
async function askedAbout(pictures: Attachment[]): Promise<string> {
  const bot = new FakeGateway("telegram:nouva", "telegram");
  (bot as Gateway).fetchAttachment = async (one) => png(one.url === "heavy" ? 400 : 40);
  bench = await pipelineBench({
    turns: [{ text: "Seen." }],
    gateway: bot,
    config: { media: { max_image_bytes: 100 }, agents: { groups_require_mention: true } },
    deps: ({ db, dataDir }) => ({
      attachmentIndex: new ChatAttachmentIndex(db),
      attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 8_000_000 }),
    }),
  });
  bench.pipeline.attach();
  const said = { gatewayId: bot.id, chatId: "-100814", chatType: "group" as const, senderId: "814", timestamp: Date.now() };
  bot.receive(envelope({ ...said, id: "m1", text: "the new plan", attachments: pictures }));
  await bench.pipeline.idle();
  bot.receive(envelope({ ...said, id: "m2", text: "nouva: what does it say?" }));
  await eventually(() => bench!.requests.length === 1, 4_000, "the turn on the question");
  await bench.pipeline.idle();
  return JSON.stringify(bench.requests[0]);
}

test("one heavier than a model is sent is not said to be in front of it", async () => {
  const asked = await askedAbout([HEAVY]);
  expect(asked).not.toContain("from earlier in this conversation are in your context");
  // The line in its place, which says how to look at it.
  expect(asked).toContain("[image: heavy.png");
});

test("beside one that fits, that one alone is counted", async () => {
  expect(await askedAbout([HEAVY, SMALL])).toContain("[1 image(s) from earlier in this conversation are in your context as pictures");
});
