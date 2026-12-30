/**
 * An artifact whose page is not there (deleted, or moved out of the folder) opened beside its chat or on its own
 * address (`ArtifactView.tsx`). The daemon answers `/artifacts/about` with a 404; the view says so, once, and stays.
 *
 * It looped: the first answer drew the HTML page's view, whose own reading of the same query started a fetch on mount,
 * which made the query pending again, which drew the opening spinner in its place, which unmounted it, and round again,
 * dozens of times a second: the pane blinked, and the page's ids were asked for on every turn of it.
 */

import { expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually, sleep } from "./wait.ts";

useMountHarness();

const GONE = { "/artifacts/about": { status: 404, body: { error: "That artifact is not there.", plain: "That artifact is not there." } }, "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } } };
const page = () => dom.document as unknown as Document;
const one = (selector: string) => page().querySelector(selector) as HTMLElement | null;

for (const [where, address] of [
  ["beside its chat", "/chat/ses_1?pane=artifact:nouva/artifacts/pempek/index.html"],
  ["on its own address", "/artifacts/nouva/artifacts/pempek/index.html?from=ses_1"],
] as const) {
  test(`a page that is not there says so and stays, ${where}`, async () => {
    answer(GONE);
    const record = recordPosts();
    const seen = { said: "", spinners: 0, frames: 0, ids: 0 };
    try {
      await renderPage(address, async () => {
        await eventually(() => one("[data-artifact-gone]") !== null, 3_000, "the page said to be not there");
        // The loop turned hundreds of times a second: this is many turns of it, and a page that stays does nothing.
        await sleep(300);
        seen.said = one("[data-artifact-gone]")?.textContent ?? "";
        seen.spinners = page().querySelectorAll("[data-artifact-opening]").length;
        seen.frames = page().querySelectorAll("[data-artifact-frame]").length;
      });
      seen.ids = record.posts.filter((post) => post.path === "/artifacts/ids").length;
    } finally {
      record.restore();
    }
    expect(seen).toMatchObject({ spinners: 0, frames: 0, ids: 0 });
    expect(seen.said).toContain("That artifact is not there.");
  });
}

test("words not saved somewhere else do not keep a deleted page on show", async () => {
  const about = { ok: true, title: null, kind: "markdown", bytes: 2, pages: [], sha256: "aaa", picture: null };
  answer({ "/artifacts/about": { status: 200, body: about }, "/artifacts/text": { status: 200, body: { ok: true, text: "# Notes", sha256: "aaa", masked: false } } });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { useUnsaved } = await import("@/commons/lib/unsaved");
  const Elsewhere = () => (useUnsaved(true), null);
  let said = "";
  await renderPage("/artifacts/nouva/artifacts/pempek/notes.md", async (_host, app) => {
    const root = createRoot(page().createElement("div"));
    root.render(React.createElement(Elsewhere));
    try {
      await eventually(() => app.queryClient.getQueryData(["artifact-about", "nouva", "artifacts/pempek/notes.md"]) !== undefined, 3_000, "the page told of");
      answer(GONE);
      await app.queryClient.invalidateQueries({ queryKey: ["artifact-about"] });
      await eventually(() => one("[data-artifact-gone]") !== null, 3_000, "the page said to be not there");
      said = one("[data-artifact-gone]")!.textContent ?? "";
    } finally {
      root.unmount();
    }
  });
  expect(said).toContain("That artifact is not there.");
});

test("Back on a page opened by its link goes Home", async () => {
  answer(GONE);
  let went = "";
  await renderPage("/artifacts/nouva/artifacts/pempek/index.html", async (_host, app) => {
    await eventually(() => one("[data-back]") !== null, 3_000, "the bar");
    one("[data-back]")!.click();
    await eventually(() => app.location() === "/", 3_000, "Home");
    went = app.location();
  });
  expect(went).toBe("/");
});
