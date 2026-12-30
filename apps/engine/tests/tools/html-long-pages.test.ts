/**
 * A page is somebody else's text, and the daemon does nothing else while it reads one: the work it takes grows with the
 * page's length, however the page is made. Each of these held everything up for five to forty seconds, or was not read
 * at all, though none is longer than a page `web_fetch` keeps, or a few times that.
 */

import { describe, expect, test } from "bun:test";
import { htmlToMarkdown } from "@/modules/tools/builtins/html/index.ts";
import { createWebFetchTool } from "@/modules/tools/builtins/web/index.ts";
import type { ToolContext } from "@nouride/shared";

const PAGE_CHARS = 200 * 1024;
/** Twenty times what the slowest of these takes on a machine at rest. */
const LONGEST_MS = 3000;

function inTime<T>(work: () => T): T {
  const began = performance.now();
  const result = work();
  expect(performance.now() - began).toBeLessThan(LONGEST_MS);
  return result;
}

const nested = (open: string, close: string, inside: string, chars = PAGE_CHARS): string => {
  const levels = Math.floor(chars / (open.length + close.length));
  return `<body>${open.repeat(levels)}${inside}${close.repeat(levels)}</body>`;
};

/** The page as the flat text an app or a model asks for with `format: "text"`. */
async function asText(html: string): Promise<string> {
  const tool = createWebFetchTool({
    checkUrlImpl: async () => ({ allowed: true }),
    fetchImpl: (async () => new Response(html, { headers: { "content-type": "text/html" } })) as unknown as typeof fetch,
  });
  const result = await tool.execute({ url: "https://example.com/", format: "text" }, { signal: new AbortController().signal } as ToolContext);
  expect(result.isError).toBe(false);
  return String(result.content);
}

describe("elements in each other", () => {
  test("a page of articles in articles is measured once", () => {
    expect(inTime(() => htmlToMarkdown(nested("<article>", "</article>", "<p>The one sentence.</p>")))).toContain("The one sentence.");
  });

  test("a page deeper than any of these can be walked is read, all of it", () => {
    const levels = 20_000;
    for (const [open, close] of [["<div>", "</div>"], ["<sup>", "</sup>"], ["<b>", "</b>"]] as const) {
      const md = inTime(() => htmlToMarkdown(`<main><p>Before.</p>${`${open}x`.repeat(levels)}<p>Inside.</p>${close.repeat(levels)}<p>After.</p></main>`));
      expect([md.split("x").length - 1, md.includes("Before."), md.includes("Inside."), md.includes("After.")]).toEqual([levels, true, true, true]);
    }
  });

  test("quotes and lists in each other mark their lines to a depth, and not for every one of them", () => {
    const lines = "One line.<br>".repeat(1000);
    for (const [open, close] of [["<blockquote>", "</blockquote>"], ["<ul><li>", "</li></ul>"]] as const) {
      const md = inTime(() => htmlToMarkdown(`<body>${open.repeat(60)}${lines}${close.repeat(60)}</body>`));
      expect(md.split("One line.").length - 1).toBe(1000);
      expect(md.length).toBeLessThan(5 * lines.length);
    }
    expect(htmlToMarkdown("<body><blockquote>a<blockquote>b</blockquote></blockquote></body>")).toBe("> a\n>\n> > b");
  });
});

describe("a page with a great many of one thing", () => {
  test("styles and scripts do not have the page read once for each", () => {
    for (const one of ["<style>a</style>", "<script>a</script>", "<STYLE>a</Style>"]) {
      expect(inTime(() => htmlToMarkdown(`<body>${one.repeat(30_000)}<p>The one sentence.</p></body>`))).toBe("The one sentence.");
    }
  });

  test("blanks in a block of code, in a cell and at a line's end are gone over once", () => {
    const blanks = " ".repeat(120_000);
    expect(inTime(() => htmlToMarkdown(`<body><pre>a${blanks}b</pre></body>`))).toBe(`\`\`\`\na${blanks}b\n\`\`\``);
    expect(inTime(() => htmlToMarkdown(`<main><table><tr><td><pre>a${blanks}b</pre></td></tr></table></main>`))).toBe(`| \`\`\` a${blanks}b \`\`\` |\n| --- |`);
    expect(inTime(() => htmlToMarkdown(`<body><pre>\n\`\`\`\na${blanks}b</pre></body>`))).toContain(`a${blanks}b`);
  });

  test("paragraphs that begin like a block of code and never end it are read once", () => {
    const md = inTime(() => htmlToMarkdown(`<body>${"<p>```a</p>".repeat(40_000)}</body>`));
    expect(md.split("```a").length - 1).toBe(40_000);
  });

  test("brackets that begin no link are read once, in the page as flat text", async () => {
    for (const one of ["[", "![](", "[a](b", "[a](b(c"]) {
      const began = performance.now();
      expect(await asText(`<body><p>The one sentence. ${one.repeat(40_000)}</p></body>`)).toContain("The one sentence.");
      expect(performance.now() - began).toBeLessThan(LONGEST_MS / 3);
    }
  });
});

describe("the page as flat text", () => {
  test("keeps a link's words and a picture's, without the address, its parentheses or a sign of either", async () => {
    const text = await asText(
      '<body><p>See <a href="https://example.com/wiki/Tree_(plant)">trees</a>, <a href="/map"><img src="/map.png" alt="the map"></a> and <img src="/x_(1).png" alt="a leaf">.</p></body>',
    );
    expect(text).toContain("See trees, the map and a leaf.");
  });

  test("holds no mark of Markdown's, and every character that is the page's own", async () => {
    const text = await asText(`<body><article>
      <h1>Set <code>ANTHROPIC_API_KEY</code></h1>
      <h2># of retries</h2>
      <p>Use <b>it</b>, <em>always</em>, <del>never</del>: size &gt; 5 | grep *.log in ~/cfg.</p>
      <blockquote><p>Quoted words</p></blockquote>
      <pre><code class="language-sh"># not run: a comment
echo \`date\` &gt; out_file</code></pre>
      <table><tr><th>Name</th><th>a|b</th></tr><tr><td>python_dateutil</td><td>2 * 3</td></tr></table>
    </article></body>`);
    expect(text.split("Source: https://example.com/\n\n")[1]).toBe(
      [
        "Set ANTHROPIC_API_KEY",
        "# of retries",
        "Use it, always, never: size > 5 | grep *.log in ~/cfg.",
        "Quoted words",
        "# not run: a comment\necho `date` > out_file",
        "Name  a|b\npython_dateutil  2 * 3",
      ].join("\n\n"),
    );
  });
});

describe("a page with letters that are longer in lower case", () => {
  test("keeps the beginning of what follows a title, a style or a script", () => {
    const page = `<html><head><title>${"İ".repeat(20)}stanbul</title><style>a { b: c }</style></head><body><p>${"İ".repeat(20)}</p><script>x</script><p>First sentence after the script.</p></body></html>`;
    expect(htmlToMarkdown(page)).toBe(`# ${"İ".repeat(20)}stanbul\n\n${"İ".repeat(20)}\n\nFirst sentence after the script.`);
  });
});
