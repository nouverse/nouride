/**
 * Who reads a fact, as a person's profile says it on the Memory page. A fact said in a direct chat is its person's:
 * read wherever they are the one asking, a group included, unless they kept it to their direct chats or the install
 * keeps private things out of groups. The page said "Only where" its person "is" of all of them.
 */

import { describe, expect, test } from "bun:test";
import { factsOf, readersLabel } from "../src/modules/memories/facts";

const PROFILE = [
  "---",
  "type: person",
  "name: Gading",
  "---",
  "",
  "## Vehicles",
  "- Has a Honda BR-V. ([[2026-09-25-0900-nouva]]) {gading}",
  "- Is planning a surprise. {gading, direct only}",
  "- Drives the family on Fridays. {gading, sam, in whatsapp:main:1203@g.us}",
  "- Likes his coffee black.",
].join("\n");

const nameOf = (key: string) => ({ gading: "Gading", sam: "Kak Sam" })[key] ?? key;

describe("a profile's fact lines", () => {
  test("the mark for direct chats is read as the mark, never as a person", () => {
    expect(factsOf(PROFILE).map((fact) => fact.readers)).toEqual([
      { people: ["gading"] },
      { people: ["gading"], direct: true },
      { people: ["gading", "sam"], chat: "whatsapp:main:1203@g.us" },
      undefined,
    ]);
  });

  test("a merged fact shows its words, and links the newest conversation it came from", () => {
    const [merged] = factsOf("## Food\n- Likes sushi. ([[2026-09-25-0900-nouva]], [[2026-09-20-0900-nouva]]) {gading}");
    expect(merged).toEqual({ section: "Food", text: "Likes sushi.", source: "2026-09-25-0900-nouva", readers: { people: ["gading"] } });
  });

  test("what a line says of its fact is not its words: another disagrees with it, or the day it was last said to hold", () => {
    const marked = "## Plans\n- Wants to learn the piano. (still true on 2026-12-31) (in doubt 7f2a, 11aa) ([[2026-08-01-0900-nouva]]) {gading}\n- Moves in May (in doubt). {gading}\n- Was born in March. (in doubt 7f2a)";
    expect(factsOf(marked)).toEqual([
      { section: "Plans", text: "Wants to learn the piano.", doubted: true, still: "2026-12-31", source: "2026-08-01-0900-nouva", readers: { people: ["gading"] } },
      { section: "Plans", text: "Moves in May (in doubt).", readers: { people: ["gading"] } },
      { section: "Plans", text: "Was born in March.", doubted: true },
    ]);
  });

  test("each says who reads it, by where it was said and how the install is set", () => {
    const [own, kept, group, hand] = factsOf(PROFILE);
    expect(readersLabel(own!, nameOf)).toBe("Wherever Gading is the one asking");
    expect(readersLabel(own!, nameOf, false)).toBe("Only in direct chats with Gading");
    expect(readersLabel(kept!, nameOf)).toBe("Kept to direct chats with Gading");
    expect(readersLabel(kept!, nameOf, false)).toBe("Kept to direct chats with Gading");
    expect(readersLabel(group!, nameOf)).toBe("Said in a group with Gading, Kak Sam");
    expect(readersLabel(hand!, nameOf)).toBe("Written by hand");
  });
});
