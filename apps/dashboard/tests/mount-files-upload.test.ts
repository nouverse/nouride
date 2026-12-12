/**
 * Files put into a folder from this device (`FolderUpload`, in `FilesBrowser`): an Upload button where the folder's
 * listing says files may go in, disabled with why where they may not; one request a file with its progress; a name
 * already there asked about once, a choice each, and sent again as chosen; a credential's name pointed to Secrets.
 */

import { afterEach, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { borrowedGlobals } from "./borrowed-globals.ts";

useMountHarness();

/** Each upload the page made, and what the daemon answers each, by its name. */
let sent: { url: string; name: string; replace: boolean }[] = [];
let answers: Record<string, number[]> = {};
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
    sent.push({ url: this.url, name, replace: query.get("replace") === "1" });
    this.status = answers[name]?.shift() ?? 201;
    this.responseText = JSON.stringify(this.status === 422 ? { plain: "This looks like a credential. Keep it in the secret store." } : this.status === 409 ? { plain: "already there" } : { ok: true });
    setTimeout(() => {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 5 });
      this.onload?.();
    }, 0);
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
