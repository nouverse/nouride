/**
 * An agent whose own list leaves `mission` out is given no mission, whoever asks: a person's start for it is refused
 * with who, why and where it is turned on, and so is a draft started after the tool was turned off. Turned off while
 * a mission of its own is at work, that mission's turns keep the mission's actions, so work that started can end.
 */

import { describe, expect, test } from "bun:test";
import type { Tool } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { missionOffFor, missionOffRefusal, saysMissionOff, startRefusal } from "@/modules/missions/start.ts";
import { resolveToolset } from "@/modules/tools/registry.ts";
import { fakeAgent } from "../helpers.ts";
import { missionsHarness } from "./harness.ts";

const SAID = "Nova's `mission` tool is off, so it cannot be given a mission. Turn it on in its Tools tab.";
const withTools = (enabled: string[], displayName?: string) => fakeAgent({ config: { ...fakeAgent().config, id: "nova", ...(displayName ? { displayName } : {}), tools: { enabled, approvalRequired: [], blocked: [] } } as never });

describe("whether an agent's `mission` tool is off", () => {
  test("is read from its own list: off where the list leaves it out, by the name a person knows it by", () => {
    expect(missionOffFor(withTools(["read", "exec"], "Nova"))).toBe("Nova");
    expect(missionOffFor(withTools([], "Nova"))).toBe("Nova");
    expect(missionOffFor(withTools(["read", "mission"], "Nova"))).toBeNull();
    // An agent that is not there is another refusal's to say.
    expect(missionOffFor(undefined)).toBeNull();
    expect(missionOffRefusal("Nova")).toBe(SAID);
    // A page says these words as they stand, in place of its own for a start that failed: they name what to do.
    expect(saysMissionOff(SAID)).toBe(true);
    expect(saysMissionOff("There is no agent called nova.")).toBe(false);
  });
});

describe("a mission for an agent whose `mission` tool is off", () => {
  test("is refused at its start with who, why and where to turn it on, and nothing is kept", async () => {
    const h = await missionsHarness();
    h.missionOff.add("nova");
    expect(h.missions.start({ agentId: "nova", goal: "Tidy the logs.", startedBy: "8142", gatewayId: "telegram:nova", chatId: "8142" })).toEqual({ refused: SAID });
    expect(h.store.recent(10)).toEqual([]);
    // Another agent's is its own: this one's list says nothing of that one.
    expect("mission" in h.missions.start({ agentId: "nox", goal: "Tidy the logs.", startedBy: "8142", gatewayId: "telegram:nox", chatId: "8142" })).toBe(true);
  });

  test("a draft made while it was on, started after it was turned off, is refused the same way and stays a draft", async () => {
    const h = await missionsHarness();
    const made = h.missions.start({ agentId: "nova", goal: "Tidy the logs.", title: "Tidy the logs", startedBy: "nouride:system", byAgent: "nova", proposed: true, gatewayId: "telegram:nova", chatId: "8142" });
    if (!("mission" in made)) throw new Error(`no draft: ${made.refused}`);
    h.missionOff.add("nova");
    expect(h.missions.accept(made.mission.id, "Gading")).toMatchObject({ refused: SAID });
    expect(h.store.get(made.mission.id)).toMatchObject({ status: "waiting", startedAt: null });
    // Turned on again, the same yes starts it.
    h.missionOff.delete("nova");
    expect("mission" in h.missions.accept(made.mission.id, "Gading")).toBe(true);
    expect(h.store.get(made.mission.id)!.status).not.toBe("waiting");
  });

  test("the check is asked for the mission's agent, and passes where the tool is on", () => {
    const asked: string[] = [];
    const deps = { exists: () => true, missionOff: (id: string) => (asked.push(id), null), store: { get: () => null, startedByAgentSince: () => 0, draftedByAppSince: () => 0 }, now: 1 };
    expect(startRefusal({ agentId: "nova", goal: "Tidy the logs.", startedBy: "8142", gatewayId: "telegram:nova", chatId: "8142" }, deps as never)).toBeNull();
    expect(asked).toEqual(["nova"]);
  });
});

describe("a mission's own turn", () => {
  test("keeps the mission's actions where the list no longer names `mission`; a chat's turn holds none", () => {
    const mission = { definition: { name: "mission", description: "", parameters: { type: "object", properties: {} } }, execute: async () => ({ content: "" }) } as unknown as Tool;
    const names = (deps: Record<string, unknown>) => resolveToolset(withTools(["read"]), new Map(), DEFAULT_CONFIG.security, deps as never).definitions.map((definition) => definition.name);
    expect(names({ missionTool: mission, ownMission: true })).toEqual(["mission"]);
    expect(names({ missionTool: mission })).toEqual([]);
  });
});
