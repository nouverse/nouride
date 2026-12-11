/**
 * The conversation's active page in its header's ⋯ menu (`modules/chat/components/ActivePage.tsx`): its title, which
 * opens the page, and Let go; nothing where the conversation points at none. It was a bar of its own over every
 * conversation with a page, its Open the card's again and its switch seldom used: the bar is gone, and nothing is drawn
 * over the conversation for it.
 */

import { expect, test } from "bun:test";
import type { ActiveArtifact, ChatChoices } from "@nouride/wire";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const OWN: ChatChoices = { model: { own: "gemini-3.8-flash" }, effort: { own: "low" }, efforts: ["low", "medium", "high"] };
const CHOICES = [{ path: "artifacts/deck/slides.html", name: "deck" }, { path: "artifacts/menu/index.html", name: "menu" }];
const MENU: ActiveArtifact = { path: "artifacts/menu/index.html", name: "menu", page: "/dashboard/artifacts/nouva/artifacts/menu/index.html", choices: CHOICES };
const NONE: ActiveArtifact = { path: null, name: null, page: null, choices: CHOICES };
const ABOUT = { ok: true, title: "Menu Mie Ayam Pak Kumis", sha256: "aaa" };
const AT_REST = { "/chat/choices?session=ses_1": ok(OWN), "/chat/models": ok({ models: [] }), "/artifacts/about": ok(ABOUT) };

const more = () => dom.document.querySelector('button[aria-label="More for this conversation"]') as unknown as HTMLButtonElement | null;
const item = (selector: string) => dom.document.querySelector(selector) as unknown as HTMLElement | null;
/** The menu opened from the header's ⋯, as a person opens it. */
async function openMenu(): Promise<void> {
  await eventually(() => more() !== null, 4_000, "the header's ⋯");
  more()!.click();
  await eventually(() => dom.document.body.textContent?.includes("Delete conversation") === true, 2_000, "the menu");
}

/** Every PUT the page sends, answered in turn from `answers`. */
function recordPuts(answers: ActiveArtifact[]) {
  const puts: { path: string; body: unknown }[] = [];
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (init?.method !== "PUT") return (spy as typeof fetch)(input as RequestInfo, init);
    puts.push({ path: new URL(String(input), "http://localhost").pathname.replace(/^\/api\/control/, ""), body: JSON.parse(String(init.body)) });
    return Promise.resolve(new Response(JSON.stringify(answers.shift()), { status: 200, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  return { puts, restore: () => void (globalThis.fetch = spy) };
}

test("no bar over the conversation: the page is in the ⋯ menu by its title, and Let go sends the pointer away", async () => {
  answer({ ...AT_REST, "/sessions/ses_1/artifact": ok(MENU) });
  const record = recordPuts([NONE]);
  const seen = { bar: true, title: "", after: true };
  try {
    await renderPage("/chat/ses_1", async () => {
      await openMenu();
      await eventually(() => item("[data-active-title]")?.textContent === ABOUT.title, 3_000, "the page's title");
      seen.bar = dom.document.querySelector("[data-active-chip]") !== null;
      seen.title = item("[data-active-title]")!.textContent ?? "";
      item("[data-active-let-go]")!.click();
      await eventually(() => record.puts.length === 1, 2_000, "let go");
      await openMenu();
      await eventually(() => dom.document.body.textContent?.includes("Delete conversation") === true, 2_000, "the menu again");
      seen.after = item("[data-active-open]") !== null;
    });
  } finally {
    record.restore();
  }
  expect(seen).toEqual({ bar: false, title: ABOUT.title, after: false });
  expect(record.puts).toEqual([{ path: "/sessions/ses_1/artifact", body: { path: null } }]);
});

test("its title opens the page beside the chat, on the conversation's own address, so leaving its full screen comes back", async () => {
  answer({ ...AT_REST, "/sessions/ses_1/artifact": ok(MENU) });
  const seen = { at: "", panel: "" };
  await renderPage("/chat/ses_1", async (_host, app) => {
    await openMenu();
    await eventually(() => item("[data-active-open]") !== null, 3_000, "the page in the menu");
    item("[data-active-open]")!.click();
    await eventually(() => dom.document.querySelector("[data-artifact-view]") !== null, 2_000, "the page beside the chat");
    seen.at = `${app.location()}?artifact=${String(app.search().artifact)}`;
    seen.panel = `${dom.document.querySelector("[data-artifact-view]")!.getAttribute("data-artifact-view")} ${dom.document.querySelector("[data-artifact-view]")!.getAttribute("data-artifact-path")}`;
  });
  expect(seen).toEqual({ at: "/chat/ses_1?artifact=nouva/artifacts/menu/index.html", panel: "beside artifacts/menu/index.html" });
});

test("read again when a turn of the chat ends: the page it made is in the menu with no reload", async () => {
  const live = WIRE["/sessions/ses_1/live"] as { turn: Record<string, unknown> } & Record<string, unknown>;
  answer({ ...AT_REST, "/sessions/ses_1/artifact": ok(NONE), "/sessions/ses_1/live": ok({ ...live, turn: { ...live.turn, id: "turn_page", status: "running" } }) });
  const seen = { before: true, after: "" };
  await renderPage("/chat/ses_1", async () => {
    await eventually(() => dom.document.body.textContent?.includes("Show steps") === true, 4_000, "the turn at work");
    await openMenu();
    seen.before = item("[data-active-open]") !== null;
    more()!.click();
    // The turn wrote a page and ended: the chat's next read finds it over, and the page is read again.
    answer({ ...AT_REST, "/sessions/ses_1/artifact": ok(MENU), "/sessions/ses_1/live": ok({ ...live, turn: { ...live.turn, id: "turn_page", status: "done", endedAt: Date.now() } }) });
    await eventually(() => dom.document.body.textContent?.includes("Show steps") === true && !dom.document.body.textContent?.includes("Stop"), 6_000, "the turn over");
    await openMenu();
    await eventually(() => item("[data-active-title]")?.textContent === ABOUT.title, 6_000, "the page, read again");
    seen.after = item("[data-active-title]")!.textContent ?? "";
  });
  expect(seen).toEqual({ before: false, after: ABOUT.title });
});

test("nothing where the conversation points at none", async () => {
  answer({ ...AT_REST, "/sessions/ses_1/artifact": ok(NONE) });
  let found = true;
  await renderPage("/chat/ses_1", async () => {
    await openMenu();
    found = item("[data-active-open]") !== null || item("[data-active-let-go]") !== null;
  });
  expect(found).toBe(false);
});
