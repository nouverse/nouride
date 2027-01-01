/**
 * The first and newest words a person would read of a long answer: cut from what a model wrote in Markdown, for a
 * list's row and its page alike.
 */

import { describe, expect, test } from "bun:test";
import { newestOf, openingOf } from "@/modules/web/control/opening-words.ts";

describe("the opening of a long answer", () => {
  test("a plain paragraph, whole", () => {
    expect(openingOf("The rate limit now covers the catalog too. Nothing else changed.")).toBe("The rate limit now covers the catalog too. Nothing else changed.");
  });

  test("cut at a word, not through one, past the limit", () => {
    const long = `${"word ".repeat(80)}end`;
    const said = openingOf(long, 40);
    expect(said.length).toBeLessThanOrEqual(41);
    expect(said).toEndWith("…");
    expect(said).not.toContain("en…");
  });

  test("what only draws is skipped: a heading, a bold line alone, a table, a rule, a picture", () => {
    const text = "## What came of it\n\n**In short**\n\n---\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n![a chart](chart.png)\n\nThe rule now covers it too.";
    expect(openingOf(text)).toBe("The rule now covers it too.");
  });

  test("Markdown's own marks come off a sentence, not off a word: bold, italic, a link, a list, code", () => {
    expect(openingOf("**Done.** The [new page](https://x) works, and `lint` is clean.")).toBe("Done. The new page works, and lint is clean.");
    expect(openingOf("As [the page on foxes](https://x/Fox_(animal)) says, they are [small](https://x/(a)(b)).")).toBe("As the page on foxes says, they are small.");
    expect(openingOf("- first thing\n- second thing")).toBe("first thing second thing");
    expect(openingOf("See ![the chart](c.png) here!")).toBe("See the chart here!");
    expect(openingOf("not_a_word_with_underscores is one word")).toBe("not_a_word_with_underscores is one word");
    expect(openingOf("**Done:** I took `src/**/*.test.ts` and build/** out, and kept `__init__.py`.")).toBe("Done: I took src/**/*.test.ts and build/** out, and kept __init__.py.");
  });

  test("a line that only leads up to the next is joined into it", () => {
    expect(openingOf("Here is what I found:\n\nThe limit is still 200.")).toBe("Here is what I found: The limit is still 200.");
  });

  test("nothing but a table and code: some of it is better than none, whatever is there", () => {
    expect(openingOf("```\nconst x = 1;\n```")).not.toBe("");
    expect(openingOf("| a | b |\n| --- | --- |\n| 1 | 2 |")).toBe("| a | b | | --- | --- | | 1 | 2 |");
  });
});

describe("the newest words of a running answer", () => {
  test("its last paragraph, however many came before it", () => {
    expect(newestOf("Reading the first one.\n\nReading the second.\n\nTwo of three are written up.")).toBe("Two of three are written up.");
  });

  test("empty while it has said nothing yet", () => {
    expect(newestOf("")).toBe("");
    expect(newestOf("## A heading and nothing under it")).toBe("");
  });
});
