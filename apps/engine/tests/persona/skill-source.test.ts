/** Where an installed skill came from outlives what is done to it since: what a later "is there a newer one" asks by. */

import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseFrontmatter, updateExistingSkill, writeNewSkill } from "@nouride/persona";

const root = mkdtempSync(join(tmpdir(), "nouride-skill-source-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("an improvement of an installed skill still says where it was installed from", async () => {
  const source = "clawhub:deployment@1.0.0";
  const skill = { name: "deployment", description: "How a release goes out.", body: "## Procedure\n1. tag it" };
  expect(await writeNewSkill(root, { ...skill, source, installed: true })).toMatchObject({ ok: true });
  const improved = await updateExistingSkill(root, { ...skill, body: "## Procedure\n1. tag it twice" });
  if (!improved.ok) throw new Error(improved.error);
  const written = parseFrontmatter(readFileSync(improved.path, "utf8"));
  expect(written.fields.source).toBe(source);
  expect(written.body).toContain("tag it twice");
});
