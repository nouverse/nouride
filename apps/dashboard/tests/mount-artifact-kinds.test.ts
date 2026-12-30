/**
 * An artifact's page that is not HTML (`ArtifactShown`): a markdown note, a PDF, a picture, a video and a sound each
 * open beside the chat and full screen as what the daemon says they are, with that kind's buttons and no other's, the
 * bar stepping through the pages of their artifact. A markdown page's own text is edited and saved, and asked about as
 * a whole; a browser with no PDF reader of its own is offered the file to open and to keep. A message written beside
 * a page says which page is open, and the second a video or a sound is at.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { rendersSettled } from "./borrowed-globals.ts";
import { answer, dom, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const page = () => dom.document as unknown as Document;
const one = (selector: string) => page().querySelector(selector) as HTMLElement | null;
const text = (selector: string) => (one(selector)?.textContent ?? "").replace(/\s+/g, " ").trim();

const NOTE = "artifacts/exam/index.md";
const PAPER = "artifacts/exam/paper.pdf";
const CHART = "artifacts/exam/chart.png";
const PAGES = [{ path: NOTE, kind: "markdown" }, { path: CHART, kind: "picture" }, { path: PAPER, kind: "pdf" }];
const about = (kind: string, more: Record<string, unknown> = {}) => ok({ ok: true, title: null, kind, bytes: 2048, pages: PAGES, sha256: "aaa", picture: null, ...more });
const WORDS = "# Catatan ujian\n\nSenin jam 9.\n";
const REST = { "/artifacts/check": ok({ ok: true, textElements: 0, findings: [], note: "0", plain: "" }), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) };
const NOTE_OPEN = { ...REST, "/artifacts/about": about("markdown", { title: "Catatan ujian" }), "/artifacts/text": ok({ ok: true, text: WORDS, sha256: "s1", masked: false }) };
const beside = (path: string) => `/chat/ses_1?pane=artifact:nouva/${path}`;
/** What the bar holds of an artifact's own buttons, by their marks. */
const MARKS = ["data-modes", "data-width", "data-ask-page", "data-sources", "data-share", "data-artifact-download", "data-artifact-reload", "data-full-screen"];
const inBar = (bar: string) => MARKS.filter((mark) => one(`${bar} [${mark}]`) !== null);

let reader: PropertyDescriptor | undefined;
/** Whether this browser draws a PDF in the page itself. */
function pdfReader(has: boolean): void {
  reader = Object.getOwnPropertyDescriptor(navigator, "pdfViewerEnabled");
  Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, value: has });
}
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1440, height: 900 });
  if (reader) Object.defineProperty(navigator, "pdfViewerEnabled", reader);
  else delete (navigator as unknown as Record<string, unknown>).pdfViewerEnabled;
  reader = undefined;
});

describe("a markdown page", () => {
  test("opens beside the chat drawn as a page, with Preview and Edit, Ask, Share and no button of an HTML page; its ids are never asked for", async () => {
    answer(NOTE_OPEN);
    const record = recordPosts();
    const seen = { heading: "", title: "", line: "", bar: [] as string[], frame: true, pager: "", next: "" };
    await renderPage(beside(NOTE), async (_host, app) => {
      await eventually(() => one('[data-artifact-words="markdown"] h1') !== null, 3_000, "the note drawn");
      seen.heading = text('[data-artifact-words="markdown"] h1');
      seen.title = text("[data-pane-title]");
      seen.line = text("[data-pane-line]");
      seen.bar = inBar("[data-pane-bar]");
      seen.frame = one("[data-pane] iframe") !== null;
      seen.pager = text("[data-pane-at]");
      one("[data-pane-next]")!.click();
      await eventually(() => String(app.search().pane).endsWith("chart.png"), 2_000, "the next page asked for");
      seen.next = String(app.search().pane);
    });
    record.restore();
    expect(seen).toEqual({ heading: "Catatan ujian", title: "Catatan ujian", line: `nouva · ${NOTE}`, bar: ["data-modes", "data-ask-page", "data-share", "data-full-screen"], frame: false, pager: "1 / 3", next: `artifact:nouva/${CHART}` });
    expect(record.posts.filter((post) => post.path === "/artifacts/ids")).toEqual([]);
  });

  test("Edit is the file's own text in a field: Save sends it with the hash of what was read, and the page is drawn from what was saved", async () => {
    answer(NOTE_OPEN);
    const record = recordPosts({ "/artifacts/text": ok({ ok: true, sha256: "s2", logged: true, note: "1", plain: "Saved." }) });
    const seen = { field: "", idle: true, save: false, after: "", editing: true };
    await renderPage(beside(NOTE), async () => {
      await eventually(() => one('[data-mode="edit"]') !== null && !(one('[data-mode="edit"]') as HTMLButtonElement).disabled, 3_000, "Edit");
      one('[data-mode="edit"]')!.click();
      await eventually(() => one("[data-artifact-text]") !== null, 2_000, "the text in a field");
      seen.field = (one("[data-artifact-text]") as HTMLTextAreaElement).value;
      // Nothing to save until a word changed.
      seen.idle = one("[data-save]") === null;
      type(one("[data-artifact-text]") as HTMLTextAreaElement, "# Catatan ujian\n\nSelasa jam 10.\n");
      await eventually(() => one("[data-save]") !== null, 2_000, "Save");
      seen.save = (one('[data-mode="preview"]') as HTMLButtonElement).disabled;
      answer({ ...NOTE_OPEN, "/artifacts/about": about("markdown", { title: "Catatan ujian", sha256: "s2" }), "/artifacts/text": ok({ ok: true, text: "# Catatan ujian\n\nSelasa jam 10.\n", sha256: "s2", masked: false }) });
      one("[data-save]")!.click();
      await eventually(() => one('[data-artifact-words="markdown"]')?.textContent?.includes("Selasa jam 10.") === true, 3_000, "the saved page drawn");
      seen.after = text('[data-artifact-words="markdown"] p');
      seen.editing = one("[data-artifact-text]") !== null;
    });
    record.restore();
    expect(seen).toEqual({ field: WORDS, idle: true, save: true, after: "Selasa jam 10.", editing: false });
    expect(record.posts.filter((post) => post.path === "/artifacts/text")).toEqual([{ path: "/artifacts/text", body: { agent: "nouva", path: NOTE, text: "# Catatan ujian\n\nSelasa jam 10.\n", sha256: "s1" } }]);
  });

  test("a draft not saved is asked about before the pane goes to another page or closes; kept, the page stays", async () => {
    answer(NOTE_OPEN);
    const seen = { asked: "", kept: "", pane: "", closed: false };
    const press = (label: string) => ([...dom.document.querySelectorAll("dialog[open] button")].find((button) => button.textContent?.trim() === label) as unknown as HTMLElement).click();
    const asked = () => dom.document.querySelector("dialog[open] h3")?.textContent ?? "";
    await renderPage(beside(NOTE), async (_host, app) => {
      await eventually(() => one('[data-mode="edit"]') !== null && !(one('[data-mode="edit"]') as HTMLButtonElement).disabled, 3_000, "Edit");
      one('[data-mode="edit"]')!.click();
      await eventually(() => one("[data-artifact-text]") !== null, 2_000, "the text in a field");
      type(one("[data-artifact-text]") as HTMLTextAreaElement, "punyaku\n");
      await eventually(() => one("[data-save]") !== null, 2_000, "Save");
      one("[data-pane-next]")!.click();
      await eventually(() => asked() !== "", 2_000, "the question");
      seen.asked = asked();
      press("Cancel");
      await eventually(() => asked() === "", 2_000, "answered");
      seen.kept = (one("[data-artifact-text]") as HTMLTextAreaElement).value;
      seen.pane = String(app.search().pane);
      one("[data-pane] [data-close]")!.click();
      await eventually(() => asked() !== "", 2_000, "asked again on Close");
      press("Discard");
      await eventually(() => one("[data-pane]") === null, 3_000, "closed");
      seen.closed = app.search().pane === undefined;
    });
    expect(seen).toEqual({ asked: "Discard your changes?", kept: "punyaku\n", pane: `artifact:nouva/${NOTE}`, closed: true });
  });

  test("a draft stays under a read that fails, and under a page deleted meanwhile; with nothing unsaved the page is said to be gone", async () => {
    answer(NOTE_OPEN);
    const field = () => (one("[data-artifact-text]") as HTMLTextAreaElement | null)?.value ?? null;
    const seen = { cut: "" as string | null, back: "" as string | null, deleted: "" as string | null, gone: "", field: "" as string | null };
    await renderPage(beside(NOTE), async (_host, app) => {
      const read = () => app.queryClient.refetchQueries({ queryKey: ["artifact-about"] });
      await eventually(() => one('[data-mode="edit"]') !== null && !(one('[data-mode="edit"]') as HTMLButtonElement).disabled, 3_000, "Edit");
      one('[data-mode="edit"]')!.click();
      await eventually(() => field() !== null, 2_000, "the text in a field");
      type(one("[data-artifact-text]") as HTMLTextAreaElement, "punyaku\n");
      await eventually(() => one("[data-save]") !== null, 2_000, "Save");
      // A restart of the daemon, or a line that was cut, under the page's own clock.
      answer({ ...NOTE_OPEN, "/artifacts/about": { status: 502, body: { error: "bad gateway" } } });
      await read();
      await rendersSettled();
      seen.cut = field();
      answer(NOTE_OPEN);
      await read();
      await rendersSettled();
      seen.back = field();
      answer({ ...NOTE_OPEN, "/artifacts/about": { status: 404, body: { error: "not there", plain: "This page is not there any more." } } });
      await read();
      await rendersSettled();
      seen.deleted = field();
      one("[data-discard]")!.click();
      await eventually(() => one("[data-save]") === null, 2_000, "nothing unsaved");
      await read();
      await eventually(() => one('[data-artifact-gone="gone"]') !== null, 2_000, "said to be gone");
      seen.gone = text('[data-artifact-gone="gone"]');
      seen.field = field();
    });
    expect(seen).toMatchObject({ cut: "punyaku\n", back: "punyaku\n", deleted: "punyaku\n", field: null });
    expect(seen.gone).toContain("This page is not there any more.");
  });

  test("a save the daemon refuses keeps the person's text in the field, and says why", async () => {
    answer(NOTE_OPEN);
    const refused = "The agent changed this page meanwhile. Nothing was saved: discard to see what it says now.";
    const record = recordPosts({ "/artifacts/text": { status: 409, body: { error: "changed meanwhile", plain: refused } } });
    const seen = { field: "", said: "" };
    await renderPage(beside(NOTE), async () => {
      await eventually(() => one('[data-mode="edit"]') !== null && !(one('[data-mode="edit"]') as HTMLButtonElement).disabled, 3_000, "Edit");
      one('[data-mode="edit"]')!.click();
      await eventually(() => one("[data-artifact-text]") !== null, 2_000, "the text in a field");
      type(one("[data-artifact-text]") as HTMLTextAreaElement, "punyaku\n");
      await eventually(() => one("[data-save]") !== null, 2_000, "Save");
      one("[data-save]")!.click();
      await eventually(() => one('[data-pane] [role="alert"]') !== null, 3_000, "the refusal said");
      seen.field = (one("[data-artifact-text]") as HTMLTextAreaElement).value;
      seen.said = text('[data-pane] [role="alert"]');
    });
    record.restore();
    expect(seen.field).toBe("punyaku\n");
    expect(seen.said).toContain(refused);
  });

  test("the agent wrote the page under a draft: the draft stays, Save waits, and the bar says who changed it", async () => {
    answer(NOTE_OPEN);
    const seen = { field: "", told: "", saveOff: false };
    await renderPage(beside(NOTE), async (_host, app) => {
      await eventually(() => one('[data-mode="edit"]') !== null && !(one('[data-mode="edit"]') as HTMLButtonElement).disabled, 3_000, "Edit");
      one('[data-mode="edit"]')!.click();
      await eventually(() => one("[data-artifact-text]") !== null, 2_000, "the text in a field");
      type(one("[data-artifact-text]") as HTMLTextAreaElement, "punyaku\n");
      answer({ ...NOTE_OPEN, "/artifacts/about": about("markdown", { title: "Catatan ujian", sha256: "bbb" }), "/artifacts/text": ok({ ok: true, text: "# Punya agen\n", sha256: "s9", masked: false }) });
      await app.queryClient.refetchQueries({ queryKey: ["artifact-about"] });
      await eventually(() => one("[data-page-changed]") !== null, 3_000, "told of the agent's write");
      seen.field = (one("[data-artifact-text]") as HTMLTextAreaElement).value;
      seen.told = text("[data-page-changed]");
      seen.saveOff = (one("[data-save]") as HTMLButtonElement).disabled;
    });
    expect(seen).toEqual({ field: "punyaku\n", told: "Nouva changed this page while you were editing. Copy what you want to keep, then Discard to see it.", saveOff: true });
  });

  test("the agent wrote the page under a draft and the new read fails: the draft stays on show", async () => {
    answer(NOTE_OPEN);
    let field = "";
    await renderPage(beside(NOTE), async (_, app) => {
      await eventually(() => one('[data-mode="edit"]:not([disabled])') !== null, 2_000, "Edit");
      one('[data-mode="edit"]')!.click();
      await eventually(() => one("[data-artifact-text]") !== null, 2_000, "the text in a field");
      type(one("[data-artifact-text]") as HTMLTextAreaElement, "punyaku\n");
      answer({ ...NOTE_OPEN, "/artifacts/about": about("markdown", { title: "Catatan baru", sha256: "bbb" }), "/artifacts/text": { status: 500, body: { error: "unreadable", plain: "The page could not be read." } } });
      await app.queryClient.invalidateQueries({ queryKey: ["artifact-about"] });
      await eventually(() => page().body.textContent?.includes("The page could not be read.") === true, 3_000, "the failed read");
      field = (one("[data-artifact-text]") as HTMLTextAreaElement | null)?.value ?? "gone";
    });
    expect(field).toBe("punyaku\n");
  });

  test("a page that holds a hidden secret is read, never edited by hand; who only reads has no Edit and no Ask", async () => {
    answer({ ...NOTE_OPEN, "/artifacts/text": ok({ ok: true, text: "# Kunci\n\ntoko: [hidden]\n", sha256: "s1", masked: true }) });
    const seen = { off: false, why: "", viewer: [] as string[] };
    await renderPage(beside(NOTE), async () => {
      await eventually(() => one('[data-artifact-words="markdown"] h1') !== null, 3_000, "the note drawn");
      seen.off = (one('[data-mode="edit"]') as HTMLButtonElement).disabled;
      seen.why = one('[data-mode="edit"]')!.getAttribute("title") ?? "";
    });
    answer({ ...NOTE_OPEN, "/auth/me": ok({ user: { id: "u-2", username: "tamu", role: "viewer", displayName: "Tamu" }, device: false }) });
    await renderPage(`/artifacts/nouva/${NOTE}?from=ses_1`, async () => {
      await eventually(() => one('[data-artifact-words="markdown"] h1') !== null, 3_000, "the note drawn for a reader");
      seen.viewer = inBar("[data-artifact-bar]");
    });
    expect(seen.off).toBe(true);
    expect(seen.why).toBe("This page holds a stored secret, hidden here: ask in the chat for a change to it.");
    expect(seen.viewer).toEqual(["data-share"]);
  });

  test("Ask collects the page as a whole in the box of its conversation, once", async () => {
    answer(NOTE_OPEN);
    const { askText } = await import("@/commons/lib/chat-draft");
    const seen = { rows: "", row: "", off: false, why: "", kept: [] as unknown[] };
    await renderPage(beside(NOTE), async () => {
      await eventually(() => one("[data-ask-page]") !== null, 3_000, "Ask");
      one("[data-ask-page]")!.click();
      await eventually(() => one("[data-ask-rows]") !== null, 2_000, "the page in the chat's box");
      seen.rows = one("[data-ask-rows]")!.getAttribute("data-ask-rows") ?? "";
      seen.row = text("[data-ask-row] span.truncate");
      seen.off = (one("[data-ask-page]") as HTMLButtonElement).disabled;
      seen.why = one("[data-ask-page]")!.getAttribute("title") ?? "";
      seen.kept = JSON.parse(dom.window.localStorage.getItem("nouride-page-asks:ses_1") ?? "[]") as unknown[];
    });
    expect(seen.rows).toBe("1");
    expect(seen.row).toBe("The whole page");
    expect(seen.off).toBe(true);
    expect(seen.why).toBe("It is in the chat's box.");
    // As the message carries it: the page by its path, and the person's note for it.
    expect(askText([{ ...(seen.kept[0] as never as import("@/commons/lib/chat-draft").AskRow), note: "ringkas jadi satu halaman" }], "")).toBe(`On the page ${NOTE}:\n1. The whole page: ringkas jadi satu halaman`);
  });
});

describe("a PDF, a picture, a video and a sound", () => {
  test("a PDF opens in the browser's own reader from the file's address, with Share and Download and nothing to edit", async () => {
    pdfReader(true);
    answer({ ...REST, "/artifacts/about": about("pdf") });
    const record = recordPosts();
    const seen = { src: "", title: "", bar: [] as string[], href: "", name: "", pager: "", sandbox: true, frame: "" };
    await renderPage(beside(PAPER), async () => {
      await eventually(() => one('[data-artifact-shown="pdf"] iframe[data-pdf]') !== null, 3_000, "the PDF's reader");
      seen.src = one("iframe[data-pdf]")!.getAttribute("src") ?? "";
      seen.frame = one("iframe[data-pdf]")!.className;
      seen.sandbox = one("iframe[data-pdf]")!.hasAttribute("sandbox");
      seen.title = text("[data-pane-title]");
      seen.bar = inBar("[data-pane-bar]");
      seen.href = one("[data-pane-bar] [data-artifact-download]")!.getAttribute("href") ?? "";
      seen.name = one("[data-pane-bar] [data-artifact-download]")!.getAttribute("download") ?? "";
      seen.pager = text("[data-pane-at]");
    });
    record.restore();
    expect(seen.src).toMatch(/^\/artifact\/[0-9a-f]{64}\/paper\.pdf$/);
    // A sandboxed frame is given no reader by the browser: the file's own policy is what holds it.
    expect(seen.sandbox).toBe(false);
    // Its white ground stops at its border: under the border it was a bright line round the reader in the dark theme.
    expect(seen.frame.split(/\s+/)).toEqual(expect.arrayContaining(["bg-white", "bg-clip-padding"]));
    expect(seen).toMatchObject({ title: "paper.pdf", bar: ["data-share", "data-artifact-download", "data-full-screen"], href: seen.src, name: "paper.pdf", pager: "3 / 3" });
    // The file's own address, asked with no channel: nothing in it speaks to the dashboard's page.
    expect(record.posts.filter((post) => post.path === "/artifacts/view").map((post) => post.body)).toEqual([{ agent: "nouva", path: PAPER }]);
    expect(record.posts.filter((post) => post.path === "/artifacts/ids")).toEqual([]);
  });

  test("Share on a PDF says a copy of the page goes, and nothing of a page that runs", async () => {
    pdfReader(true);
    const goes = { files: [{ path: "paper.pdf", bytes: 2048 }], bytes: 2048, left: [] };
    answer({ ...REST, "/artifacts/about": about("pdf"), [`/artifacts/shares?agent=nouva&path=${encodeURIComponent(PAPER)}`]: ok({ publicUrl: "https://agents.example.com", days: [1, 7], goes, links: [] }) });
    let copy = "";
    await renderPage(beside(PAPER), async () => {
      await eventually(() => one("[data-pane-bar] [data-share]") !== null, 3_000, "the bar's Share");
      one("[data-pane-bar] [data-share]")!.click();
      await eventually(() => one("[data-share-copy]") !== null, 3_000, "what goes");
      copy = text("[data-share-copy]");
    });
    expect(copy).toBe("A copy of this page as it is now. What you change after this is not in it.");
  });

  test("on a phone whose browser has no PDF reader: the file to open and to download, and Share and Download in More, before an admin's folder", async () => {
    pdfReader(false);
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer({ ...REST, "/artifacts/about": about("pdf") });
    const seen = { view: "", frame: true, said: "", open: "", keep: "", keepName: "", pages: "", more: [] as string[] };
    await renderPage(beside(PAPER), async () => {
      await eventually(() => one("[data-pdf-open]") !== null, 3_000, "the PDF offered");
      seen.view = one("[data-artifact-view]")!.getAttribute("data-artifact-view") ?? "";
      seen.frame = one("[data-artifact-view] iframe") !== null;
      seen.said = text('[data-artifact-shown="pdf"]');
      seen.open = one("[data-pdf-open]")!.getAttribute("href") ?? "";
      seen.keep = one("[data-shown-keep]")!.getAttribute("href") ?? "";
      seen.keepName = one("[data-shown-keep]")!.getAttribute("download") ?? "";
      // The pages stand in a row of their own under the phone's bar.
      seen.pages = text("[data-artifact-bar] [data-bar-pages] [data-pane-at]");
      (one('[data-artifact-bar] button[aria-label="More"]') as HTMLButtonElement).click();
      // The folder is an admin's, and who is looking is answered by itself: the menu can open before that.
      await eventually(() => page().querySelectorAll('ul[role="menu"] [role="menuitem"]').length > 2, 2_000, "More, with an admin's folder in it");
      seen.more = [...page().querySelectorAll('ul[role="menu"] [role="menuitem"]')].map((line) => line.textContent?.trim() ?? "");
    });
    expect(seen.view).toBe("full");
    expect(seen.frame).toBe(false);
    expect(seen.said).toContain("This browser does not draw a PDF itself.");
    expect(seen.open).toMatch(/^\/artifact\/[0-9a-f]{64}\/paper\.pdf$/);
    expect(seen.keep).toBe(seen.open);
    expect(seen.keepName).toBe("paper.pdf");
    expect(seen.pages).toBe("3 / 3");
    expect(seen.more).toEqual(["Share", "Download", "Open its folder"]);
  });

  test("a picture is drawn, a video and a sound are played where they stand, each with Share and Download alone", async () => {
    const seen: Record<string, { drawn: string | null; bar: string[] }> = {};
    for (const [kind, path, element] of [["picture", CHART, "img"], ["video", "artifacts/exam/clip.mp4", "video"], ["audio", "artifacts/exam/voice.mp3", "audio"]] as const) {
      answer({ ...REST, "/artifacts/about": about(kind) });
      await renderPage(beside(path), async () => {
        await eventually(() => one(`[data-artifact-shown="${kind}"] ${element}`) !== null, 3_000, `the ${kind}`);
        seen[kind] = { drawn: one(`[data-artifact-shown="${kind}"] ${element}`)!.getAttribute("src"), bar: inBar("[data-pane-bar]") };
      });
    }
    const name = { picture: "chart.png", video: "clip.mp4", audio: "voice.mp3" };
    for (const kind of ["picture", "video", "audio"] as const) {
      expect(seen[kind]!.drawn, kind).toMatch(new RegExp(`^/artifact/[0-9a-f]{64}/${name[kind].replace(".", "\\.")}$`));
      expect(seen[kind]!.bar, kind).toEqual(["data-share", "data-artifact-download", "data-full-screen"]);
    }
  });

  test("written again by the agent while open: drawn from a new address, and the bar says who changed it", async () => {
    answer({ ...REST, "/artifacts/about": about("picture") });
    const seen = { first: "", second: "", line: "", mark: "" };
    await renderPage(beside(CHART), async (_host, app) => {
      await eventually(() => one('[data-artifact-shown="picture"] img') !== null, 3_000, "the picture");
      seen.first = one('[data-artifact-shown="picture"] img')!.getAttribute("src") ?? "";
      answer({ ...REST, "/artifacts/about": about("picture", { sha256: "bbb" }) });
      await app.queryClient.refetchQueries({ queryKey: ["artifact-about"] });
      await eventually(() => (one('[data-artifact-shown="picture"] img')?.getAttribute("src") ?? seen.first) !== seen.first, 3_000, "the new picture");
      seen.second = one('[data-artifact-shown="picture"] img')!.getAttribute("src") ?? "";
      seen.line = text("[data-pane-line]");
      seen.mark = one("[data-pane-line]")!.getAttribute("data-pane-line") ?? "";
    });
    expect(seen.second).not.toBe(seen.first);
    expect(seen.second).toMatch(/^\/artifact\/[0-9a-f]{64}\/chart\.png$/);
    expect(seen).toMatchObject({ line: "Changed by Nouva just now", mark: "changed" });
  });
});

describe("a message written with a page open beside the chat says which", () => {
  const SENT_OK = { "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text: "x" }) };
  const sends = (record: { posts: { path: string; body: unknown }[] }) => record.posts.filter((post) => post.path === "/chat/send").map((post) => post.body as Record<string, unknown>);
  const say = async (host: HTMLElement, record: { posts: { path: string; body: unknown }[] }, words: string) => {
    const before = sends(record).length;
    type(host.querySelector('[role="region"][aria-label="Conversation"] textarea') as HTMLTextAreaElement, words);
    await eventually(() => (host.querySelector('button[aria-label="Send message"]') as HTMLButtonElement | null)?.disabled === false, 2_000, "send enabled");
    (host.querySelector('button[aria-label="Send message"]') as HTMLButtonElement).click();
    await eventually(() => sends(record).length === before + 1, 3_000, "sent");
  };

  test("the page by its agent and its path; a video with the second it stands at", async () => {
    const record = recordPosts(SENT_OK);
    try {
      answer(NOTE_OPEN);
      await renderPage(beside(NOTE), async (host) => {
        await eventually(() => one('[data-artifact-words="markdown"] h1') !== null, 3_000, "the note");
        await say(host, record, "rapikan ini");
      });
      answer({ ...REST, "/artifacts/about": about("video") });
      await renderPage(beside("artifacts/exam/clip.mp4"), async (host) => {
        await eventually(() => one('[data-artifact-shown="video"] video') !== null, 3_000, "the video");
        const player = one('[data-artifact-shown="video"] video') as unknown as HTMLMediaElement;
        Object.defineProperty(player, "currentTime", { configurable: true, value: 42.5 });
        player.dispatchEvent(new (dom.window as unknown as { Event: typeof Event }).Event("pause") as never);
        await say(host, record, "yang lagi gw buka ini apa?");
      });
    } finally {
      record.restore();
    }
    expect(sends(record)).toEqual([
      { text: "rapikan ini", sessionId: "ses_1", open: { kind: "artifact", id: `nouva/${NOTE}` } },
      { text: "yang lagi gw buka ini apa?", sessionId: "ses_1", open: { kind: "artifact", id: "nouva/artifacts/exam/clip.mp4", at: 42 } },
    ]);
  });
});

describe("full screen, on the artifact's own address", () => {
  test("the bar steps through its pages: the address becomes the next page's, with the conversation it came from", async () => {
    pdfReader(true);
    answer(NOTE_OPEN);
    const seen = { at: "", bar: [] as string[], row: true, to: "" };
    await renderPage(`/artifacts/nouva/${NOTE}?from=ses_1`, async (_host, app) => {
      await eventually(() => one('[data-artifact-words="markdown"] h1') !== null, 3_000, "the note full screen");
      seen.at = text("[data-artifact-bar] [data-pane-at]");
      seen.bar = inBar("[data-artifact-bar]");
      // From a laptop's width the pages stand among the bar's buttons: no row of their own.
      seen.row = one("[data-bar-pages]") !== null;
      one("[data-artifact-bar] [data-pane-next]")!.click();
      await eventually(() => app.location().includes("chart.png"), 2_000, "the next page's address");
      seen.to = `${app.location()} from ${String(app.search().from)}`;
    });
    expect(seen.at).toBe("1 / 3");
    expect(seen.bar).toEqual(["data-modes", "data-ask-page", "data-share"]);
    expect(seen.row).toBe(false);
    expect(seen.to).toBe(`/artifacts/nouva/${CHART} from ses_1`);
  });
});

describe("what an artifact is named by, where its page has no title", () => {
  test("a folder's index of any kind is named by its folder, any other page by its file", async () => {
    const { folderName } = await import("@/commons/components/artifacts/beside");
    expect(["artifacts/exam/index.html", "artifacts/exam/index.md", "artifacts/exam/paper.pdf", "artifacts/loose.pdf", "index.md"].map(folderName)).toEqual(["exam", "exam", "paper.pdf", "loose.pdf", "index.md"]);
  });
});
