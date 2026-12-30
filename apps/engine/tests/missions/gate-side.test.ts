/**
 * What other parts of the daemon ask of a mission's turn (`missions/gate-side.ts`): the chat that mission reports to,
 * for the approval prompts of its turn and for `send`'s list. A mission's own conversation is its work log, and
 * its person is somewhere else.
 */

import { describe, expect, test } from "bun:test";
import { gateSide } from "@/modules/missions/gate-side.ts";
import { SimilarAllowed } from "@/modules/missions/similar-calls.ts";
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
});
