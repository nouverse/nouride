/**
 * A page with tabs is read with every tab in it.
 *
 * Found on Nouride's own install page: it has a tab for Linux, macOS and Docker, the two not picked are `hidden`, and
 * a model that fetched the page got the Linux command alone, with nothing to say two more were there.
 */

import { describe, expect, test } from "bun:test";
import { htmlToMarkdown } from "@/modules/tools/builtins/html/index.ts";

const page = `<!doctype html><html><head><title>Install</title></head><body><main>
<h1>Install</h1>
<p>Pick your platform and run one command.</p>
<starlight-tabs>
  <div class="tablist-wrapper"><ul role="tablist">
    <li role="presentation"><a role="tab" id="tab-0" aria-selected="true" href="#panel-0">Linux</a></li>
    <li role="presentation"><a role="tab" id="tab-1" aria-selected="false" href="#panel-1">macOS</a></li>
    <li role="presentation"><a role="tab" id="tab-2" aria-selected="false" href="#panel-2">Docker</a></li>
  </ul></div>
  <div id="panel-0" aria-labelledby="tab-0" role="tabpanel"><pre><code>curl example.com/install.sh | sudo sh</code></pre></div>
  <div id="panel-1" aria-labelledby="tab-1" role="tabpanel" hidden><pre><code>curl example.com/install.sh | sh</code></pre><p>It runs as you, with no root.</p></div>
  <div id="panel-2" aria-labelledby="tab-2" role="tabpanel" hidden><pre><code>docker compose up -d</code></pre></div>
</starlight-tabs>
<div hidden><p>A dialog nobody opened.</p></div>
<p>Then open the dashboard and finish the setup there.</p>
</main></body></html>`;

describe("a tabbed block", () => {
  const md = htmlToMarkdown(page);

  test("keeps the panels of the tabs not picked", () => {
    expect(md).toContain("curl example.com/install.sh | sudo sh");
    expect(md).toContain("curl example.com/install.sh | sh\n");
    expect(md).toContain("It runs as you, with no root.");
    expect(md).toContain("docker compose up -d");
  });

  test("puts each panel under its own tab's name, in the page's order", () => {
    const at = (text: string) => md.indexOf(text);
    expect(at("**Linux**")).toBeGreaterThan(-1);
    expect(at("**Linux**")).toBeLessThan(at("| sudo sh"));
    expect(at("| sudo sh")).toBeLessThan(at("**macOS**"));
    expect(at("**macOS**")).toBeLessThan(at("no root"));
    expect(at("no root")).toBeLessThan(at("**Docker**"));
    expect(at("**Docker**")).toBeLessThan(at("docker compose up -d"));
  });

  test("still drops what is hidden and is not a tab's panel", () => {
    expect(md).not.toContain("A dialog nobody opened.");
  });
});
