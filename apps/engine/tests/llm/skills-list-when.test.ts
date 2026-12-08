/**
 * An agent's list of skills, one line each of when to open a skill.
 *
 * The list is in every request of every agent, and each built-in skill's description was in it whole: what the skill
 * does, its formats and its helpers, beside the sentence that says when to reach for it. Nineteen of those were about
 * 8,600 characters. A skill may now carry that sentence as a line of its own (`when:` in its frontmatter): the list
 * shows it, and the description is read with the file, as the body always was.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listSkills } from "@nouride/persona";
import type { Skill } from "@nouride/shared";
import { renderSkills } from "@/modules/llm/prompt/sections.ts";

const REACH: Skill = {
  name: "network-reach",
  description: "Reach, check or control a device that is not this machine: phone (Android, iPhone), computer, CCTV, NAS, router, TV. Read it whenever someone asks whether you can access a device of theirs: it gives the way in and what they must switch on.",
  when: "Reach a device that is not this machine. Read it whenever someone asks whether you can access a device of theirs.",
  path: "/skills/network-reach/SKILL.md",
  scope: "builtin",
};
const NOTES: Skill = { name: "release-notes", description: "Write the release notes of a version from its commits. Use before a tag.", path: "/pool/release-notes/SKILL.md", scope: "shared" };

const listed = (skills: Skill[], short = false, compact = false) => renderSkills({ agent: { config: { tools: { enabled: [] } }, skills }, gateway: "web", tools: [], harness: { compact } } as never, short);

describe("the line a skill is listed by", () => {
  test("its own line of when to open it, where it has one, and not its description", () => {
    const list = listed([REACH, NOTES]);
    expect(list).toContain(`- network-reach: ${REACH.when} → /skills/network-reach/SKILL.md`);
    expect(list).not.toContain("phone (Android, iPhone)");
    expect(list).not.toContain("it gives the way in");
  });

  test("its description, where it has no such line: a skill nobody wrote one for reads as it did", () => {
    expect(listed([REACH, NOTES])).toContain(`- release-notes: ${NOTES.description} → /pool/release-notes/SKILL.md`);
  });

  test("cut to its first sentence when the prompt has to be made to fit, the line as the description is", () => {
    const list = listed([REACH, NOTES], true);
    expect(list).toContain("- network-reach: Reach a device that is not this machine. → /skills/network-reach/SKILL.md");
    expect(list).toContain("- release-notes: Write the release notes of a version from its commits. → /pool/release-notes/SKILL.md");
  });
});

describe("the list on the compact profile, for a window the whole prompt leaves no room in", () => {
  test("a skill's own line stays whole, and a description is cut to its first sentence", () => {
    const list = listed([REACH, NOTES], false, true);
    // Cut to a first sentence, the line lost what it is picked by: "Read it whenever someone asks...".
    expect(list).toContain(`- network-reach: ${REACH.when} → /skills/network-reach/SKILL.md`);
    expect(list).toContain("- release-notes: Write the release notes of a version from its commits. → /pool/release-notes/SKILL.md");
  });
});

describe("a skill's frontmatter", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nouride-skill-when-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const skill = (name: string, frontmatter: string[]) => {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, "SKILL.md"), ["---", `name: ${name}`, ...frontmatter, "---", "", "# Steps", "", "1. Do it.", ""].join("\n"));
  };

  test("`when:` is read beside the description, quoted or not; a skill without one has none", async () => {
    skill("reach", ["description: Reach a device. Use when asked whether a phone can be reached.", 'when: "Use when asked whether a device can be reached: a phone, a camera."']);
    skill("notes", ["description: Write release notes. Use before a tag."]);
    skill("blank", ["description: Has an empty line of it.", "when:   "]);
    const skills = await listSkills(dir, "shared", {});
    const by = (name: string) => skills.find((one) => one.name === name);
    expect(by("reach")?.when).toBe("Use when asked whether a device can be reached: a phone, a camera.");
    expect(by("reach")?.description).toBe("Reach a device. Use when asked whether a phone can be reached.");
    expect(by("notes")).toBeDefined();
    expect(by("notes")).not.toHaveProperty("when");
    expect(by("blank")).not.toHaveProperty("when");
  });
});
