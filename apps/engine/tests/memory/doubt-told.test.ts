/**
 * What an agent is told of a fact in doubt, wherever it reads one, and how a person settles it by saying which holds
 * (`fact-marks.ts:factTold`, `own-fact.ts`). The other fact's words are said only where both are read by the same
 * people: a chat that may read one of two learns nothing of the other from its mark.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readTextFileIfExists, writeTextFile } from "@nouride/runtime";
import { ABOUT_DOUBT, renderRecall } from "@/modules/llm/prompt/recall.ts";
import { renderDynamic } from "@/modules/llm/prompt/sections.ts";
import { createMemoryTool } from "@/modules/tools/builtins/memory-search.ts";
import { factTool } from "../helpers.ts";
import { FAMILY, GADING_DM, at, household, speaker, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => {
  h = await household();
});
afterEach(() => h.close());

const HERE = { ...FAMILY, senderId: "62811" };
const SOURCE = "2026-09-20-0900-nouva";
const GROUP = "{gading, sam, in whatsapp:main:1203@g.us}";
const BORN = "Was born on 3 March 1990.";
const OTHER = "Was born on 13 March 1990.";
const line = (text: string, readers = "{gading}", mark = " (in doubt 7f2a)") => `- ${text}${mark} ([[${SOURCE}]]) ${readers}`;
const TOLD = [`- 2026-09-20 · ${BORN} (in doubt: another record says "${OTHER}")`, `- 2026-09-20 · ${OTHER} (in doubt: another record says "${BORN}")`];

async function kept(...lines: string[]): Promise<void> {
  await writeTextFile(h.vault.person("gading"), `---\ntype: person\nname: Gading\n---\n\n${lines.join("\n")}\n`);
  await h.memory.sync();
}
const profile = async () => ((await readTextFileIfExists(h.vault.person("gading"))) ?? "").split("\n").filter((one) => /^(## |- )/.test(one));
const recalled = (where: typeof GADING_DM) => renderRecall({ recall: h.memory.recall(speaker(where)) } as never) ?? "";
const ctx = (where: typeof GADING_DM) => ({ agentId: "nouva", agentDir: join(h.dir, "agents", "nouva"), sessionId: "s", signal: new AbortController().signal, ...where }) as never;
const found = async (query: string, where = GADING_DM) => (await createMemoryTool(h.memory).execute({ query }, ctx(where))).content;

describe("what an agent reads", () => {
  test("in the prompt, each of the two quotes the other, with what to do about it said once", async () => {
    await kept("## Life", line(BORN), line(OTHER), line("Grew up in Medan.", "{gading}", ""));
    const text = recalled(GADING_DM);
    for (const told of TOLD) expect(text).toContain(told);
    expect(text).toEndWith("- 2026-09-20 · Grew up in Medan.");
    expect(text).not.toContain("7f2a");
    expect(text.split(ABOUT_DOUBT)).toHaveLength(2);
  });

  test("with nothing in doubt, nothing is said of it: the prompt costs what it did", async () => {
    await kept("## Life", line(BORN, "{gading}", ""), "## Plans", line("Wants to learn the piano.", "{gading}", " (still true on 2026-09-21)"));
    const text = recalled(GADING_DM);
    expect(text).not.toContain("doubt");
    expect(text).toContain("- 2026-09-20 · Wants to learn the piano. (still true on 2026-09-21)");
  });

  test("in a search, and in the dates and follow-ups the prompt lists on their own", async () => {
    await kept("## Life", line(BORN), line(OTHER), "## Follow-ups", line("Call the dentist (on 2026-09-28).", "{gading}", " (in doubt 11aa)"), line("Call the dentist (on 2026-09-29).", "{gading}", " (in doubt 11aa)"));
    expect(await found("born")).toContain(`gading · Life: ${BORN} (in doubt: another record says "${OTHER}")`);
    const text = recalled(GADING_DM);
    expect(text).toContain('- 2026-09-28 · Gading · Call the dentist (on 2026-09-28). (in doubt: another record says "Call the dentist (on 2026-09-29).")');
    expect(text).toContain('- 2026-09-20 · Gading · Call the dentist (on 2026-09-28). (in doubt: another record says "Call the dentist (on 2026-09-29).")');
  });

  test("what everyone reads is told in the same way", async () => {
    await writeTextFile(h.vault.shared, `## House\n- The bins go out on Monday. (in doubt 7f2a) ([[${SOURCE}]]) {sam}\n- The bins go out on Tuesday. (in doubt 7f2a) ([[${SOURCE}]]) {gading}\n`);
    await h.memory.sync();
    expect(recalled(GADING_DM)).toContain('- 2026-09-20 · The bins go out on Monday. (in doubt: another record says "The bins go out on Tuesday.")');
  });

  test("a chat that reads one of two is told nothing of the other, though a hand gave them one mark", async () => {
    await kept("## Life", line(BORN), line(OTHER, GROUP));
    h.group(FAMILY, "Halo semua", at(9));
    // The group reads the second alone; his direct chat reads both, and they are still no pair.
    for (const where of [{ ...FAMILY, senderId: "62877" }, GADING_DM]) {
      const text = recalled(where);
      expect(text).toContain(OTHER);
      expect(text).not.toContain("in doubt");
    }
    expect(recalled({ ...FAMILY, senderId: "62877" })).not.toContain(BORN);
    expect(await found("born", { ...FAMILY, senderId: "62877" })).not.toContain(BORN);
    expect(await found("born")).not.toContain("in doubt");
  });

  test("on his own turn in a group, what he brought from his direct chat says so too", async () => {
    await kept("## Life", line(BORN), line(OTHER));
    const recall = h.memory.recall(speaker(HERE));
    expect(recall.own?.facts).toMatchObject([{ text: BORN, doubt: [OTHER] }, { text: OTHER, doubt: [BORN] }]);
    const said = renderDynamic({ recall, person: { name: "Gading" }, chatType: "group" } as never);
    for (const told of TOLD) expect(said).toContain(told);
    expect(said).toContain(ABOUT_DOUBT);
    expect(h.memory.recall(speaker({ ...FAMILY, senderId: "62877" })).own).toBeUndefined();
  });

  test("a long one is quoted by its first words", async () => {
    const long = `Was born in ${"a small town by the sea and ".repeat(8)}raised there.`;
    await kept("## Life", line(BORN), line(long));
    const quoted = /another record says "([^"]*)"/.exec(recalled(GADING_DM))![1]!;
    expect(quoted.length).toBeLessThanOrEqual(165);
    expect(long.startsWith(quoted.replace(/…$/, "").trimEnd())).toBe(true);
  });
});

describe("settled by its person in a chat", () => {
  const person = (args: Record<string, unknown>, where = GADING_DM) => factTool(h.memory).execute(args, ctx(where));

  test("a fact corrected, or said again as it is, stands alone: what disagreed with it goes with the same change", async () => {
    for (const [args, stays] of [
      [{ change: "update", current: BORN, fact: "Was born on 3 March 1990 in Medan." }, "Was born on 3 March 1990 in Medan."],
      // Named the way it was read, the other's words included.
      [{ change: "update", current: `${BORN} (in doubt: another record says "${OTHER}")`, fact: BORN }, BORN],
      [{ change: "add", section: "Life", fact: BORN }, BORN],
    ] as const) {
      await kept("## Life", line(BORN), line(OTHER), line("Grew up in Medan.", "{gading}", ""));
      const result = await person(args);
      expect(result).toMatchObject({ isError: false, content: expect.stringContaining(`It was in doubt, and what disagreed with it is gone: "${OTHER}".`) });
      const lines = await profile();
      expect(lines).toHaveLength(3);
      expect(lines.join("\n")).not.toContain("in doubt");
      expect(lines[1]).toStartWith(`- ${stays} `);
      expect(await h.memory.proposals()).toEqual([]);
      // One step back brings both back, still in doubt.
      await h.memory.undoDocument("gading");
      expect(await h.memory.proposals()).toMatchObject([{ why: "doubt" }]);
    }
  });

  test("a fact with nothing against it says nothing of doubt, and one only kept to direct chats is not said to hold", async () => {
    await kept("## Life", line(BORN), line(OTHER), line("Grew up in Medan.", "{gading}", ""));
    expect((await person({ change: "update", current: "Grew up in Medan.", fact: "Grew up in Medan and Jakarta." })).content).not.toContain("in doubt");
    await person({ change: "update", current: BORN, fact: BORN, only_direct: true });
    const lines = await profile();
    expect(lines.some((one) => one.includes(OTHER))).toBe(true);
    expect(lines.find((one) => one.includes(BORN))).toContain("{gading, direct only}");
  });

  test("a fact dropped takes its own mark and leaves the other as it was, no longer in doubt", async () => {
    await kept("## Life", line(BORN), line(OTHER));
    expect((await person({ change: "remove", fact: OTHER })).content).toBe("Removed from their profile.");
    expect(await profile()).toEqual(["## Life", line(BORN, "{gading}", "")]);
  });
});
