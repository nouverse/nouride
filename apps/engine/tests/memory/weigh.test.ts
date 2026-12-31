/** What two facts beside each other are called, and which words are kept of them (`modules/memory/weigh.ts`). */

import { describe, expect, test } from "bun:test";
import { parseVerdicts, weighPrompt, type NearPair } from "@/modules/memory/weigh.ts";

const KEPT = "Works at Acme as a designer.";
const TOLD = "Is a designer for Acme.";
const pair = (kept = KEPT, told = TOLD): NearPair => ({ about: "Gading", kept: { section: "Work", text: kept, day: "2026-09-20" }, told: { section: "Career", text: told, day: "2026-09-25" } });
const read = (answers: unknown, pairs = [pair()]) => parseVerdicts(JSON.stringify({ pairs: answers }), pairs);

describe("the model's answer", () => {
  test("is read by the numbers it gives, in whatever order, and a pair it leaves out has none", () => {
    const three = [pair("One.", "Two."), pair("Three.", "Four."), pair("Five.", "Six.")];
    expect(read([{ n: 3, is: "unclear" }, { n: "1", is: "apart" }], three)).toEqual([{ is: "apart" }, undefined, { is: "unclear" }]);
  });

  test("names the words to keep, or writes the sentence that joins the two", () => {
    expect(read([{ n: 1, is: "same", text: "KEPT" }])).toEqual([{ is: "same", text: KEPT }]);
    expect(read([{ n: 1, is: "same", text: "new" }])).toEqual([{ is: "same", text: TOLD }]);
    expect(read([{ n: 1, is: "same", text: " Works at Acme\nas a designer of screens. " }])).toEqual([{ is: "same", text: "Works at Acme as a designer of screens." }]);
    // What is over is never what holds from now on.
    expect(read([{ n: 1, is: "newer", text: "KEPT" }])).toEqual([{ is: "newer", text: TOLD }]);
  });

  test("with no words, too many, or words that are not English, keeps what was told", () => {
    for (const text of [undefined, "", 7, `Works at Acme ${"and at Globex ".repeat(40)}.`, "Dia bekerja di Acme sebagai desainer dan tinggal di Bandung."]) {
      expect(read([{ n: 1, is: "same", text }])).toEqual([{ is: "same", text: TOLD }]);
    }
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
