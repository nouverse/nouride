/**
 * The `mission` tool as boot binds it (`boot/mission-tools.ts`): who may have an agent tell a mission something is asked
 * of the rule boot hands over with the pipeline, for each call; and before that is there, nobody may.
 */

import { describe, expect, test } from "bun:test";
import type { ToolContext } from "@nouride/shared";
import { missionTools } from "@/boot/mission-tools.ts";
import { missionsHarness } from "../missions/harness.ts";

describe("who may have an agent tell a mission something", () => {
  test("nobody before the pipeline is there, and then whoever the rule it brought lets", async () => {
    const h = await missionsHarness();
    const mission = await h.start("write the report");
    const asked: unknown[] = [];
    let late: Parameters<typeof missionTools>[2] extends () => infer Late ? Late : never;
    const { chat } = missionTools(
      h.missions,
      { config: () => ({ people: [{ key: "gading", name: "Gading", ids: ["telegram:8142"] }], daemon: {} }) as never, notes: h.notes, jobs: {} as never, approvals: () => ({}) as never, fileChecks: () => ({ maxBytes: 1024 }) },
      () => late,
    );
    const tell = async (senderId: string) => await chat.execute({ action: "tell", id: mission.id, text: "a PDF, please" }, { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId } as ToolContext);
    expect((await tell("8142")).isError).toBe(true);
    expect(h.store.get(mission.id)!.told).toEqual([]);

    late = {
      files: undefined,
      isAdmin: () => false,
      mayNot: (who, of) => (asked.push([who, of.id]), who.senderId === "8142" ? null : "not-theirs"),
      status: () => ({}) as never,
    };
    expect((await tell("999")).isError).toBe(true);
    expect((await tell("8142")).isError).toBe(false);
    expect(h.store.get(mission.id)!.told.map((one) => one.by)).toEqual(["Gading"]);
    expect(asked).toEqual([
      [{ gatewayId: "telegram:nova", senderId: "999" }, mission.id],
      [{ gatewayId: "telegram:nova", senderId: "8142" }, mission.id],
    ]);
  });
});
