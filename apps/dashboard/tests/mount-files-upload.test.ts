/**
 * Files put into a folder from this device (`FolderUpload`, in `FilesBrowser`): an Upload button where the folder's
 * listing says files may go in, disabled with why where they may not; one request a file with its progress; a name
 * already there asked about once, a choice each, and sent again as chosen; a credential's name pointed to Secrets.
 * And a folder, dropped or picked: each file with the folders it is in, one question for a folder already there, a
 * credential's name in it refused on a row of its own, and one over what a folder goes up with said and not sent.
 */

import { afterEach, expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { borrowedGlobals } from "./borrowed-globals.ts";

useMountHarness();

/** Each upload the page made, and what the daemon answers each, by its name. */
let sent: { url: string; name: string; replace: boolean; sub: string }[] = [];
/** By a file's name, or by its path from the folder open where it is in a folder. */
let answers: Record<string, number[]> = {};
/** Files whose answer waits for the test: by name, what lets it arrive. */
let slow: Record<string, (() => void) | null> = {};
class FakeRequest {
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  status = 0;
  responseText = "";
  private url = "";
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  send(_file: unknown) {
    const query = new URL(this.url, "http://localhost").searchParams;
    const name = query.get("name") ?? "";
    const sub = query.get("sub") ?? "";
    sent.push({ url: this.url, name, replace: query.get("replace") === "1", sub });
    this.status = answers[sub ? `${sub}/${name}` : name]?.shift() ?? 201;
    const said: Record<number, unknown> = { 422: { plain: "This looks like a credential. Keep it in the secret store.", reason: "credential" }, 409: { plain: "already there", reason: "exists" }, 424: { plain: "Nouride's helper on this server is older than Nouride itself.", reason: "write" } };
    this.responseText = JSON.stringify(said[this.status] ?? { ok: true });
    const arrive = () => {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 5 });
      this.onload?.();
    };
    if (name in slow) slow[name] = arrive;
    else setTimeout(arrive, 0);
  }
}
const globals = borrowedGlobals();
let realRequest: unknown;
afterEach(() => {
  globals.giveBack();
  if (realRequest !== undefined) (dom.window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = realRequest;
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
  sent = [];
  answers = {};
  slow = {};
});
const fake = () => {
  globals.borrow({ XMLHttpRequest: FakeRequest });
  realRequest ??= (dom.window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest;
  (dom.window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = FakeRequest;
};

const SHARED = { path: "workspace/shared", entries: [{ name: "old.txt", path: "workspace/shared/old.txt", kind: "file", sizeBytes: 3, modifiedAt: Date.now() }], more: 0, leftOut: false, upload: { ok: true } };
const button = (host: HTMLElement) => host.querySelector("[data-upload]") as HTMLButtonElement | null;
function pick(host: HTMLElement, names: string[]) {
  const input = button(host)!.parentElement!.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { configurable: true, value: names.map((name) => new File(["bytes"], name)) });
  input.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
}
const rows = (host: HTMLElement) => [...host.querySelectorAll("[data-upload-row]")].map((row) => [row.getAttribute("data-upload-row"), row.getAttribute("data-state")]);

test("files picked go one request each to the folder shown, and say they arrived", async () => {
  fake();
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED } });
  let seen: unknown[] = [];
  await renderPage("/files?path=workspace/shared", async (host) => {
    await eventually(() => button(host) !== null && !button(host)!.disabled, 3_000, "the Upload button");
    pick(host, ["laporan Q4 – final.pdf", "chart.png"]);
    await eventually(() => rows(host).every(([, state]) => state === "done") && rows(host).length === 2, 3_000, "both uploaded");
    seen = rows(host);
  });
  expect(sent.map((one) => [new URL(one.url, "http://localhost").searchParams.get("path"), one.name, one.replace])).toEqual([
    ["workspace/shared", "laporan Q4 – final.pdf", false],
    ["workspace/shared", "chart.png", false],
  ]);
  expect(seen).toEqual([["laporan Q4 – final.pdf", "done"], ["chart.png", "done"]]);
});

test("names already there are asked about once, a choice each: Keep both sends the next free name, Replace asks to replace", async () => {
  fake();
  answers = { "a.txt": [409], "b.txt": [409], "a (2).txt": [409], "a (3).txt": [201] };
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED } });
  const seen = { asked: [] as string[] };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await eventually(() => button(host) !== null && !button(host)!.disabled, 3_000, "the Upload button");
    pick(host, ["a.txt", "b.txt"]);
    await eventually(() => dom.document.querySelectorAll("[data-choice]").length === 2, 3_000, "the question");
    seen.asked = [...dom.document.querySelectorAll("[data-choice]")].map((one) => one.getAttribute("data-choice") ?? "");
    // b.txt is to be replaced; a.txt keeps both, as chosen by default.
    const select = dom.document.querySelector('[data-choice="b.txt"] select') as unknown as HTMLSelectElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select), "value")!.set!.call(select, "replace");
    select.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
    const go = [...dom.document.querySelectorAll("dialog[open] button")].find((one) => one.textContent?.trim() === "Go on") as unknown as HTMLButtonElement;
    go.click();
    await eventually(() => sent.length === 5, 3_000, "sent again as chosen");
  });
  expect(seen.asked).toEqual(["a.txt", "b.txt"]);
  // a (2).txt is taken as well: the next free name after it.
  expect(sent.slice(2).map((one) => [one.name, one.replace])).toEqual([["a (2).txt", false], ["a (3).txt", false], ["b.txt", true]]);
});

test("a credential's name is said with the way to Secrets; a folder files may not go into has the button disabled with why", async () => {
  fake();
  answers = { ".env": [422] };
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED } });
  const seen = { said: "", link: "" };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await eventually(() => button(host) !== null && !button(host)!.disabled, 3_000, "the Upload button");
    pick(host, [".env"]);
    await eventually(() => rows(host)[0]?.[1] === "credential", 3_000, "the refusal");
    const row = host.querySelector('[data-upload-row=".env"]')!;
    seen.said = row.textContent ?? "";
    seen.link = row.querySelector("a")?.getAttribute("href") ?? "";
    // A folder that takes files says no reason why not.
    expect(host.querySelector("[data-upload-why]")).toBeNull();
  });
  expect(seen.said).toContain("Keep it in the secret store.");
  expect(seen.link).toEndWith("/secrets");
  // Its two ways on stand apart: side by side they read as one run of underlined words.
  expect(seen.said).toContain("Import to Secrets · Open Secrets");

  dom.happyDOM.setViewport({ width: 390, height: 844 });
  const why = "Files go into shared/ or an agent's own folder in private/, or a folder in either.";
  answer({ "/system/files?path=workspace": { status: 200, body: { ...SHARED, path: "workspace", upload: { ok: false, why } } } });
  const closed = { disabled: false, title: "", tall: false, said: "" };
  await renderPage("/files?path=workspace", async (host) => {
    await eventually(() => button(host) !== null, 3_000, "the Upload button");
    closed.disabled = button(host)!.disabled;
    closed.title = button(host)!.title;
    closed.tall = button(host)!.className.includes("min-h-11");
    // Said in words on the page too: a hint on the button is never read on a phone, and a person met a dead button.
    closed.said = host.querySelector("[data-upload-why]")?.textContent ?? "";
  });
  expect(closed).toEqual({ disabled: true, title: why, tall: true, said: why });
});

/** A dropped folder as a browser hands it over: read a batch at a time, an empty one last. */
interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (done: (file: File) => void) => void;
  createReader?: () => { readEntries: (done: (entries: Entry[]) => void) => void };
}
const fileEntry = (name: string, size?: number): Entry => ({
  isFile: true,
  isDirectory: false,
  name,
  file: (done) => {
    const file = new File(["bytes"], name);
    if (size !== undefined) Object.defineProperty(file, "size", { value: size });
    done(file);
  },
});
const folderEntry = (name: string, children: Entry[]): Entry => ({
  isFile: false,
  isDirectory: true,
  name,
  createReader: () => {
    // Two batches where there is more than one entry, as a browser reads a large folder.
    const batches = [children.slice(0, 1), children.slice(1), []].filter((batch, at, all) => batch.length > 0 || at === all.length - 1);
    return { readEntries: (done) => done(batches.shift() ?? []) };
  },
});
function drop(host: HTMLElement, entries: Entry[]) {
  const event = new (dom as unknown as { Event: typeof Event }).Event("drop", { bubbles: true, cancelable: true });
  // A browser lists a dropped folder among the files too, as a file of no bytes: the page tells them apart by the entry.
  Object.defineProperty(event, "dataTransfer", { value: { items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })), files: entries.map((entry) => new File([entry.isFile ? "bytes" : ""], entry.name)) } });
  host.querySelector("[data-drop]")!.dispatchEvent(event);
}
const MISSING = { status: 404, body: { error: "missing" } };
const PROJECT = () => folderEntry("proj", [fileEntry("readme.md"), folderEntry("src", [fileEntry("main.ts"), folderEntry("deep", [fileEntry("util.ts")])]), folderEntry("config", [fileEntry(".env")])]);
const went = () => sent.map((one) => [new URL(one.url, "http://localhost").searchParams.get("path"), one.sub, one.name, one.replace]);
const ready = (host: HTMLElement) => eventually(() => button(host) !== null && !button(host)!.disabled && host.querySelector("[data-drop]") !== null, 3_000, "the folder's listing");

test("a folder dropped lands whole: each file with the folders it was in, one row for it, and a credential's name in it on a row of its own", async () => {
  fake();
  answers = { "proj/config/.env": [422] };
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED }, "/system/files?path=workspace/shared/proj": MISSING });
  const seen = { rows: [] as unknown[], folder: "", refused: "", link: "", asked: 0 };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    drop(host, [PROJECT()]);
    await eventually(() => rows(host).some(([name, state]) => name === "proj/" && state === "done"), 3_000, "the folder sent");
    seen.rows = rows(host);
    seen.folder = host.querySelector('[data-upload-row="proj/"]')!.textContent ?? "";
    const refused = host.querySelector('[data-upload-row="proj/config/.env"]')!;
    seen.refused = refused.textContent ?? "";
    seen.link = refused.querySelector("a")?.getAttribute("href") ?? "";
    seen.asked = dom.document.querySelectorAll("dialog[open]").length;
  });
  // Nothing but the folder open as `path`: where a file goes below it is the daemon's to make and to hold.
  expect(went()).toEqual([
    ["workspace/shared", "proj/config", ".env", false],
    ["workspace/shared", "proj", "readme.md", false],
    ["workspace/shared", "proj/src/deep", "util.ts", false],
    ["workspace/shared", "proj/src", "main.ts", false],
  ]);
  expect(seen.rows).toEqual([["proj/", "done"], ["proj/config/.env", "credential"]]);
  expect(seen.folder).toContain("uploaded: 3 of 4 files");
  expect(seen.refused).toContain("Keep it in the secret store.");
  expect(seen.refused).toContain("Import to Secrets · Open Secrets");
  expect(seen.link).toEndWith("/secrets");
  // A new folder is asked about by nobody.
  expect(seen.asked).toBe(0);
});

test("an answer that is every file's stops the folder there: said once on its row, and no file after it is sent", async () => {
  fake();
  // The first file lands; the second is told what every one after it would be told.
  answers = { "proj/readme.md": [424] };
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED }, "/system/files?path=workspace/shared/proj": MISSING });
  const seen = { rows: [] as unknown[], folder: "" };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    drop(host, [PROJECT()]);
    await eventually(() => rows(host).some(([name, state]) => name === "proj/" && state === "failed"), 3_000, "the folder stopped");
    seen.rows = rows(host);
    seen.folder = host.querySelector('[data-upload-row="proj/"]')!.textContent ?? "";
  });
  expect(went().map(([, folders, name]) => `${folders}/${name}`)).toEqual(["proj/config/.env", "proj/readme.md"]);
  expect(seen.rows).toEqual([["proj/", "failed"]]);
  expect(seen.folder).toContain("stopped after 1 of 4 files. Nouride's helper on this server is older than Nouride itself.");
});

test("folders already there are asked about once, before anything is sent: Merge replaces a file of the same name in it, Keep both lands beside it", async () => {
  fake();
  const there = (path: string, file = false) => ({ status: 200, body: { ...SHARED, path, entries: [], ...(file ? { file: { name: "notes", path, kind: "file", sizeBytes: 1, modifiedAt: 1 } } : {}) } });
  answer({
    "/system/files?path=workspace/shared": { status: 200, body: SHARED },
    "/system/files?path=workspace/shared/proj": there("workspace/shared/proj"),
    // A file has the second folder's name, and `notes (2)` is taken as well.
    "/system/files?path=workspace/shared/notes": there("workspace/shared/notes", true),
    "/system/files?path=workspace/shared/notes (2)": there("workspace/shared/notes (2)"),
    "/system/files?path=workspace/shared/notes (3)": MISSING,
    "/system/files?path=workspace/shared/fresh": MISSING,
  });
  const seen = { asked: [] as (string | null)[][], before: 0, title: "", rows: [] as unknown[], kept: "" };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    drop(host, [PROJECT(), folderEntry("notes", [fileEntry("a.md")]), folderEntry("fresh", [fileEntry("b.md")])]);
    await eventually(() => dom.document.querySelectorAll("[data-choice]").length === 2, 3_000, "the question");
    seen.before = sent.length;
    seen.title = dom.document.querySelector("dialog[open] h3")?.textContent ?? "";
    seen.asked = [...dom.document.querySelectorAll("[data-choice]")].map((one) => [one.getAttribute("data-choice"), ...[...one.querySelectorAll("option")].map((option) => option.textContent)]);
    const select = dom.document.querySelector('[data-choice="proj"] select') as unknown as HTMLSelectElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select), "value")!.set!.call(select, "merge");
    select.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
    ([...dom.document.querySelectorAll("dialog[open] button")].find((one) => one.textContent?.trim() === "Go on") as unknown as HTMLButtonElement).click();
    await eventually(() => rows(host).filter(([, state]) => state === "done").length === 3, 3_000, "all three sent");
    seen.rows = rows(host);
    seen.kept = host.querySelector('[data-upload-row="notes/"]')!.textContent ?? "";
    // Asked once: no second question for the file in it that was there.
    expect(dom.document.querySelectorAll("dialog[open]").length).toBe(0);
  });
  expect(seen.before).toBe(0);
  expect(seen.title).toBe("2 folders are already there");
  // A file at a folder's name is no folder to merge into.
  expect(seen.asked).toEqual([["proj", "Keep both", "Merge", "Skip"], ["notes", "Keep both", "Skip"]]);
  // A merge's file goes up once, sent to replace what has its name: asked only after a refusal, it went up twice.
  expect(went()).toEqual([
    ["workspace/shared", "proj/config", ".env", true],
    ["workspace/shared", "proj", "readme.md", true],
    ["workspace/shared", "proj/src/deep", "util.ts", true],
    ["workspace/shared", "proj/src", "main.ts", true],
    ["workspace/shared", "notes (3)", "a.md", false],
    ["workspace/shared", "fresh", "b.md", false],
  ]);
  expect(seen.rows).toEqual([["proj/", "done"], ["notes/", "done"], ["fresh/", "done"]]);
  expect(seen.kept).toContain("uploaded: 1 file, kept as notes (3)");
});

test("a folder already there and skipped sends nothing; one kept beside it never replaces a file that appeared in it", async () => {
  fake();
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED }, "/system/files?path=workspace/shared/proj": { status: 200, body: { ...SHARED, path: "workspace/shared/proj", entries: [] } } });
  const seen = { rows: [] as unknown[], said: "" };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    drop(host, [PROJECT()]);
    await eventually(() => dom.document.querySelectorAll("[data-choice]").length === 1, 3_000, "the question");
    ([...dom.document.querySelectorAll("dialog[open] button")].find((one) => one.textContent?.trim() === "Skip them") as unknown as HTMLButtonElement).click();
    await eventually(() => rows(host).length === 1, 3_000, "the skipped row");
    seen.rows = rows(host);
    seen.said = host.querySelector('[data-upload-row="proj/"]')!.textContent ?? "";
  });
  expect(sent).toEqual([]);
  expect(seen.rows).toEqual([["proj/", "exists"]]);
  expect(seen.said).toContain("skipped: one of that name is there");

  // A new folder, and a file of one of its names there by the time it is sent: said on its row, never sent again to replace.
  answers = { "fresh/b.md": [409] };
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED }, "/system/files?path=workspace/shared/fresh": MISSING });
  const late = { rows: [] as unknown[] };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    drop(host, [folderEntry("fresh", [fileEntry("a.md"), fileEntry("b.md")])]);
    await eventually(() => rows(host).some(([name, state]) => name === "fresh/" && state === "done"), 3_000, "the folder sent");
    late.rows = rows(host);
  });
  expect(went()).toEqual([["workspace/shared", "fresh", "a.md", false], ["workspace/shared", "fresh", "b.md", false]]);
  expect(late.rows).toEqual([["fresh/", "done"], ["fresh/b.md", "failed"]]);
});

test("a folder over what one goes up with is said in words, and nothing of it is sent", async () => {
  fake();
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED }, "/system/files?path=workspace/shared/small": MISSING });
  const notes = (host: HTMLElement) => [...host.querySelectorAll("[data-upload-note]")].map((note) => note.textContent ?? "");
  const seen = { notes: [] as string[], rows: [] as unknown[] };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    drop(host, [
      folderEntry("node_modules", Array.from({ length: 501 }, (_, n) => fileEntry(`m${n}.js`))),
      folderEntry("video", [fileEntry("a.mp4", 300 * 1024 * 1024), fileEntry("b.mp4", 300 * 1024 * 1024)]),
      folderEntry("empty", [folderEntry("inner", [])]),
      folderEntry("small", [fileEntry("ok.txt")]),
    ]);
    await eventually(() => rows(host).some(([name, state]) => name === "small/" && state === "done"), 5_000, "the one that fits sent");
    seen.notes = notes(host);
    seen.rows = rows(host);
  });
  expect(seen.notes).toEqual([
    "node_modules holds more than 500 files, so none of it was sent. A folder goes up with at most 500 files and 500.0 MB together. Upload it in parts.",
    "video is 600.0 MB, so none of it was sent. A folder goes up with at most 500 files and 500.0 MB together. Upload it in parts.",
    "empty has no files in it, so there was nothing to send.",
  ]);
  // The folder beside them that fits goes; of the others, not one file.
  expect(went()).toEqual([["workspace/shared", "small", "ok.txt", false]]);
  expect(seen.rows).toEqual([["small/", "done"]]);
});

test("a folder picked with Upload folder goes as a dropped one, at a phone's width too; a browser that cannot pick one shows no such button", async () => {
  fake();
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED }, "/system/files?path=workspace/shared/site": MISSING });
  const without = { folder: true };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    without.folder = host.querySelector("[data-upload-folder]") !== null;
  });
  expect(without.folder).toBe(false);

  const proto = (dom.window as unknown as { HTMLInputElement: { prototype: object } }).HTMLInputElement.prototype;
  Object.defineProperty(proto, "webkitdirectory", { configurable: true, writable: true, value: false });
  dom.happyDOM.setViewport({ width: 390, height: 844 });
  const seen = { tall: false, asks: "", rows: [] as unknown[] };
  try {
    await renderPage("/files?path=workspace/shared", async (host) => {
      await ready(host);
      const folder = host.querySelector("[data-upload-folder]") as HTMLButtonElement;
      seen.tall = folder.className.includes("min-h-11");
      const input = folder.parentElement!.querySelectorAll('input[type="file"]')[1] as HTMLInputElement;
      seen.asks = input.getAttribute("webkitdirectory") ?? "not asked";
      const picked = [["site/index.html"], ["site/css/main.css"], ["site/.env"]].map(([path]) => {
        const file = new File(["bytes"], path!.split("/").pop()!);
        Object.defineProperty(file, "webkitRelativePath", { value: path });
        return file;
      });
      Object.defineProperty(input, "files", { configurable: true, value: picked });
      input.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
      await eventually(() => rows(host).some(([name, state]) => name === "site/" && state === "done"), 3_000, "the folder sent");
      seen.rows = rows(host);
    });
  } finally {
    delete (proto as { webkitdirectory?: unknown }).webkitdirectory;
  }
  expect(seen).toEqual({ tall: true, asks: "", rows: [["site/", "done"]] });
  expect(went()).toEqual([["workspace/shared", "site", ".env", false], ["workspace/shared", "site/css", "main.css", false], ["workspace/shared", "site", "index.html", false]]);
});

test("a drag held over the listing says where a drop goes until it leaves the listing, not at every row it crosses", async () => {
  fake();
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED } });
  const seen = { over: "", crossed: "", left: "" };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    const zone = host.querySelector("[data-drop]")!;
    const said = () => (zone.textContent ?? "").includes("Drop to put them in shared");
    const fire = (type: string, from: Element, to: Element | null) => {
      const event = new (dom as unknown as { Event: typeof Event }).Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "relatedTarget", { value: to });
      from.dispatchEvent(event);
    };
    fire("dragover", zone, null);
    await eventually(said, 3_000, "the line while held");
    seen.over = String(said());
    // The pointer crosses from one row into another: a leave of the first, still inside the listing.
    const row = zone.querySelector("li, a, button, div")!;
    fire("dragleave", row, zone);
    // Something else the page draws after it, so a line taken away by that leave is gone by now: a file sent.
    pick(host, ["while-held.txt"]);
    await eventually(() => rows(host).some(([name, state]) => name === "while-held.txt" && state === "done"), 3_000, "a file sent meanwhile");
    seen.crossed = String(said());
    // Out of the listing, the line goes.
    fire("dragleave", zone, dom.document.body as unknown as Element);
    await eventually(() => !said(), 3_000, "the line gone");
    seen.left = String(said());
  });
  expect(seen).toEqual({ over: "true", crossed: "true", left: "false" });
});

test("a second pick while one is going leaves its rows, so its failure is still said; rows of an ended pick go at the next", async () => {
  fake();
  answers = { "big.bin": [500] };
  slow = { "big.bin": null };
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED } });
  const seen = { both: [] as unknown[], next: [] as unknown[] };
  await renderPage("/files?path=workspace/shared", async (host) => {
    await ready(host);
    pick(host, ["big.bin"]);
    await eventually(() => slow["big.bin"] !== null, 3_000, "the first on its way");
    pick(host, ["small.txt"]);
    await eventually(() => rows(host).some(([name, state]) => name === "small.txt" && state === "done"), 3_000, "the second sent");
    slow["big.bin"]!();
    await eventually(() => rows(host).some(([name, state]) => name === "big.bin" && state === "failed"), 3_000, "the first's failure");
    seen.both = rows(host);
    pick(host, ["after.txt"]);
    await eventually(() => rows(host).some(([name, state]) => name === "after.txt" && state === "done"), 3_000, "the third sent");
    seen.next = rows(host);
  });
  expect(seen.both).toEqual([["big.bin", "failed"], ["small.txt", "done"]]);
  expect(seen.next).toEqual([["after.txt", "done"]]);
});

test("two picks that both meet a name there are each asked about, one after the other", async () => {
  fake();
  answers = { "a.txt": [409], "b.txt": [409] };
  answer({ "/system/files?path=workspace/shared": { status: 200, body: SHARED } });
  // As a browser closes a dialog: shut at once, and said a moment later.
  const proto = (dom.window as unknown as { HTMLDialogElement: { prototype: HTMLDialogElement } }).HTMLDialogElement.prototype;
  const close = proto.close;
  let closed = 0;
  proto.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute("open");
    setTimeout(() => {
      this.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("close"));
      closed += 1;
    }, 0);
  };
  const asked = () => [...dom.document.querySelectorAll("dialog[open] [data-choice]")].map((one) => one.getAttribute("data-choice"));
  const press = (label: string) => ([...dom.document.querySelectorAll("dialog[open] button")].find((one) => one.textContent?.trim() === label) as unknown as HTMLButtonElement).click();
  const seen = { first: [] as unknown[], second: [] as unknown[] };
  try {
    await renderPage("/files?path=workspace/shared", async (host) => {
      await ready(host);
      pick(host, ["a.txt"]);
      await eventually(() => asked().length === 1, 3_000, "the first question");
      slow = { "b.txt": null };
      pick(host, ["b.txt"]);
      await eventually(() => slow["b.txt"] !== null, 3_000, "the second on its way");
      slow["b.txt"]!();
      slow = {};
      // A file sent after it: the second's answer has been read by the time this one has arrived.
      pick(host, ["c.txt"]);
      await eventually(() => rows(host).some(([name, state]) => name === "c.txt" && state === "done"), 3_000, "a third sent meanwhile");
      seen.first = asked();
      press("Skip them");
      await eventually(() => asked().includes("b.txt"), 3_000, "the second question");
      // The first's close is said while the second is open, and answers nothing.
      await eventually(() => closed > 0, 3_000, "the first's close said");
      seen.second = asked();
      press("Go on");
      await eventually(() => sent.length === 4, 3_000, "the second sent as chosen");
    });
  } finally {
    proto.close = close;
  }
  expect(seen).toEqual({ first: ["a.txt"], second: ["b.txt"] });
  expect(sent.map((one) => one.name)).toEqual(["a.txt", "b.txt", "c.txt", "b (2).txt"]);
});

test("a file kept out is imported as from the folder it was sent to, not the one open since", async () => {
  fake();
  answers = { ".env": [422] };
  const folder = { name: "notes", path: "workspace/shared/notes", kind: "folder", modifiedAt: Date.now() };
  answer({
    "/system/files?path=workspace/shared": { status: 200, body: { ...SHARED, entries: [folder] } },
    "/system/files?path=workspace/shared/notes": { status: 200, body: { ...SHARED, path: "workspace/shared/notes", entries: [] } },
  });
  let prefix = "";
  await renderPage("/files?path=workspace/shared", async (host, app) => {
    await eventually(() => button(host) !== null && !button(host)!.disabled, 3_000, "the Upload button");
    pick(host, [".env"]);
    await eventually(() => host.querySelector("[data-import-to-secrets]") !== null, 3_000, "the refusal");
    ([...host.querySelectorAll("li button")].find((one) => one.textContent?.includes("notes")) as HTMLButtonElement).click();
    await eventually(() => app.search().path === "workspace/shared/notes", 3_000, "the other folder");
    await eventually(() => host.textContent?.includes("This folder is empty") === true, 3_000, "its listing");
    const record = recordPosts({ "/secrets/import/read": { status: 200, body: { kind: "env", items: [{ key: "API_TOKEN", line: 1, name: "api_token", exists: false }], refused: [], notes: [] } } });
    answer({ "/system/files?path=workspace/shared/notes": { status: 200, body: { ...SHARED, path: "workspace/shared/notes", entries: [] } }, "/secrets": { status: 200, body: { secrets: [] } } });
    try {
      (host.querySelector("[data-import-to-secrets]") as HTMLButtonElement).click();
      await eventually(() => dom.document.querySelector("[data-import-row]") !== null, 3_000, "the names");
    } finally {
      record.restore();
    }
    prefix = (dom.document.querySelector("[data-prefix]") as unknown as HTMLInputElement | null)?.value ?? "";
  });
  expect(prefix).toBe("shared_");
});
