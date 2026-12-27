/**
 * A connector added on the Connectors page, by hand or from the catalog, says it is being added: under a name that is
 * taken the daemon refuses it, and the form says so in the page's words. It was saved over the one of that name, and
 * was handed the key kept for that one; an entry of the catalog comes with a name its publisher chose.
 */

import { expect, test } from "bun:test";
import { answer, enabled, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const TAKEN = "There is a connector with this name already. Give this one another name, or change the one that is there from its own card.";
const refused = { status: 400, body: { error: "there is a server named notion in the library already", plain: TAKEN } };
const button = (host: HTMLElement, label: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === label) as HTMLButtonElement | undefined;
const field = (host: HTMLElement, placeholder: string) => host.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement;

/** Press `label`, and wait for the page to show what comes of it. */
async function press(host: HTMLElement, label: string, shows: () => boolean): Promise<void> {
  await eventually(() => button(host, label) !== undefined, 3_000, label);
  button(host, label)!.click();
  await eventually(shows, 3_000, `what "${label}" shows`);
}

test("added by hand under a name that is taken: refused in the page's words, with what was typed kept", async () => {
  await renderPage("/mcp", async (host) => {
    const record = recordPosts({ "/mcp/library": refused });
    await press(host, "Add connector", () => field(host, "github") !== null);
    type(field(host, "github"), "notion");
    type(field(host, "python3 / npx"), "npx");
    await enabled(host, "Add Connector");
    await press(host, "Add Connector", () => host.textContent!.includes(TAKEN));
    record.restore();
    expect(record.posts.map((post) => [post.path, post.body])).toEqual([["/mcp/library", { name: "notion", adding: true, transport: "stdio", perAgent: false, enable: [], command: "npx", args: [] }]]);
    expect(field(host, "github").value).toBe("notion");
  });
});

test("an entry of the catalog is one being added too, under the name it came with", async () => {
  const entry = { name: "io.example/notion", version: "1.0.0", description: "What it does.", publisher: "io.example", runsVia: "remote" };
  const draft = { source: "io.example/notion v1.0.0", name: "notion", transport: "streamable-http", url: "https://notion.example/mcp", runsVia: "remote", notes: [] };
  answer({
    "/mcp/catalog": { status: 200, body: { entries: [entry], total: 1, syncedAt: null } },
    "/mcp/catalog/entry": { status: 200, body: { name: entry.name, result: { draft } } },
  });
  await renderPage("/mcp", async (host) => {
    const record = recordPosts({ "/mcp/library": refused });
    ([...host.querySelectorAll('[role="tab"]')].find((one) => one.textContent?.includes("Explore")) as HTMLElement).click();
    await press(host, "Add", () => field(host, "github")?.value === "notion");
    await press(host, "Add Connector", () => host.textContent!.includes(TAKEN));
    record.restore();
    expect(record.posts.map((post) => post.body)).toMatchObject([{ name: "notion", adding: true, url: "https://notion.example/mcp" }]);
  });
});

test("one that is there, edited from its card, is changed: nothing says it is being added", async () => {
  await renderPage("/mcp", async (host) => {
    const record = recordPosts({ "/mcp/library": { status: 200, body: { ok: true, restartRequired: false } } });
    await press(host, "Edit", () => button(host, "Save Changes") !== undefined);
    button(host, "Save Changes")!.click();
    await eventually(() => record.posts.length === 1, 3_000, "the save");
    record.restore();
    expect(record.posts[0]!.body).toMatchObject({ name: "notion", url: "https://mcp.notion.com/mcp" });
    expect(record.posts[0]!.body).not.toHaveProperty("adding");
  });
});
