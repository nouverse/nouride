/**
 * A lesson learned while a draft for the same skill waits takes that draft's place, and holds what it held: its text, its
 * files, the skills it would retire. So it waits for a person where that one did, learning on its own included.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { skillsDirFor, writeNewSkill } from "@nouride/persona";
import { proposeInstall } from "@/modules/reflection/install.ts";
import { createAnswer, learning, recovered, removeTempDirs, SKILL_ANSWER, tempDir, updateAnswer, type HarnessOptions } from "./harness.ts";

afterEach(removeTempDirs);

const DEPLOY = "## Procedure\n1. Build the site.\n2. Push it.";
const MERGED = `${DEPLOY}\n\n## Docker\n1. Pull the image first.`;
const LESSON = JSON.stringify({ description: "", requires: "", edits: [{ old: "2. Push it.", new: "2. Push it.\n3. Watch the checks." }] });

/** A pool of two skills, and the weekly review's proposal to merge one into the other waiting, as `curator.ts` writes it. */
async function merging(options: HarnessOptions = {}) {
  const agentsDir = tempDir();
  for (const [name, body] of [["deploy", DEPLOY], ["docker", "## Procedure\n1. Pull the image first."]] as const) {
    const written = await writeNewSkill(agentsDir, { name, description: `Use for ${name}.`, body, author: "nouva" });
    if (!written.ok) throw new Error(written.error);
  }
  const h = learning({ agentsDir, triage: updateAnswer("deploy"), written: LESSON, ...options });
  const merge = h.drafts.create({
    agentId: "nouva",
    triggerKind: "curation",
    triggerReason: "merge docker into this one: one subject",
    name: "deploy",
    target: "deploy",
    description: "Use for deploy.",
    requires: "",
    body: MERGED,
    files: [{ path: "references/images.md", content: "# Images" }],
    removeFiles: ["references/old.md"],
    retire: ["docker"],
  });
  const file = (name: string) => join(skillsDirFor(agentsDir), name, "SKILL.md");
  return { h, merge, file, pool: (name: string) => readFileSync(file(name), "utf8") };
}

describe("a lesson over the weekly review's merge", () => {
  for (const mode of ["auto", "ask"] as const) {
    test(`waits for a person with learning on ${mode}, and approved it does the whole of the merge`, async () => {
      const { h, merge, file, pool } = await merging({ mode });
      await h.engine.observe(recovered("ses_1"));
      expect(pool("deploy")).not.toContain("Pull the image first");
      const [draft, ...others] = h.drafts.pending();
      expect(others).toEqual([]);
      expect(draft).toMatchObject({ name: "deploy", retire: ["docker"], removeFiles: ["references/old.md"], files: [{ path: "references/images.md", content: "# Images" }], carries: [merge.triggerReason] });
      expect(draft!.body).toContain("Watch the checks.");

      expect(await h.engine.approve(draft!.id, "gading")).toMatchObject({ ok: true });
      expect(pool("deploy")).toContain("Pull the image first");
      expect(existsSync(file("docker"))).toBe(false);
    });
  }

  test("sent by an agent as a correction, it does the same", async () => {
    const { h, merge } = await merging();
    const sent = await h.engine.propose({ agentId: "nouva", target: "deploy", why: "a step was missing", body: `${MERGED}\n2. Check its digest.`, files: [{ path: "references/old.md", content: "# Kept after all" }], replaces: merge.id });
    if (!sent.ok) throw new Error(sent.error);
    expect(sent.draft).toMatchObject({ retire: ["docker"], removeFiles: [], files: [{ path: "references/images.md" }, { path: "references/old.md", content: "# Kept after all" }] });
  });

  test("with the queue full it still takes that draft's place, and a new one is refused with nothing lost", async () => {
    const { h, merge } = await merging({ tuning: { maxPending: 1 } });
    const other = { agentId: "nouva", why: "a step was missing", body: "## Procedure\n1. Pull by digest." };
    expect(await h.engine.propose({ ...other, target: "docker" })).toMatchObject({ ok: false, error: expect.stringContaining("queue is full") });
    expect(await h.engine.propose({ ...other, target: "deploy", body: MERGED, replaces: merge.id })).toMatchObject({ ok: true });
    expect(h.drafts.pending().map((draft) => draft.triggerKind)).toEqual(["in_use"]);
  });
});

test("a lesson about a skill the review would archive keeps the skill", async () => {
  const { h, merge, pool } = await merging();
  h.drafts.deny(merge.id);
  h.drafts.create({ agentId: "nouva", triggerKind: "curation", triggerReason: "archive: nobody read it", name: "deploy", target: "deploy", description: "", requires: "", body: DEPLOY, retire: ["deploy"] });
  await h.engine.observe(recovered("ses_1"));
  const [draft] = h.drafts.pending();
  expect(draft!.retire).toEqual([]);
  expect(await h.engine.approve(draft!.id, "gading")).toMatchObject({ ok: true });
  expect(pool("deploy")).toContain("Watch the checks.");
});

describe("a skill somebody asked to install, waiting for its answer", () => {
  const NAME = "restart-stuck-ingress";
  for (const mode of ["auto", "ask"] as const) {
    test(`is not written over by a lesson of its name with learning on ${mode}`, async () => {
      const agentsDir = tempDir();
      const h = learning({ agentsDir, mode, triage: createAnswer(), written: SKILL_ANSWER });
      const install = await proposeInstall(
        { drafts: h.drafts, maxPending: () => 20, notify: { notifyChat: false } },
        { agentId: "nouva", byAgent: false, source: "github:someone/skills", name: NAME, description: "Use when it answers 502.", requires: "", needsTools: "", body: "## Procedure\n1. Run the script.", files: [{ path: "scripts/restart.sh", content: "#!/bin/sh" }], provenance: "as it was fetched" },
      );
      if (!install.ok) throw new Error(install.error);
      // Seen twice, in two conversations: what makes learning write it.
      await h.engine.observe(recovered("ses_1"));
      await h.engine.observe(recovered("ses_2"));
      expect(h.drafts.pending()).toEqual([install.draft]);
      expect(existsSync(join(skillsDirFor(agentsDir), NAME))).toBe(false);
    });
  }
});
