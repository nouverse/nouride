/**
 * A draft carries whole bodies, so one approved after its skill was written again took the newer lines out: from a
 * chat's button or the command line, where nobody sees the change against the skill as it is now.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { updateExistingSkill, writeNewSkill } from "@nouride/persona";
import { learning, recovered, removeTempDirs, tempDir, updateAnswer } from "./harness.ts";

afterEach(removeTempDirs);

const NAME = "site-contributing";
const BODY = "## Procedure\n1. Run the build.\n2. Push the branch.";
const SINCE = `${BODY}\n\n## Mistakes\n- Never push on Friday.`;
const REVISED = JSON.stringify({ description: "Use when changing the site.", requires: "", edits: [{ old: "2. Push the branch.", new: "2. Push the branch.\n3. Watch the checks." }] });

async function library(options: Parameters<typeof learning>[0] = {}) {
  const agentsDir = tempDir();
  const written = await writeNewSkill(agentsDir, { name: NAME, description: "Use when changing the site.", body: BODY, author: "nouva" });
  if (!written.ok) throw new Error(written.error);
  const h = learning({ agentsDir, triage: updateAnswer(NAME), written: REVISED, ...options });
  const file = () => readFileSync(written.path, "utf8");
  /** The skill written again, as `skill_write` does it. */
  const writtenAgain = () => updateExistingSkill(agentsDir, { name: NAME, description: "Use when changing the site.", body: SINCE, author: "nouva", updated: "2026-09-26" });
  const improve = (why: string, body: string, replaces?: string) => h.engine.propose({ agentId: "nouva", target: NAME, why, body, ...(replaces ? { replaces } : {}) });
  return { agentsDir, h, file, writtenAgain, improve };
}

const REFUSED = `"${NAME}" was changed after this draft was made`;

describe("a waiting draft whose skill was written again", () => {
  test("is not approved over what was written, and is once the person sends the body as they want it", async () => {
    const { h, file, writtenAgain } = await library();
    await h.engine.observe(recovered("ses_1"));
    const [draft] = h.drafts.pending();
    await writtenAgain();

    expect(await h.engine.approve(draft!.id, "gading")).toMatchObject({ ok: false, error: expect.stringContaining(REFUSED) });
    expect(file()).toContain("Never push on Friday.");
    expect(h.drafts.pending().map((one) => one.id)).toEqual([draft!.id]);

    expect(await h.engine.approve(draft!.id, "gading", { body: `${SINCE}\n3. Watch the checks.` })).toMatchObject({ ok: true });
    expect(file()).toContain("Watch the checks.");
  });

  test("is refused with the reason the dashboard words, so it does not say the name was wrong", async () => {
    const { h, writtenAgain } = await library();
    await h.engine.observe(recovered("ses_1"));
    await writtenAgain();
    const outcome = await h.engine.approve(h.drafts.pending()[0]!.id, "gading");
    expect(outcome).toMatchObject({ ok: false, why: "changed-since" });
  });

  test("two corrections sent at once leave one draft", async () => {
    const { h, improve } = await library();
    const results = await Promise.all([improve("one", `${BODY}\n3. One.`), improve("two", `${BODY}\n3. Two.`)]);
    expect(h.drafts.pending()).toHaveLength(1);
    expect(results.filter((one) => one.ok)).toHaveLength(1);
  });

  test("an agent's correction is held to it too, and one built on that draft keeps what the first was written from", async () => {
    const { h, file, writtenAgain, improve } = await library();
    const first = await improve("a step was missing", `${BODY}\n3. Watch the checks.`);
    if (!first.ok) throw new Error(first.error);
    await writtenAgain();
    const second = await improve("and another", `${BODY}\n3. Watch the checks.\n4. Tell the person.`, first.draft.id);
    if (!second.ok) throw new Error(second.error);

    expect(await h.engine.approve(second.draft.id, "gading")).toMatchObject({ ok: false, error: expect.stringContaining(REFUSED) });
    expect(file()).toContain("Never push on Friday.");
  });

  test("so is a draft the pass builds on a waiting one", async () => {
    const { h, writtenAgain } = await library({ written: [REVISED, JSON.stringify({ description: "Use when changing the site.", requires: "", edits: [{ old: "3. Watch the checks.", new: "3. Watch the checks.\n4. Tell the person." }] })], tuning: { refusedRestMs: 0 } });
    await h.engine.observe(recovered("ses_1"));
    await writtenAgain();
    await h.engine.observe(recovered("ses_2", "nova"));
    const [draft] = h.drafts.pending();
    expect(draft!.body).toContain("Tell the person.");
    expect(await h.engine.approve(draft!.id, "gading")).toMatchObject({ ok: false, error: expect.stringContaining(REFUSED) });
  });

  test("written again while the model was writing the draft, it is refused all the same", async () => {
    let meanwhile: () => Promise<unknown> = async () => {};
    const { h, file, writtenAgain } = await library({ triageWaits: async () => void (await meanwhile()) });
    meanwhile = writtenAgain;
    await h.engine.observe(recovered("ses_1"));
    const [draft] = h.drafts.pending();
    expect(await h.engine.approve(draft!.id, "gading")).toMatchObject({ ok: false, error: expect.stringContaining(REFUSED) });
    expect(file()).toContain("Never push on Friday.");
  });

  test("learning set to automatic still keeps its own at once", async () => {
    const { h, file } = await library({ mode: "auto" });
    await h.engine.observe(recovered("ses_1"));
    expect(h.drafts.pending()).toEqual([]);
    expect(file()).toContain("Watch the checks.");
  });

  test("a draft from before this was kept is approved as it was", async () => {
    const { h, file, writtenAgain } = await library();
    await h.engine.observe(recovered("ses_1"));
    const [draft] = h.drafts.pending();
    h.db.prepare("UPDATE skill_drafts SET based_on = NULL").run();
    await writtenAgain();
    expect(await h.engine.approve(draft!.id, "gading")).toMatchObject({ ok: true });
    expect(file()).toContain("Watch the checks.");
  });
});
