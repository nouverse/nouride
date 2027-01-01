/** What a fact's line says after its words: in doubt with another, still true on a day — `fact-marks.ts`, `profile.ts`. */

import { describe, expect, test } from "bun:test";
import { inDoubtWith, readMarks } from "@/modules/memory/fact-marks.ts";
import { applyFacts, factsOf, rewriteFacts, withoutLoneMarks } from "@/modules/memory/profile.ts";

const GADING = { readers: { people: ["gading"] } };
const GROUP = { readers: { people: ["gading", "sam"], chat: "telegram:nouva:-1001" } };

/** Two facts one person told in their direct chat, under one heading. */
const JOBS = "## Work\n- Works at Acme as a designer. ([[2026-09-20-1405-nix]]) {gading}\n- Speaks Dutch. ([[2026-09-21-0900-nix]]) {gading}\n";
const doubted = (body = JOBS, against = 1, from = GADING, subject = "gading") =>
  applyFacts(body, [{ op: "add", section: "Work", text: "Works at Globex as a designer.", against }], { source: "2026-10-02-0910-nix", ...from }, subject).body;

describe("a line's marks", () => {
  test("two facts that disagree both stay, each with the mark the other has, and neither's words change", () => {
    const [acme, dutch, globex] = factsOf(doubted());
    expect([acme!.text, dutch!.text, globex!.text]).toEqual(["Works at Acme as a designer.", "Speaks Dutch.", "Works at Globex as a designer."]);
    expect(acme!.doubts).toHaveLength(1);
    expect(globex!.doubts).toEqual(acme!.doubts!);
    expect(dutch!.doubts).toBeUndefined();
    expect(doubted()).toMatch(/^- Works at Acme as a designer\. \(in doubt ([0-9a-f]{4})\) \(\[\[2026-09-20-1405-nix\]\]\) \{gading\}$/m);
    expect(inDoubtWith("gading", acme!, factsOf(doubted())).map((fact) => fact.text)).toEqual(["Works at Globex as a designer."]);
  });

  test("a fact may be in doubt with two others, by a mark for each", () => {
    const facts = factsOf(applyFacts(doubted(), [{ op: "add", section: "Work", text: "Works at Initech.", against: 1 }], GADING, "gading").body);
    expect(facts[0]!.doubts).toHaveLength(2);
    expect(new Set(facts[0]!.doubts).size).toBe(2);
    expect(inDoubtWith("gading", facts[0]!, facts).map((fact) => fact.text)).toEqual(["Works at Globex as a designer.", "Works at Initech."]);
    expect(inDoubtWith("gading", facts[3]!, facts).map((fact) => fact.text)).toEqual(["Works at Acme as a designer."]);
  });

  test("facts read by other people are never marked with each other, and a mark written by hand between them says nothing", () => {
    expect(doubted(JOBS, 1, GROUP)).not.toContain("in doubt");
    const byHand = factsOf("## Work\n- Works at Acme. (in doubt 7f2a) {gading}\n- Works at Globex. (in doubt 7f2a) {gading, sam, in telegram:nouva:-1001}\n- Works at Initech. (in doubt 7f2a)\n- Works at Umbrella. (in doubt 7f2a) {gading, direct only}\n");
    for (const fact of byHand) expect(inDoubtWith("gading", fact, byHand)).toEqual([]);
  });

  test("what everyone reads is compared whoever told it", () => {
    const facts = factsOf(doubted("## House\n- Guests leave their shoes on. ([[2026-09-20-1405-nix]]) {sam}\n", 1, GADING, "shared"));
    expect(inDoubtWith("shared", facts[0]!, facts)).toHaveLength(1);
  });

  test("a fact the same batch rewrites or drops is not what was disagreed with", () => {
    for (const operation of [{ op: "remove", n: 1 }, { op: "update", n: 1, text: "Left Acme in September." }] as const) {
      expect(applyFacts(JOBS, [{ op: "add", section: "Work", text: "Works at Globex.", against: 1 }, operation], GADING, "gading").body).not.toContain("in doubt");
    }
  });

  test("words written over a fact in doubt have none of its marks, and what an update disagrees with is marked", () => {
    const settled = applyFacts(doubted(), [{ op: "update", n: 1, text: "Worked at Acme until August." }], GADING, "gading").body;
    expect(factsOf(settled)[0]!.doubts).toBeUndefined();
    const other = factsOf(applyFacts(JOBS, [{ op: "update", n: 2, text: "Has never worked as a designer.", against: 1 }], GADING, "gading").body);
    expect(inDoubtWith("gading", other[1]!, other).map((fact) => fact.text)).toEqual(["Works at Acme as a designer."]);
  });

  test("a mark whose other fact is gone, or is read by others now, is taken off; one that still has it stays", () => {
    const text = `---\ntype: person\nname: Gading\n---\n\n${doubted()}`;
    const gone = withoutLoneMarks("gading", text.replace(/^- Works at Globex.*\n/m, ""));
    expect(gone).toContain("- Works at Acme as a designer. ([[2026-09-20-1405-nix]]) {gading}\n");
    expect(withoutLoneMarks("gading", text.replace(/(Globex.*)\{gading\}/, "$1{gading, direct only}"))).not.toContain("in doubt");
    expect(withoutLoneMarks("gading", text)).toBe(text);
    const three = applyFacts(doubted(), [{ op: "add", section: "Work", text: "Works at Initech.", against: 1 }], GADING, "gading").body;
    const left = factsOf(withoutLoneMarks("gading", three.replace(/^- Works at Globex.*\n/m, "")));
    expect(left[0]!.doubts).toEqual(left[2]!.doubts!);
  });

  test("the day a plan was last found still true is read back, beside a doubt, and through a rewrite of the line", () => {
    const body = "## Plans\n- Wants to learn the piano. (still true on 2026-12-31) (in doubt 7f2a) ([[2026-08-01-0900-nix]]) {gading}\n";
    const [piano] = factsOf(body);
    expect(piano).toEqual({ n: 1, section: "Plans", text: "Wants to learn the piano.", still: "2026-12-31", doubts: ["7f2a"], source: "2026-08-01-0900-nix", readers: { people: ["gading"] } });
    expect(rewriteFacts(body, new Map([[1, piano!]]))).toBe(body);
  });

  test("words in brackets that are no mark are the fact's own", () => {
    for (const text of ["Works at Acme (in doubt)", "Works at Acme (in doubt 7f2)", "Moves in May (still true on Monday)", "(in doubt 7f2a)", "A plan (in doubt 7f2a) with more words"]) expect(readMarks(text)).toEqual({ text });
  });
});
