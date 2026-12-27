/**
 * A command that runs a while, seen from the dashboard's chat as it runs: the agent's own `exec` through the pipeline,
 * the tool caller handing it the line it is at, and `GET /sessions/:id/live` answering that line with the call it is of
 * while the turn runs, and none once it has ended. A step that ran for minutes said "exec" and how long, and nothing of
 * what it was doing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { sessionIdFor } from "@nouride/shared";
import type { LiveTurn } from "@nouride/wire";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const PACK = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["exec"]\napproval_required = []\n';
const HERE = { agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" };

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

describe("a running command's last line in the live view", () => {
  test("the line it is at, with its call, while it runs; nothing of a call once it has ended; none once the turn has", async () => {
    const gateway = new FakeGateway();
    const bench = await pipelineBench({
      gateway,
      agentToml: PACK,
      turns: [
        // Its last line comes within three seconds of the one before, as the call ends: held, and dropped with it.
        // Its first two by the program, which writes both at once: bash's own writes a line at a time, and on a busy machine
        // the first was read alone.
        { toolCalls: [{ id: "e1", name: "exec", args: { command: "env printf 'resolving\\nfetched 3 of 9 packages\\n'; sleep 2; echo installed" } }] },
        // Still at work when the held line's three seconds are over.
        { toolCalls: [{ id: "e2", name: "exec", args: { command: "sleep 2; echo linked" } }] },
        { text: "installed" },
      ],
    });
    benches.push(bench);
    const lines: [string, string][] = [];
    const output = bench.turns.output.bind(bench.turns);
    bench.turns.output = (turnId, callId, line) => (lines.push([callId, line]), output(turnId, callId, line));
    bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security }));
    bench.pipeline.attach();
    const app = new Hono<{ Variables: { principal: unknown } }>();
    app.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "u0", username: "admin" } });
      await next();
    });
    registerChatRoutes(app as never, { local: { id: HERE.gatewayId }, sessions: bench.sessions, turns: bench.turns, approvals: { pending: () => [] }, pipeline: bench.pipeline, ctx: { config: bench.config } } as never);
    const live = async () => ((await (await app.request(`/sessions/${encodeURIComponent(sessionIdFor(HERE))}/live`)).json()) as { turn: LiveTurn | null }).turn;

    gateway.receive(envelope({ id: "m1", senderId: "user-1", mentions: ["nouva"], text: "install the packages", timestamp: Date.now() }));
    let seen: LiveTurn | null = null;
    await eventually(() => {
      void live().then((turn) => void (seen = turn));
      return seen?.output !== undefined;
    }, 6_000, "the running command's line");
    expect(seen!.status).toBe("running");
    expect(seen!.output).toEqual({ callId: "e1", line: "fetched 3 of 9 packages" });

    await eventually(() => gateway.sent.length > 0, 8_000, "the answer");
    await bench.pipeline.idle();
    const ended = await live();
    expect(ended?.status).toBe("done");
    expect(ended?.output).toBeUndefined();
    expect(lines).toEqual([
      ["e1", "fetched 3 of 9 packages"],
      ["e2", "linked"],
    ]);
  }, 20_000);
});
