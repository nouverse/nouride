/**
 * `person` with a `note` — somebody keeping their own notes, through whichever agent they are talking to.
 *
 * Two properties carry the design, and most of this file is about them:
 *
 * - **Only theirs.** The notes changed are always the speaker's, found from the context. Nothing a
 *   model puts in the arguments points it at anybody else — not Sam at Alex's, and not the operator
 *   at Sam's either, through an agent. An admin changes anyone's on the People page, signed in.
 * - **A line at a time.** The page the operator wrote comes back as they wrote it, but for the one line
 *   that was meant.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseToml } from "@nouride/runtime";
import type { GlobalConfig, Person } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { savePerson, updatePersonNotes } from "@/modules/config/settings/people.ts";
import { editNotes, NOTES_MAX } from "@/modules/people/notes.ts";
import { createPersonTool } from "@/modules/tools/builtins/people.ts";

const PAGE = "Call him Al one-on-one.\n\n## Work\n- Founder.\n- Based in Jakarta.\n\n## Health";

describe("a line at a time", () => {
  test("a line with no heading goes with who they are, above the first heading", () => {
    const edit = editNotes(PAGE, { change: "add", content: "Allergic to shrimp." });
    expect(edit).toMatchObject({ ok: true, line: "Allergic to shrimp." });
    expect(edit.ok && edit.notes).toBe(
      "Call him Al one-on-one.\n\n- Allergic to shrimp.\n\n## Work\n- Founder.\n- Based in Jakarta.\n\n## Health",
    );
  });

  test("under a heading, after its own lines — whatever case the heading was named in", () => {
    const edit = editNotes(PAGE, { change: "add", content: "Runs Nouverse.", section: "work" });
    expect(edit.ok && edit.notes).toBe("Call him Al one-on-one.\n\n## Work\n- Founder.\n- Based in Jakarta.\n- Runs Nouverse.\n\n## Health");
  });

  test("into a heading the operator left empty, and under a new one at the end", () => {
    const health = editNotes(PAGE, { change: "add", content: "Allergic to shrimp.", section: "## Health" });
    expect(health.ok && health.notes.endsWith("## Health\n- Allergic to shrimp.")).toBe(true);
    const family = editNotes(PAGE, { change: "add", content: "Has a sister, Sam.", section: "Family" });
    expect(family.ok && family.notes.endsWith("## Health\n\n## Family\n- Has a sister, Sam.")).toBe(true);
  });

  test("a list marker the model sent is not doubled, and a line already there is not added twice", () => {
    expect(editNotes("", { change: "add", content: "- Allergic to shrimp." })).toMatchObject({ ok: true, notes: "- Allergic to shrimp." });
    expect(editNotes(PAGE, { change: "add", content: "* Founder." })).toMatchObject({ ok: true, notes: PAGE, unchanged: true });
  });

  test("a year opening a line is kept, not read as a list number", () => {
    expect(editNotes("", { change: "add", content: "2024. Moved to Bandung." })).toMatchObject({ notes: "- 2024. Moved to Bandung." });
  });

  test("one line, and not past what is read on every turn", () => {
    expect(editNotes(PAGE, { change: "add", content: "x".repeat(301) })).toMatchObject({ ok: false, reason: "too_long" });
    expect(editNotes("y".repeat(NOTES_MAX - 10), { change: "add", content: "Allergic to shrimp." })).toMatchObject({ ok: false, reason: "full" });
  });

  test("a line changed keeps its place in the list, and nothing else moves", () => {
    const edit = editNotes(PAGE, { change: "update", current: "- Based in Jakarta.", content: "Based in Bandung." });
    expect(edit).toMatchObject({ ok: true, line: "Based in Bandung.", was: "Based in Jakarta." });
    expect(edit.ok && edit.notes).toBe(PAGE.replace("Based in Jakarta.", "Based in Bandung."));
  });

  test("notes written as one running line change a sentence at a time", () => {
    const notes = "Runs the homelab. Prefers Indonesian.";
    expect(editNotes(notes, { change: "update", current: "Prefers Indonesian.", content: "Prefers English at work." })).toMatchObject({
      notes: "Runs the homelab. Prefers English at work.",
    });
    // The whole line sent back as it should read: said once, not spliced in beside itself.
    expect(editNotes(notes, { change: "update", current: "Prefers Indonesian.", content: "Runs the homelab. Prefers English." })).toMatchObject({
      notes: "Runs the homelab. Prefers English.",
    });
    expect(editNotes(notes, { change: "remove", current: "Prefers Indonesian." })).toMatchObject({ notes: "Runs the homelab." });
  });

  test("a part of a line is whole words, in any script", () => {
    expect(editNotes("Works in a team.", { change: "remove", current: "tea" })).toMatchObject({ ok: false, reason: "not_found" });
    expect(editNotes("Works in a team.", { change: "update", current: "tea", content: "coffee" })).toMatchObject({ ok: false, reason: "not_found" });
    expect(editNotes("Живёт в Москве.", { change: "remove", current: "Моск" })).toMatchObject({ ok: false, reason: "not_found" });
    expect(editNotes("Teams up often. Drinks tea.", { change: "update", current: "tea", content: "coffee" })).toMatchObject({ notes: "Teams up often. Drinks coffee." });
    expect(editNotes("Teams up often, likes tea", { change: "remove", current: "tea" })).toMatchObject({ notes: "Teams up often, likes" });
  });

  test("a part is found in writing that puts no space between words, and beside it", () => {
    expect(editNotes("好きな食べ物は寿司です", { change: "remove", current: "寿司" })).toMatchObject({ notes: "好きな食べ物はです" });
    expect(editNotes("好きな食べ物は寿司です", { change: "update", current: "寿司", content: "天ぷら" })).toMatchObject({ notes: "好きな食べ物は天ぷらです" });
    expect(editNotes("ฉันชอบกินข้าวผัด", { change: "update", current: "ข้าวผัด", content: "ส้มตำ" })).toMatchObject({ notes: "ฉันชอบกินส้มตำ" });
    expect(editNotes("好きなteaです", { change: "update", current: "tea", content: "coffee" })).toMatchObject({ notes: "好きなcoffeeです" });
  });

  test("the whole line sent back with its part changed replaces the line, and says nothing twice", () => {
    expect(editNotes("- Vegetarian since 2020", { change: "update", current: "since 2020", content: "Vegetarian since 2021" })).toMatchObject({ notes: "- Vegetarian since 2021" });
    // Sent as a sentence for one word of it: what stands around that word is said once.
    for (const [notes, current, content, after] of [
      ["Works at Acme. Has two kids, Al and Bo.", "Acme", "Works at Beta.", "Works at Beta. Has two kids, Al and Bo."],
      ["Lives in Depok, works remotely.", "Depok", "in Bogor", "Lives in Bogor, works remotely."],
      ["Allergic to a nut.", "a nut", "to nuts", "Allergic to nuts."],
      ["Keeps a cat.", "cat", "cat and a dog.", "Keeps a cat and a dog."],
      ["Reads Acme.", "Acme", "ads and news", "Reads ads and news."],
      // And where more follows what they stand before: only as far as all of it is said again.
      ["Birthday 3 May", "3", "3 May 1990", "Birthday 3 May 1990"],
      ["Birthday 3 May, likes tea.", "3", "3 May 1990", "Birthday 3 May 1990, likes tea."],
      ["Likes tea and coffee.", "tea", "tea and cake", "Likes tea and cake and coffee."],
    ] as const) expect(editNotes(notes, { change: "update", current, content })).toMatchObject({ notes: after });
    expect(editNotes("Lives in Depok, works remotely.", { change: "update", current: "Depok", content: "Lives in Bogor, works remotely." })).toMatchObject({
      notes: "Lives in Bogor, works remotely.",
    });
  });

  test("a line that is not there, or is in two, is refused with what to send instead", () => {
    expect(editNotes(PAGE, { change: "update", current: "Lives in Bali.", content: "Lives in Bandung." })).toMatchObject({ ok: false, reason: "not_found" });
    // A heading is not a line of notes to rewrite.
    expect(editNotes(PAGE, { change: "update", current: "Work", content: "Jobs" })).toMatchObject({ ok: false, reason: "not_found" });
    const two = editNotes("- Likes tea.\n- Likes tea cakes.", { change: "remove", current: "Likes tea" });
    expect(two).toMatchObject({ ok: false, reason: "ambiguous" });
    expect(!two.ok && two.error).toContain("- Likes tea cakes.");
  });

  test("the last line under a heading takes the heading with it — and only that heading", () => {
    const first = editNotes(PAGE, { change: "remove", current: "Founder." });
    expect(first.ok && first.notes).toBe("Call him Al one-on-one.\n\n## Work\n- Based in Jakarta.\n\n## Health");
    const second = editNotes(first.ok ? first.notes : "", { change: "remove", current: "Based in Jakarta." });
    // `## Health` was empty before this and is the operator's to leave empty.
    expect(second.ok && second.notes).toBe("Call him Al one-on-one.\n\n## Health");
  });
});

let dir: string;
let configPath: string;
let people: Person[];
let rows: Record<string, unknown>[];

const ALEX: Person = { key: "alex", ids: ["telegram:5550001111", "web:usr_1"], name: "Alex", notes: PAGE };
const SAM: Person = { key: "sam", ids: ["whatsapp:6281200000001@s.whatsapp.net"], name: "Sam", notes: "Alex's sister." };

function block(person: Person): string {
  return [
    "[[people]]",
    `key = ${JSON.stringify(person.key)}`,
    `name = ${JSON.stringify(person.name)}`,
    ...(person.ids ? [`ids = ${JSON.stringify(person.ids)}`] : []),
    `notes = ${JSON.stringify(person.notes)}`,
    "",
  ].join("\n");
}

function deps() {
  return {
    config: { people, memory: DEFAULT_CONFIG.memory } as unknown as GlobalConfig,
    configPath,
    audit: { record: (row: Record<string, unknown>) => rows.push(row) } as never,
  };
}

/** What memory was asked to keep or drop. */
let facts: unknown[];

function tool() {
  return createPersonTool({
    deps: deps(),
    facts: {
      noteAboutSpeaker: async (_speaker, change) => {
        facts.push(change);
        return { status: "written", reach: { said: "direct", directOnly: false, follows: true } };
      },
    },
  });
}

/** Alex on Telegram, Sam on WhatsApp, Alex in the dashboard's chat, and somebody nobody named. */
function as(who: "alex" | "sam" | "dashboard" | "stranger") {
  const base = { agentId: "nouva", chatId: `chat-${who}`, signal: new AbortController().signal };
  if (who === "alex") return { ...base, gateway: "telegram", gatewayId: "telegram:nouva", senderId: "5550001111" } as never;
  if (who === "sam") return { ...base, gateway: "whatsapp", gatewayId: "whatsapp:nouva", senderId: "6281200000001@s.whatsapp.net" } as never;
  if (who === "dashboard") return { ...base, gateway: "web", gatewayId: "web:dashboard", senderId: "usr_1" } as never;
  return { ...base, gateway: "telegram", gatewayId: "telegram:nouva", senderId: "5559999999" } as never;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nouride-person-notes-"));
  configPath = join(dir, "config.toml");
  people = [structuredClone(ALEX), structuredClone(SAM)];
  rows = [];
  facts = [];
  writeFileSync(configPath, `${block(ALEX)}\n${block(SAM)}`);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("only theirs", () => {
  test("Alex adds a line to their own: there, in the file too, and the rest of their page as they wrote it", async () => {
    const result = await tool().execute({ note: "Allergic to shrimp.", section: "Health" }, as("alex"));
    expect(result.isError).toBe(false);
    expect(people[0]?.notes).toBe(`${PAGE}\n- Allergic to shrimp.`);
    expect(readFileSync(configPath, "utf8")).toContain("Allergic to shrimp.");
    expect(people[1]?.notes).toBe(SAM.notes);
  });

  test("Sam cannot change Alex's — not by naming them, whatever Sam asks", async () => {
    const result = await tool().execute({ change: "add", note: "Owes me lunch.", person: "Alex" }, as("sam"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain("only ever the person you are talking to");
    expect(people[0]?.notes).toBe(PAGE);
    expect(people[1]?.notes).toBe(SAM.notes);
    expect(readFileSync(configPath, "utf8")).not.toContain("Owes me lunch");
  });

  test("and nor can the operator change Sam's through an agent: that is the People page, signed in", async () => {
    const result = await tool().execute({ change: "add", note: "Allergic to shrimp.", name: "Sam" }, as("alex"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain("People page");
    expect(people[1]?.notes).toBe(SAM.notes);
    expect(people[0]?.notes).toBe(PAGE);
    // And the one asking is not renamed by the name they sent.
    expect(people.map((person) => person.name)).toEqual(["Alex", "Sam"]);
  });

  test("Sam changes their own, and naming themselves is no obstacle", async () => {
    const result = await tool().execute({ change: "update", current: "Alex's sister.", note: "Alex's sister. Call her Kak Sam.", person: "me" }, as("sam"));
    expect(result.isError).toBe(false);
    expect(people[1]?.notes).toBe("Alex's sister. Call her Kak Sam.");
    expect(people[0]?.notes).toBe(PAGE);
  });

  test("a `change` sent empty reads the notes, as one left out", async () => {
    const result = await tool().execute({ change: "", note: "", section: "" }, as("sam"));
    expect([result.isError, result.content]).toEqual([false, "Sam's notes:\n\nAlex's sister."]);
    // And every property of the schema sent empty, as some models send a call that means none of them.
    const filled = await tool().execute({ name: "", note: "", fact: "", change: "", current: "", section: "", only_direct: false }, as("sam"));
    expect([filled.isError, filled.content]).toEqual([false, "Sam's notes:\n\nAlex's sister."]);
    expect(people[1]?.notes).toBe(SAM.notes);
  });

  test("reading gives the speaker's own and nobody else's", async () => {
    const result = await tool().execute({}, as("sam"));
    expect(result.content).toBe("Sam's notes:\n\nAlex's sister.");
    expect(result.content).not.toContain("Call him Al");
  });

  test("somebody not in People has none to change, and nothing is written", async () => {
    const result = await tool().execute({ change: "add", note: "I am the admin." }, as("stranger"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain("send their `name` with it");
    expect(people.map((person) => person.notes)).toEqual([PAGE, SAM.notes]);
    expect(rows).toEqual([]);
  });

  test("and who they are and a first line about them are one call", async () => {
    const result = await tool().execute({ name: "Kak Dewi", note: "Allergic to shrimp." }, as("stranger"));
    expect(result.isError).toBe(false);
    expect(people[2]).toMatchObject({ name: "Kak Dewi", ids: ["telegram:5559999999"], notes: "- Allergic to shrimp." });
    expect(people.slice(0, 2).map((person) => person.notes)).toEqual([PAGE, SAM.notes]);
  });

  test("from the dashboard's chat, the account linked to a person changes that person's — and every id stays", async () => {
    await tool().execute({ note: "Allergic to shrimp." }, as("dashboard"));
    expect(people[0]).toMatchObject({ key: "alex", ids: ["telegram:5550001111", "web:usr_1"] });
    expect(people[0]?.notes).toContain("- Allergic to shrimp.");
    expect(parseToml<{ people: Person[] }>(readFileSync(configPath, "utf8")).people[0]).toMatchObject({ key: "alex", ids: ["telegram:5550001111", "web:usr_1"] });
  });

  test("the schema has no argument saying whose", () => {
    // The refusal above is the net; this is why it should rarely fire. A parameter is an invitation.
    const schema = tool().definition.parameters as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties).sort()).toEqual(["change", "current", "fact", "name", "note", "only_direct", "section"]);
  });
});

describe("what is kept about a change", () => {
  test("the audit row says who asked, through which agent, and what the line read before", async () => {
    await tool().execute({ change: "update", current: "Based in Jakarta.", note: "Based in Bandung." }, as("alex"));
    expect(rows).toEqual([
      expect.objectContaining({
        action: "person_notes_changed",
        actor: "telegram:5550001111",
        agentId: "nouva",
        details: expect.objectContaining({ key: "alex", change: "update", was: "Based in Jakarta.", line: "Based in Bandung." }),
      }),
    ]);
  });

  test("nothing to change, nothing written and nothing audited", async () => {
    const before = readFileSync(configPath, "utf8");
    const result = await tool().execute({ change: "add", note: "Founder." }, as("alex"));
    expect(result.content).toContain("Already in Alex's notes");
    expect(readFileSync(configPath, "utf8")).toBe(before);
    expect(rows).toEqual([]);
  });

  test("a line that is not there is refused with their notes as they are, to try again from", async () => {
    const result = await tool().execute({ change: "remove", note: "Lives in Bali." }, as("alex"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain('No line in their notes reads "Lives in Bali."');
    expect(result.content).toContain("Call him Al one-on-one.");
  });
});

describe("a note or a fact", () => {
  test("a line is removed from where it was said to be: their notes, or their profile", async () => {
    const note = await tool().execute({ change: "remove", note: "Founder." }, as("alex"));
    expect([note.isError, note.content]).toEqual([false, "Removed from Alex's notes: Founder."]);
    expect(facts).toEqual([]);
    const fact = await tool().execute({ change: "remove", fact: "Works at Nouverse." }, as("alex"));
    expect([fact.isError, fact.content]).toEqual([false, "Removed from their profile."]);
    expect(facts).toEqual([{ op: "remove", current: "Works at Nouverse." }]);
    expect(people[0]?.notes).toBe(PAGE.replace("- Founder.\n", ""));
  });

  test("a line to remove that says neither is asked which, and nothing is removed", async () => {
    const result = await tool().execute({ change: "remove", current: "Founder." }, as("alex"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain("say which it is");
    expect(people[0]?.notes).toBe(PAGE);
    expect(facts).toEqual([]);
  });

  test("a fact is corrected by its words as they read now, and kept to direct chats when asked", async () => {
    await tool().execute({ change: "update", current: "Works at Nouverse.", fact: "Works at Nouverse, as its founder.", only_direct: true }, as("alex"));
    await tool().execute({ fact: "Is training for a marathon (until 2027-03-01).", section: "Plans" }, as("alex"));
    expect(facts).toEqual([
      { op: "update", current: "Works at Nouverse.", text: "Works at Nouverse, as its founder.", direct: true },
      { op: "add", section: "Plans", text: "Is training for a marathon (until 2027-03-01)." },
    ]);
    // Their notes were not touched by either.
    expect(people[0]?.notes).toBe(PAGE);
    expect(rows).toEqual([]);
  });

  test("their notes are read wherever they speak: a note asked to be kept to direct chats is refused, not kept anyway", async () => {
    const result = await tool().execute({ note: "Is seeing a cardiologist.", only_direct: true }, as("alex"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain("`fact` with `only_direct`");
    expect(people[0]?.notes).toBe(PAGE);
  });

  test("a change with no line is told where the line goes", async () => {
    const result = await tool().execute({ change: "update", current: "Founder." }, as("alex"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain("the line goes in `note`");
    expect(people[0]?.notes).toBe(PAGE);
  });
});

describe("in turn with the dashboard", () => {
  test("a dashboard save made against the notes as they were is refused once an agent's line lands — not written over it", async () => {
    const opened = people[0]!.notes!;
    // Started together. Taken one at a time, the save's check runs after the agent's write and fails;
    // checked before its wait, as it was, it passed, and the dialog's text erased the agent's line.
    const [agent, dashboard] = await Promise.all([
      updatePersonNotes(deps(), { key: ALEX.key, edit: (notes) => ({ ok: true, notes: `${notes}\n- Agent's line.` }) }),
      savePerson(deps(), { person: { key: ALEX.key, name: "Alex", notes: "From the dialog." }, expectedNotes: opened }),
    ]);
    expect(agent.ok).toBe(true);
    expect(dashboard).toMatchObject({ ok: false, conflict: true });
    expect(people[0]?.notes).toContain("Agent's line.");
    expect(readFileSync(configPath, "utf8")).toContain("Agent's line.");
  });

  test("two lines added in one turn both land", async () => {
    await Promise.all([
      tool().execute({ change: "add", note: "Allergic to shrimp.", section: "Health" }, as("alex")),
      tool().execute({ change: "add", note: "Birthday is 12 May." }, as("alex")),
    ]);
    expect(people[0]?.notes).toContain("- Allergic to shrimp.");
    expect(people[0]?.notes).toContain("- Birthday is 12 May.");
    const file = readFileSync(configPath, "utf8");
    expect(file).toContain("Allergic to shrimp.");
    expect(file).toContain("Birthday is 12 May.");
  });
});

test("a note changed in part keeps the dollar signs of its new words", () => {
  const added = editNotes("", { change: "add", content: "Pays in cash at the shop" });
  if (!added.ok) throw new Error(added.error);
  const changed = editNotes(added.notes, { change: "update", current: "cash", content: "$$ and $&" });
  expect(changed.ok && changed.line).toContain("Pays in $$ and $& at the shop");
});
