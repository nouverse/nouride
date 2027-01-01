/**
 * `plainLine`: an agent's Markdown as the words of one line, for a row that draws none.
 */

import { expect, test } from "bun:test";
import { plainLine } from "@/commons/lib/markdown/plain";

test("the marks are taken out and the words kept", () => {
  // As a run's result read on the box's own page.
  expect(plainLine("**Daily Server Report, 2026-11-22 07:00 WIB** **Status:** all `ok`")).toBe("Daily Server Report, 2026-11-22 07:00 WIB Status: all ok");
  expect(plainLine("__bold__, *leaning*, ~~gone~~ and `code`")).toBe("bold, leaning, gone and code");
  expect(plainLine("## Report\n\n- one\n- two\n\n> said")).toBe("Report one two said");
  expect(plainLine("see [the page](https://shop.example.com/a) and ![a chart](https://shop.example.com/c.png \"title\")")).toBe("see the page and a chart");
  expect(plainLine("```sh\ncurl -sf https://shop.example.com\n```\ndone")).toBe("curl -sf https://shop.example.com done");
});

test("what is no mark is left as written", () => {
  expect(plainLine("2 * 3 * 4 is 24")).toBe("2 * 3 * 4 is 24");
  expect(plainLine("see my_file_name.txt and snake_case")).toBe("see my_file_name.txt and snake_case");
  expect(plainLine("a*b*c")).toBe("a*b*c");
  expect(plainLine("step 1 of 4 had nothing to say")).toBe("step 1 of 4 had nothing to say");
  expect(plainLine("")).toBe("");
});

test("a path's stars, a power's and a name's underscores stay, in code or not: a question asked about them names the thing itself", () => {
  const written = ["Delete src/**/*.test.ts or keep them?", "Clean build/** and dist/**?", "skip **/*.test.ts and **/*.spec.ts", "Is __init__.py to be kept?", "2 ** 10 or 2**10 rows", "rm *.log and *.tmp", "https://shop.example.com/pkg/__init__.py?of=_a_", "Name: ______"];
  expect(written.map(plainLine)).toEqual(written);
  expect(plainLine("**Shall I** run `rm -rf build/**` and drop `*old*`, `__a__` and `_b_`?")).toBe("Shall I run rm -rf build/** and drop *old*, __a__ and _b_?");
  expect(plainLine("**/*.ts is **big**, 2 ** 10 is **not**")).toBe("**/*.ts is big, 2 ** 10 is not");
});

test("bold that ends after a blank or a slash, italic by underscores, and a link whose address holds a bracket", () => {
  expect(plainLine("**Note: ** keep **build/** and _maybe_ [the page](https://shop.example.com/a_(b)), **now**")).toBe("Note: keep build/ and maybe the page, now");
});

test("a long message of marks nobody closed is read no further than a line shows", () => {
  const started = performance.now();
  for (const mark of ["**a ", "__a ", "~~a ", "[a](", "`a "]) expect(plainLine(mark.repeat(20_000)).length).toBeLessThanOrEqual(2_000);
  expect(performance.now() - started).toBeLessThan(1_000);
});

test("a mark the cut left open is taken out too, and the lines become one", () => {
  expect(plainLine("**Daily report** **Stat…")).toBe("Daily report Stat…");
  expect(plainLine("first line\n\n  second   line\n")).toBe("first line second line");
});
