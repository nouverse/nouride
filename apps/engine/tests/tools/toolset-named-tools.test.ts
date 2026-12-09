/**
 * Every tool an agent can hold is a name on its own list. Eight of them followed the daemon once (`ask_agent`,
 * `attachment_read`, `notes`, `mission`, `work`, `schedule`, `persona`, `skill_root`): a turn was handed them whatever
 * the list said, so none could be turned off for one agent, and an agent made to reach one project held `ask_agent`
 * all the same. Each is held where the list names it and the turn has it to give, and by no agent whose list leaves
 * it out. Five of them are given by the turn, so the registry does not hold them: a list that names one is not told
 * the tool does not exist.
 */

import { describe, expect, test } from "bun:test";
import { BUILTIN_TOOLS } from "@nouride/persona";
import { addLogSink, type LogEntry, type Tool } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createBuiltinTools, resolveToolset, TURN_GIVEN_TOOLS } from "@/modules/tools/registry.ts";
import { fakeAgent } from "../helpers.ts";

const said: LogEntry[] = [];
addLogSink((entry) => void (entry.message === "agent enables tools that do not exist" && said.push(entry)));

const EIGHT = ["ask_agent", "attachment_read", "notes", "mission", "work", "schedule", "persona", "skill_root"];
const given = (name: string) => ({ definition: { name, description: name, parameters: { type: "object", properties: {} } }, execute: async () => ({ content: "" }) }) as unknown as Tool;
/** The registry of a daemon that has every part: the three it builds from them are in it. */
const bare = createBuiltinTools({ security: DEFAULT_CONFIG.security });
const registry = new Map<string, Tool>([...bare, ...["ask_agent", "attachment_read", "notes", "secret_save"].map((name): [string, Tool] => [name, given(name)])]);
/** A turn that has every one of them to give, with another agent to reach. */
const TURN = { missionTool: given("mission"), workTool: given("work"), scheduleTool: given("schedule"), personaTool: given("persona"), skillRootTool: given("skill_root"), peerAgents: () => [{ id: "nero", name: "Nero" }] } as never;

function held(enabled: string[], extra: Record<string, unknown> = {}, deps: unknown = TURN): string[] {
  said.length = 0;
  const agent = fakeAgent({ config: { ...fakeAgent().config, ...extra, tools: { enabled, approvalRequired: [], blocked: [], ...(enabled.includes("*") ? { enabled: [...BUILTIN_TOOLS], everyTool: true } : {}) } } as never });
  return resolveToolset(agent, registry, DEFAULT_CONFIG.security, deps as never).definitions.map((definition) => definition.name);
}

describe("a pack's own list of tools", () => {
  test("naming a tool the turn gives is no mistake: nothing is said of it", () => {
    held(EIGHT);
    expect(said).toEqual([]);
  });

  test("nor is one this daemon did not build: every list brought forward names all eight", () => {
    said.length = 0;
    resolveToolset(fakeAgent({ config: { ...fakeAgent().config, tools: { enabled: EIGHT, approvalRequired: [], blocked: [] } } as never }), bare, DEFAULT_CONFIG.security);
    expect(said).toEqual([]);
  });

  test("a name no tool has is still said, and only that name", () => {
    held(["mission", "misson"]);
    expect(said.map((entry) => entry.data)).toEqual([{ unknown: ["misson"] }]);
  });
});

describe("the eight that followed the daemon", () => {
  test("each is held where the list names it, and by no agent whose list leaves it out", () => {
    for (const name of EIGHT) {
      expect(held(["read", name]), name).toContain(name);
      const without = held(["read", "exec", ...EIGHT.filter((other) => other !== name)]);
      expect(without, name).not.toContain(name);
      // Turning one off takes nothing else with it.
      expect(EIGHT.filter((other) => other !== name).filter((other) => !without.includes(other)), name).toEqual([]);
    }
  });

  test("a list with other tools on it holds none of them: the list decides, not whether the agent holds a tool at all", () => {
    expect(held(["read", "exec", "write"]).filter((name) => EIGHT.includes(name))).toEqual([]);
    expect(held([])).toEqual([]);
  });

  test("all tools means all: the eight too", () => {
    const all = held(["*"]);
    expect(EIGHT.filter((name) => !all.includes(name))).toEqual([]);
    expect(TURN_GIVEN_TOOLS.filter((name) => !BUILTIN_TOOLS.includes(name))).toEqual([]);
  });

  test("named, each still needs the turn to have it: no other agent to ask, a turn given no mission of its own", () => {
    expect(held(EIGHT, {}, { ...(TURN as object), peerAgents: () => [] })).not.toContain("ask_agent");
    const bare = held(EIGHT, {}, { peerAgents: () => [{ id: "nero", name: "Nero" }] });
    expect(bare.filter((name) => TURN_GIVEN_TOOLS.includes(name))).toEqual([]);
    expect(bare).toEqual(expect.arrayContaining(["ask_agent", "attachment_read", "notes"]));
    expect(said).toEqual([]);
  });

  test("an agent on a coding CLI whose list names none holds `secret_save` alone, as before", () => {
    expect(held([], { external: { cli: "claude-code" } })).toEqual(["secret_save"]);
  });
});
