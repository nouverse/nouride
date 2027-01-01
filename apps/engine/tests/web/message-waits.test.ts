/**
 * `POST /message` answers once its own conversation is done (`Pipeline.idle`), which the terminal's chat and an editor
 * wait for: not before what stands in it is answered, and whatever the rest of the daemon is at. It waited for the whole
 * daemon to be idle: an answer that was there was held back for as long as anybody's turn went on, a mission's hours
 * among them.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { LOCAL_GATEWAY_ID, sessionIdFor } from "@nouride/shared";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { BATCH_WINDOW_MS } from "@/modules/pipeline/deps.ts";
import { registerConversationRoutes } from "@/modules/web/control/routes/conversations.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

/** A daemon whose model keeps a message that says HELD waiting, until it is let go, and answers everybody else. */
async function daemon() {
  const local = new LocalGateway();
  const chat = new FakeGateway("telegram:main");
  const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
  const bench = await pipelineBench({
    turns: Array.from({ length: 6 }, (_, n) => ({ text: `answer ${n + 1}` })),
    gateways: [local, chat],
    configure: (config) => void (config.queue.steerReply = false),
    fetch: (scripted) =>
      (async (...request: Parameters<typeof fetch>) => {
        const said = (JSON.parse(String(request[1]?.body)) as { messages: { role: string; content: unknown }[] }).messages.findLast(({ role }) => role === "user");
        // Its first word: another conversation is told of it too, further down in its own message.
        const { signal } = request[1] ?? {};
        if (String(said?.content).startsWith("HELD")) await Promise.race([held, new Promise<void>((stopped) => signal?.addEventListener("abort", () => stopped()))]);
        signal?.throwIfAborted();
        return await scripted(...request);
      }) as typeof fetch,
  });
  cleanup.push(() => {
    letGo();
    bench.dispose();
  });
  bench.pipeline.attach();
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "token", actor: "cli" });
    await next();
  });
  registerConversationRoutes(app as never, { local, pipeline: bench.pipeline, registry: bench.registry, sessions: bench.sessions, turns: bench.turns, ctx: { config: bench.config } } as never);
  const post = async (chatId: string, text: string, more: object = {}): Promise<string[]> => {
    const res = await app.request("/message", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatId, text, ...more }) });
    return ((await res.json()) as { replies: string[] }).replies;
  };
  const at = (chatId: string, gatewayId = LOCAL_GATEWAY_ID) => bench.turns.latestForSession(sessionIdFor({ agentId: "nouva", gatewayId, chatId }))?.status;
  return { bench, chat, local, letGo, post, at };
}

describe("a message that waits for its answer", () => {
  test("has it once its own conversation is done, whatever goes on or is held in another", async () => {
    const d = await daemon();
    d.local.dispatch({ chatId: "other", text: "HELD" });
    await eventually(() => d.at("other") === "running", 4_000, "the other conversation at work");
    // Its mission ended meanwhile: the agent is told once that turn is over.
    d.bench.pipeline.wakeForMission({ agentId: "nouva", gatewayId: LOCAL_GATEWAY_ID, chatId: "other" }, "nouva", () => ({ text: "It ended.", raw: { via: "mission word" } }));
    // And somebody sends an album, whose other pictures are still on their way.
    d.chat.receive(envelope({ id: "p1", timestamp: Date.now(), gatewayId: "telegram:main", chatId: "814", text: "", attachments: [{ type: "image", mimeType: "image/jpeg", url: "file:///tmp/p1.jpg" }] }));

    expect(await d.post("mine", "hello")).toEqual(["answer 1"]);
    expect(d.at("other")).toBe("running");
    expect(d.at("814", "telegram:main")).toBeUndefined();
  });

  test("waits for all that stands in its own: the turn at work, and what the daemon has to say there after it", async () => {
    const d = await daemon();
    d.local.dispatch({ chatId: "mine", text: "HELD" });
    await eventually(() => d.at("mine") === "running", 4_000, "its conversation at work");
    d.bench.pipeline.wakeForMission({ agentId: "nouva", gatewayId: LOCAL_GATEWAY_ID, chatId: "mine" }, "nouva", () => ({ text: "It ended.", raw: { via: "mission word" } }));

    let answered: string[] | undefined;
    const waits = d.post("mine", "and be quick").then((replies) => (answered = replies));
    // Another conversation comes and goes meanwhile, and ends nothing of this one's wait.
    expect(await d.post("other", "hello")).toEqual(["answer 1"]);
    expect(answered).toBeUndefined();
    d.letGo();
    await waits;
    // Read by the turn at work, which answers it; then what the ended mission has it say.
    expect(answered).toEqual([expect.stringContaining("before my next step"), "answer 2", "answer 3", "answer 4"]);
  });

  test("has it for a command too, which goes ahead of the line, and for a file, which is held for no more of them", async () => {
    const d = await daemon();
    expect(await d.post("mine", "/help")).toEqual([expect.stringContaining("/stop")]);
    const sent = Date.now();
    expect(await d.post("mine", "", { attachments: [{ path: "/tmp/none.txt", mimeType: "text/plain" }] })).toEqual(["answer 1"]);
    expect(Date.now() - sent).toBeLessThan(BATCH_WINDOW_MS);
  });
});
