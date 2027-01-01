/**
 * None of Nouride's own files opens in a new tab.
 *
 * A chat's attachment, a mission's file, a picture's "open", a code block's page, an HTML preview and the Workspace's
 * PDFs each opened the file itself with `target="_blank"`. Nouride Home's desktop app keeps one window, so that was
 * the window: the file drawn bare, with no dashboard and no way back. They open the dashboard's preview page
 * (`ToView`, `modules/view`) or are drawn where they are.
 *
 * A new tab is for an address outside Nouride: a provider's console, the manual, a link an agent wrote. Each place
 * that opens one is listed here with what it opens; a new one fails until it is listed as outside, which is the
 * moment to ask whether it is.
 *
 * One press is a new tab by its own name: **Open in a tab**, on the bar of a conversation's file open beside the chat.
 * What it opens is the dashboard's preview page of the file, never the file itself, so where there is one window it
 * is that page, with the dashboard and its way back.
 */

import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ToView } from "@/commons/components/ui/ToView";

const SRC = join(import.meta.dir, "..", "src");

/** Each file that opens a new tab, how many times, and what is opened: never one of Nouride's files itself. */
const OUTSIDE: Record<string, [count: number, what: string]> = {
  "commons/components/agents/CliSignIn.tsx": [1, "a coding CLI's sign-in page, on its maker's site"],
  "commons/components/artifacts/SharePanel.tsx": [1, "the manual, on how a guest link gets an address"],
  "commons/components/files/FilePane.tsx": [1, "Open in a tab: the dashboard's preview page of a conversation's file, not the file"],
  "commons/components/mcp/McpExplore.tsx": [1, "an MCP server's own page"],
  "commons/components/mcp/McpServerLogin.tsx": [2, "an MCP server's sign-in, on its own site: the tab opened for it, and its link"],
  "commons/components/providers/KeyHints.tsx": [1, "where a provider hands out its keys"],
  "commons/components/ui/markdown/Picture.tsx": [1, "a picture an agent's text names on the web"],
  "commons/components/ui/markdown/inline.tsx": [2, "a link an agent wrote to the web, as a link and as an address in code"],
  "commons/lib/open-in-tab.ts": [1, "the tab itself, for whoever asks for one ahead of its address: each of them is listed here too"],
  "modules/home/components/BoxStatus.tsx": [1, "the docs page a daemon warning on Home points to, on nouride.com"],
  "modules/automations/components/Reach.tsx": [1, "the manual"],
  "modules/box/components/LocalCard.tsx": [1, "this box by its name on the local network"],
  "modules/box/index.page.tsx": [2, "the box's own pages at Nouverse"],
  "modules/connected-apps/components/SetUp.tsx": [1, "the manual, on how an app on the internet reaches this server"],
  "modules/license/components/ConnectCard.tsx": [1, "the page at Nouverse where a license is given to this machine"],
  "modules/license/components/Editions.tsx": [2, "Nouride Pro in the Nouverse Vault, for its price where none is here; the manual's page with Community's license"],
  "modules/license/components/HeldCard.tsx": [1, "the license in its owner's Nouverse Library, where it is moved"],
  "modules/license/components/Nou.tsx": [1, "Nouverse's page about its credit"],
  "modules/license/components/ProFoot.tsx": [3, "Nouride Pro in the Nouverse Vault, and the page there that gives this machine a license; the manual, or the owner's Nouverse Library"],
  "modules/llm-gateway/index.page.tsx": [2, "the gateway's console and its manual"],
  "modules/login/index.page.tsx": [1, "the manual"],
  "modules/memories/knowledge/pending.tsx": [1, "the web page a document was read from"],
  "modules/models/components/CodingClis.tsx": [1, "a coding CLI's own pages"],
  "modules/models/index.page.tsx": [1, "the manual"],
  "modules/settings/index.page.tsx": [2, "the manual and the community"],
  "modules/setup/ConnectAccounts.tsx": [2, "a provider's sign-in page"],
  "modules/skills/explore.panel.tsx": [1, "a skill's page on the hub"],
  "modules/update/InstallCard.tsx": [1, "a release's notes"],
  "modules/web-search/components/Guides.tsx": [1, "a search service's own pages"],
};

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sources(join(folder, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(folder, entry.name)] : []));
}

test("a new tab is opened only where it is listed, for an address outside Nouride", () => {
  const found: Record<string, number> = {};
  for (const file of sources(SRC)) {
    const opens = readFileSync(file, "utf8").match(/target="_blank"|window\.open\(|(?<!function )openTabAhead\(/g)?.length ?? 0;
    if (opens > 0) found[relative(SRC, file)] = opens;
  }
  // Fail-open guards: the walk found the sources, and the list is not everything.
  expect(Object.keys(found).length).toBeGreaterThan(10);
  expect(found).toEqual(Object.fromEntries(Object.entries(OUTSIDE).map(([file, [count]]) => [file, count])));
});

test("what draws or links Nouride's own files opens no tab: the chat's files, a picture opened large, a block's page, a page's preview, a file of the data folder", () => {
  for (const file of ["commons/components/chat/Attachments.tsx", "commons/components/chat/Album.tsx", "commons/components/ui/Lightbox.tsx", "commons/components/ui/CodeBlock.tsx", "commons/components/ui/HtmlPreview.tsx", "commons/components/ui/HtmlFrame.tsx", "commons/components/ui/MarkdownPreview.tsx", "commons/components/ui/FilePath.tsx", "commons/components/ui/ToView.tsx", "commons/components/files/FileView.tsx", "commons/components/files/Shown.tsx", "commons/components/files/FolderList.tsx", "modules/view/view.page.tsx", "modules/missions/components/MissionResult.tsx"]) {
    const source = readFileSync(join(SRC, file), "utf8");
    expect({ file, opens: /_blank|window\.open/.test(source) }).toEqual({ file, opens: false });
  }
});

test("a link to one of them is to the preview page, in this window", () => {
  const link = renderToStaticMarkup(createElement(ToView, { src: "/api/control/sessions/ses_1/turns/turn_1/files/0", name: "report.pdf", children: "report.pdf" }));
  expect(link).toContain('href="/dashboard/view?src=%2Fapi%2Fcontrol%2Fsessions%2Fses_1%2Fturns%2Fturn_1%2Ffiles%2F0&amp;name=report.pdf"');
  expect(link).not.toContain("target=");
});
