/**
 * A conversation's artifacts in its header (`modules/chat/components/ChatArtifacts.tsx`): a button beside the model with
 * how many the conversation made or changed, a list under it, newest first, each with Open and the one the conversation
 * points at marked with Let go. Read from the transcript's steps and the session's active page by one hook; the ⋯ menu
 * holds no page of its own any more.
 */

import { afterEach, expect, test } from "bun:test";
import type { ActiveArtifact, ChatChoices } from "@nouride/wire";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const OWN: ChatChoices = { model: { own: "gemini-3.8-flash" }, effort: { own: "low" }, efforts: ["low", "medium", "high"] };
const MENU_PAGE = "artifacts/menu/index.html";
const MENU_OTHER = "artifacts/menu/about.html";
const DECK_PAGE = "artifacts/deck/slides.html";
const choices = [{ path: DECK_PAGE, name: "deck" }, { path: MENU_PAGE, name: "menu" }];
const pointed = (path: string | null): ActiveArtifact => ({ path, name: path ? path.split("/")[1]! : null, page: path ? `/dashboard/artifacts/nouva/${path}` : null, choices });
const ABOUT = { ok: true, title: "Menu Mie Ayam Pak Kumis", sha256: "aaa", kind: "html", bytes: 100, pages: [{ path: "artifacts/menu/index.html", kind: "html" }] };

const transcript = WIRE["/sessions/ses_1/turns"] as { turns: Record<string, unknown>[] } & Record<string, unknown>;
const live = WIRE["/sessions/ses_1/live"] as Record<string, unknown>;
const NOT_WORKING = { ...live, turn: null };

let seq = 0;
/** A finished call that wrote a page: the step the daemon marks with the dashboard page of what it made. */
const wrote = (path: string, name: "write" | "edit") => ({ seq: (seq += 1), at: 1, kind: "tool_done", text: `${name} ok`, callId: `c${seq}`, name, ms: 0, page: `/artifacts/nouva/${path}` });
const turn = (id: string, at: number, steps: unknown[]) => ({ ...transcript.turns[0]!, id, startedAt: at, endedAt: at + 1_000, steps });
const NOW = Date.now();
/** Three turns: the menu made with a second page, the menu changed, a deck made after both. */
const THREE = [
  turn("turn_a", NOW - 3_600_000, [wrote(MENU_PAGE, "write"), wrote(MENU_OTHER, "write")]),
  turn("turn_b", NOW - 1_800_000, [wrote(MENU_PAGE, "edit"), wrote(MENU_PAGE, "edit")]),
  turn("turn_c", NOW - 300_000, [wrote(DECK_PAGE, "write")]),
];
const served = (turns: unknown[], active: ActiveArtifact) => ({
  "/chat/choices?session=ses_1": ok(OWN),
  "/chat/models": ok({ models: [] }),
  "/artifacts/about": ok(ABOUT),
  "/sessions/ses_1/turns": ok({ ...transcript, turns }),
  "/sessions/ses_1/live": ok(NOT_WORKING),
  "/sessions/ses_1/artifact": ok(active),
});

const restore: (() => void)[] = [];
afterEach(() => {
  for (const undo of restore.splice(0)) undo();
});
/** A window of that many pixels across: a `(min-width: …)` a page asks for matches where it has it. */
function atWidth(px: number): void {
  const view = dom.window as unknown as { matchMedia: (query: string) => unknown };
  const was = view.matchMedia;
  view.matchMedia = (query: string) => {
    const asked = /\(min-width: (\d+)px\)/.exec(query);
    return { matches: asked ? px >= Number(asked[1]) : false, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  };
  restore.push(() => (view.matchMedia = was));
}

const one = (selector: string) => dom.document.querySelector(selector) as unknown as HTMLElement | null;
const all = (selector: string) => [...dom.document.querySelectorAll(selector)] as unknown as HTMLElement[];
const headerButton = () => one("[data-chat-artifacts-button]");
const rows = () => all("[data-chat-artifacts] [data-chat-artifact]");
const more = () => one('button[aria-label="More for this conversation"]');

/** The header's button, once the conversation has been read. */
const buttonShown = () => eventually(() => headerButton() !== null, 4_000, "the artifacts button");
async function openList(): Promise<void> {
  await buttonShown();
  headerButton()!.click();
  await eventually(() => rows().length > 0, 2_000, "the list");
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

test("an artifact that only older turns wrote is counted and listed, and those turns are not read for it", async () => {
  const [menu, , deck] = THREE;
  const made = [{ steps: menu!.steps, startedAt: menu!.startedAt, endedAt: menu!.endedAt }];
  answer({ ...served(THREE, pointed(null)), "/sessions/ses_1/turns?limit=30&steps=fold": ok({ ...transcript, turns: [deck], more: deck!.startedAt, made }) });
  await renderPage("/chat/ses_1", async () => {
    await openList();
    expect([one("[data-chat-artifacts-count]")!.textContent, rows().map((row) => row.getAttribute("data-chat-artifact"))]).toEqual(["2", [DECK_PAGE, MENU_PAGE]]);
    // As it was made, and not as a turn nobody has read changed it since.
    expect(rows()[1]!.querySelectorAll("span.block")[1]!.textContent).toBe("Made 1 h ago");
  });
});

test("no button where the conversation made no artifact", async () => {
  answer(served([turn("turn_a", NOW - 1_000, [])], pointed(null)));
  const seen = { button: true as boolean };
  await renderPage("/chat/ses_1", async () => {
    await eventually(() => dom.document.body.textContent?.includes("No — 40% used.") === true, 4_000, "the conversation");
    await eventually(() => one('button[aria-label="More for this conversation"]') !== null, 2_000, "the header");
    seen.button = headerButton() !== null;
  });
  expect(seen.button).toBe(false);
});

test("an artifact counts once however often it changed and however many pages its folder has", async () => {
  answer(served(THREE, pointed(null)));
  const seen = { count: "", label: "", icon: false };
  await renderPage("/chat/ses_1", async () => {
    await buttonShown();
    seen.count = one("[data-chat-artifacts-count]")!.textContent ?? "";
    seen.label = headerButton()!.getAttribute("aria-label") ?? "";
    seen.icon = headerButton()!.querySelector("svg") !== null;
  });
  // The menu's two pages written, then edited twice: one. The deck: two.
  expect(seen).toEqual({ count: "2", label: "2 artifacts in this conversation", icon: true });
});

test("the list is newest first with each one's picture mark, title, when it was made or last changed, and Open", async () => {
  answer(served(THREE, pointed(null)));
  const seen = { order: [] as string[], lines: [] as string[], titles: [] as string[], opens: 0, heading: "" };
  await renderPage("/chat/ses_1", async () => {
    await openList();
    seen.order = rows().map((row) => row.getAttribute("data-chat-artifact") ?? "");
    seen.lines = rows().map((row) => row.querySelectorAll("span.block")[1]?.textContent ?? "");
    seen.titles = rows().map((row) => row.querySelector("span.truncate")?.textContent ?? "");
    seen.opens = all("[data-chat-artifacts] [data-artifact-open]").length;
    seen.heading = one("[data-chat-artifacts]")!.textContent ?? "";
  });
  expect(seen.order).toEqual([DECK_PAGE, MENU_PAGE]);
  expect(seen.lines).toEqual(["Made 5 min ago", "Changed 30 min ago"]);
  expect(seen.titles).toEqual([ABOUT.title, ABOUT.title]);
  expect(seen.opens).toBe(2);
  expect(seen.heading).toContain("newest first");
});

test("the active one is marked and carries Let go, which sends the pointer away and keeps it listed", async () => {
  answer(served(THREE, pointed(MENU_PAGE)));
  const record = recordPuts([pointed(null)]);
  const seen = { marked: [] as string[], letGoOn: [] as string[], after: [] as string[], countAfter: "" };
  try {
    await renderPage("/chat/ses_1", async () => {
      await openList();
      seen.marked = rows().filter((row) => row.hasAttribute("data-active")).map((row) => row.getAttribute("data-chat-artifact")!);
      seen.letGoOn = rows().filter((row) => row.querySelector("[data-active-let-go]")).map((row) => row.getAttribute("data-chat-artifact")!);
      one("[data-active-let-go]")!.click();
      await eventually(() => record.puts.length === 1, 2_000, "let go");
      await eventually(() => all("[data-active]").length === 0, 2_000, "the mark gone");
      seen.after = rows().map((row) => row.getAttribute("data-chat-artifact") ?? "");
      seen.countAfter = one("[data-chat-artifacts-count]")!.textContent ?? "";
    });
  } finally {
    record.restore();
  }
  expect(seen).toEqual({ marked: [MENU_PAGE], letGoOn: [MENU_PAGE], after: [DECK_PAGE, MENU_PAGE], countAfter: "2" });
  expect(record.puts).toEqual([{ path: "/sessions/ses_1/artifact", body: { path: null } }]);
});

test("a Let go the daemon refuses is said in its own words, and the page stays marked", async () => {
  answer(served(THREE, pointed(MENU_PAGE)));
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) =>
    init?.method === "PUT" ? Promise.resolve(Response.json({ error: "this conversation has ended" }, { status: 409 })) : spy(input as RequestInfo, init)) as typeof fetch;
  let marked = 0;
  try {
    await renderPage("/chat/ses_1", async () => {
      await openList();
      one("[data-active-let-go]")!.click();
      await eventually(() => dom.document.body.textContent?.includes("this conversation has ended") === true, 2_000, "the refusal said");
      marked = all("[data-active]").length;
    });
  } finally {
    globalThis.fetch = spy;
  }
  expect(marked).toBe(1);
});

test("a page of the active artifact's folder marks it, not only the page it was last written at", async () => {
  answer(served(THREE, pointed(MENU_OTHER)));
  let marked = "";
  await renderPage("/chat/ses_1", async () => {
    await openList();
    marked = all("[data-active]").map((row) => row.getAttribute("data-chat-artifact")).join();
  });
  expect(marked).toBe(MENU_PAGE);
});

test("what the conversation points at is listed even when no turn it holds wrote it, so it can be let go of", async () => {
  answer(served([turn("turn_a", NOW - 1_000, [])], pointed(MENU_PAGE)));
  const seen = { count: "", rows: [] as string[], letGo: false };
  await renderPage("/chat/ses_1", async () => {
    await openList();
    seen.count = one("[data-chat-artifacts-count]")!.textContent ?? "";
    seen.rows = rows().map((row) => row.getAttribute("data-chat-artifact") ?? "");
    seen.letGo = one("[data-active-let-go]") !== null;
  });
  expect(seen).toEqual({ count: "1", rows: [MENU_PAGE], letGo: true });
});

test("an account that only reads sees the list and Open, and no Let go", async () => {
  answer({ ...served(THREE, pointed(MENU_PAGE)), "/auth/me": ok({ ...(WIRE["/auth/me"] as object), role: "viewer", user: { ...((WIRE["/auth/me"] as { user: object }).user), role: "viewer" } }) });
  const seen = { rows: 0, letGo: true, marked: false };
  await renderPage("/chat/ses_1", async () => {
    await openList();
    seen.rows = rows().length;
    seen.letGo = one("[data-active-let-go]") !== null;
    seen.marked = one("[data-active-mark]") !== null;
  });
  expect(seen).toEqual({ rows: 2, letGo: false, marked: true });
});

test("Open shows the page beside the chat, as a card's Open does, and puts the list away", async () => {
  answer(served(THREE, pointed(null)));
  const seen = { at: "", panel: "", listOpen: true };
  await renderPage("/chat/ses_1", async (_host, app) => {
    await openList();
    (rows().find((row) => row.getAttribute("data-chat-artifact") === DECK_PAGE)!.querySelector("[data-artifact-open]") as unknown as HTMLElement).click();
    await eventually(() => one("[data-artifact-view]") !== null, 2_000, "the page beside the chat");
    seen.at = `${app.location()}?pane=${String(app.search().pane)}`;
    seen.panel = `${one("[data-artifact-view]")!.getAttribute("data-artifact-view")} ${one("[data-artifact-view]")!.getAttribute("data-artifact-path")}`;
    await eventually(() => rows().length === 0, 2_000, "the list put away");
    seen.listOpen = rows().length > 0;
  });
  expect(seen).toEqual({ at: `/chat/ses_1?pane=artifact:nouva/${DECK_PAGE}`, panel: `beside ${DECK_PAGE}`, listOpen: false });
});

test("a turn that writes a page is counted with no reload", async () => {
  answer({ ...served([turn("turn_a", NOW - 60_000, [])], pointed(null)), "/sessions/ses_1/live": ok({ ...live, turn: { ...(live.turn as object), id: "turn_page", status: "running" } }) });
  const seen = { before: true as boolean, after: "", rows: [] as string[] };
  await renderPage("/chat/ses_1", async () => {
    await eventually(() => dom.document.body.textContent?.includes("Show steps") === true, 4_000, "the turn at work");
    seen.before = headerButton() !== null;
    // The turn wrote a page and ended: the next read finds it over, and the transcript and the active page are read again.
    answer({ ...served([turn("turn_a", NOW - 60_000, []), turn("turn_page", NOW - 1_000, [wrote(DECK_PAGE, "write")])], pointed(null)), "/sessions/ses_1/live": ok({ ...live, turn: { ...(live.turn as object), id: "turn_page", status: "done", endedAt: Date.now() } }) });
    await eventually(() => headerButton() !== null, 8_000, "the button after the turn");
    seen.after = one("[data-chat-artifacts-count]")!.textContent ?? "";
    headerButton()!.click();
    await eventually(() => rows().length > 0, 2_000, "the list");
    seen.rows = rows().map((row) => row.getAttribute("data-chat-artifact") ?? "");
  });
  expect(seen).toEqual({ before: false, after: "1", rows: [DECK_PAGE] });
});

test("the cards under the replies read the same artifacts: two pages of one folder are one card", async () => {
  answer(served(THREE, pointed(null)));
  let cards: string[] = [];
  await renderPage("/chat/ses_1", async () => {
    await eventually(() => all("[data-artifact-card]").length >= 3, 4_000, "the cards");
    cards = all("[data-artifact-card]").map((card) => card.getAttribute("data-artifact-card") ?? "");
  });
  // Turn a wrote two pages of the menu: one card. Turn b changed one, and turn c made the deck.
  expect(cards).toEqual([MENU_PAGE, MENU_PAGE, DECK_PAGE]);
});

test("a reply's card stands at the first page of those its turn wrote: the index, else the first written", async () => {
  const page = (folder: string, name: string) => `artifacts/${folder}/${name}`;
  answer(served([
    // The index written between its notes and its table: the index, whichever the turn wrote last.
    turn("turn_a", NOW - 4_000_000, [wrote(page("kedai", "catatan.md"), "write"), wrote(page("kedai", "index.html"), "write"), wrote(page("kedai", "data.csv"), "write")]),
    // No HTML index: the markdown one.
    turn("turn_b", NOW - 3_000_000, [wrote(page("nota", "harga.md"), "write"), wrote(page("nota", "index.md"), "write")]),
    // No index at all: the first the turn wrote, not the last and not the first by name.
    turn("turn_c", NOW - 2_000_000, [wrote(page("media", "klip.mp4"), "write"), wrote(page("media", "bunyi.mp3"), "write")]),
    // A later turn that changed only the notes of the first: its card is at the notes.
    turn("turn_d", NOW - 1_000_000, [wrote(page("kedai", "catatan.md"), "edit")]),
  ], pointed(null)));
  const seen = { cards: [] as string[], listed: [] as string[] };
  await renderPage("/chat/ses_1", async () => {
    await eventually(() => all("[data-artifact-card]").length >= 4, 4_000, "the cards");
    seen.cards = all("[data-artifact-card]").map((card) => card.getAttribute("data-artifact-card") ?? "");
    await openList();
    seen.listed = rows().map((row) => row.getAttribute("data-chat-artifact") ?? "");
  });
  expect(seen.cards).toEqual([page("kedai", "index.html"), page("nota", "index.md"), page("media", "klip.mp4"), page("kedai", "catatan.md")]);
  // The header's list reads the same: each at its newest turn's first page.
  expect(seen.listed).toEqual([page("kedai", "catatan.md"), page("media", "klip.mp4"), page("nota", "index.md")]);
});

test("the ⋯ menu holds no active page: the artifacts are in the header", async () => {
  answer(served(THREE, pointed(MENU_PAGE)));
  const seen = { items: true as boolean, menu: "" };
  await renderPage("/chat/ses_1", async () => {
    await buttonShown();
    more()!.click();
    await eventually(() => dom.document.body.textContent?.includes("Delete conversation") === true, 2_000, "the menu");
    seen.items = one("[data-active-open]") !== null || one("[data-active-let-go]") !== null || dom.document.body.textContent?.includes("Let go of this page") === true;
  });
  expect(seen.items).toBe(false);
});

test("from a laptop's width the list opens under its button, as a dialog", async () => {
  atWidth(1280);
  answer(served(THREE, pointed(null)));
  const seen = { dialog: false, sheet: false };
  await renderPage("/chat/ses_1", async () => {
    await openList();
    seen.dialog = one('[role="dialog"][aria-label="Artifacts in this conversation"] [data-chat-artifacts]') !== null;
    seen.sheet = one("[data-sheet]") !== null;
  });
  expect(seen).toEqual({ dialog: true, sheet: false });
});

test("on a phone the button keeps its icon and its number, and the list is the sheet from the foot, a phone's width", async () => {
  atWidth(390);
  answer(served(THREE, pointed(MENU_PAGE)));
  const seen = { count: "", icon: false, sheet: false, open: false, opens: 0, letGo: false };
  await renderPage("/chat/ses_1", async () => {
    await openList();
    const box = one("[data-chat-artifacts]")?.closest("[data-sheet]") as unknown as HTMLElement | null;
    seen.count = one("[data-chat-artifacts-count]")!.textContent ?? "";
    seen.icon = headerButton()!.querySelector("svg") !== null;
    seen.sheet = box !== null;
    seen.open = box?.hasAttribute("data-open") ?? false;
    seen.opens = box?.querySelectorAll("[data-artifact-open]").length ?? 0;
    seen.letGo = box?.querySelector("[data-active-let-go]") !== null;
  });
  expect(seen).toEqual({ count: "2", icon: true, sheet: true, open: true, opens: 2, letGo: true });
});
