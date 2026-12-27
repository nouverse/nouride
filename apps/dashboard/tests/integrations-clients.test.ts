/**
 * The apps the Integrations page offers to connect to this install's agents (`modules/integrations/clients.tsx`): each
 * with the settings it takes, this install's address already in them. Cursor was one of them and is not any more,
 * taken out with Cursor CLI; the others stand as they were.
 */

import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { McpClients } from "@/modules/integrations/clients";

test("the apps offered are Claude Code, VS Code and Zed, with a way to test by hand; Cursor is not one", () => {
  const drawn = renderToStaticMarkup(createElement(McpClients, { url: "https://box.example.test/mcp", token: null, name: "nouride" }));
  const tabs = [...drawn.matchAll(/<button[^>]*role="tab"[^>]*><span>([^<]*)<\/span><\/button>/g)].map((match) => match[1]);
  expect(tabs).toEqual(["Claude Code", "VS Code", "Zed", "Test with curl"]);
  // By its name: the page's own styles have a class of that word.
  expect(drawn).not.toContain("Cursor");
  // The first one's settings carry this install's address, and a place for the key where none is on screen.
  expect(drawn).toContain("claude mcp add --transport http nouride https://box.example.test/mcp");
  expect(drawn).toContain("&lt;token&gt;");
});
