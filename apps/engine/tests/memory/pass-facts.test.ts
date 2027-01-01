/**
 * What becomes of a fact that comes near a kept one (`modules/memory/pass-facts.ts`): told again in other words it is
 * not kept twice, what has changed replaces what was, and two that cannot both be true both stay, in doubt, for a
 * person to say which. Only facts the same people read are ever put side by side, and where nothing is near the model
 * is asked nothing further.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readTextFileIfExists, writeTextFile } from "@nouride/runtime";
import { FAMILY, GADING_DM, SAM_DM, at, household, proposedIn, scripted, type Household } from "./fixture.ts";

let h: Household;

beforeEach(async () => {
  h = await household();
});

afterEach(() => h.close());

const BEFORE = "2026-09-20-0900-nouva";
const TONIGHT = "2026-09-25-1000-nouva";
const SHOWN_BESIDE = "The conversation the new facts came from";

type Said = Record<string, unknown>;

/** Lines of his profile, as the file has them before the night. */
async function kept(...lines: string[]): Promise<void> {
  await writeTextFile(h.vault.person("gading"), `---\ntype: person\nname: Gading\n---\n\n${lines.join("\n")}\n`);
  await h.memory.sync();
}
const fact = (text: string, readers = "{gading}", source = BEFORE) => `- ${text} ([[${source}]]) ${readers}`;

/** A model that files the evening's conversation so, and says this of each pair it is shown. */
const model = (filed: Said, pairs?: Said[]) => scripted([...(pairs ? [{ when: SHOWN_BESIDE, answer: { pairs } }] : []), { when: "## The conversation", answer: { summary: "Talked about work.", importance: 3, ...filed } }]);
const learned = (text: string, section = "Work", more: Said = {}) => ({ person: "gading", op: "add", section, text, ...more });

/** An evening's talk in his direct chat, filed. */
async function filed(answers: ReturnType<typeof model>, where: typeof GADING_DM = GADING_DM) {
  if (where.chatType === "group") h.group(where, "Something said in the evening.", at(10), { agentId: "nouva", text: "Noted." });
  else h.dm(where, "nouva", "Something said in the evening.", "Noted.", at(10));
  return await h.memory.pass(answers.ask);
}
const beside = (answers: ReturnType<typeof model>) => answers.asked.filter((ask) => ask.user.includes(SHOWN_BESIDE));
const profile = async () => ((await readTextFileIfExists(h.vault.person("gading"))) ?? "").split("\n").filter((line) => /^(#|-)/.test(line) && line !== "---");

const DESIGNER = "Works at Acme as a product designer.";
const BIKE = "Rides a red bike from the flea market.";

describe("a fact kept already, told in other words", () => {
  test("is not written again, under whatever heading it comes", async () => {
    await kept("## Work", fact(DESIGNER));
    const asked = model({ facts: [learned("Is a product designer for Acme.", "Career")] }, [{ n: 1, is: "same", text: "KEPT" }]);
    expect(await filed(asked)).toMatchObject({ applied: 0, dropped: 1 });
    expect(await profile()).toEqual(["## Work", fact(DESIGNER)]);
    // The two are shown with their headings and days, and whose they are.
    expect(beside(asked)).toHaveLength(1);
    expect(beside(asked)[0]!.user).toContain("1. About Gading\n   KEPT [Work] (2026-09-20) Works at Acme as a product designer.\n   NEW  [Career] (2026-09-25) Is a product designer for Acme.");
  });

  test("in the same words it is passed over, and nothing is asked about it", async () => {
    await kept("## Work", fact(DESIGNER));
    const asked = model({ facts: [learned("works at acme as a product designer", "Career")] }, [{ n: 1, is: "unclear" }]);
    expect(await filed(asked)).toMatchObject({ applied: 0, dropped: 1 });
    expect(asked.asked).toHaveLength(1);
    expect(await profile()).toEqual(["## Work", fact(DESIGNER)]);
  });

  test("with a detail the kept one lacks, the two become one line that names both conversations", async () => {
    await kept("## Work", fact(DESIGNER));
    const joined = "Works at Acme as a product designer, on the payments team.";
    await filed(model({ facts: [learned("Designs the payments product at Acme.")] }, [{ n: 1, is: "same", text: joined }]));
    expect(await profile()).toEqual(["## Work", `- ${joined} ([[${TONIGHT}]], [[${BEFORE}]]) {gading}`]);
  });

  test("said twice over in one evening, it is still one fact", async () => {
    await kept("## Work", fact(DESIGNER));
    const twice = [learned("Is a product designer for Acme."), learned("Acme employs him as a designer of its product.", "Career")];
    await filed(model({ facts: twice }, [{ n: 1, is: "same", text: "KEPT" }, { n: 2, is: "same", text: "NEW" }]));
    expect(await profile()).toEqual(["## Work", fact(DESIGNER)]);
  });
});

describe("a fact that takes a kept one's place", () => {
  test("replaces it without asking anybody, and the change is recorded with what it was", async () => {
    await kept("## Work", fact(DESIGNER), "- Speaks Dutch.");
    await filed(model({ facts: [learned("Works at Globex as a product designer now.")] }, [{ n: 1, is: "newer", text: "Works at Globex as a product designer." }]));
    expect(await profile()).toEqual(["## Work", `- Works at Globex as a product designer. ([[${TONIGHT}]], [[${BEFORE}]]) {gading}`, "- Speaks Dutch."]);
    expect(await h.memory.proposals()).toEqual([]);
    expect(h.memory.changes({ limit: 5 })).toMatchObject([{ change: "updated", previous: DESIGNER, cause: "pass" }]);
  });

  test("takes every kept one that is over with it", async () => {
    await kept("## Work", fact(DESIGNER), fact("Acme pays him as a senior product designer."));
    const asked = model({ facts: [learned("Left Acme and is no product designer any more.")] }, [{ n: 1, is: "newer", text: "NEW" }, { n: 2, is: "newer", text: "NEW" }]);
    await filed(asked);
    expect(await profile()).toEqual(["## Work", `- Left Acme and is no product designer any more. ([[${TONIGHT}]]) {gading}`]);
  });
});

describe("two facts that cannot both be true, and nothing says which is", () => {
  const BORN = "Was born on 3 March 1990.";
  const OTHER = "Was born on 13 March 1990.";
  const inDoubt = [{ n: 1, is: "unclear" }];

  test("both stay, each marked with the other, and are one question on the list", async () => {
    await kept("## Life", fact(BORN), fact("Grew up in Medan."));
    await filed(model({ facts: [learned(OTHER, "Life")] }, inDoubt));
    const lines = await profile();
    const mark = /\(in doubt ([0-9a-f]{4})\)/.exec(lines[1]!)?.[1];
    expect(lines).toEqual(["## Life", `- ${BORN} (in doubt ${mark}) ([[${BEFORE}]]) {gading}`, fact("Grew up in Medan."), `- ${OTHER} (in doubt ${mark}) ([[${TONIGHT}]]) {gading}`]);
    expect(await h.memory.proposals()).toMatchObject([{ why: "doubt", subject: "gading", facts: [{ text: BORN, day: "2026-09-20", episode: BEFORE }, { text: OTHER, day: "2026-09-25", episode: TONIGHT }] }]);
  });

  test("where every change is asked about, the new one waits as that question and nothing is marked yet", async () => {
    h.config.memory.facts = "ask";
    await kept("## Life", fact(BORN));
    await filed(model({ facts: [learned(OTHER, "Life")] }, inDoubt));
    expect(await profile()).toEqual(["## Life", fact(BORN)]);
    expect(await h.memory.proposals()).toMatchObject([{ why: "doubt", facts: [{ text: BORN }, { text: OTHER, waiting: "review" }] }]);
    // Let write at once again, the pass keeps it as it would have that night: both, in doubt.
    h.config.memory.facts = "auto";
    await h.memory.pass(model({}).ask);
    expect((await profile()).filter((line) => line.includes("(in doubt "))).toHaveLength(2);
  });

  test("shared knowledge waits in the same way, whoever told the kept one", async () => {
    await writeTextFile(h.vault.shared, `## House\n- The spare key is with the neighbour. ([[${BEFORE}]]) {sam}\n`);
    await h.memory.sync();
    await filed(model({ shared: [{ op: "add", section: "House", text: "The spare key is under the pot." }] }, inDoubt));
    expect(await h.memory.proposals()).toMatchObject([{ why: "doubt", subject: "shared", facts: [{ text: "The spare key is with the neighbour." }, { text: "The spare key is under the pot.", waiting: "shared" }] }]);
  });

  test("a rewrite of one of them is weighed against the other again, and may settle it", async () => {
    await kept("## Life", `- ${BORN} (in doubt 7f2a) ([[${BEFORE}]]) {gading}`, `- ${OTHER} (in doubt 7f2a) ([[${BEFORE}]]) {gading}`);
    const right = "Was born on 13 March 1990, by his passport.";
    const asked = model({ facts: [{ person: "gading", op: "update", n: 2, text: right }] }, [{ n: 1, is: "newer", text: "NEW" }]);
    await filed(asked);
    expect(asked.asked[0]!.user).toContain("(in doubt: disagrees with 2)");
    expect(beside(asked)[0]!.user).toContain(`KEPT [Life] (2026-09-20) ${BORN}`);
    expect(await profile()).toEqual(["## Life", `- ${right} ([[${TONIGHT}]]) {gading}`]);
  });

  test("a rewrite the model says nothing further of leaves the doubt as it was", async () => {
    await kept("## Life", `- ${BORN} (in doubt 7f2a) ([[${BEFORE}]]) {gading}`, `- ${OTHER} (in doubt 7f2a) ([[${BEFORE}]]) {gading}`);
    await filed(model({ facts: [{ person: "gading", op: "update", n: 2, text: "Was born on 13 March 1990 in Medan." }] }));
    expect((await profile()).filter((line) => line.includes("(in doubt "))).toHaveLength(2);
    expect(await h.memory.proposals()).toMatchObject([{ why: "doubt", facts: [{ text: BORN }, { text: "Was born on 13 March 1990 in Medan." }] }]);
  });
});

describe("a kept fact told again in nearly its own words", () => {
  const LAMP = "The porch light goes off at 22:00.";
  const LATER = "The porch light goes off at 23:00.";

  test("with one of them changed, it is weighed: replaced, or both in doubt, as the model says", async () => {
    await kept("## Home", fact(LAMP));
    const asked = model({ facts: [learned(LATER, "Home")] }, [{ n: 1, is: "newer", text: "NEW" }]);
    await filed(asked);
    expect(beside(asked)).toHaveLength(1);
    expect(await profile()).toEqual(["## Home", fact(LATER, "{gading}", TONIGHT)]);
  });

  test("where the model does not say, the newer telling replaces it, and only once", async () => {
    await kept("## Home", fact(LAMP));
    const twice = [learned(LATER, "Home"), learned("The porch light goes off at 21:00.", "Home")];
    await filed(model({ facts: twice }, []));
    expect(await profile()).toEqual(["## Home", fact(LATER, "{gading}", TONIGHT)]);

    // Where every change is asked about, one change to it waits and not two.
    h.config.memory.facts = "ask";
    await kept("## Home", fact(LAMP));
    h.dm(GADING_DM, "nouva", "And another.", "Noted.", at(15));
    await h.memory.pass(model({ facts: twice }, []).ask);
    expect(await proposedIn(h)).toMatchObject([{ operation: { op: "update", n: 1, text: LATER } }]);
  });

  test("with all of them and one more detail it replaces it, and nothing is asked", async () => {
    await kept("## Home", fact(LAMP));
    const asked = model({ facts: [learned("The porch light goes off at 22:00 on weekdays.", "Home"), learned(LAMP, "Lights")] });
    await filed(asked);
    expect(asked.asked).toHaveLength(1);
    expect(await profile()).toEqual(["## Home", fact("The porch light goes off at 22:00 on weekdays.", "{gading}", TONIGHT)]);
  });
});

describe("what is left alone", () => {
  test("two that can both be true stay two, unmarked, and nobody is asked", async () => {
    await kept("## Work", fact(DESIGNER));
    await filed(model({ facts: [learned("Teaches product design at Acme on Fridays.")] }, [{ n: 1, is: "apart" }]));
    expect(await profile()).toEqual(["## Work", fact(DESIGNER), fact("Teaches product design at Acme on Fridays.", "{gading}", TONIGHT)]);
    expect(await h.memory.proposals()).toEqual([]);
  });

  test("with nothing near, the model is asked no more than it was", async () => {
    await kept("## Work", fact(DESIGNER), "## Food", fact("Is allergic to peanuts."));
    const asked = model({ facts: [learned("Rides a folding bicycle to the station.", "Transport")] });
    await filed(asked);
    expect(asked.asked).toHaveLength(1);
    expect(await profile()).toContain(fact("Rides a folding bicycle to the station.", "{gading}", TONIGHT));
  });

  test("an answer that cannot be used, or none, leaves the new fact written as it was filed", async () => {
    for (const pairs of [[{ n: 7, is: "same", text: "KEPT" }], [{ n: 1, is: "perhaps" }], []]) {
      await kept("## Work", fact(DESIGNER));
      await filed(model({ facts: [learned("Leads the product designers of Acme.")] }, pairs));
      expect(await profile()).toEqual(["## Work", fact(DESIGNER), expect.stringContaining("- Leads the product designers of Acme.")]);
      h.close();
      h = await household();
    }
  });
});

describe("what is put to the model", () => {
  test("eight pairs at most, with every new fact's nearest among them", async () => {
    const about = (what: string, n: number) => fact(`Keeps ${what} number ${n} in the shed.`);
    const all = ["ladders", "lanterns", "hammocks", "kayaks"];
    await kept("## Things", ...all.flatMap((what) => [1, 2, 3].map((n) => about(what, n))));
    const people = all.slice(0, 3).map((what) => learned(`Sold the ${what} from the shed.`, "Things"));
    const asked = model({ facts: people }, []);
    await filed(asked);
    const pairs = beside(asked)[0]!.user.split("\n").filter((one) => one.startsWith("   KEPT"));
    expect(pairs).toHaveLength(8);
    // Every first before any second, so a cap that falls leaves out a third and never a whole fact.
    expect(pairs.slice(0, 3).map((one) => /Keeps (\w+)/.exec(one)![1])).toEqual(["ladders", "lanterns", "hammocks"]);
  });

  test("not a kept fact the same answer rewrites or drops: those words are going", async () => {
    await kept("## Work", fact(DESIGNER), fact("Leads the product designers at Acme."));
    const facts = [{ person: "gading", op: "update", n: 1, text: "Left his job in September." }, { person: "gading", op: "remove", n: 2 }, learned("Is a product designer at Globex.")];
    const asked = model({ facts }, [{ n: 1, is: "unclear" }]);
    await filed(asked);
    expect(beside(asked)).toEqual([]);
    expect(await profile()).toEqual(["## Work", fact("Left his job in September.", "{gading}", TONIGHT), fact("Is a product designer at Globex.", "{gading}", TONIGHT)]);
  });
});

describe("whose facts are put side by side", () => {
  const GROUP = "{gading, sam, in whatsapp:main:1203@g.us}";

  test("never two that other people read: not shown to the model, not marked, not replaced", async () => {
    await kept("## Work", fact(DESIGNER, GROUP), fact("Acme has him as its only designer.", "{gading, sam}"));
    const asked = model({ facts: [learned("Works at Globex as a product designer.")] }, [{ n: 1, is: "newer", text: "NEW" }, { n: 2, is: "unclear" }]);
    await filed(asked);
    expect(beside(asked)).toEqual([]);
    expect(await profile()).toEqual(["## Work", fact(DESIGNER, GROUP), fact("Acme has him as its only designer.", "{gading, sam}"), fact("Works at Globex as a product designer.", "{gading}", TONIGHT)]);
  });

  test("what was kept to direct chats is compared in one, and whatever comes of it is kept to them too", async () => {
    const CODE = "The front door code is 1111.";
    await kept("## Home", fact(CODE, "{gading, direct only}"));
    await filed(model({ facts: [learned("The way in is code 1111 at the door.", "House")] }, [{ n: 1, is: "same", text: "KEPT" }]));
    expect(await profile()).toEqual(["## Home", fact(CODE, "{gading, direct only}")]);

    h.dm(GADING_DM, "nouva", "And another.", "Noted.", at(15));
    await h.memory.pass(model({ facts: [learned("The front door has the code 2222.", "House")] }, [{ n: 1, is: "unclear" }]).ask);
    const lines = await profile();
    expect(lines.filter((line) => line.endsWith("{gading, direct only}") && line.includes("(in doubt "))).toHaveLength(2);
  });

  const DIRECT = "{gading, direct only}";
  const SAFE = [fact("Has a safe in the study."), fact("Has the code of the safe with the notary.", DIRECT)];
  const joined = "Has a safe in the study, and its code is with the notary.";
  const said = "Has a safe with a code in the study.";
  const rewrites: Said = { person: "gading", op: "update", n: 1, text: said };
  // The plain one is the nearer: its line is the one that is written over, and the other goes.
  const ALARM = [fact("The alarm in the house has the code 1234."), fact("The alarm has a second code, for the cellar.", DIRECT)];
  const now = "The alarm in the house has one code since May.";
  const TAKEN: [string, string[], Said, Said[], string][] = [
    ["its words", SAFE, rewrites, [{ n: 1, is: "same", text: joined }], joined],
    ["its words, as what is over", SAFE, rewrites, [{ n: 1, is: "newer", text: joined }], joined],
    ["its place", SAFE, rewrites, [{ n: 1, is: "newer", text: "NEW" }], said],
    ["its place and another's", ALARM, learned(now, "Home"), [1, 2].map((n) => ({ n, is: "newer", text: "NEW" })), now],
  ];
  for (const [what, lines, told, pairs, words] of TAKEN) {
    test(`so is a fact that takes ${what}, and the question about it`, async () => {
      for (const facts of ["auto", "ask"] as const) {
        h.close();
        h = await household();
        h.config.memory.facts = facts;
        await kept("## Home", ...lines);
        const asked = model({ facts: [told] }, pairs);
        await filed(asked);
        if (lines === ALARM) expect(beside(asked)[0]!.user).toContain(`1. About Gading\n   KEPT [Home] (2026-09-20) The alarm in the house has the code 1234.`);
        const waits = (await proposedIn(h)).find(({ operation }) => operation.op === "update");
        if (facts === "ask") {
          expect(waits).toMatchObject({ operation: { n: 1, text: words }, provenance: { readers: { people: ["gading"], direct: true } } });
          for (const one of await proposedIn(h)) await h.memory.approve(one.id);
        }
        const now = await profile();
        expect([now.length, now[1]]).toEqual([2, expect.stringContaining(`- ${words} (`)]);
        expect(now[1]).toEndWith(` ${DIRECT}`);
      }
    });
  }

  describe("no word of one reaches a line a group reads by way of another pair of the same question", () => {
    const PLAIN = "Sees a doctor at Siloam every month.";
    const SECRET = fact("Sees a doctor at Siloam for his HIV treatment.", DIRECT);
    const told = "Sees a doctor at Siloam every two months.";
    const mixed = "Sees a doctor at Siloam every two months for his HIV treatment.";
    for (const facts of ["auto", "ask"] as const) {
      for (const [called, other] of [["the same", { is: "same", text: mixed }], ["two facts", { is: "apart" }], ["nothing", {}]] as const) {
        test(`written ${facts === "auto" ? "at once" : "once asked"}, the other called ${called}`, async () => {
          h.config.memory.facts = facts;
          await kept("## Health", fact(PLAIN), SECRET);
          const asked = model({ facts: [learned(told, "Health")] }, [{ n: 1, is: "same", text: mixed }, { n: 2, ...other }]);
          await filed(asked);
          expect(beside(asked)[0]!.user).toContain("HIV treatment");
          for (const one of await proposedIn(h)) await h.memory.approve(one.id);
          const lines = await profile();
          expect(lines.filter((line) => line.includes("HIV") && !line.endsWith(DIRECT))).toEqual([]);
          expect(lines).toContain(SECRET);
          expect(lines.find((line) => line.includes("every two months"))).toBe(fact(told, "{gading}", TONIGHT));
        });
      }
    }

    test("nor by one of another new fact", async () => {
      await kept("## Health", fact("Has a red bike."), SECRET);
      const asked = model({ facts: [learned(BIKE, "Sport"), learned("Goes to Siloam for the HIV treatment on Fridays.", "Health")] }, [{ n: 1, is: "same", text: "Rides a red bike from the flea market to Siloam for his HIV treatment." }]);
      await filed(asked);
      expect(beside(asked)[0]!.user).toContain("HIV treatment");
      expect((await profile())[1]).toBe(fact(BIKE, "{gading}", TONIGHT));
    });
  });

  test("nor does one of a person's own reach what is shared", async () => {
    h.config.memory.proposeShared = true;
    await kept("## Home", fact("The safe in the study has the code 1234."));
    await writeTextFile(h.vault.shared, `## House\n- There is a safe in the study. ([[${BEFORE}]]) {sam}\n`);
    await h.memory.sync();
    const mixed = "There is a safe in the study behind the atlas, and its code is 1234.";
    const asked = model({ facts: [learned("Opened the safe with 1234 for his mother in May.", "Home")], shared: [{ op: "add", section: "House", text: "The safe in the study is behind the atlas." }] }, [1, 2].map((n) => ({ n, is: "same", text: mixed })));
    await filed(asked);
    for (const about of ["About Gading", "About everyone here (shared)"]) expect(beside(asked)[0]!.user).toContain(about);
    expect((await proposedIn(h)).filter((one) => one.subject === "shared").map((one) => one.operation)).toEqual([{ op: "update", n: 1, text: "The safe in the study is behind the atlas." }]);
  });

  test("in a group it is not: what is kept to direct chats is never shown beside what a group says", async () => {
    await kept("## Home", fact("The front door code is 1111.", "{gading, direct only}"), fact("The front door is painted red.", "{gading}"));
    const asked = model({ facts: [learned("The front door code is 2222.", "Home")] }, [{ n: 1, is: "newer", text: "NEW" }]);
    await filed(asked, FAMILY);
    expect(beside(asked)).toEqual([]);
    expect(asked.asked[0]!.user).not.toContain("1111");
  });

  test("somebody else's fact is not compared, however alike", async () => {
    await writeTextFile(h.vault.person("sam"), `## Work\n- Works at Acme as a product designer. ([[${BEFORE}]]) {sam}\n`);
    await h.memory.sync();
    const asked = model({ facts: [learned("Works at Globex as a product designer.")] }, [{ n: 1, is: "unclear" }]);
    await filed(asked);
    expect(beside(asked)).toEqual([]);
    expect(await readTextFileIfExists(h.vault.person("sam"))).not.toContain("in doubt");
  });

  test("a fact other people read as well, rewritten by its number, is rewritten and not added", async () => {
    await kept("## Work", fact(DESIGNER, GROUP));
    await filed(model({ facts: [{ person: "gading", op: "update", n: 1, text: "Works at Globex as a product designer." }] }));
    expect(await profile()).toEqual(["## Work", fact("Works at Globex as a product designer.", "{gading}", TONIGHT)]);
  });
});

describe("how a kept fact is found near", () => {
  /** One axis for each subject, so what is about one thing is close and what is about another is not. */
  const AXES = [/designer|draws screens/i, /door/i, /peanut|nuts/i];
  const embed = (texts: string[]) =>
    texts.map((text) => {
      const vector = [0.1, 0.1, 0.1, 0.1];
      vector[Math.max(0, AXES.findIndex((axis) => axis.test(text)))] = AXES.some((axis) => axis.test(text)) ? 1 : 0.1;
      if (!AXES.some((axis) => axis.test(text))) vector[3] = 1;
      return vector;
    });

  test("by meaning where search by meaning is on, with no word in common", async () => {
    h.close();
    h = await household({ embed });
    await kept("## Work", fact(DESIGNER), "## Food", fact("Gets a rash from peanuts."));
    const asked = model({ facts: [learned("Draws screens for a living.", "Career")] }, [{ n: 1, is: "same", text: "KEPT" }]);
    await filed(asked);
    expect(beside(asked)[0]!.user).toContain(`KEPT [Work] (2026-09-20) ${DESIGNER}`);
    expect(beside(asked)[0]!.user).not.toContain("peanuts");
    expect(await profile()).toEqual(["## Work", fact(DESIGNER), "## Food", fact("Gets a rash from peanuts.")]);
  });

  test("by the kept fact the filing model names as closest where it is off", async () => {
    await kept("## Work", fact(DESIGNER));
    const said = learned("Draws screens for a living.", "Career");
    const unnamed = model({ facts: [said] }, [{ n: 1, is: "same", text: "KEPT" }]);
    await filed(unnamed);
    expect(beside(unnamed)).toEqual([]);

    await kept("## Work", fact(DESIGNER));
    h.dm(GADING_DM, "nouva", "And another.", "Noted.", at(15));
    const named = model({ facts: [{ ...said, closest: 1 }] }, [{ n: 1, is: "same", text: "KEPT" }]);
    await h.memory.pass(named.ask);
    expect(beside(named)).toHaveLength(1);
    expect(await profile()).toEqual(["## Work", fact(DESIGNER)]);
  });

  test("a change that waits on a kept fact is what the new one is weighed against", async () => {
    h.config.memory.facts = "ask";
    await kept("## Work", fact(DESIGNER));
    await filed(model({ facts: [{ person: "gading", op: "update", n: 1, text: "Works at Globex as a product designer." }] }));
    h.dm(GADING_DM, "nouva", "And another.", "Noted.", at(15));
    const asked = model({ facts: [learned("Is one of the product designers of Globex.")] }, [{ n: 1, is: "same", text: "KEPT" }]);
    await h.memory.pass(asked.ask);
    expect(beside(asked)[0]!.user).toContain("KEPT [Work] (2026-09-20) Works at Globex as a product designer.");
    expect(await proposedIn(h)).toMatchObject([{ operation: { op: "update", text: "Works at Globex as a product designer." } }]);
  });
});

describe("a line that takes up the words of a change still waiting", () => {
  const DIRECT = "{gading, direct only}";
  const update = (n: number, text: string) => ({ person: "gading", op: "update", n, text });
  const CHANGED = "Has a safe in the study, behind the atlas.";
  const JOINED = "Has an old atlas on the wall, and behind the atlas a safe in the study.";

  /** Two evenings: a change to the first fact waits from the one, and the next rewrites the second with the words it is read in. */
  async function twoEvenings(first: ReturnType<typeof model>, readAs = CHANGED, ...more: string[]) {
    h.config.memory.facts = "ask";
    await kept("## Home", fact("Has a safe in the study."), fact("Has an atlas on the wall."), ...more);
    await filed(first);
    h.dm(GADING_DM, "nouva", "And another.", "Noted.", at(15));
    const second = model({ facts: [update(2, "Has an old atlas on the wall in the study.")] }, [{ n: 1, is: "same", text: JOINED }]);
    await h.memory.pass(second.ask);
    expect(beside(second)[0]!.user).toContain(`KEPT [Home] (2026-09-20) ${readAs}`);
    return (await proposedIn(h)).find((one) => one.operation.op === "update" && one.operation.text === JOINED)!;
  }

  test("goes with the conversation that change came from, waiting or said yes to", async () => {
    const waits = await twoEvenings(model({ facts: [update(1, CHANGED)] }));
    expect(waits.provenance.older).toContain(TONIGHT);
    await h.memory.approve(waits.id);
    expect((await profile()).find((line) => line.includes(JOINED))).toContain(`[[${TONIGHT}]]`);
    expect(await h.memory.undecide(waits.id)).toEqual({ subject: "gading" });

    await h.memory.deleteEpisode(TONIGHT);
    expect(JSON.stringify(await h.memory.proposals())).not.toContain("behind the atlas");
  });

  test("not with one that only asks to drop the fact: none of its words are in the line", async () => {
    const waits = await twoEvenings(model({ facts: [{ person: "gading", op: "remove", n: 1 }] }), "Has a safe in the study.");
    expect(waits.provenance.older).toEqual([BEFORE]);
  });

  test("gives none of them to another line of the same question where that change is kept to direct chats", async () => {
    h.config.memory.facts = "ask";
    const plain = [fact("Has a safe in the study."), fact("Has a red bike.")];
    await kept("## Home", ...plain, fact("The safe is behind the atlas.", DIRECT));
    await filed(model({ facts: [update(1, "Has a safe in the study with a code.")] }, [{ n: 1, is: "same", text: CHANGED }]));
    // The one that said so first is gone from the file, and the next evening rewrites the change.
    await kept("## Home", ...plain, fact("Has a desk in the study."));
    h.dm(GADING_DM, "nouva", "And another.", "Noted.", at(15));
    const second = model({ facts: [update(1, "Has a safe in the study, behind the atlas on the desk."), learned(BIKE, "Sport")] }, [{ n: 2, is: "same", text: "Rides a red bike from the flea market, and has a safe behind the atlas." }]);
    await h.memory.pass(second.ask);
    expect(beside(second)[0]!.user).toContain(`2. About Gading\n   KEPT [Home] (2026-09-20) Has a red bike.\n   NEW  [Sport] (2026-09-25) ${BIKE}`);
    const waits = (await proposedIn(h)).flatMap(({ operation, provenance }) => ("text" in operation ? [[operation.text, provenance.readers.direct === true]] : []));
    expect(waits.sort()).toEqual([["Has a safe in the study, behind the atlas on the desk.", true], [BIKE, false]]);
  });

  test("is kept to direct chats where that change is", async () => {
    const behind = fact("The safe is behind the atlas.", DIRECT);
    const waits = await twoEvenings(model({ facts: [update(1, "Has a safe in the study with a code.")] }, [{ n: 1, is: "same", text: CHANGED }]), CHANGED, behind);
    expect(waits.provenance.readers).toEqual({ people: ["gading"], direct: true });
    await h.memory.approve(waits.id);
    expect((await profile()).find((line) => line.includes(JOINED))).toEndWith(` ${DIRECT}`);
  });
});

describe("a plan that comes up again", () => {
  const PIANO = "Wants to learn the piano.";
  const still = { facts: [{ person: "gading", op: "still", n: 1 }] };

  test("is marked with the day, and nothing is recorded as changed", async () => {
    await kept("## Plans", fact(PIANO));
    await filed(model(still));
    expect(await profile()).toEqual(["## Plans", `- ${PIANO} (still true on 2026-09-25) ([[${BEFORE}]]) {gading}`]);
    expect(h.memory.changes({ limit: 5 })).toEqual([]);
  });

  test.each([
    ["its own words", "wants to learn the piano", undefined],
    ["other words", "Would love to play the piano.", [{ n: 1, is: "same", text: "KEPT" }]],
  ])("told in %s as if it were new, it was heard of that day", async (_, text, pairs) => {
    await kept("## Plans", fact(PIANO));
    expect(await filed(model({ facts: [learned(text, "Plans")] }, pairs))).toMatchObject({ applied: 0, dropped: 1 });
    expect(await profile()).toEqual(["## Plans", `- ${PIANO} (still true on 2026-09-25) ([[${BEFORE}]]) {gading}`]);
  });

  test("not where its line says as much already: learned that very day, or dated to one ahead", async () => {
    const lines = ["## Plans", fact(PIANO, "{gading}", "2026-09-25-0800-nouva"), fact("Goes to the dentist (on 2026-10-03).")];
    await kept(...lines);
    expect(await filed(model({ facts: [learned("wants to learn the piano", "Plans"), { person: "gading", op: "still", n: 1 }, { person: "gading", op: "still", n: 2 }] }))).toMatchObject({ applied: 0 });
    expect(await profile()).toEqual(lines);
  });

  test("not by a number the model was not shown, though that person's facts were read for something else", async () => {
    const sailing = fact("Wants to learn to sail.");
    await writeTextFile(h.vault.person("sam"), `---\ntype: person\nname: Sam\n---\n\n## Plans\n\n${sailing}\n`);
    await h.memory.sync();
    expect(await filed(model({ facts: [{ person: "sam", op: "add", section: "Work", text: "Runs a bakery." }, { person: "sam", op: "still", n: 1 }] }))).toMatchObject({ applied: 1 });
    expect(await readTextFileIfExists(h.vault.person("sam"))).toContain(`\n${sailing}\n`);
  });

  test("not for somebody the pass is not to learn about", async () => {
    await kept("## Plans", fact(PIANO));
    h.config.memory.facts = "off";
    await filed(model(still));
    expect(await profile()).toEqual(["## Plans", fact(PIANO)]);
  });

  test("not on an app's word, nor by a number that is no open plan", async () => {
    await kept("## Work", fact(DESIGNER), "## Plans", fact("Goes to Bali (until 2026-12-24)."));
    await filed(model({ facts: [{ person: "gading", op: "still", n: 1 }, { person: "gading", op: "still", n: 2 }, { person: "sam", op: "still", n: 1 }] }));
    expect(await profile()).toEqual(["## Work", fact(DESIGNER), "## Plans", fact("Goes to Bali (until 2026-12-24).")]);

    await kept("## Plans", fact(PIANO));
    const turns = [{ role: "user" as const, text: "Still the piano." }, { role: "assistant" as const, text: "Noted." }];
    expect(await h.memory.saveConversation({ person: "gading", agentId: "nouva", label: "laptop", session: "one", turns })).toMatchObject({ saved: [expect.any(String)] });
    const asked = model(still);
    await h.memory.pass(asked.ask);
    expect(asked.asked).toHaveLength(1);
    expect(asked.asked[0]!.user).toContain(PIANO);
    expect(await profile()).toEqual(["## Plans", fact(PIANO)]);
  });
});

test("a person who does not take part is compared with what this chat may read of them", async () => {
  await kept("## Work", fact(DESIGNER, "{sam}"));
  const asked = model({ facts: [learned("Is a product designer for Acme.")] }, [{ n: 1, is: "same", text: "KEPT" }]);
  h.dm(SAM_DM, "nix", "Gading masih di Acme.", "Noted.", at(10));
  await h.memory.pass(asked.ask);
  expect(beside(asked)).toHaveLength(1);
  expect(await profile()).toEqual(["## Work", fact(DESIGNER, "{sam}")]);
});
