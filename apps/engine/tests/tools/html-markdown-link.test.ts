/**
 * A page that keeps itself as plain Markdown says so in its head, and the fetch passes that on.
 *
 * `<link rel="alternate" type="text/markdown">` is how a manual names the same page with nothing around it. Dropped
 * with the rest of the head's links, a model read the page as HTML turned into text, and never learned the text was
 * there to ask for.
 */

import { describe, expect, test } from "bun:test";
import { htmlToMarkdown } from "@/modules/tools/builtins/html/index.ts";

describe("a page that names itself as Markdown", () => {
  const head = (links: string) =>
    `<!doctype html><html><head><title>Install</title>${links}</head><body><main><h1>Install</h1><p>Pick your platform and run one command, then finish in the browser.</p></main></body></html>`;
  const front = (html: string) => /^---\n([\s\S]*?)\n---\n/.exec(htmlToMarkdown(html, { frontmatter: true, baseUrl: "https://example.com/docs/install/" }))?.[1] ?? "";

  test("is reported at the top of what the fetch returns, as a whole address", () => {
    expect(front(head('<link rel="alternate" type="text/markdown" href="/docs/install.md">'))).toContain('markdown: "https://example.com/docs/install.md"');
  });

  test("and a translation or a feed, which are alternates too, is not taken for it", () => {
    const out = front(head('<link rel="alternate" hreflang="id" href="/id/docs/install/"><link rel="alternate" type="application/rss+xml" href="/feed.xml">'));
    expect(out).not.toContain("markdown:");
  });
});
