/**
 * Forgetting a person, both ways — `docs/SPEC.md` §12.2. What must be true after either: none
 * of their conversations, their profile, the facts their conversations taught, or their name in the
 * index; and in `forget` mode, not even what was said about them.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { gunzipText, join, readFileBytes, readTextFileIfExists, writeTextFile } from "@nouride/runtime";
import { anonymize, namesOf, ordinaryWords, type Weighed } from "@/modules/memory/forget-names.ts";
import type { ForgetReport } from "@/modules/memory/forget.ts";
import { MemoryMessagesStore } from "@/modules/memory/memory-messages.store.ts";
import { factsOf } from "@/modules/memory/profile.ts";
import { listProposals, propose } from "@/modules/memory/proposals.ts";
import { FAMILY, GADING_DM, SAM_DM, at, household, proposedIn, scripted, speaker, type Household } from "./fixture.ts";

let h: Household;

beforeEach(async () => {
  h = await household();
  // The conversations below are fifteen days old; a week makes them archived, so forget reaches archives too.
  h.config.memory.transcriptDays = 7;
  h.dm(SAM_DM, "nix", "Aku suka rendang", "Siap.", at(9, 0, 10));
  h.dm(GADING_DM, "nouva", "Sam mau pindah ke Bandung, cari hadiah", "Bagaimana kalau buku?", at(9, 0, 10));
  await h.memory.pass(
    scripted([
      { when: "rendang", answer: { summary: "Sam likes rendang.", facts: [{ person: "sam", op: "add", section: "Food", text: "Likes rendang." }, { person: "gading", op: "add", section: "Family", text: "His older sister is Sam." }] } },
      { when: "Bandung", answer: { summary: "Gading is looking for a farewell gift for Sam, who is moving to Bandung.", mentions: ["sam"], facts: [{ person: "gading", op: "add", section: "Plans", text: "Looking for a gift." }] } },
    ]).ask,
  );
});

afterEach(() => h.close());

/** Forget someone who exists — the refusal is its own test. */
async function forget(mode: "forget" | "anonymize", rewrite?: () => Promise<string | null>): Promise<ForgetReport> {
  const result = await h.memory.forget("sam", mode, rewrite);
  if ("refused" in result) throw new Error(result.refused);
  return result;
}

describe("what both modes do", () => {
  test("their conversations, archives, profile and the facts those conversations taught are gone", async () => {
    const report = await forget("anonymize");
    // Her own fact, and the one about the admin she told in her DM: both came from her conversation.
    expect(report).toMatchObject({ episodesDeleted: 1, factsRemoved: 2 });
    expect(await h.memory.episode("2026-09-10-0900-nix")).toBeNull();
    expect(await readTextFileIfExists(h.vault.archive("2026-09-10-0900-nix"))).toBeNull();
    expect(await readTextFileIfExists(h.vault.person("sam"))).toBeNull();
    // The admin's fact came from Sam's conversation, so it goes with it.
    expect(await readTextFileIfExists(h.vault.person("gading"))).not.toContain("His older sister is Sam");
    expect(await readTextFileIfExists(h.vault.person("gading"))).toContain("Looking for a gift.");
  });

  test("someone already removed from People is forgotten by the key their memory is under", async () => {
    // Removing a person kept their memory, and forgetting it was then refused: nobody had the key.
    h.config.people = h.config.people.filter((person) => person.key !== "sam");
    expect(h.memory.keyHeld("sam")).toBe("memory keeps a profile, people/sam.md and 2 conversation(s) with or about them");
    const report = await h.memory.forget("sam", "anonymize");
    expect(report).toMatchObject({ episodesDeleted: 1, summariesAnonymized: 1 });
    expect(h.memory.keyHeld("sam")).toBeNull();
    // Their profile named them "Kak Sam": the name its words are anonymized by.
    expect((await h.memory.episode("2026-09-10-0900-nouva"))?.episode.summary).not.toContain("Sam");
  });

  test("a key nobody holds is refused", async () => {
    expect(await h.memory.forget("nobody", "forget")).toEqual({ refused: 'no person with key "nobody"' });
  });
});

describe("a conversation from before they were in People", () => {
  test("is filed under the account it was held from, and goes with the rest once that account is theirs", async () => {
    h.group({ ...FAMILY, senderId: "62999" }, "Nomor rekeningku 4477", at(9, 0, 26), { agentId: "nouva", text: "Dicatat." });
    h.group({ ...FAMILY, chatId: "1204@g.us" }, "Besok arisan jam 7", at(9, 0, 26), { agentId: "nouva", text: "Siap." });
    h.clock.now = at(23, 0, 26);
    await h.memory.pass(scripted([{ when: "rekeningku", answer: { summary: "Somebody told the family an account number." } }]).ask);
    expect(h.memory.episodes({ people: ["whatsapp:62999"] }, 10)).toHaveLength(1);

    h.config.people.push({ key: "budi", name: "Budi", ids: ["whatsapp:62999"] });
    expect(await h.memory.forget("budi", "anonymize")).toMatchObject({ episodesDeleted: 1 });
    // Another group's talk of that day, which they were no part of, is what stays.
    expect(h.memory.episodes({ since: "2026-09-26" }, 10).map((episode) => episode.participants)).toEqual([["gading"]]);
  });
});

describe("what they said since their chat was last cut", () => {
  test("is cut first and forgotten with the rest: the next cut finds nothing of them to file", async () => {
    h.dm(SAM_DM, "nix", "Kode pintu rumahku 4242", "Siap, dicatat.", at(9, 0, 26));
    h.clock.now = at(23, 0, 26);
    const report = await forget("anonymize");
    // Her DM from the tenth, and the one not yet cut.
    expect(report.episodesDeleted).toBe(2);
    expect(await h.memory.cutAll()).toBe(0);
    expect(h.memory.episodes({ people: ["sam"] }, 10)).toEqual([]);
    expect(h.memory.episodes({ query: "4242" }, 10)).toEqual([]);
  });
});

describe("nothing is kept where Undo or a person could find it again", () => {
  /** The admin's profile, edited once by hand: the version kept is the text that still holds what Sam's DM taught. */
  async function versioned(): Promise<void> {
    const opened = await h.memory.readDocument("gading");
    if ("refused" in opened) throw new Error(opened.refused);
    expect(opened.content).toContain("His older sister is Sam.");
    await h.memory.writeDocument("gading", `${opened.content}- Writes by hand.\n`, opened.content);
  }

  test("no earlier version of anyone's profile keeps what their conversations taught, and Undo brings none of it back", async () => {
    await versioned();
    await forget("anonymize");
    const document = await h.memory.readDocument("gading");
    if ("refused" in document) throw new Error(document.refused);
    expect(document.versions.length).toBeGreaterThan(0);
    for (const version of document.versions) {
      const old = await h.memory.readDocumentVersion("gading", version);
      expect("content" in old ? old.content : "").not.toContain("His older sister is Sam.");
    }
    expect(await h.memory.undoDocument("gading")).toEqual({ restored: true });
    const undone = (await readTextFileIfExists(h.vault.person("gading"))) ?? "";
    expect(undone).not.toContain("His older sister is Sam.");
    expect(undone).toContain("Looking for a gift.");
  });

  test("Recent changes and Gave up keep nothing about them or from their conversations", async () => {
    h.db.prepare("INSERT INTO memory_attempts (episode_id, attempts, last_error, updated_at) VALUES (?, 3, 'no summary', 0)").run("2026-09-10-0900-nix");
    expect(h.memory.changes({ limit: 100 }).some((change) => change.subject === "sam")).toBe(true);
    await forget("anonymize");
    const left = h.memory.changes({ limit: 100 });
    expect(left.filter((change) => change.subject === "sam" || change.source === "2026-09-10-0900-nix")).toEqual([]);
    expect(left.map((change) => change.text)).toContain("Looking for a gift.");
    expect(h.memory.failed()).toEqual([]);
  });

  test("a day hub listing a summary that named them is drawn again", async () => {
    await forget("anonymize");
    const hub = (await readTextFileIfExists(h.vault.day("2026-09-10"))) ?? "";
    expect(hub).toContain("[forgotten]");
    expect(hub).not.toMatch(/\bSam\b/);
  });

  test("an archive that cannot be read is named, and the rest of the forget is done", async () => {
    await writeTextFile(h.vault.archive("2026-09-10-0900-nouva"), "not gzip at all");
    const report = await forget("anonymize");
    expect(report).toMatchObject({ unreadable: ["2026-09-10-0900-nouva"], summariesAnonymized: 1 });
    expect((await h.memory.episode("2026-09-10-0900-nouva"))?.episode.summary).toContain("[forgotten]");
    expect(await readTextFileIfExists(h.vault.person("sam"))).toBeNull();
  });

  test("deleting one of their conversations takes what it taught out of the earlier versions too", async () => {
    await versioned();
    const versions = async () => {
      const document = await h.memory.readDocument("gading");
      return "refused" in document ? [] : document.versions;
    };
    const before = await versions();
    expect(await h.memory.deleteEpisode("2026-09-10-0900-nix")).toMatchObject({ episodes: 1, facts: 2 });
    // The delete keeps no version of its own: an Undo that put back the text before it would put the facts back.
    expect(await versions()).toEqual(before);
    expect(await h.memory.undoDocument("gading")).toEqual({ restored: true });
    expect((await readTextFileIfExists(h.vault.person("gading"))) ?? "").not.toContain("His older sister is Sam.");
    expect(h.memory.changes({ limit: 100 }).filter((change) => change.source === "2026-09-10-0900-nix")).toEqual([]);
  });
});

describe("what other people's memory says about them", () => {
  const SIBLING = "Kak Sam is his sister and owes him money.";
  const ALONE = "Sam's phone number ends in 77.";
  const LIST = "Shares the calendar with the family. {gading, sam}";
  const profile = async () => (await readTextFileIfExists(h.vault.person("gading"))) ?? "";
  const shared = async () => (await readTextFileIfExists(h.vault.shared)) ?? "";
  const vectors = () => h.db.prepare<{ item: string }>("SELECT item FROM memory_vectors WHERE item LIKE 'fact:gading:%'").all().length;
  /** Answers for one fact by its words; a summary, and anything else, gets no usable answer. */
  const rewrite = (asked: string[]) => async (prompt: { system: string; user: string }) => {
    asked.push(prompt.user);
    if (prompt.user.includes(ALONE)) return JSON.stringify({ delete: true });
    return prompt.user.includes(SIBLING) ? JSON.stringify({ fact: "Is owed money." }) : null;
  };

  /** Facts of the admin's that name her, taught in no conversation of hers, with one version kept of each file. */
  async function written(): Promise<void> {
    h.close();
    h = await household({ embed: (texts) => texts.map((text) => [text.length % 7, 1, 1, 0.5]) });
    await writeTextFile(h.vault.person("gading"), `---\ntype: person\nname: Gading\n---\n\n## Family of Sam\n- ${SIBLING} {gading}\n- ${ALONE} {gading}\n- ${LIST}\n\nSam was here in May.\n`);
    await writeTextFile(h.vault.shared, "---\ntype: shared\n---\n\n## House\n- Sam's room is upstairs.\n");
    await h.memory.sync();
    await h.memory.noteAboutSpeaker(speaker(GADING_DM), { op: "add", section: "Plans", text: "Visits Sam in June." });
    const opened = await h.memory.readDocument("shared");
    if ("refused" in opened) throw new Error(opened.refused);
    await h.memory.writeDocument("shared", `${opened.content}- Writes by hand.\n`, opened.content);
    await h.memory.embedCatchUp();
  }

  /** Every place of theirs but the lists of readers, which say who else may read and stay. */
  async function nowhere(): Promise<void> {
    const kept = [await profile(), await shared(), JSON.stringify(h.memory.changes({ limit: 100 }))];
    for (const subject of ["gading", "shared"]) {
      const document = await h.memory.readDocument(subject);
      if ("refused" in document) throw new Error(document.refused);
      expect(document.versions.length).toBeGreaterThan(0);
      for (const version of document.versions) kept.push(JSON.stringify(await h.memory.readDocumentVersion(subject, version)));
    }
    expect(kept.join("\n").replaceAll("{gading, sam}", "")).not.toMatch(/\bSam\b/i);
  }

  test("anonymize hides their name in every fact, heading and line, in the versions and in Recent changes", async () => {
    await written();
    const before = vectors();
    await forget("anonymize");
    expect(await profile()).toContain("- [forgotten] is his sister and owes him money. {gading}");
    expect(await profile()).toContain(`- ${LIST}`);
    expect(await shared()).toContain("- [forgotten]'s room is upstairs.");
    expect(h.memory.changes({ limit: 100 }).map((change) => change.text)).toContain("Visits [forgotten] in June.");
    await nowhere();
    // Made of the words as they named them; the next catch-up makes each again.
    expect(vectors()).toBe(before - 3);
  });

  test("a file in people/ that is nobody's profile is passed over, and the rest of the forget is done", async () => {
    await written();
    const copy = join(h.vault.peopleDir, "gading.sync-conflict-20260901-101010-ABCDEFG.md");
    await writeTextFile(copy, "- Sam's, from the other machine.\n");
    await writeTextFile(join(h.vault.peopleDir, "Untitled.md"), "");
    await forget("anonymize");
    await nowhere();
    expect(await readTextFileIfExists(copy)).toBe("- Sam's, from the other machine.\n");
  });

  test("forget has a model write each fact without them, and no kept version goes to it", async () => {
    await written();
    const asked: string[] = [];
    const report = await h.memory.forget("sam", "forget", rewrite(asked));
    expect(report).toMatchObject({ factsRemoved: 1 });
    const text = await profile();
    expect(text).toContain("- Is owed money. {gading}");
    expect(text).not.toContain("phone number");
    // No usable answer for this one.
    expect(text).toContain("- Visits [forgotten] in June. {gading}");
    expect(asked.filter((user) => user.includes("The fact:"))).toHaveLength(4);
    expect(h.memory.changes({ limit: 100 }).map((change) => change.text)).not.toContain("Visits Sam in June.");
    await nowhere();
  });

  test("a fact added while the model is asked loses the name all the same", async () => {
    await written();
    let added = false;
    await h.memory.forget("sam", "forget", async (prompt) => {
      if (prompt.user.includes("The fact:") && !added) {
        added = true;
        await h.memory.noteAboutSpeaker(speaker(GADING_DM), { op: "add", section: "Plans", text: "Calls Sam on Sunday." });
      }
      return null;
    });
    expect(await profile()).toContain("- Calls [forgotten] on Sunday. {gading}");
  });

  for (const mode of ["anonymize", "forget"] as const) {
    test(`a name that is an ordinary word too goes where it is written as a name, and the word stays, under ${mode}`, async () => {
      h.config.people = [...h.config.people, { key: "will", name: "Will" }];
      const WORD = "The dentist visit will move to Friday.";
      await writeTextFile(h.vault.person("gading"), `---\ntype: person\nname: Gading\n---\n\n## Plans\n- ${WORD} {gading}\n- Will lends him the car. {gading}\n`);
      await writeTextFile(h.vault.shared, `---\ntype: shared\n---\n\n## House\n- The boiler will be replaced in June.\n`);
      await h.memory.sync();
      // No usable answer from the model: the name is replaced, as `anonymize` does.
      expect(await h.memory.forget("will", mode, async () => null)).toMatchObject({ factsRemoved: 0, factsChanged: 1, factsLeft: 2 });
      expect(await profile()).toContain(`- ${WORD} {gading}\n- [forgotten] lends him the car. {gading}`);
      expect(await shared()).toContain("- The boiler will be replaced in June.");
    });

    test(`a change waiting on somebody else that names them, under ${mode}`, async () => {
      h.config.memory.facts = "ask";
      h.dm(GADING_DM, "nouva", "kado", "ok", at(9));
      h.clock.now = at(10);
      await h.memory.pass(scripted([{ when: "kado", answer: { summary: "A gift.", facts: [{ person: "gading", op: "add", section: "Plans", text: "Buys a gift for Sam." }] } }]).ask);
      await forget(mode);
      expect((await proposedIn(h)).map((one) => one.operation.op === "add" && one.operation.text)).toEqual(mode === "forget" ? [] : ["Buys a gift for [forgotten]."]);
    });
  }
});

describe("a name in the words of conversations they took no part in", () => {
  const kept = (id: string) => new MemoryMessagesStore(h.db).ofEpisode(id).map((row) => row.text);
  const overheard = () => new MemoryMessagesStore(h.db).outsideEpisodes().map((row) => row.text);
  const file = async (id: string) => (await h.memory.episode(id))?.episode;

  /** Two that only use the word, two about him that use it as well, one of them older than a transcript is kept, and talk no agent answered. */
  async function will(): Promise<void> {
    h.config.people = [...h.config.people, { key: "will", name: "Will" }];
    h.dm(GADING_DM, "nouva", "Will lent me his car, I will bring it back", "Noted.", at(9, 0, 12));
    h.dm(GADING_DM, "nouva", "I will fly to Bali in May", "It will rain.", at(9, 0, 20));
    h.dm(GADING_DM, "nouva", "The plumber will come at nine, will you remind me?", "Sure.", at(9, 0, 21));
    h.dm(GADING_DM, "nouva", "WILL is late again, I will wait", "Fine, tell @will.", at(9, 0, 22));
    h.dm(GADING_DM, "nouva", "The oven will do", "It will.", at(9, 0, 23));
    h.group(FAMILY, "we will see, ask Will", at(9, 0, 24));
    h.group(FAMILY, "that will do", at(9, 1, 24));
    await h.memory.pass(
      scripted([
        { when: "lent me", answer: { summary: "Will lent Gading his car, which he will bring back.", mentions: ["will"] } },
        { when: "Bali", answer: { summary: "Gading flies to Bali in May." } },
        { when: "plumber", answer: { summary: "A plumber comes at nine." } },
        { when: "late again", answer: { summary: "Gading waits for somebody who is late.", mentions: ["will"] } },
        { when: "oven", answer: { summary: "The oven is good enough." } },
      ]).ask,
    );
  }

  for (const mode of ["anonymize", "forget"] as const) {
    test(`one that is an ordinary word there goes where it is written as a name, and the word stays, under ${mode}`, async () => {
      await will();
      expect(await h.memory.forget("will", mode, async () => null)).toMatchObject({ episodesDeleted: 0, summariesAnonymized: 1, episodesLeft: 5 });
      expect((await file("2026-09-20-0900-nouva"))?.transcript).toContain("I will fly to Bali in May");
      expect(kept("2026-09-20-0900-nouva")).toEqual(["I will fly to Bali in May", "It will rain."]);
      expect((await file("2026-09-22-0900-nouva"))?.transcript).toContain("[forgotten] is late again, I will wait");
      expect(kept("2026-09-22-0900-nouva")).toEqual(["[forgotten] is late again, I will wait", "Fine, tell [forgotten]."]);
      expect((await file("2026-09-12-0900-nouva"))?.summary).toBe("[forgotten] lent Gading his car, which he will bring back.");
      expect(kept("2026-09-12-0900-nouva")).toEqual(["[forgotten] lent me his car, I will bring it back", "Noted."]);
      expect(gunzipText(await readFileBytes(h.vault.archive("2026-09-12-0900-nouva")))).toContain("[forgotten] lent me his car, I will bring it back");
      expect(overheard()).toEqual(["we will see, ask [forgotten]", "that will do"]);
    });
  }

  test("a conversation about nobody else goes, and is not counted among those the word stays in", async () => {
    await will();
    const answer = async (prompt: { user: string }) => JSON.stringify(prompt.user.includes("lent") ? { delete: true } : {});
    expect(await h.memory.forget("will", "forget", answer)).toMatchObject({ episodesDeleted: 1, episodesLeft: 4 });
  });

  test("one typed in small letters, as people do in a chat, is taken out of all of them", async () => {
    h.dm(GADING_DM, "nouva", "sam udah makan belum", "Belum tahu.", at(9, 0, 20));
    h.dm(GADING_DM, "nouva", "kangen sam", "Telepon aja.", at(9, 0, 21));
    h.dm(GADING_DM, "nouva", "kata sam besok hujan", "Bawa payung.", at(9, 0, 22));
    h.dm(GADING_DM, "nouva", "titip salam buat sam", "Oke.", at(9, 0, 23));
    h.group(FAMILY, "sam mana?", at(9, 0, 24));
    await h.memory.pass(
      scripted([
        // From before she was in People: named in the summary, with no tag. Then a tag whose summary does not name her.
        { when: "makan belum", answer: { summary: "Gading asks whether Sam has eaten." } },
        { when: "kangen", answer: { summary: "Gading misses his sister.", mentions: ["sam"] } },
        { when: "hujan", answer: { summary: "Rain is expected tomorrow." } },
        { when: "salam", answer: { summary: "Gading sends his regards." } },
      ]).ask,
    );
    // Cut by the forget itself, so no model has said who it is about.
    h.dm(GADING_DM, "nouva", "sam telepon tadi", "Oke.", at(9));
    h.clock.now = at(23);
    expect(await forget("anonymize")).toMatchObject({ episodesLeft: 0 });
    for (const day of ["20", "21", "22", "23", "25"]) {
      expect((await file(`2026-09-${day}-0900-nouva`))?.transcript).toContain("[forgotten]");
      expect(kept(`2026-09-${day}-0900-nouva`).join("\n")).not.toMatch(/\bsam\b/i);
    }
    expect(overheard()).toEqual(["[forgotten] mana?"]);
  });

  test("one that a summary or two says nothing of is no ordinary word: it goes, however it is written", async () => {
    h.config.people = [...h.config.people, { key: "mira", name: "Mira" }];
    h.dm(GADING_DM, "nouva", "tadi ketemu mira di pasar", "Beli apa?", at(9, 0, 20));
    h.dm(GADING_DM, "nouva", "mira titip mangga", "Oke.", at(9, 0, 21));
    await h.memory.pass(
      scripted([
        { when: "pasar", answer: { summary: "Gading went to the market." } },
        { when: "mangga", answer: { summary: "Somebody left mangoes for Gading." } },
      ]).ask,
    );
    expect(await h.memory.forget("mira", "anonymize", async () => null)).toMatchObject({ episodesLeft: 0 });
    expect([...kept("2026-09-20-0900-nouva"), ...kept("2026-09-21-0900-nouva")]).toEqual(["tadi ketemu [forgotten] di pasar", "Beli apa?", "[forgotten] titip mangga", "Oke."]);
  });

  test("each of their names is weighed by itself, and one of several words is none", async () => {
    async function* weighed(): AsyncGenerator<Weighed> {
      for (const said of [["bagus banget", "kata rahmat"], ["oke, bagus", "rahmat mana?"], ["bagus deh", "tanya rahmat"]]) yield { about: false, said };
      for (const said of [["rahmat datang", "Bagus juga"], ["rahmat pulang"], ["rahmat sakit"], ["salam buat rahmat"]]) yield { about: true, said };
    }
    expect(await ordinaryWords(namesOf("bagus", "Rahmat"), weighed())).toEqual(["bagus"]);
    expect(await ordinaryWords(namesOf("bagus-rahmat", "Bagus Rahmat"), weighed())).toEqual([]);
  });
});

describe("what a deleted conversation proposed", () => {
  const WORK = "Uses a MacBook M3 for work at the office.";
  const MORE = "Uses a MacBook M3 Pro for work at the office.";
  const later = async (when: string, day: number, answer: Record<string, unknown>) => {
    h.dm(GADING_DM, "nouva", when, "ok", at(9, 0, day));
    h.clock.now = at(10, 0, day);
    await h.memory.pass(scripted([{ when, answer: { summary: `About ${when}.`, importance: 4, ...answer } }]).ask);
  };

  test("is dropped with it, so no approval puts its words back", async () => {
    await later("wifi", 25, { shared: [{ op: "add", section: "Home", text: "The wifi password is rahasia123." }] });
    const [proposal] = await proposedIn(h);
    await h.memory.deleteEpisode("2026-09-25-0900-nouva");
    expect(await proposedIn(h)).toEqual([]);
    expect(await h.memory.approve(proposal!.id)).toMatchObject({ status: "refused" });
  });

  test("is dropped when any conversation it was written from goes, not the last one alone", async () => {
    h.config.memory.facts = "ask";
    await later("laptop", 24, { facts: [{ person: "gading", op: "add", section: "Work", text: WORK }] });
    await later("upgrade", 25, { facts: [{ person: "gading", op: "add", section: "Work", text: MORE }] });
    expect((await proposedIn(h)).map((one) => one.episode)).toEqual(["2026-09-25-0900-nouva"]);
    await h.memory.deleteEpisode("2026-09-24-0900-nouva");
    expect(await proposedIn(h)).toEqual([]);
  });

  test("is written, once approved, as coming from every conversation it was written from", async () => {
    h.config.memory.facts = "ask";
    await later("laptop", 24, { facts: [{ person: "gading", op: "add", section: "Work", text: WORK }] });
    await later("upgrade", 25, { facts: [{ person: "gading", op: "add", section: "Work", text: MORE }] });
    const [proposal] = await proposedIn(h);
    expect(await h.memory.approve(proposal!.id)).toMatchObject({ status: "applied" });
    expect(await readTextFileIfExists(h.vault.person("gading"))).toContain(`- ${MORE} ([[2026-09-25-0900-nouva]], [[2026-09-24-0900-nouva]]) {gading}`);
    await h.memory.deleteEpisode("2026-09-24-0900-nouva");
    expect(await readTextFileIfExists(h.vault.person("gading"))).not.toContain(MORE);
  });

  const SAID = { text: "Was born on 3 March 1990.", other: "Was born on 13 March 1990." };
  const pair = (is: string) => ({ when: "The conversation the new facts came from", answer: { pairs: [{ n: 1, is }] } });
  /** A birthday kept from one conversation, and another one from the next. */
  const born = async (second: "auto" | "ask") => {
    await later("maret", 24, { facts: [{ person: "gading", op: "add", section: "Life", text: SAID.text }] });
    h.config.memory.facts = second;
    h.dm(GADING_DM, "nouva", "lahir", "ok", at(9, 0, 25));
    h.clock.now = at(10, 0, 25);
    await h.memory.pass(scripted([pair("unclear"), { when: "lahir", answer: { summary: "Born.", facts: [{ person: "gading", op: "add", section: "Life", text: SAID.other }] } }]).ask);
  };
  const waitingFiles = () => readdirSync(h.vault.proposals).map((name) => readFileSync(join(h.vault.proposals, name), "utf8")).join("\n");

  test("the kept fact a waiting one disagreed with leaves no word in it when its own conversation goes", async () => {
    await born("ask");
    expect(waitingFiles()).toContain(SAID.text);
    await h.memory.deleteEpisode("2026-09-24-0900-nouva");
    // Nothing to choose between any more: an ordinary change, still a person's to decide.
    expect(await proposedIn(h)).toMatchObject([{ why: "review", operation: { op: "add", text: SAID.other } }]);
    expect(waitingFiles()).not.toContain(SAID.text);
  });

  test("a change waiting on a fact goes with the conversation that taught the fact", async () => {
    await later("maret", 24, { facts: [{ person: "gading", op: "add", section: "Life", text: SAID.text }] });
    h.config.memory.facts = "ask";
    const n = factsOf((await readTextFileIfExists(h.vault.person("gading"))) ?? "").find((fact) => fact.text === SAID.text)!.n;
    await later("lahir", 25, { facts: [{ person: "gading", op: "update", n, text: SAID.other }] });
    expect(await proposedIn(h)).toHaveLength(1);
    await h.memory.deleteEpisode("2026-09-24-0900-nouva");
    expect(waitingFiles()).toBe("");
  });

  test("a change waiting on words that stand from another conversation as well is left waiting", async () => {
    await later("maret", 24, { facts: [{ person: "gading", op: "add", section: "Life", text: SAID.text }] });
    const opened = await h.memory.readDocument("gading");
    if ("refused" in opened) throw new Error(opened.refused);
    await h.memory.writeDocument("gading", opened.content.replace(`${SAID.text} ([[2026-09-24-0900-nouva]])`, `${SAID.text} ([[2026-09-23-0900-nouva]])`), opened.content);
    h.config.memory.facts = "ask";
    const n = factsOf((await readTextFileIfExists(h.vault.person("gading"))) ?? "").find((fact) => fact.text === SAID.text)!.n;
    await later("lahir", 25, { facts: [{ person: "gading", op: "update", n, text: SAID.other }] });
    await h.memory.deleteEpisode("2026-09-24-0900-nouva");
    expect(await proposedIn(h)).toMatchObject([{ current: SAID.text }]);
  });

  test("a change waiting on words an Undo has already taken out goes with it as well, and one an Undo could still bring back stays", async () => {
    const other = "Grew up in Medan.";
    await writeTextFile(h.vault.person("gading"), `---\ntype: person\nname: Gading\n---\n\n## Life\n- ${other} ([[2026-09-10-0900-nouva]]) {gading}\n`);
    await h.memory.sync();
    await later("maret", 24, { facts: [{ person: "gading", op: "add", section: "Life", text: SAID.text }] });
    h.config.memory.facts = "ask";
    await later("lahir", 25, { facts: [{ person: "gading", op: "update", n: 2, text: SAID.other }, { person: "gading", op: "remove", n: 1 }] });
    // Both of one moment, so in no order of their own.
    expect((await proposedIn(h)).map((one) => one.current).sort()).toEqual([other, SAID.text]);
    // An Undo leaves the birthday nowhere, and the page's editor takes the other line out, which an Undo would bring back.
    expect(await h.memory.undoDocument("gading")).toEqual({ restored: true });
    const opened = await h.memory.readDocument("gading");
    if ("refused" in opened) throw new Error(opened.refused);
    await h.memory.writeDocument("gading", opened.content.replace(/^- .*$/m, "- Likes tea."), opened.content);
    await h.memory.deleteEpisode("2026-09-24-0900-nouva");
    expect(await proposedIn(h)).toMatchObject([{ current: other }]);
    expect(waitingFiles()).not.toContain(SAID.text);
  });

  test("one of two facts in doubt goes with its conversation, and the other stands with no mark", async () => {
    await born("auto");
    expect(await h.memory.proposals()).toMatchObject([{ why: "doubt" }]);
    await h.memory.deleteEpisode("2026-09-25-0900-nouva");
    expect(await h.memory.proposals()).toEqual([]);
    const text = (await readTextFileIfExists(h.vault.person("gading"))) ?? "";
    expect(text).toContain(`- ${SAID.text} ([[2026-09-24-0900-nouva]]) {gading}`);
  });

  test("a name in the kept fact a waiting one disagrees with is hidden, or takes the change with it", async () => {
    for (const mode of ["anonymize", "forget"] as const) {
      await writeTextFile(h.vault.person("gading"), `---\ntype: person\nname: Gading\n---\n\n## Family\n- The birthday party is at Sam's house. {gading}\n`);
      await h.memory.sync();
      await propose(h.vault, { episode: "2026-09-25-0900-nouva", subject: "gading", operation: { op: "add", section: "Family", text: "The birthday party is at the beach." }, against: "The birthday party is at Sam's house.", provenance: { readers: { people: ["gading"] } }, why: "review" }, h.clock.now);
      await forget(mode);
      expect([mode, (await listProposals(h.vault)).map((one) => one.against)]).toEqual([mode, mode === "forget" ? [] : ["The birthday party is at [forgotten]'s house."]]);
      h.close();
      h = await household();
    }
  });

  test("is counted by a forget of the person whose conversation it was", async () => {
    h.config.memory.facts = "ask";
    h.dm(SAM_DM, "nix", "Aku pindah kantor", "ok", at(9));
    h.clock.now = at(10);
    await h.memory.pass(scripted([{ when: "kantor", answer: { summary: "A new office.", facts: [{ person: "gading", op: "add", section: "Work", text: "Has a new office." }] } }]).ask);
    expect(await forget("anonymize")).toMatchObject({ proposals: 1 });
    expect(await proposedIn(h)).toEqual([]);
  });
});

describe("what is searched by meaning", () => {
  test("their facts' vectors go, and a summary rewritten is made again from what it says now", async () => {
    h.close();
    const vector = (text: string) => [text.length % 7, text.includes("Sam") ? 1 : 0, 1, 0.5];
    h = await household({ embed: (texts) => texts.map(vector) });
    h.config.memory.transcriptDays = 7;
    h.dm(SAM_DM, "nix", "Aku suka rendang", "Siap.", at(9, 0, 10));
    h.dm(GADING_DM, "nouva", "Sam mau pindah ke Bandung, cari hadiah", "Bagaimana kalau buku?", at(9, 0, 10));
    await h.memory.pass(
      scripted([
        { when: "rendang", answer: { summary: "Sam likes rendang.", facts: [{ person: "sam", op: "add", section: "Food", text: "Likes rendang." }] } },
        // Told about Sam in the admin's DM: a fact on her profile that none of her own conversations taught.
        { when: "Bandung", answer: { summary: "Gading is looking for a farewell gift for Sam.", mentions: ["sam"], facts: [{ person: "gading", op: "add", section: "Plans", text: "Looking for a gift." }, { person: "sam", op: "add", section: "Life", text: "Moving to Bandung." }] } },
      ]).ask,
    );
    await h.memory.embedCatchUp();
    const vectors = () => [...(h.db.prepare<{ item: string }>("SELECT item FROM memory_vectors").all().map((row) => row.item))].sort();
    expect(vectors().some((item) => item.startsWith("fact:sam:"))).toBe(true);
    expect(vectors()).toContain("2026-09-10-0900-nouva");

    await forget("anonymize");
    expect(vectors().filter((item) => item.startsWith("fact:sam:") || item === "2026-09-10-0900-nix" || item === "2026-09-10-0900-nouva")).toEqual([]);
  });
});

describe("anonymize", () => {
  test("their name becomes [forgotten] where others talked about them — summary, transcript and archive", async () => {
    const report = await forget("anonymize");
    expect(report).toMatchObject({ summariesAnonymized: 1, summariesRewritten: 0, flagged: [] });
    const file = await h.memory.episode("2026-09-10-0900-nouva");
    expect(file?.episode.summary).toBe("Gading is looking for a farewell gift for [forgotten], who is moving to Bandung.");
    expect(file?.episode.mentions).toEqual([]);
    expect(file?.archived ?? "").not.toMatch(/Sam/);
    expect(gunzipText(await readFileBytes(h.vault.archive("2026-09-10-0900-nouva")))).toContain("[forgotten] mau pindah");
    expect(await h.memory.search(speaker(GADING_DM), { query: "sam" })).toEqual([]);
  });

  test("every spelling: key and full name in any case, each name word only as written; whole words only", () => {
    const names = namesOf("sam", "Kak Sam");
    expect([...names.whole, ...names.words]).not.toContain("Kak");
    expect(anonymize("Kak Sam bilang SAM dan sam, bukan Rinaldi.", names)).toBe("[forgotten] bilang [forgotten] dan [forgotten], bukan Rinaldi.");
    expect(anonymize("Claude Test ran a test with Claude, then claude.", namesOf("claude-test", "Claude Test"))).toBe("[forgotten] ran a test with [forgotten], then claude.");
  });

  test("a word of their name alone never ties someone else's conversation to them", async () => {
    // Live, forgetting "Claude Test" replaced "test" and "Claude" in 119 summaries nobody had about them.
    const sam = h.config.people.find((person) => person.key === "sam");
    if (sam) sam.name = "Sam Test";
    h.dm(GADING_DM, "nouva", "Test koneksi dulu ya", "Masuk.", at(9, 0, 26));
    h.clock.now = at(23, 0, 26);
    await h.memory.pass(scripted([{ when: "koneksi", answer: { summary: "Gading ran a quick connectivity test. Test passed." } }]).ask);
    expect((await h.memory.episode("2026-09-26-0900-nouva"))?.episode.summary).toBe("Gading ran a quick connectivity test. Test passed.");
    const report = await forget("anonymize");
    expect(report.summariesAnonymized).toBe(1);
    expect((await h.memory.episode("2026-09-26-0900-nouva"))?.episode.summary).toBe("Gading ran a quick connectivity test. Test passed.");
  });
});

describe("forget", () => {
  test("the summary is rewritten without them by a model, and checked", async () => {
    const report = await forget("forget", async () => JSON.stringify({ summary: "Gading is looking for a farewell gift." }));
    expect(report).toMatchObject({ summariesRewritten: 1, flagged: [] });
    expect((await h.memory.episode("2026-09-10-0900-nouva"))?.episode.summary).toBe("Gading is looking for a farewell gift.");
  });

  test("a rewrite that still names them is anonymized and flagged for a person", async () => {
    const report = await forget("forget", async () => JSON.stringify({ summary: "Gading is looking for a gift for Sam." }));
    expect(report.flagged).toEqual(["2026-09-10-0900-nouva"]);
    expect((await h.memory.episode("2026-09-10-0900-nouva"))?.episode.summary).toBe("Gading is looking for a gift for [forgotten].");
  });

  test("an episode that was only about them is deleted instead of rewritten", async () => {
    const report = await forget("forget", async () => JSON.stringify({ delete: true }));
    expect(report.episodesDeleted).toBe(2);
    expect(await h.memory.episode("2026-09-10-0900-nouva")).toBeNull();
    expect(await readTextFileIfExists(h.vault.person("gading"))).not.toContain("Looking for a gift.");
  });

  test("a model that cannot be reached still leaves nothing of the name", async () => {
    const report = await forget("forget", async () => null);
    expect(report.flagged).toEqual(["2026-09-10-0900-nouva"]);
    expect((await h.memory.episode("2026-09-10-0900-nouva"))?.episode.summary).not.toContain("Sam");
  });
});
