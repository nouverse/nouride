/**
 * Files attached to a message go up in as many requests as they need (`use-attachments.ts`). Three videos the daemon
 * takes one by one went in one request, longer than it takes, and all three were refused. Each file now says what came
 * of its own request, a handful of screenshots is still one, and a pick of too many files is still turned down whole.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { heldPosts } from "./message-harness.ts";
import { eventually, sleep } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const one = <T extends HTMLElement = HTMLElement>(selector: string) => (dom.document as unknown as Document).querySelector(selector) as T | null;
const row = (name: string) => one(`[aria-label="Remove ${name}"]`)?.parentElement ?? null;
const says = (name: string) => row(name)?.textContent?.replace(name, "").trim() ?? "gone";
const send = () => one<HTMLButtonElement>('button[aria-label="Send message"]');

/** A file that says it is this long and holds a letter. */
function sized(name: string, bytes: number): File {
  const file = new File(["x"], name, { type: "video/mp4" });
  Object.defineProperty(file, "size", { value: bytes });
  return file;
}
const MB = 1_000_000;
const stored = (name: string, bytes: number) => ({ path: `/srv/uploads/up_1-${name}`, name, mimeType: "video/mp4", bytes });
const took = (...files: [name: string, bytes: number][]) => ok({ files: files.map(([name, bytes]) => stored(name, bytes)) });

let restore = () => {};
afterEach(() => restore());

/** The chat with these files pasted into its box, and every request they went up in, held until it is answered. */
async function attached(files: File[], then: (uploads: ReturnType<typeof heldPosts>["waiting"]) => Promise<void>): Promise<void> {
  answer({ "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
  const held = heldPosts("/chat/upload");
  restore = held.restore;
  await renderPage("/chat/ses_1", async () => {
    await eventually(() => one("textarea[data-composer]") !== null, 4_000, "the message box");
    const event = new (dom as unknown as typeof globalThis).Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files, getData: () => "" } });
    one("textarea[data-composer]")!.dispatchEvent(event);
    await eventually(() => held.waiting.length > 0, 2_000, "the first request");
    await then(held.waiting);
  });
}

describe("files attached to a message", () => {
  test("three large ones go one after another, and each says what came of its own request", async () => {
    await attached(["one.mp4", "two.mp4", "three.mp4"].map((name) => sized(name, 45 * MB)), async (uploads) => {
      await sleep(30);
      expect(uploads.map(({ sent }) => sent)).toEqual([["one.mp4"]]);
      uploads[0]!.answer(took(["one.mp4", 45 * MB]));
      await eventually(() => uploads.length === 2, 2_000, "the second request");
      expect([says("one.mp4"), says("two.mp4"), says("three.mp4"), send()!.disabled]).toEqual(["42.9 MB", "uploading", "uploading", true]);

      uploads[1]!.answer({ status: 413, body: { error: "\"two.mp4\" is 43MB, over the limit of 40MB" } });
      await eventually(() => uploads.length === 3, 2_000, "the third request, after a refusal");
      uploads[2]!.answer(took(["three.mp4", 45 * MB]));
      await eventually(() => says("three.mp4") === "42.9 MB", 2_000, "the third file kept");
      expect(uploads.map(({ sent }) => sent)).toEqual([["one.mp4"], ["two.mp4"], ["three.mp4"]]);
      expect([says("one.mp4"), says("two.mp4")]).toEqual(["42.9 MB", "\"two.mp4\" is 43MB, over the limit of 40MB"]);
      // Sent now, the refused one would be left behind without a word: Send waits until it is taken out.
      expect([send()!.disabled, send()!.title]).toEqual([true, "A file was not uploaded: take it out to send"]);
      one<HTMLButtonElement>('[aria-label="Remove two.mp4"]')!.click();
      await eventually(() => !send()!.disabled, 2_000, "Send, without it");
    });
  });

  test("small ones go together, as many as one request carries, and are matched back in their order", async () => {
    await attached([sized("a.mp4", 10 * MB), sized("b.mp4", 20 * MB), sized("c.mp4", 3 * MB), sized("d.mp4", 2 * MB)], async (uploads) => {
      uploads[0]!.answer(took(["a.mp4", 10 * MB], ["b.mp4", 20 * MB]));
      await eventually(() => uploads.length === 2, 2_000, "the second request");
      uploads[1]!.answer(took(["c.mp4", 3 * MB], ["d.mp4", 2 * MB]));
      await eventually(() => says("d.mp4") === "1.9 MB", 2_000, "the last file kept");
      expect(uploads.map(({ sent }) => sent)).toEqual([["a.mp4", "b.mp4"], ["c.mp4", "d.mp4"]]);
      expect([says("a.mp4"), says("b.mp4"), says("c.mp4")]).toEqual(["9.5 MB", "19.1 MB", "2.9 MB"]);
    });
  });

  test("one taken out before its turn is not sent", async () => {
    await attached(["one.mp4", "two.mp4", "three.mp4"].map((name) => sized(name, 45 * MB)), async (uploads) => {
      one('[aria-label="Remove two.mp4"]')!.click();
      await eventually(() => row("two.mp4") === null, 2_000, "the second one gone");
      uploads[0]!.answer(took(["one.mp4", 45 * MB]));
      await eventually(() => uploads.length === 2, 2_000, "the next request");
      expect(uploads.map(({ sent }) => sent)).toEqual([["one.mp4"], ["three.mp4"]]);
    });
  });

  test("more than the daemon takes from one pick go together, for it to turn down whole", async () => {
    const most = Number(/export const MAX_FILES_PER_REQUEST = (\d+);/.exec(readFileSync(join(import.meta.dir, "../../engine/src/modules/web/control/uploads.ts"), "utf8"))?.[1]);
    const names = Array.from({ length: most + 1 }, (_, n) => `clip-${n}.mp4`);
    await attached(names.map((name) => sized(name, 20 * MB)), async (uploads) => {
      expect(uploads[0]!.sent).toEqual(names);
      uploads[0]!.answer({ status: 413, body: { error: `${names.length} files at once, over the limit of ${most}` } });
      await eventually(() => says(names.at(-1)!) === `${names.length} files at once, over the limit of ${most}`, 2_000, "the daemon's words on the last");
      expect(uploads).toHaveLength(1);
    });
    // As many as it takes are sent in turns.
    await attached(names.slice(1).map((name) => sized(name, 20 * MB)), async (uploads) => expect(uploads[0]!.sent).toEqual([names[1]]));
  });
});
