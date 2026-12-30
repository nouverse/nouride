/**
 * Edit follows the page's file (`use-edit-follows.ts`, `use-page-version.ts`). A person in Edit asked the agent for a
 * change, the agent wrote it, and Edit went on showing the copy it had opened on until it was closed and opened again.
 * Here: with nothing unsaved the page is opened again through Preview, whose scripts draw it; with words not saved they are kept and
 * a line says whose change waits, until they are saved, dropped or taken back; and the person's own Save, which
 * changes the file too, is no change of the agent's: no second load, no line saying the agent changed it.
 */

import { beforeEach, expect, test } from "bun:test";
import { rendersSettled } from "./borrowed-globals.ts";
import { answer, dom, recordPosts, renderPage, useMountHarness, viewsAsked } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
beforeEach(() => dom.localStorage.clear());

const ok = (body: unknown) => ({ status: 200, body });
const FULL = "/artifacts/nouva/artifacts/pempek/index.html?from=ses_1";
const CHECKED = { ok: true, textElements: 4, findings: [], note: "0", plain: "" };
/** The daemon with the page's file at `sha256`. */
const fileAt = (sha256: string, title = "Pempek Cek Ayu") => ({ "/artifacts/about": ok({ ok: true, title, sha256, kind: "html", bytes: 100, pages: [{ path: "artifacts/pempek/index.html", kind: "html" }] }), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
const EDIT_SRC = "/api/control/preview/artifact/edit?agent=nouva&n=1";
const ANSWERS = { "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }), "/artifacts/edit-view": ok({ src: EDIT_SRC }), "/artifacts/edit": ok({ ok: true, saved: ["t1"], sha256: "mine", logged: true, note: "1 saved", plain: "Saved 1." }) };

type Client = { invalidateQueries: (filter: { queryKey: string[] }) => Promise<void> };
const frame = () => dom.document.querySelector("[data-artifact-frame]") as unknown as HTMLIFrameElement | null;
const press = (selector: string) => (dom.document.querySelector(selector) as unknown as HTMLElement).click();
const behind = () => dom.document.querySelector("[data-page-changed]")?.textContent ?? null;
const unsaved = () => dom.document.querySelector("[data-changes]")?.getAttribute("data-changes") ?? null;
const bar = () => dom.document.querySelector("[data-artifact-bar]")?.textContent ?? "";
const edited = (posts: { path: string; body: unknown }[]) => posts.filter((post) => post.path === "/artifacts/edit-view").map((post) => post.body as { path: string; channel: string; shown?: string });

function tell(from: unknown, data: unknown) {
  const Message = (dom.window as unknown as { MessageEvent: typeof MessageEvent }).MessageEvent;
  dom.window.dispatchEvent(new Message("message", { data, source: from as never }) as never);
}
const toldUntil = (data: unknown, done: () => boolean, what: string) => eventually(() => (tell(frame()!.contentWindow, data), done()), 3_000, what);

/** Edit opened and its script heard: this load's channel. */
async function openEdit(record: { posts: { path: string; body: unknown }[] }): Promise<string> {
  await eventually(() => dom.document.querySelector('[data-mode="edit"]:not([disabled])') !== null, 3_000, "Edit");
  press('[data-mode="edit"]');
  await eventually(() => edited(record.posts).length === 1 && frame()?.getAttribute("data-artifact-frame") === "edit", 4_000, "the frame for editing");
  const channel = edited(record.posts)[0]!.channel;
  await toldUntil({ kind: "ready", count: 2, nrArtifact: channel }, () => dom.document.querySelector("[data-edit-ready]")?.getAttribute("data-edit-ready") === "2", "ready");
  return channel;
}

const words = (channel: string, after: string) => ({ kind: "edit", nrArtifact: channel, id: "t1", before: ["Pempek asli Palembang"], after: [after], computed: null });

let reads = 0;
/**
 * The file read at `sha256`, and what that read does to the page done. The harness answers a read at once, so a read
 * counted is not a read drawn: each read here has a title of its own, which the bar draws, and the second one drawn
 * means the first one's effects have run.
 */
async function readAt(client: Client, sha256: string): Promise<void> {
  for (const _ of [1, 2]) {
    const title = `Pempek, read ${++reads}`;
    answer(fileAt(sha256, title));
    await client.invalidateQueries({ queryKey: ["artifact-about"] });
    await eventually(() => bar().includes(title), 3_000, `the file at ${sha256}, read and drawn`);
  }
}

test("with nothing unsaved, what the agent wrote is opened again through Preview: its scripts draw it, and Edit is made from that", async () => {
  // Made from the file alone, a page whose charts and figures its scripts draw came back empty in Edit, since no
  // script runs there: the person had to go to Preview and back to Edit to see the agent's change.
  answer(fileAt("aaa"));
  const record = recordPosts(ANSWERS);
  const DRAWN = "<!doctype html><html><body><svg data-mid='c1'><rect/></svg>Rp 2.412.000</body></html>";
  const seen = { before: 0, preview: "", again: {} as { path: string; channel: string; shown?: string }, first: "", note: null as string | null, after: "" };
  try {
    await renderPage(FULL, async () => {
      seen.first = await openEdit(record);
      seen.before = edited(record.posts).length;
      // The agent's turn wrote the page. Nothing here asks for the hash: Edit reads it by its own clock, as Preview does.
      answer(fileAt("bbb"));
      // Preview first, on the page's new version.
      await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view" && frame()?.getAttribute("data-version") === "1", 8_000, "Preview on the new page");
      seen.preview = frame()!.getAttribute("data-version")!;
      // Preview's script says the page is shown, and hands over the page as its scripts drew it when Edit asks.
      const channel = viewsAsked(record.posts).at(-1)!.channel;
      await eventually(() => (tell(frame()!.contentWindow, { nrArtifact: channel, kind: "shown", page: "index.html" }), tell(frame()!.contentWindow, { nrArtifact: channel, kind: "snapshot", page: "index.html", html: DRAWN }), edited(record.posts).length === 2), 4_000, "Edit made again from what Preview drew");
      seen.again = edited(record.posts)[1]!;
      await eventually(() => frame()?.getAttribute("data-artifact-frame") === "edit", 3_000, "Edit again");
      seen.after = frame()!.getAttribute("data-artifact-frame")!;
      seen.note = behind();
    });
  } finally {
    record.restore();
  }
  expect(seen.before).toBe(1);
  expect(seen.preview).toBe("1");
  expect(seen.again.path).toBe("artifacts/pempek/index.html");
  expect(seen.again.shown).toBe(DRAWN);
  expect(seen.again.channel).not.toBe(seen.first);
  expect(seen.after).toBe("edit");
  expect(seen.note).toBeNull();
  expect(edited(record.posts)).toHaveLength(2);
}, 25_000);

test("words not saved are kept and a line says whose change waits; taken back, the page is opened again", async () => {
  answer(fileAt("aaa"));
  const record = recordPosts(ANSWERS);
  const seen = { line: null as string | null, kept: null as string | null, opened: 0, after: null as string | null };
  try {
    await renderPage(FULL, async (_host, app) => {
      const channel = await openEdit(record);
      await toldUntil(words(channel, "Pempek paling enak"), () => unsaved() === "1", "a change");
      await readAt(app.queryClient as never, "bbb");
      await eventually(() => behind() !== null, 4_000, "the line");
      await readAt(app.queryClient as never, "bbb");
      seen.line = behind();
      seen.kept = unsaved();
      seen.opened = edited(record.posts).length;
      // The person takes the words back: nothing is unsaved, so the page is opened again, by Preview.
      await toldUntil(words(channel, "Pempek asli Palembang"), () => unsaved() === null, "the change taken back");
      await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 4_000, "Preview on the new page");
      // Said until it is heard, as a browser says it: the page's script first, then the frame's load. Each said again
      // moves nothing, and the load after "shown" did put the wait back to the page's whole load.
      const shownBy = viewsAsked(record.posts).at(-1)!.channel;
      const Loaded = (dom.window as unknown as { Event: typeof Event }).Event;
      const sayLoaded = () => (tell(frame()!.contentWindow, { nrArtifact: shownBy, kind: "shown", page: "index.html" }), frame()!.dispatchEvent(new Loaded("load") as never));
      await eventually(() => (sayLoaded(), edited(record.posts).length === 2), 4_000, "the page made for editing again");
      await eventually(() => behind() === null, 2_000, "the line gone");
      seen.after = behind();
    });
  } finally {
    record.restore();
  }
  expect(seen.line).toBe("Nouva changed this page: Save or Discard to see it.");
  expect(seen.kept).toBe("1");
  expect(seen.opened).toBe(1);
  expect(seen.after).toBeNull();
});

test("a read that fails, or says the page is gone, leaves the frame and the words not saved in it", async () => {
  answer(fileAt("aaa"));
  const record = recordPosts(ANSWERS);
  const seen = { cut: null as string | null, same: false, deleted: null as string | null, loads: 0 };
  try {
    await renderPage(FULL, async (_host, app) => {
      const channel = await openEdit(record);
      const before = frame();
      await toldUntil(words(channel, "Pempek paling enak"), () => unsaved() === "1", "a change");
      for (const [status, at] of [[502, "cut"], [404, "deleted"]] as const) {
        answer({ ...fileAt("aaa"), "/artifacts/about": { status, body: { error: "no" } } });
        await app.queryClient.refetchQueries({ queryKey: ["artifact-about"] });
        await rendersSettled();
        seen[at] = unsaved();
      }
      // The frame itself, not one like it: what was typed lives in it.
      seen.same = frame() === before && before !== null;
      seen.loads = edited(record.posts).length;
    });
  } finally {
    record.restore();
  }
  expect(seen).toEqual({ cut: "1", same: true, deleted: "1", loads: 1 });
});

test("Discard under the agent's change leaves Edit for the page as it is now", async () => {
  answer(fileAt("aaa"));
  const record = recordPosts(ANSWERS);
  const seen = { version: "", opened: 0 };
  try {
    await renderPage(FULL, async (_host, app) => {
      const channel = await openEdit(record);
      await toldUntil(words(channel, "Pempek paling enak"), () => unsaved() === "1", "a change");
      await readAt(app.queryClient as never, "bbb");
      await eventually(() => behind() !== null, 4_000, "the line");
      press("[data-discard]");
      await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 3_000, "Preview");
      seen.version = frame()!.getAttribute("data-version")!;
      seen.opened = edited(record.posts).length;
    });
  } finally {
    record.restore();
  }
  expect(seen.version).toBe("1");
  expect(seen.opened).toBe(1);
});

test("the person's own Save is no change of the agent's: no line while it saves, no second load, no \"changed just now\"", async () => {
  answer(fileAt("aaa"));
  const record = recordPosts({ "/artifacts/ids": ANSWERS["/artifacts/ids"], "/artifacts/edit-view": ANSWERS["/artifacts/edit-view"] });
  const seen = { saving: "unread" as string | null, held: "", opened: 0, version: "", line: "", views: 0 };
  const spy = globalThis.fetch;
  let client: Client | null = null;
  // The save as the daemon does it: the file is written, and read at its new hash, before the save is answered.
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    if (init?.method === "POST" && String(input).endsWith("/artifacts/edit")) {
      await readAt(client!, "mine");
      seen.saving = behind();
      seen.held = frame()!.getAttribute("data-version")!;
      seen.opened = edited(record.posts).length;
      return new Response(JSON.stringify(ANSWERS["/artifacts/edit"].body), { status: 200, headers: { "content-type": "application/json" } });
    }
    return await (spy as typeof fetch)(input as RequestInfo, init);
  }) as typeof fetch;
  try {
    await renderPage(FULL, async (_host, app) => {
      client = app.queryClient as never;
      const channel = await openEdit(record);
      await toldUntil(words(channel, "Pempek paling enak"), () => unsaved() === "1", "a change");
      press("[data-save]");
      await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 6_000, "saved, and Preview");
      await readAt(client!, "mine");
      seen.version = frame()!.getAttribute("data-version")!;
      seen.line = bar();
      seen.views = viewsAsked(record.posts).length;
    });
  } finally {
    globalThis.fetch = spy;
    record.restore();
  }
  expect(seen.saving).toBeNull();
  expect(seen.held).toBe("0");
  expect(seen.opened).toBe(1);
  // The page Preview shows is the one address it had: the frame loads the saved bytes from it, once.
  expect(seen.version).toBe("0");
  expect(seen.views).toBe(1);
  expect(seen.line).not.toContain("changed just now");
});

test("after a Save of the person's own, the agent's next change is still seen", async () => {
  answer(fileAt("aaa"));
  const record = recordPosts(ANSWERS);
  const seen = { line: "" };
  try {
    await renderPage(FULL, async (_host, app) => {
      const channel = await openEdit(record);
      await toldUntil(words(channel, "Pempek paling enak"), () => unsaved() === "1", "a change");
      press("[data-save]");
      await eventually(() => frame()?.getAttribute("data-artifact-frame") === "view", 4_000, "saved, and Preview");
      await readAt(app.queryClient as never, "mine");
      await readAt(app.queryClient as never, "ccc");
      await eventually(() => frame()?.getAttribute("data-version") === "1", 3_000, "the agent's change, loaded");
      seen.line = bar();
    });
  } finally {
    record.restore();
  }
  expect(seen.line).toContain("changed just now");
});

test("an HTML page with words not saved is not left without a question, and takes no input while they are saved", async () => {
  answer(fileAt("aaa"));
  const record = recordPosts(ANSWERS);
  const spy = globalThis.fetch;
  let saved: () => void = () => {};
  const held = new Promise<void>((done) => (saved = done));
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    if (init?.method === "POST" && String(input).endsWith("/artifacts/edit")) await held;
    return await (spy as typeof fetch)(input as RequestInfo, init);
  }) as typeof fetch;
  const asked = () => dom.document.querySelector("dialog[open] h3")?.textContent ?? "";
  const seen = { asked: "", stayed: "", before: true, saving: false };
  try {
    await renderPage(FULL, async (_host, app) => {
      const channel = await openEdit(record);
      await toldUntil(words(channel, "Pempek paling enak"), () => unsaved() === "1", "a change");
      seen.before = frame()!.hasAttribute("inert");
      press("a[data-to-chat]");
      await eventually(() => asked() !== "", 2_000, "the question");
      seen.asked = asked();
      ([...dom.document.querySelectorAll("dialog[open] button")].find((button) => button.textContent?.trim() === "Cancel") as unknown as HTMLElement).click();
      await eventually(() => asked() === "", 2_000, "answered");
      seen.stayed = app.location();
      press("[data-save]");
      await eventually(() => frame()!.hasAttribute("inert"), 2_000, "held while saving");
      seen.saving = true;
      saved();
      await eventually(() => unsaved() === null, 4_000, "saved");
    });
  } finally {
    globalThis.fetch = spy;
    record.restore();
  }
  expect(seen).toMatchObject({ asked: "Discard your changes?", before: false, saving: true });
  expect(seen.stayed).toContain("/artifacts/nouva/");
});
