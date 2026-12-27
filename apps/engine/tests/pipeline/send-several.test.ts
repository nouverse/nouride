/**
 * Several files sent into a conversation as one set (`send` with `paths`): one message to the gateway that says
 * its files belong together, so a platform with albums shows them as one. A single file is the message it always was.
 * What a reader of the turn finds is the same set: every copy is on the turn when the send returns, in the order sent.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

let bench: Bench | undefined;
afterEach(() => bench?.dispose());

/** Keeps the first slide's copy last, as a large file beside two small ones is. */
class FirstTakesLongest extends AttachmentStore {
  private readonly others = new Set<string>();
  private readonly kept = Promise.withResolvers<void>();

  override async store(...args: Parameters<AttachmentStore["store"]>) {
    const name = args[1].filename ?? "";
    if (name === "s1.png") await this.kept.promise;
    const outcome = await super.store(...args);
    if (name !== "s1.png" && this.others.add(name).size === 2) this.kept.resolve();
    return outcome;
  }
}

const slide = (filename: string, caption?: string) => ({ type: "image" as const, buffer: new Uint8Array([1, 2]), mimeType: "image/png", filename, size: 2, ...(caption ? { caption } : {}) });

describe("files sent into a conversation", () => {
  test("several are one message whose files are one set, in order; one is a message with no such mark", async () => {
    const telegram = new FakeGateway("telegram:main", "telegram");
    bench = await pipelineBench({ turns: [], gateway: telegram });
    const ctx = { agentId: "nouva", gatewayId: telegram.id, chatId: "chat-1", senderId: "op" } as ToolContext;

    const several = await bench.pipeline.sendAttachment(ctx, [slide("s1.png", "Tiga langkah"), slide("s2.png"), slide("s3.png")]);
    expect(several.delivered).toBe(true);
    const one = await bench.pipeline.sendAttachment(ctx, slide("alone.png"));
    expect(one.delivered).toBe(true);

    expect(telegram.sent.map((msg) => ({ files: (msg.attachments ?? []).map((file) => file.filename), together: msg.together, text: msg.text }))).toEqual([
      { files: ["s1.png", "s2.png", "s3.png"], together: true, text: "" },
      { files: ["alone.png"], together: undefined, text: "" },
    ]);
    expect(telegram.sent[0]!.attachments![0]!.caption).toBe("Tiga langkah");
  });

  test("their copies are on the turn when the send returns, in the order they were sent", async () => {
    const dashboard = new FakeGateway("web:dashboard");
    bench = await pipelineBench({ turns: [], gateway: dashboard, deps: ({ dataDir }) => ({ attachments: new FirstTakesLongest({ rootDir: join(dataDir, "attachments"), maxBytes: 1_000_000 }) }) });
    const at = { agentId: "nouva", gatewayId: dashboard.id, chatId: "web-1" };
    const turn = bench.turns.begin({ ...at, sessionId: bench.sessions.load(at).id, prompt: "the three slides" });

    await bench.pipeline.sendAttachment({ ...at, senderId: "usr_1" } as ToolContext, [slide("s1.png"), slide("s2.png"), slide("s3.png")]);
    // Read at once, as whoever waits for the turn's end does: a copy still being written would be missing here.
    const kept = bench.turns.get(turn)?.attachments ?? [];
    expect(kept.map((file) => [file.name, file.direction, file.path !== undefined])).toEqual([
      ["s1.png", "out", true],
      ["s2.png", "out", true],
      ["s3.png", "out", true],
    ]);
  });
});
