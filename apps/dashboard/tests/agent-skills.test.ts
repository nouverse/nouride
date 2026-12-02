/**
 * An agent's Skills tab filters as the workshop does: forty rows were one long scroll, and finding one meant
 * reading every row. The filter reads a row's name, what it is for, where it comes from and what it still needs.
 */

import { describe, expect, test } from "bun:test";
import { agentSkillText, skillIs, type SkillsShown } from "@/modules/agents/skills.page";
import type { AgentSkill } from "@nouride/wire";

const skill = (over: Partial<AgentSkill>): AgentSkill =>
  ({ name: "x", description: "", scope: "shared", enabled: true, offGlobally: false, toggleable: true, missing: [], ...over }) as AgentSkill;

describe("what an agent's skill filter reads", () => {
  test("the name, the description, where it comes from, and what the host is missing", () => {
    const text = agentSkillText(skill({ name: "motion-graphics", description: "Render a video", scope: "builtin", missing: ["ffmpeg"] })).join(" ").toLowerCase();
    for (const word of ["motion", "video", "built in", "ffmpeg"]) expect(text).toContain(word);
  });
});

/**
 * The tabs above an agent's skills: every row, what reaches the agent, what does not, and what reaches it missing a
 * program. Off was found by reading forty rows for a line through one.
 */
describe("which of an agent's skills a tab lists", () => {
  const which = (row: AgentSkill) => (["all", "live", "off", "setup"] as SkillsShown[]).filter((shown) => skillIs(row, shown));

  test("live is this agent's switch with the switch for every agent over it; off is everything else", () => {
    expect(which(skill({ enabled: true }))).toEqual(["all", "live"]);
    expect(which(skill({ enabled: false }))).toEqual(["all", "off"]);
    // Off for every agent: off here, whatever this agent's own switch says.
    expect(which(skill({ enabled: true, offGlobally: true }))).toEqual(["all", "off"]);
    expect(which(skill({ enabled: false, offGlobally: true }))).toEqual(["all", "off"]);
    // A daemon from before the switch for every agent sends none: read as not off.
    expect(which({ ...skill({ enabled: true }), offGlobally: undefined } as AgentSkill)).toEqual(["all", "live"]);
  });

  test("needs setup is a live skill that names a program this server lacks, never one that is off", () => {
    expect(which(skill({ enabled: true, missing: ["scc"] }))).toEqual(["all", "live", "setup"]);
    expect(which(skill({ enabled: false, missing: ["scc"] }))).toEqual(["all", "off"]);
    expect(which(skill({ enabled: true, offGlobally: true, missing: ["scc"] }))).toEqual(["all", "off"]);
    // A project's skill has no switch, and is live: it counts as the others do.
    expect(which(skill({ enabled: true, toggleable: false, scope: "project" }))).toEqual(["all", "live"]);
  });
});

