/**
 * A file of credentials imported from the page (`SecretImport`): from the Secrets page's Import, and from an upload
 * Files refused for its credential's name. Names are listed to tick, rename and prefix; a name the store has is
 * replaced only where Replace is picked; what is sent is the keys read and what was kept.
 */

import { afterEach, expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { borrowedGlobals } from "./borrowed-globals.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const READ = {
  kind: "env",
  items: [
    { key: "API_TOKEN", line: 3, name: "api_token", exists: true },
    { key: "DATABASE_URL", line: 4, name: "database_url", exists: false },
    { key: "PLAIN", line: 5, name: "plain", exists: false },
  ],
  refused: [{ line: 6, why: "an empty value (the store keeps none)" }],
  notes: [],
};
const DONE = { ok: true, imported: ["app_api_token", "app_database_url"], replaced: ["app_api_token"], skipped: [], fieldsLeft: false, note: "2 stored", plain: "Imported 2." };
const ok = (body: unknown) => ({ status: 200, body });
const box = () => dom.document.querySelector('dialog[aria-label="Import secrets"]') as HTMLElement | null;
const rows = () => [...(box()?.querySelectorAll("[data-import-row]") ?? [])];
function change(el: Element, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
  el.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
}

test("from Secrets: the names to tick and prefix, Replace for one stored already, and only what was kept is sent", async () => {
  answer(storeHolds("app_api_token"));
  const sent: { path: string; body: unknown }[] = [];
  const seen = { names: [] as string[], refused: "" };
  await renderPage("/secrets", async (host) => {
    await eventually(() => host.querySelector("[data-secret-import]") !== null, 3_000, "Import");
    const record = recordPosts({ "/secrets/import/read": ok(READ), "/secrets/import": ok(DONE) });
    const input = host.querySelector("[data-secret-import] + input[type=file]") as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["API_TOKEN=x\n"], ".env")] });
    input.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
    await eventually(() => rows().length === 3, 3_000, "the names");
    type(box()!.querySelector("[data-prefix]") as HTMLInputElement, "app_");
    await eventually(() => (rows()[0]!.querySelector('input[aria-label^="Name for"]') as HTMLInputElement).value === "app_api_token", 2_000, "the prefix");
    seen.names = rows().map((row) => (row.querySelector('input[aria-label^="Name for"]') as HTMLInputElement).value);
    seen.refused = box()!.querySelector("[data-import-refused]")?.textContent ?? "";
    (rows()[2]!.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    change(rows()[0]!.querySelector("[data-answer]")!, "replace");
    await eventually(() => (box()!.querySelector("[data-import-go]") as HTMLButtonElement).textContent?.trim() === "Import 2", 2_000, "two kept");
    (box()!.querySelector("[data-import-go]") as HTMLButtonElement).click();
    await eventually(() => record.posts.length === 2, 3_000, "the import");
    record.restore();
    sent.push(...record.posts);
  });
  expect(seen.names).toEqual(["app_api_token", "app_database_url", "app_plain"]);
  expect(seen.refused).toBe("Line 6: an empty value (the store keeps none)");
  expect(sent[0]).toMatchObject({ path: "/secrets/import/read", body: { fileName: ".env" } });
  expect(sent[1]).toMatchObject({
    path: "/secrets/import",
    body: { fileName: ".env", keys: ["API_TOKEN", "DATABASE_URL", "PLAIN"], keep: [{ key: "API_TOKEN", name: "app_api_token", replace: true }, { key: "DATABASE_URL", name: "app_database_url" }] },
  });
});

const storeHolds = (...names: string[]) => ({ "/secrets": ok({ secrets: names.map((name) => ({ name, origin: "store", usedBy: [], shadowed: false })) }) });

test("stored already is asked of the name as shown: a prefix that makes a stored name asks, a rename away from it does not", async () => {
  answer(storeHolds("app_database_url"));
  const asked: boolean[] = [];
  const counted: string[] = [];
  await renderPage("/secrets", async (host) => {
    await eventually(() => host.querySelector("[data-secret-import]") !== null, 3_000, "Import");
    const record = recordPosts({ "/secrets/import/read": ok(READ) });
    const input = host.querySelector("[data-secret-import] + input[type=file]") as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["DATABASE_URL=x\n"], ".env")] });
    input.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
    await eventually(() => rows().length === 3, 3_000, "the names");
    const second = () => rows()[1]!;
    asked.push(second().querySelector("[data-answer]") !== null);
    type(box()!.querySelector("[data-prefix]") as HTMLInputElement, "app_");
    await eventually(() => second().querySelector("[data-answer]") !== null, 2_000, "asked once the prefix makes a stored name");
    asked.push(true);
    type(second().querySelector('input[aria-label^="Name for"]') as HTMLInputElement, "app_database_url_2");
    await eventually(() => second().querySelector("[data-answer]") === null, 2_000, "not asked once renamed away");
    asked.push(false);
    type(second().querySelector('input[aria-label^="Name for"]') as HTMLInputElement, "app_database_url");
    await eventually(() => second().querySelector("[data-answer]") !== null, 2_000, "asked again");
    counted.push((box()!.querySelector("[data-import-go]") as HTMLButtonElement).textContent!.trim());
    change(second().querySelector("[data-answer]")!, "replace");
    await eventually(() => (box()!.querySelector("[data-import-go]") as HTMLButtonElement).textContent!.trim() === "Import 3", 2_000, "counted once replaced");
    counted.push("Import 3");
    record.restore();
  });
  expect(asked).toEqual([false, true, false]);
  // The button counts what will be stored: a stored name kept is not, until Replace is picked.
  expect(counted).toEqual(["Import 2", "Import 3"]);
});

test("a name stored already is kept unless Replace is picked", async () => {
  answer(storeHolds("api_token"));
  const sent: { path: string; body: unknown }[] = [];
  await renderPage("/secrets", async (host) => {
    await eventually(() => host.querySelector("[data-secret-import]") !== null, 3_000, "Import");
    const record = recordPosts({ "/secrets/import/read": ok(READ), "/secrets/import": ok(DONE) });
    const input = host.querySelector("[data-secret-import] + input[type=file]") as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["API_TOKEN=x\n"], ".env")] });
    input.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
    await eventually(() => rows().length === 3, 3_000, "the names");
    (box()!.querySelector("[data-import-go]") as HTMLButtonElement).click();
    await eventually(() => record.posts.length === 2, 3_000, "the import");
    record.restore();
    sent.push(...record.posts);
  });
  const keep = (sent[1]!.body as { keep: { key: string; name: string; replace?: boolean }[] }).keep;
  expect(keep.find((one) => one.key === "API_TOKEN")).toEqual({ key: "API_TOKEN", name: "api_token" });
});

test("from Files: an upload refused for a credential's name is imported from the same file, the folder suggested as the prefix", async () => {
  class Refusing {
    upload = { onprogress: null };
    onload: (() => void) | null = null;
    onerror = null;
    status = 422;
    responseText = JSON.stringify({ plain: "This looks like a credential. Keep it in the secret store." });
    open() {}
    setRequestHeader() {}
    send() {
      setTimeout(() => this.onload?.(), 0);
    }
  }
  const globals = borrowedGlobals();
  globals.borrow({ XMLHttpRequest: Refusing });
  const real = (dom.window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest;
  (dom.window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = Refusing;
  answer({ "/system/files?path=workspace/private/nova/shop-api": ok({ path: "workspace/private/nova/shop-api", entries: [], more: 0, leftOut: false, upload: { ok: true } }) });
  const sent: { path: string; body: unknown }[] = [];
  let prefix = "";
  try {
    await renderPage("/files?path=workspace/private/nova/shop-api", async (host) => {
      await eventually(() => host.querySelector("[data-upload]:not([disabled])") !== null, 3_000, "Upload");
      const input = host.querySelector("[data-upload] + input[type=file]") as HTMLInputElement;
      Object.defineProperty(input, "files", { configurable: true, value: [new File(["API_TOKEN=x\n"], ".env")] });
      input.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
      await eventually(() => host.querySelector("[data-import-to-secrets]") !== null, 3_000, "Import to Secrets");
      const record = recordPosts({ "/secrets/import/read": ok(READ) });
      (host.querySelector("[data-import-to-secrets]") as HTMLButtonElement).click();
      await eventually(() => rows().length === 3, 3_000, "the names");
      prefix = (box()!.querySelector("[data-prefix]") as HTMLInputElement).value;
      record.restore();
      sent.push(...record.posts);
    });
  } finally {
    globals.giveBack();
    (dom.window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = real;
  }
  expect(sent).toMatchObject([{ path: "/secrets/import/read", body: { fileName: ".env" } }]);
  expect(prefix).toBe("shop_api_");
});
