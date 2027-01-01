/**
 * A memory file saved on Windows, or synced through something that rewrites line ends: `\r\n`, and often a byte order
 * mark. No line of its front matter read, so a profile lost it at the next fact and a conversation left memory.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readTextFileIfExists, writeTextFile } from "@nouride/runtime";
import { gatewayRenamed, planVaultRename } from "@/modules/memory/rename.ts";
import { GADING_DM, at, household, scripted, speaker, type Household } from "./fixture.ts";

let h: Household;

beforeEach(async () => {
  h = await household();
});

afterEach(() => h.close());

const windows = (text: string) => `\uFEFF${text.replaceAll("\n", "\r\n")}`;
const profile = async () => (await readTextFileIfExists(h.vault.person("gading"))) ?? "";
const note = (text: string) => h.memory.noteAboutSpeaker(speaker(GADING_DM), { op: "add", section: "Notes", text });

describe("a memory file with Windows line ends and a byte order mark", () => {
  test("a profile keeps its front matter through the next fact", async () => {
    await writeTextFile(h.vault.person("gading"), windows("---\ntype: person\nname: Gading\nnickname: Gad\n---\n\n## Notes\n- Likes tea.\n"));
    await note("Likes coffee.");
    expect(await profile()).toBe("---\ntype: person\nname: Gading\nnickname: Gad\n---\n\n## Notes\n- Likes tea.\n- Likes coffee. {gading}\n");
  });

  /** One conversation filed and tagged, its file then saved the Windows way. */
  async function savedOnWindows(): Promise<string> {
    h.dm(GADING_DM, "nouva", "alergi udang", "ok", at(9));
    h.clock.now = at(10);
    await h.memory.pass(scripted([{ when: "udang", answer: { summary: "Shrimp allergy.", tags: ["allergy"], importance: 3 } }]).ask);
    const file = h.vault.episode("2026-09-25-0900-nouva");
    await writeTextFile(file, windows((await readTextFileIfExists(file))!));
    return file;
  }

  test("a conversation stays in memory, and a tag tidy and a gateway rename still reach it", async () => {
    const file = await savedOnWindows();
    expect(await h.memory.sync()).toMatchObject({ problems: [], dropped: 0 });
    expect(h.memory.episodes({}, 10).map((episode) => episode.id)).toEqual(["2026-09-25-0900-nouva"]);

    const plan = await planVaultRename(h.vault, gatewayRenamed("telegram:nouva", "telegram:main"));
    expect(plan.counts.episodes).toBe(1);
    expect(plan.files.find((one) => one.file === file)!.after).toContain("telegram:main:814");

    await h.memory.tags.merge(["allergy"], "health", "tester");
    expect(h.memory.episodes({}, 10)[0]!.tags).toEqual(["health"]);
    // One line rewritten, the rest of the file as the person keeps it.
    expect(await readTextFileIfExists(file)).toContain('tags: ["[[tags/health]]"]\r\n');
  });
});
