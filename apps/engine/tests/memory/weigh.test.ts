/** What two facts beside each other are called, and which words are kept of them (`modules/memory/weigh.ts`). */

import { describe, expect, test } from "bun:test";
import { parseVerdicts, weighPrompt, type NearPair } from "@/modules/memory/weigh.ts";

const KEPT = "Works at Acme as a designer.";
const TOLD = "Is a designer for Acme.";
const pair = (kept = KEPT, told = TOLD): NearPair => ({ about: "Gading", kept: { section: "Work", text: kept, day: "2026-09-20" }, told: { section: "Career", text: told, day: "2026-09-25" }, ownWords: true });
const read = (answers: unknown, pairs = [pair()]) => parseVerdicts(JSON.stringify({ pairs: answers }), pairs);

describe("the model's answer", () => {
  test("is read by the numbers it gives, in whatever order, and a pair it leaves out has none", () => {
    const three = [pair("One.", "Two."), pair("Three.", "Four."), pair("Five.", "Six.")];
    expect(read([{ n: 3, is: "unclear" }, { n: "1", is: "apart" }], three)).toEqual([{ is: "apart" }, undefined, { is: "unclear" }]);
  });

  test("names the words to keep, or writes the sentence that joins the two", () => {
    expect(read([{ n: 1, is: "same", text: "KEPT" }])).toEqual([{ is: "same", text: KEPT }]);
    const again = "Works as a designer for Acme.";
    expect(read([{ n: 1, is: "same", text: "new" }], [pair(KEPT, again)])).toEqual([{ is: "same", text: again }]);
    expect(read([{ n: 1, is: "same", text: " Works at Acme\nas a designer of screens. " }])).toEqual([{ is: "same", text: "Works at Acme as a designer of screens." }]);
    // What is over is never what holds from now on.
    expect(read([{ n: 1, is: "newer", text: "KEPT" }])).toEqual([{ is: "newer", text: TOLD }]);
  });

  test("with no words, too many, or words that are not English, keeps what was told, or of two alike the one there was", () => {
    for (const text of [undefined, "", 7, `Works at Acme ${"and at Globex ".repeat(40)}.`, "Dia bekerja di Acme sebagai desainer dan tinggal di Bandung."]) {
      expect(read([{ n: 1, is: "newer", text }])).toEqual([{ is: "newer", text: TOLD }]);
      expect(read([{ n: 1, is: "same", text }])).toEqual([{ is: "same", text: KEPT }]);
      expect(read([{ n: 1, is: "same", text }], [pair(TOLD, KEPT)])).toEqual([{ is: "same", text: TOLD }]);
    }
  });

  test("that calls two the same loses nothing that only the fuller one says", () => {
    const part = "Allergic to peanuts since childhood.";
    for (const full of ["Allergic to peanuts, shellfish and penicillin.", "Allergic to peanuts and carries an EpiPen."]) {
      for (const text of [undefined, "NEW", "Has allergies."]) expect(read([{ n: 1, is: "same", text }], [pair(full, part)])).toEqual([{ is: "same", text: full }]);
    }
    // The same the other way round: a new one that says more is not dropped for a kept one that says a part of it.
    const left = "Left Acme in May 2026 and does freelance design for Globex.";
    expect(read([{ n: 1, is: "same", text: "KEPT" }], [pair("Does freelance design for Globex.", left)])).toEqual([{ is: "same", text: left }]);
    expect(read([{ n: 1, is: "same", text: "KEPT" }], [pair("There is a safe in the study.", "The safe in the study is behind the atlas.")])).toEqual([{ is: "same", text: "The safe in the study is behind the atlas." }]);
    // A name or a number alone is worth it.
    for (const [kept, told] of [["Works at Acme.", "Has a job in an office."], ["Pays 4 million for the rent.", "Pays rent by the month."]] as const) expect(read([{ n: 1, is: "same", text: "NEW" }], [pair(kept, told)])).toEqual([{ is: "same", text: kept }]);
    // A sentence with what both say stands. Of two that share no word it is the kept one: it was told in others.
    const both = "Allergic to peanuts since childhood, and to shellfish and penicillin.";
    expect(read([{ n: 1, is: "same", text: both }], [pair("Allergic to peanuts, shellfish and penicillin.", part)])).toEqual([{ is: "same", text: both }]);
    expect(read([{ n: 1, is: "same", text: "NEW" }], [pair("Draws screens for a living.", "Is a product designer by profession.")])).toEqual([{ is: "same", text: "Draws screens for a living." }]);
    // Another way of saying it is no detail: the kept one stands as it is.
    expect(read([{ n: 1, is: "same", text: "KEPT" }], [pair("Wants to learn the piano.", "Would love to play the piano.")])).toEqual([{ is: "same", text: "Wants to learn the piano." }]);
    for (const [kept, told] of [["Maintains the family's photo backup server.", "Looks after the server that backs up the family photos."], ["Speaks Indonesian and English, and a little Japanese.", "Knows some Japanese besides Indonesian and English."]] as const)
      expect(read([{ n: 1, is: "same", text: "KEPT" }], [pair(kept, told)])).toEqual([{ is: "same", text: kept }]);
  });

  test("that calls two the same loses not one word of the kept one: it may be the medicine", () => {
    const lost = (kept: string, told: string, text: string) => read([{ n: 1, is: "same", text }], [pair(kept, told)])[0];
    for (const [kept, told] of [
      ["Allergic to peanuts and penicillin.", "Allergic to peanuts since childhood."],
      ["Takes warfarin and metformin daily.", "Takes metformin daily."],
      ["Takes metformin daily.", "Takes metformin with breakfast."],
      ["Is a strict vegetarian.", "Is a vegetarian."],
      ["Takes metformin before breakfast.", "Takes metformin with breakfast."],
      // Words that are in every other fact, and that this one turns on.
      ["May have coeliac disease.", "Has coeliac disease."],
      ["Wants a dog named Bruno.", "Has a dog named Bruno."],
      ["Lives in Bandung.", "Works in Bandung."],
      ["Sees one doctor every Monday.", "Sees a doctor on Mondays."],
      ["Should avoid some cheeses.", "Avoids cheeses."],
    ] as const) {
      for (const text of ["NEW", told, `He is known to be so: ${told}`]) expect(lost(kept, told, text)).toEqual({ is: "same", text: kept });
    }
    // A number is one written out too, and a full hour the same as its number.
    expect(lost("Sees a doctor every month.", "Sees a doctor every two months.", "KEPT")).toEqual({ is: "same", text: "Sees a doctor every two months." });
    expect(lost("Runs at 5 in the morning.", "Goes for a run every day at 05:00.", "NEW")).toEqual({ is: "same", text: "Runs at 5 in the morning." });
    expect(lost("Has two cats.", "Has 2 cats, Miko and Luna.", "NEW")).toEqual({ is: "same", text: "Has 2 cats, Miko and Luna." });
    // A word with another ending is the same word.
    expect(lost("Is called about the bakeries on Mondays.", "The calls about the bakery come on Monday.", "NEW")).toEqual({ is: "same", text: "The calls about the bakery come on Monday." });
  });

  test("that calls two the same where one says no to what the other says leaves both", () => {
    for (const [one, other] of [["Does not eat pork.", "Eats pork."], ["Cannot swim.", "Swims."], ["Wants no calls after nine.", "Wants to be called after nine."], ["Used to live in Bandung.", "Lives in Bandung."], ["Moved from Bandung to Jakarta.", "Moved from Jakarta to Bandung."]] as const) {
      for (const [kept, told] of [[one, other], [other, one]] as const) for (const text of ["KEPT", "NEW"]) expect(read([{ n: 1, is: "same", text }], [pair(kept, told)])).toEqual([{ is: "apart" }]);
    }
    // Not where the "not" is about something the other does not speak of, or ends before what it does.
    const fish = "Does not eat pork but eats fish.";
    expect(read([{ n: 1, is: "same", text: "KEPT" }], [pair(fish, "Eats fish.")])).toEqual([{ is: "same", text: fish }]);
    // The same way in another order, and a place that is gone to and come from.
    for (const [kept, told] of [["Moved from Bandung to Jakarta.", "Moved to Jakarta from Bandung."], ["Drives from home to work, then from work to the gym.", "Drives from work to the gym."]] as const) expect(read([{ n: 1, is: "same", text: "KEPT" }], [pair(kept, told)])).toEqual([{ is: "same", text: kept }]);
    const both = "Vegetarian, and does not eat fish either.";
    expect(read([{ n: 1, is: "same", text: both }], [pair("Vegetarian.", "Does not eat meat or fish.")])).toEqual([{ is: "same", text: both }]);
  });

  test("in a sentence of its own is not taken where that is not for it to write", () => {
    const asked = (kept: string, told: string) => ({ ...pair(kept, told), ownWords: false });
    const text = "Works at Acme as a designer of screens.";
    expect(read([{ n: 1, is: "same", text }], [asked(KEPT, TOLD)])).toEqual([{ is: "same", text: KEPT }]);
    expect(read([{ n: 1, is: "same", text: "NEW" }], [asked(KEPT, "Works at Acme as a senior designer.")])).toEqual([{ is: "same", text: "Works at Acme as a senior designer." }]);
    expect(read([{ n: 1, is: "newer", text }], [asked("Works at Globex.", KEPT)])).toEqual([{ is: "newer", text: KEPT }]);
  });

  test("that calls two the same though each says much of its own leaves both", () => {
    const two = pair("Runs ten kilometres along the river before work on weekdays.", "Runs a bakery with his sister in Bandung since 2019.");
    for (const text of [undefined, "KEPT", "Runs."]) expect(read([{ n: 1, is: "same", text }], [two])).toEqual([{ is: "apart" }]);
  });

  test("that takes a kept fact's place with only a part of the new one keeps all that was told", () => {
    const told = "Plans a move to Bandung in June, a second dog in autumn, and Japanese lessons with Sinta every Tuesday.";
    const both = pair("Will stay in Jakarta for good.", told);
    expect(read([{ n: 1, is: "newer", text: "Plans a move from Jakarta to Bandung in June." }], [both])).toEqual([{ is: "newer", text: told }]);
    const joined = "Plans a move from Jakarta to Bandung in June, a second dog in autumn, and Japanese lessons with Sinta.";
    expect(read([{ n: 1, is: "newer", text: joined }], [both])).toEqual([{ is: "newer", text: joined }]);
    // One thing told twice may be put in words that are neither's.
    expect(read([{ n: 1, is: "same", text: "Never eats meat or fish." }], [pair("Does not eat meat or fish.", "Is a strict vegetarian.")])).toEqual([{ is: "same", text: "Never eats meat or fish." }]);
  });

  test("that names no pair, another word, or one pair twice, says nothing more than its first usable line", () => {
    for (const answers of [[{ n: 2, is: "same" }], [{ n: 0, is: "unclear" }], [{ n: 1, is: "contradiction" }], [{ is: "unclear" }], ["unclear"], [null], "unclear", undefined]) expect(read(answers)).toEqual([undefined]);
    expect(read([{ n: 1, is: "apart" }, { n: 1, is: "unclear" }])).toEqual([{ is: "apart" }]);
    for (const answer of [null, "", "They are the same.", "{"]) expect(parseVerdicts(answer, [pair()])).toEqual([undefined]);
  });
});

test("the question shows whose each pair is, both headings and days, and what the talk was about", () => {
  const { system, user } = weighPrompt({ today: "2026-09-25", summary: "Gading changed jobs.", pairs: [pair(), { ...pair("The bins go out on Monday.", "The bins go out on Tuesday."), about: "everyone here (shared)" }] });
  expect(user).toBe(
    [
      "Today: 2026-09-25. The conversation the new facts came from: Gading changed jobs.",
      "",
      `1. About Gading\n   KEPT [Work] (2026-09-20) ${KEPT}\n   NEW  [Career] (2026-09-25) ${TOLD}`,
      "2. About everyone here (shared)\n   KEPT [Work] (2026-09-20) The bins go out on Monday.\n   NEW  [Career] (2026-09-25) The bins go out on Tuesday.",
    ].join("\n"),
  );
  // Both may be true is looked at first, and that one of the two is wrong last: each mark is a question to a person.
  const order = ["- apart:", "- same:", "- newer:", "- unclear:"].map((word) => system.indexOf(word));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order[0]).toBeGreaterThan(0);
});
