/**
 * Keeping a profile small and true (`modules/memory/consolidate.ts`): a profile that outgrew what the
 * pass and the prompt show of it is tidied by one model call — merged and pruned, only within the
 * facts that share their readers, never on an answer that would gut it, and every change recorded.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readTextFileIfExists, writeTextFile } from "@nouride/runtime";
import { parseTidy, TIDY_PAST_FACTS } from "@/modules/memory/consolidate.ts";
import { factsOf } from "@/modules/memory/profile.ts";
import { GADING_DM, at, household, scripted, speaker, type Household } from "./fixture.ts";

let h: Household;

beforeEach(async () => {
  h = await household();
});

afterEach(() => h.close());

const DM = "{gading}";
const GROUP = "{gading, sam, in whatsapp:main:1203@g.us}";

/** A profile past the size, in two groups: most of it said in the admin's DM, the last lines in the family group. */
async function bigProfile(): Promise<string> {
  const filler = Array.from({ length: TIDY_PAST_FACTS }, (_, n) => `- Keeps note number ${n + 1} about the homelab. ([[2026-09-0${(n % 9) + 1}-0900-nouva]]) ${DM}`);
  const text = [
    "---",
    "type: person",
    "name: Gading",
    "---",
    "",
    "A paragraph Gading wrote by hand, which is not a fact.",
    "",
    "## Hardware",
    `- Owns a MacBook Air M1. ([[2026-09-01-0900-nouva]]) ${DM}`,
    `- Owns a MacBook Air M1 laptop at 192.168.0.12. ([[2026-09-05-0900-nouva]]) ${DM}`,
    ...filler,
    "## Family",
    `- Plans a trip to Bali in December. ([[2026-09-02-1300-nouva]]) ${GROUP}`,
    "",
  ].join("\n");
  await writeTextFile(h.vault.person("gading"), text);
  await h.memory.sync();
  return text;
}

const profile = async () => (await readTextFileIfExists(h.vault.person("gading"))) ?? "";

describe("tidying a profile that outgrew what is shown of it", () => {
  test("merges and prunes within a group, keeps prose and everything else, and records what changed", async () => {
    await bigProfile();
    const model = scripted([
      {
        when: "## Group",
        answer: { merge: [{ n: [1, 2], text: "Owns a MacBook Air M1 laptop at 192.168.0.12." }], remove: [3] },
      },
    ]);
    expect(await h.memory.pass(model.ask)).toMatchObject({ tidied: 1 });

    const prompt = model.asked.find((ask) => ask.user.includes("## Group"))!;
    expect(prompt.user).toContain("## Group 1");
    expect(prompt.user).toContain("## Group 2");
    expect(prompt.system).toContain("Only facts in the same group may merge.");

    const after = await profile();
    expect(after).toContain("A paragraph Gading wrote by hand, which is not a fact.");
    // The merge names the newest part's conversation first, then the others, with the readers the parts share.
    expect(after).toContain("- Owns a MacBook Air M1 laptop at 192.168.0.12. ([[2026-09-05-0900-nouva]], [[2026-09-01-0900-nouva]]) {gading}");
    expect(after).not.toContain("- Owns a MacBook Air M1. (");
    expect(after).not.toContain("note number 1 about");
    expect(factsOf(after)).toHaveLength(TIDY_PAST_FACTS + 3 - 2);
    expect(after).toContain("Plans a trip to Bali in December.");

    // One tidy-up, one instant: the two changes are recorded together, in no particular order.
    const changes = h.memory.changes({ subject: "gading", limit: 10 });
    expect(changes.map((change) => [change.change, change.cause, change.text]).sort()).toEqual([
      ["merged", "consolidation", "Owns a MacBook Air M1 laptop at 192.168.0.12."],
      ["removed", "consolidation", "Keeps note number 1 about the homelab."],
    ]);
    expect(changes.find((change) => change.change === "merged")!.previous).toBe("Owns a MacBook Air M1.\nOwns a MacBook Air M1 laptop at 192.168.0.12.");
  });

  test("an answer that merges across readers, or would remove a third of the profile, is not used at all", async () => {
    const before = await bigProfile();
    const bali = TIDY_PAST_FACTS + 3;
    await h.memory.pass(scripted([{ when: "## Group", answer: { merge: [{ n: [1, bali], text: "Owns a laptop and plans Bali." }], remove: [] } }]).ask);
    expect(await profile()).toBe(before);
    const gutted = Array.from({ length: 20 }, (_, n) => n + 3);
    expect(await h.memory.pass(scripted([{ when: "## Group", answer: { merge: [], remove: gutted } }]).ask)).toMatchObject({ tidied: 0 });
    expect(await profile()).toBe(before);
    expect(h.memory.changes({ limit: 10 })).toEqual([]);
  });

  test("a fact kept to direct chats is not merged with an ordinary one", async () => {
    await bigProfile();
    await writeTextFile(h.vault.person("gading"), (await profile()).replace("## Family", `- The car is blue. ${DM}\n- The car's fuel code is 4471. {gading, direct only}\n## Family`));
    await h.memory.sync();
    const before = await profile();
    const n = factsOf(before).find((fact) => fact.text === "The car is blue.")!.n;
    const model = scripted([{ when: "## Group", answer: { merge: [{ n: [n, n + 1], text: "The car is blue and its fuel code is 4471." }], remove: [] } }]);
    expect(await h.memory.pass(model.ask)).toMatchObject({ tidied: 0 });
    expect(await profile()).toBe(before);
    // Shown to the model as two groups, so it is not asked for what would be refused.
    expect(model.asked.find((ask) => ask.user.includes("## Group"))!.user).toContain("## Group 3");
  });

  test("not under `ask`, where every change is a person's; never shared knowledge; not a profile that fits", async () => {
    const before = await bigProfile();
    h.config.memory.facts = "ask";
    const model = scripted([{ when: "## Group", answer: { merge: [], remove: [3] } }]);
    await h.memory.pass(model.ask);
    expect(model.asked.some((ask) => ask.user.includes("## Group"))).toBe(false);
    expect(await profile()).toBe(before);

    h.config.memory.facts = "auto";
    const shared = Array.from({ length: TIDY_PAST_FACTS + 5 }, (_, n) => `- House rule ${n + 1}.`).join("\n");
    await writeTextFile(h.vault.shared, `## House\n${shared}\n`);
    await writeTextFile(h.vault.person("gading"), `## Work\n- Uses a MacBook. ${DM}\n`);
    await h.memory.sync();
    const quiet = scripted([]);
    await h.memory.pass(quiet.ask);
    expect(quiet.asked.some((ask) => ask.user.includes("## Group"))).toBe(false);
  });
});

describe("what a person is asked about", () => {
  const model = (answer: Record<string, unknown>) => scripted([{ when: "## Group", answer }]);
  const shownTo = (asked: ReturnType<typeof model>) => asked.asked.find((ask) => ask.user.includes("## Group"))!.user;
  /** The big profile with these lines before its last heading. */
  async function withLines(...lines: string[]): Promise<void> {
    await writeTextFile(h.vault.person("gading"), (await bigProfile()).replace("## Family", `${lines.join("\n")}\n## Family`));
    await h.memory.sync();
  }
  const numberOf = async (words: string) => factsOf(await profile()).find((fact) => fact.text.includes(words))!.n;

  test("two facts in doubt are not shown to it: neither may be taken for the settled one, and both stay in doubt", async () => {
    await withLines(`- Was born on 3 March. (in doubt 7f2a) ${DM}`, `- Was born on 13 March. (in doubt 7f2a) ${DM}`);
    const asked = model({ merge: [{ n: [1, 2], text: "Owns a MacBook Air M1 laptop at 192.168.0.12." }], remove: [await numberOf("born on 3 March")] });
    expect(await h.memory.pass(asked.ask)).toMatchObject({ tidied: 0 });
    expect(shownTo(asked)).not.toContain("Was born on");
    expect(await h.memory.pass(model({ merge: [{ n: [1, 2], text: "Owns a MacBook Air M1 laptop at 192.168.0.12." }], remove: [] }).ask)).toMatchObject({ tidied: 1 });
    expect(await profile()).toContain(`- Was born on 3 March. (in doubt 7f2a) ${DM}\n- Was born on 13 March. (in doubt 7f2a) ${DM}`);
    expect(await h.memory.proposals()).toMatchObject([{ why: "doubt" }]);
  });

  test("a plan with no end is not removed by it, whatever it answers; one whose day is past is", async () => {
    await withLines("## Plans", `- Wants to learn the piano. ([[2026-01-05-0900-nouva]]) ${DM}`, `- Goes to Bali (until 2026-09-01). ([[2026-01-05-0900-nouva]]) ${DM}`);
    const asked = model({ merge: [], remove: [await numberOf("piano"), await numberOf("Bali (until")] });
    expect(await h.memory.pass(asked.ask)).toMatchObject({ tidied: 1 });
    expect(shownTo(asked)).toContain("[Plans] Wants to learn the piano. (no end date) (2026-01-05)");
    expect(shownTo(asked)).toContain("[Plans] Goes to Bali (until 2026-09-01). (2026-01-05)");
    expect(await profile()).toContain("Wants to learn the piano.");
    expect(await profile()).not.toContain("Goes to Bali");
    // It waits on the list instead: the two agree on whose it is to say.
    expect(await h.memory.proposals()).toMatchObject([{ why: "plan", fact: { text: "Wants to learn the piano." } }]);
  });

  test("the last day a plan was said to hold survives a merge", async () => {
    await withLines("## Plans", `- Wants to learn the piano. (still true on 2026-08-01) ([[2026-01-05-0900-nouva]]) ${DM}`, `- Wants piano lessons. (still true on 2026-09-02) ([[2026-01-06-0900-nouva]]) ${DM}`);
    const n = await numberOf("learn the piano");
    const asked = model({ merge: [{ n: [n, n + 1], text: "Wants to learn the piano, with lessons." }], remove: [] });
    expect(await h.memory.pass(asked.ask)).toMatchObject({ tidied: 1 });
    expect(shownTo(asked)).toContain("Wants piano lessons. (no end date) (2026-01-06, still true on 2026-09-02)");
    expect(await profile()).toContain("- Wants to learn the piano, with lessons. (still true on 2026-09-02) ([[2026-01-06-0900-nouva]], [[2026-01-05-0900-nouva]]) {gading}");
  });
});

describe("a merged fact, and the conversations it came from", () => {
  const SHRIMP = "Is allergic to shrimp.";
  const SUSHI = "Likes sushi a lot.";
  const BOTH = "Is allergic to shrimp and likes sushi.";
  const OLDER = "2026-09-20-0900-nouva";
  const NEWER = "2026-09-25-0900-nouva";

  /** A household with embeddings, whose two conversations each taught a fact the tidy then merges. */
  async function merged(): Promise<void> {
    h.close();
    h = await household({ embed: (texts) => texts.map((text) => [text.length % 7, 1, 1, 0.5]) });
    for (const [day, when, text] of [[20, "udang", SHRIMP], [25, "sushi", SUSHI]] as const) {
      h.dm(GADING_DM, "nouva", when, "ok", at(9, 0, day));
      h.clock.now = at(10, 0, day);
      await h.memory.pass(scripted([{ when, answer: { summary: `About ${when}.`, facts: [{ person: "gading", op: "add", section: "Food", text }] } }]).ask);
    }
    for (let n = 0; n < TIDY_PAST_FACTS; n += 1) await h.memory.noteAboutSpeaker(speaker(GADING_DM), { op: "add", section: "Other", text: `Keeps note number ${n} about the homelab.` });
    await h.memory.pass(scripted([{ when: "## Group", answer: { merge: [{ n: [1, 2], text: BOTH }], remove: [] } }]).ask);
    expect(await profile()).toContain(`- ${BOTH} ([[${NEWER}]], [[${OLDER}]]) {gading}`);
    await h.memory.embedCatchUp();
  }
  const vectors = () => h.db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM memory_vectors WHERE item LIKE 'fact:gading:%'").get()!.n;

  for (const id of [OLDER, NEWER]) {
    test(`goes when ${id === OLDER ? "the older" : "the newer"} one is deleted: its versions, its vector and its changes too`, async () => {
      await merged();
      const before = vectors();
      expect(await h.memory.deleteEpisode(id)).toMatchObject({ facts: 1 });
      expect(await profile()).not.toContain(BOTH);
      const document = await h.memory.readDocument("gading");
      if ("refused" in document) throw new Error(document.refused);
      for (const version of document.versions) expect(JSON.stringify(await h.memory.readDocumentVersion("gading", version))).not.toContain(BOTH);
      expect(vectors()).toBe(before - 1);
      const said = id === OLDER ? "shrimp" : "sushi";
      expect(JSON.stringify(h.memory.changes({ subject: "gading", limit: 100 }))).not.toContain(said);
    });
  }

  test("keeps every conversation through a second merge and a rewrite by the pass", async () => {
    await merged();
    const lines = async () => factsOf(await profile());
    const n = (await lines()).find((fact) => fact.text === BOTH)!.n;
    await h.memory.pass(scripted([{ when: "## Group", answer: { merge: [{ n: [n, n + 1], text: `${BOTH} Keeps a homelab note.` }], remove: [] } }]).ask);
    expect((await lines()).find((fact) => fact.text.startsWith(BOTH))).toMatchObject({ source: NEWER, older: [OLDER] });

    h.dm(GADING_DM, "nouva", "ramen", "ok", at(9, 0, 26));
    h.clock.now = at(10, 0, 26);
    const at1 = (await lines()).find((fact) => fact.text.startsWith(BOTH))!.n;
    await h.memory.pass(scripted([{ when: "ramen", answer: { summary: "Ramen.", facts: [{ person: "gading", op: "update", n: at1, text: "Is allergic to shrimp and likes ramen." }] } }]).ask);
    expect((await lines()).find((fact) => fact.text.endsWith("ramen."))).toMatchObject({ source: "2026-09-26-0900-nouva", older: [NEWER, OLDER] });
  });
});

describe("reading the model's answer", () => {
  const facts = factsOf(`## A\n- One. ${DM}\n- Two. ${DM}\n- Three. ${GROUP}\n- Four. ${DM}\n- Five. ${DM}\n- Six. ${DM}\n`);

  test("taken only whole: an unknown number, a fact used twice, a one-fact merge or an empty text drops it", () => {
    expect(parseTidy(JSON.stringify({ merge: [{ n: [1, 2], text: "One and two." }], remove: [4] }), facts)).toEqual({ merges: [{ ns: [1, 2], text: "One and two." }], removes: [4] });
    expect(parseTidy(JSON.stringify({ merge: [], remove: [9] }), facts)).toBeNull();
    expect(parseTidy(JSON.stringify({ merge: [{ n: [1, 2], text: "x" }], remove: [2] }), facts)).toBeNull();
    expect(parseTidy(JSON.stringify({ merge: [{ n: [1], text: "x" }], remove: [] }), facts)).toBeNull();
    expect(parseTidy(JSON.stringify({ merge: [{ n: [1, 2], text: " " }], remove: [] }), facts)).toBeNull();
    expect(parseTidy(JSON.stringify({ merge: [{ n: [1, 3], text: "Across readers." }], remove: [] }), facts)).toBeNull();
    expect(parseTidy("not json", facts)).toBeNull();
  });
});
