/**
 * What the keyless search sources answer, a result page or a feed, read as results: each with its own words, markup and
 * entities read out of them once, and in time however broken the page is.
 */

import { describe, expect, test } from "bun:test";
import { DEFAULT_SEARCH_INTENT } from "@/modules/tools/builtins/keyless-types.ts";
import { extractResults } from "@/modules/tools/builtins/keyless-extract.ts";
import { KEYLESS_PROVIDERS } from "@/modules/tools/builtins/keyless-sources.ts";

const from = (name: string, body: string) => extractResults(body, KEYLESS_PROVIDERS.find((one) => one.name === name)!, DEFAULT_SEARCH_INTENT);

describe("each result with its own words", () => {
  test("Bing's feed describes itself first, and each of its results after", () => {
    const feed =
      "<rss><channel><title>Bing: x</title><link>http://www.bing.com:80/search?q=x</link><description>Search results</description>" +
      "<image><url>http://www.bing.com:80/s/a/rsslogo.gif</url><title>x</title><link>http://www.bing.com:80/search?q=x</link></image>" +
      "<item><title>One &amp; only</title><link>https://a.example/</link><description>About one.</description><pubDate>Mon</pubDate></item>" +
      "<item><title>Two</title><link>https://b.example/</link></item>" +
      "<item><title><![CDATA[Three]]></title><link>https://c.example/?a=1&amp;b=2</link><description>About three.</description></item></channel></rss>";
    expect(from("bing", feed)).toEqual([
      { title: "One & only", url: "https://a.example/", snippet: "About one." },
      { title: "Two", url: "https://b.example/", snippet: "" },
      { title: "Three", url: "https://c.example/?a=1&b=2", snippet: "About three." },
    ]);
  });

  test("DuckDuckGo's page: a result nothing is said of takes no other's words, and its address is the page's own", () => {
    const page =
      `<h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2Fx%3Fy%3D1&amp;rut=ab">The &lt;dialog&gt; element</a></h2><a class="result__url" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2F">a.example</a>` +
      `<h2><a href='//duckduckgo.com/l/?uddg=https%3A%2F%2Fb.example%2F' class='big result__a'>Second</a></h2><a class="result__snippet" href="#">Use <b>dialog</b>, not &lt;div&gt; &amp;amp; a script.</a>`;
    expect(from("duckduckgo-html", page)).toEqual([
      { title: "The <dialog> element", url: "https://a.example/x?y=1", snippet: "" },
      { title: "Second", url: "https://b.example/", snippet: "Use dialog, not <div> &amp; a script." },
    ]);
  });

  test("its plainer page, whichever quotes it writes", () => {
    const row = (quote: string, name: string) =>
      `<tr><td><a rel="nofollow" href=${quote}//duckduckgo.com/l/?uddg=https%3A%2F%2F${name}.example%2F&amp;rut=1${quote} class=${quote}result-link${quote}>${name}</a></td></tr><tr><td class=${quote}result-snippet${quote}>About ${name}.</td></tr>`;
    const page = `<a href="/settings">Settings</a><table>${row('"', "a")}${row("'", "b")}</table>`;
    expect(from("duckduckgo-lite", page)).toEqual([
      { title: "a", url: "https://a.example/", snippet: "About a." },
      { title: "b", url: "https://b.example/", snippet: "About b." },
    ]);
  });

  test("a feed's entry gives its page's address, wherever the tag says so", () => {
    const atom = "<feed><entry><id>http://arxiv.org/abs/1</id><title>On &lt;b&gt;</title><link title='pdf' href='https://arxiv.org/pdf/1' rel='related'/><link rel='alternate' href='https://arxiv.org/abs/1v1?a=1&amp;b=2'/></entry><entry><id>http://arxiv.org/abs/2</id><title>Two</title></entry></feed>";
    expect(from("arxiv", atom).map((hit) => [hit.title, hit.url])).toEqual([["On <b> (arXiv)", "https://arxiv.org/abs/1v1?a=1&b=2"], ["Two (arXiv)", "http://arxiv.org/abs/2"]]);
  });

  test("what a source sends as plain words keeps a tag's name in it", () => {
    const mdn = JSON.stringify({ documents: [{ mdn_url: "/en-US/docs/x", title: "<dialog>: The Dialog element", summary: "The <dialog> HTML element\n is a dialog box." }] });
    expect(from("mdn", mdn)).toEqual([{ title: "<dialog>: The Dialog element (MDN)", url: "https://developer.mozilla.org/en-US/docs/x", snippet: "The <dialog> HTML element is a dialog box." }]);
    const wiki = JSON.stringify({ query: { search: [{ title: "Dialog", snippet: 'A <span class="searchmatch">dialog</span> &quot;box&quot;' }] } });
    expect(from("wikipedia", wiki)[0]?.snippet).toBe('A dialog "box"');
  });
});

describe("a page nobody closed", () => {
  test("is gone over once by every source", () => {
    const marks = ["<", "<a", "<a ", "<a>", "<a class='result__a'>", "<item>", "<item><title>", "<item></item>", "<entry>", "<entry><link ", "<td>", "<title>", "</a>", "<item><link>a</link></item>", " ", "&amp;"];
    const began = performance.now();
    for (const provider of KEYLESS_PROVIDERS) for (const mark of marks) from(provider.name, mark.repeat(Math.ceil(300_000 / mark.length)));
    // Over two hundred pages, each of which took a second or more for every tenth of its length.
    expect(performance.now() - began).toBeLessThan(15_000);
  });
});
