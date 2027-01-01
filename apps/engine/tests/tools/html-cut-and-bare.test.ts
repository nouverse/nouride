/** What a page's `<` is: a tag's beginning, that of a tag that was cut off, or a sign in its text. */

import { describe, expect, test } from "bun:test";
import { htmlToMarkdown } from "@/modules/tools/builtins/html/index.ts";

describe("a `<` that begins no tag", () => {
  test("is a sign of the text, and takes nothing after it along", () => {
    expect(htmlToMarkdown("<body><p>True where a < b and c > d.</p><p>After.</p></body>")).toBe("True where a < b and c > d.\n\nAfter.");
    expect(htmlToMarkdown("<body><pre>for (i = 0; i < n; i++) { if (a > b) stop(); }</pre></body>")).toContain("for (i = 0; i < n; i++) { if (a > b) stop(); }");
    expect(htmlToMarkdown("<body><p>From <5 to >7, and I <3 it</p></body>")).toBe("From <5 to >7, and I <3 it");
  });
});

describe("a page cut at the size it is read to", () => {
  test("does not end in half a tag", () => {
    for (const half of ["</", "</di", "<img", '<img src="/a.png" alt="A pic', "<!-- half a comm"]) {
      expect(htmlToMarkdown(`<body><p>The last sentence.</p>${half}`)).toBe("The last sentence.");
    }
  });

  test("keeps what is behind a quote nobody closed, which is no cut", () => {
    expect(htmlToMarkdown('<body><p>Before.</p><a href="/x>a link</a><p>All the rest.</p></body>')).toContain("All the rest.");
  });
});
