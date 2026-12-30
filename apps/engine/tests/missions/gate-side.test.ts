/**
 * What other parts of the daemon ask of a mission's turn (`missions/gate-side.ts`): the chat that mission reports to,
 * for the approval prompts of its turn and for `send`'s list. A mission's own conversation is its work log, and
 * its person is somewhere else.
 */

import { describe, expect, test } from "bun:test";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import { gateSide } from "@/modules/missions/gate-side.ts";
import { SimilarAllowed } from "@/modules/missions/similar-calls.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { fakeAgent } from "../helpers.ts";
import { missionsHarness } from "./harness.ts";

describe("the chat a mission's turn reports to", () => {
  test("is the chat the mission began in, for its own turn alone", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    const side = gateSide(h.store, new SimilarAllowed(), (one) => `heard:${one.agentId}`);
    expect(side.reportsTo({ gatewayId: "web:mission", chatId: mission.id })).toEqual({ gatewayId: "telegram:nova", chatId: "8142" });
    // The approval prompts of its turn go to the same place, on the connection its notices are heard on there.
    expect(side.askedIn({ gateway: "web:mission", chatId: mission.id })).toEqual({ gatewayId: "telegram:nova", chatId: "8142", voice: "heard:nova" });
    // A chat's turn is no mission's, whatever its chat is called; nor is a mission nobody has a record of.
    expect(side.reportsTo({ gatewayId: "telegram:nova", chatId: mission.id })).toBeNull();
    expect(side.reportsTo({ gatewayId: "web:mission", chatId: "msn_not_there" })).toBeNull();
    expect(side.askedIn({ gateway: "telegram:nova", chatId: mission.id })).toBeNull();
  });
});

describe("a yes to the commands like one, for a mission", () => {
  test("covers them in its own folder, named or not, on its turns alone, and nothing once it has ended", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    const side = gateSide(h.store, new SimilarAllowed(), (one) => one.gatewayId);
    const asks = (command: string, chatId = mission.id, gateway = "web:mission") => ({ gateway, gatewayId: gateway, chatId, tool: "claude-code:Bash", params: { command } });
    const first = asks(`cd ${mission.workdir} && bun test a.test.ts 2>&1 | tail -20`);
    expect(side.similar.covers(first)).toBe("any other `bun test` with the same options");
    expect([side.similar.covers(asks("bun test", mission.id, "telegram:nova")), side.similar.covers(asks("bun test", "msn_not_there"))]).toEqual([null, null]);
    side.similar.allow(first);
    const covered = () => [asks("bun test b.test.ts"), asks("cd /tmp/x && bun test"), asks("bun test", mission.id, "telegram:nova")].map((ask) => side.allowedBefore(ask));
    expect(covered()).toEqual(["approve similar from this mission", null, null]);
    // Asked of those that wait already, too: the same answer.
    expect([asks("bun test b.test.ts"), asks("cd /tmp/x && bun test"), asks("bun test", mission.id, "telegram:nova")].map((ask) => side.similar.allows(ask))).toEqual([true, false, false]);
    h.store.save({ ...h.store.get(mission.id)!, status: "stopped", endedAt: 1 });
    expect(covered()).toEqual([null, null, null]);
  });

  test("is one for the folder a call starts in where it names none, and an agent on a model of its own starts in the shared one", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    const side = gateSide(h.store, new SimilarAllowed(), (one) => one.gatewayId);
    /** The question the gate gets of a call in the mission's turn: the agent's own, or one its coding CLI makes. */
    const asks = async (args: Record<string, unknown>, lent = false) => {
      const got: ApprovalAsk[] = [];
      const tool = { requiresApproval: true, definition: { name: "exec", description: "runs a command", parameters: { type: "object", properties: {} } }, execute: async () => ({ content: "ran" }) };
      const caller = new ToolCaller({ approvalLevel: () => "careful", approvals: { request: async (ask: ApprovalAsk) => (got.push(ask), { status: "denied" }) } } as never);
      const toolset = { definitions: [tool.definition], get: () => tool, requiresApproval: () => true, parallelSafe: () => false, gate: () => ({ action: "ask", grantable: true, reason: "new" }), blockedPatterns: [] };
      const req = { toolset, agent: fakeAgent(), sessionId: "s", chatId: mission.id, gateway: "web:mission", gatewayId: "web:mission", senderId: "u", chatType: "dm", workspaceDir: "/srv/work/shared", privateDir: "/srv/work/nova", workdir: mission.workdir };
      await caller.run(req as never, { id: "c1", name: "exec", arguments: args }, 4_000, undefined, lent ? { lent: true } : undefined);
      return { ...got[0]!, gateway: got[0]!.gatewayId };
    };
    const first = await asks({ command: "bun test a.test.ts" });
    expect(side.similar.covers(first)).toBe("any other `bun test` with the same options in `shared`");
    side.similar.allow(first);
    const next = [await asks({ command: "bun test b.test.ts" }), await asks({ command: "bun test", cwd: "/srv/work/shared" }), await asks({ command: "bun test", cwd: "site" }), await asks({ command: `cd ${mission.workdir} && bun test` }), await asks({ command: "bun test" }, true)];
    expect(next.map((ask) => side.allowedBefore(ask) !== null)).toEqual([true, true, false, false, false]);
    expect([side.similar.covers(next[2]!), side.similar.covers(next[4]!)]).toEqual(["any other `bun test` with the same options in `site`", "any other `bun test` with the same options"]);
  });
});
