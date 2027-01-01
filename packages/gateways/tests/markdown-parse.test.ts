/**
 * The parser's own decisions, read off the tree it builds rather than off one platform's rendering of it.
 *
 * `markdown.test.ts` and `whatsapp-format.test.ts` hold the rendered output; each case here is a mutant of
 * `commons/markdown.ts` the 0.7.11 mutation sweep found neither catching — mostly because a renderer drops what was
 * wrong (a heading's level), or because the input that tells the two apart was never written: text on both sides of a
 * fence, a line after a quote, a table with one column.
 */

import { describe, expect, test } from "bun:test";
import { parseMarkdown, toPlainText } from "../src/commons/markdown.ts";
import { toTelegramHtml } from "../src/channels/telegram/html.ts";
import { toWhatsAppText } from "../src/channels/whatsapp/format.ts";

const text = (value: string) => ({ type: "text", value });
const parse = (source: string): unknown[] => parseMarkdown(source);
const types = (source: string) => parseMarkdown(source).map((node) => node.type);

describe("fences", () => {
  test("text on both sides of a fence stays where it was, once", () => {
    expect(parse("before\n```\ncode\n```\nafter")).toEqual([text("before"), { type: "pre", value: "code" }, text("after")]);
  });

  test("the language loses trailing blanks, and an indented closing fence still closes", () => {
    expect(parse("```ts   \nx\n  ```\nafter")).toEqual([{ type: "pre", value: "x", lang: "ts" }, text("after")]);
  });

  test("backticks in the middle of a line, or followed by more backticks, are not a fence", () => {
    expect(types("use ``` to fence")).toEqual(["text"]);
    expect(types("```js``` hi")).not.toContain("pre");
  });
});

describe("headings and quotes", () => {
  test("a heading keeps its level", () => {
    expect(parse("## Title")).toEqual([{ type: "heading", level: 2, children: [text("Title")] }]);
  });

  test("a heading loses the marks and blanks that close it, and a line of blanks after a hash is none", () => {
    const title = (source: string) => {
      const [node] = parseMarkdown(source);
      return node?.type === "heading" ? toPlainText(node.children) : null;
    };
    expect(["## Title ##", "# a # #", "# #", "# ###", "#\ta b\t#\t"].map(title)).toEqual(["Title", "a #", "#", "###", "a b"]);
    // A sign that belongs to the last word closes nothing.
    expect(["# C#", "## C# ##", "### F# and C#", "# a ##b##"].map(title)).toEqual(["C#", "C#", "F# and C#", "a ##b##"]);
    expect(["#  ", "# ", "#a", "####### a"].map(title)).toEqual([null, null, null, null]);
    expect(parse("#  \nnext")).toEqual([text("#  \nnext")]);
  });

  test("lines that end the way Windows ends them are read as lines", () => {
    expect(parse("# Title\r\n\r\nwords\r\n```ts\r\na\r\nb\r\n```\r\n")).toEqual([
      { type: "heading", level: 1, children: [text("Title")] },
      text("\n"),
      text("\nwords"),
      { type: "pre", value: "a\nb", lang: "ts" },
    ]);
  });

  test("a quote takes its own lines and no others, with or without the space after `>`", () => {
    expect(parse("para\n>one\n> two\nafter")).toEqual([
      text("para"),
      text("\n"),
      { type: "quote", children: [text("one\ntwo")] },
      text("\n"),
      text("after"),
    ]);
  });
});

describe("tables", () => {
  test("one column is not a table, and nor is a line after the header that is not a delimiter", () => {
    expect(types("| only |\n| --- | --- |\n| a | b |")).not.toContain("table");
    expect(types("a | b\nnext line")).not.toContain("table");
    for (const delimiter of ["c | d", "| --- | x |", "| a--- | --- |", "| ---x | --- |", "| :: | :: |"]) {
      expect(types(`a | b\n${delimiter}`)).not.toContain("table");
    }
  });

  test("a header with no rows ends at its delimiter, and the line after it is prose", () => {
    expect(toPlainText(parseMarkdown("| A | B |\n| --- | --- |\nprose"))).toBe("A · B\nprose");
  });

  test("an indented row still splits on its pipes, and every escaped pipe stays in its cell", () => {
    const rows = parseMarkdown("  | Cmd | Note |\n  | --- | --- |\n  | a \\| b \\| c | x |");
    expect(rows[0]?.type).toBe("table");
    expect(toPlainText(rows)).toBe("Cmd · Note\n\na | b | c: x");
  });

  test("a two-column row with nothing in its value is the name alone — marks around nothing are nothing", () => {
    expect(toWhatsAppText(parseMarkdown("| Kota | Suhu |\n|---|---|\n| Jakarta | |\n| Bogor | ** ** |"))).toBe(
      "*Kota · Suhu*\n\n*Jakarta*\n*Bogor*",
    );
  });

  test("a pipe nobody escaped loses no cell: a row longer than its head says all of it", () => {
    expect(toPlainText(parseMarkdown("| Command | What it does |\n|---|---|\n| cat x | sort | sorts it |"))).toBe("Command · What it does\n\ncat x: sort | sorts it");
    expect(toPlainText(parseMarkdown("| A | B | C |\n|---|---|---|\n| 1 | 2 | 3 | 4 |"))).toBe("1\nB: 2\nC: 3\n4");
  });

  test("a line of dashes between a table's rows is none of them", () => {
    expect(toPlainText(parseMarkdown("| Item | Cost |\n|---|---|\n| Tea | 2 |\n|---|:---:|\n| All | 2 |"))).toBe("Item · Cost\n\nTea: 2\nAll: 2");
    expect(toPlainText(parseMarkdown("| Item | Cost |\n|---|---|\n| - | - |"))).toBe("Item · Cost\n\n-: -");
  });

  test("a wide row skips a cell that is only marks around nothing", () => {
    expect(toPlainText(parseMarkdown("| N | A | B |\n|---|---|---|\n| x | ** ** | 2 |"))).toBe("x\nB: 2");
  });

  test("a header of blank labels draws no empty caption on Telegram", () => {
    expect(toTelegramHtml(parseMarkdown("| | |\n|---|---|\n| Jakarta | 31 |"))).toBe("<b>Jakarta</b>: 31");
  });

  test("a header cell's own padding inside its marks is not part of the caption", () => {
    expect(toPlainText(parseMarkdown("| ** Kota ** | Suhu |\n|---|---|\n| Jakarta | 31 |"))).toBe("Kota · Suhu\n\nJakarta: 31");
  });
});

describe("inline", () => {
  test("empty backticks are text, an empty link text is still a link, and an empty target is not one", () => {
    expect(parse("a `` b")).toEqual([text("a `` b")]);
    expect(parse("[](https://example.invalid)")).toEqual([{ type: "link", href: "https://example.invalid", children: [] }]);
    expect(types("[a]()")).toEqual(["text"]);
    expect(parse("[a](https://example.invalid/f())")).toEqual([
      { type: "link", href: "https://example.invalid/f()", children: [text("a")] },
    ]);
  });

  test("each kind of mark stands in each other, and none in itself", () => {
    expect(parse("**a ~~b __c *d* _e_ [f](g)__~~**")).toEqual([
      { type: "bold", children: [text("a "), { type: "strike", children: [text("b "), { type: "bold", children: [text("c "), { type: "italic", children: [text("d")] }, text(" "), { type: "italic", children: [text("e")] }, text(" "), { type: "link", href: "g", children: [text("f")] }] }] }] },
    ]);
    expect(parse("**a****b**")).toEqual([{ type: "bold", children: [text("a")] }, { type: "bold", children: [text("b")] }]);
  });

  test("three in a row are bold and italic at once, where three close them", () => {
    const both = (value: string) => ({ type: "bold", children: [{ type: "italic", children: [text(value)] }] });
    expect(parse("***Now*** and ___then___")).toEqual([both("Now"), text(" and "), both("then")]);
    expect(parse("*** a ***")).not.toContainEqual(both(" a "));
    expect(parse("***a")).toEqual([text("***a")]);
  });

  test("a line drawn with stars, underscores or tildes keeps all of them", () => {
    for (const source of ["Name: ______________ Date: ____", "a ******** b", "a ~~~~~~~~ b", "****a****"]) expect(toPlainText(parseMarkdown(source))).toBe(source);
  });

  test("a mark is closed on its own line, and inside what it stands in", () => {
    for (const source of ["**a\nb**", "*a\nb*", "`a\nb`", "[a\nb](c)", "~~a\nb~~"]) expect(parse(source)).toEqual([text(source)]);
    expect(parse("*a **b* c**")).toEqual([{ type: "italic", children: [text("a **b")] }, text(" c**")]);
    expect(parse("*a **b** c*")).toEqual([{ type: "italic", children: [text("a "), { type: "bold", children: [text("b")] }, text(" c")] }]);
  });

  test("stars and underscores of a sum, a command, a path or a call are what was written", () => {
    const written = ["5*3 = 15, 4*2 = 8", "2 ** 10 = 1024 and 2 ** 20 = 1048576", "2**10 and 2**20", "x*y + y*z", "rm *.log and *.tmp", "rm *.log src/* now", "mv foo*.txt bar*.txt", "src/**/*.ts and tests/**/*.ts", "f(*args, **kwargs) and g(*args)", "_a and b_c _"];
    for (const source of written) expect(parse(source)).toEqual([text(source)]);
  });

  test("a path's stars at its start or its end, and a name's underscores before its ending, are what was written", () => {
    const written = ["Clean build/** and dist/**?", "skip **/*.test.ts and **/*.spec.ts", "(src/**)", "Keep __init__.py and __main__.py", "call __init__() first", "see src/**/*.ts and apps/*/x", "copy a/*/b to c/*/d", "list apps/*/x, then 2*", "a glob *like apps/*/x stays"];
    expect(written.map((line) => toPlainText(parseMarkdown(line)))).toEqual(written);
    expect(parse("skip **/*.ts, it is **big**")).toEqual([text("skip **/*.ts, it is "), { type: "bold", children: [text("big")] }]);
  });

  test("bold may end after a blank, or on a path's slash", () => {
    const bold = (value: string) => ({ type: "bold" as const, children: [text(value)] });
    expect(parse("**Note: ** keep it, **now**")).toEqual([bold("Note: "), text(" keep it, "), bold("now")]);
    expect(parse("**build/** is old, **/etc/hosts** is not")).toEqual([bold("build/"), text(" is old, "), bold("/etc/hosts"), text(" is not")]);
  });

  test("beside them, and around them, a mark is still one", () => {
    const italic = (value: string) => ({ type: "italic", children: [text(value)] });
    expect(parse("5*3 is *fifteen*, *.log is _any_.")).toEqual([text("5*3 is "), italic("fifteen"), text(", *.log is "), italic("any"), text(".")]);
    expect(parse("2 ** 10 is **big**, src/**/*.ts **too**")).toEqual([text("2 ** 10 is "), { type: "bold", children: [text("big")] }, text(", src/**/*.ts "), { type: "bold", children: [text("too")] }]);
    expect(parse("**Total: 2**10** *(about)*")).toEqual([{ type: "bold", children: [text("Total: 2**10")] }, text(" "), italic("(about)")]);
    expect(parse("_snake_case name_")).toEqual([italic("snake_case name")]);
    expect(parse("**Note: **this, *重点*内容")).toEqual([{ type: "bold", children: [text("Note: ")] }, text("this, "), italic("重点"), text("内容")]);
  });

  test("a web address keeps what looks like a mark in it, and may stand in a mark or be a link's words", () => {
    const address = "https://example.invalid/pkg/__init__.py?glob=*a*b";
    expect(parse(`see ${address} and *this*`)).toEqual([text(`see ${address} and `), { type: "italic", children: [text("this")] }]);
    expect(parse(`**${address}**`)).toEqual([{ type: "bold", children: [text(address)] }]);
    expect(parse(`[${address}](${address})`)).toEqual([{ type: "link", href: address, children: [text(address)] }]);
    expect(parse("_https://example.invalid/a_b_ **https://example.invalid**, HTTPS://EXAMPLE.INVALID/__a__")).toEqual([
      { type: "italic", children: [text("https://example.invalid/a_b")] }, text(" "), { type: "bold", children: [text("https://example.invalid")] }, text(", HTTPS://EXAMPLE.INVALID/__a__"),
    ]);
  });

  test("an underscore inside a word is a letter of it, but not one after a mark that was closed", () => {
    expect(parse("my_file_name.txt and _this_")).toEqual([text("my_file_name.txt and "), { type: "italic", children: [text("this")] }]);
    expect(parse("a_b_ _c_d")).toEqual([text("a_b_ _c_d")]);
    expect(parse("it called mcp__nouride__notes, and FOO__BAR__BAZ")).toEqual([text("it called mcp__nouride__notes, and FOO__BAR__BAZ")]);
    expect(parse("__a__b c__ d")).toEqual([{ type: "bold", children: [text("a__b c")] }, text(" d")]);
    expect(parse("__a___b_")).toEqual([{ type: "bold", children: [text("a")] }, { type: "italic", children: [text("b")] }]);
  });

  test("the leftmost construct wins where two overlap, whichever rule is listed first", () => {
    expect(parse("*a `b* c`")).toEqual([{ type: "italic", children: [text("a `b")] }, text(" c`")]);
  });

  test("plain text keeps a fenced block's contents", () => {
    expect(toPlainText(parseMarkdown("see\n```\nls -la\n```"))).toBe("seels -la");
  });
});
