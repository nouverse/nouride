/**
 * Files arriving from a browser, and the boundary that makes their paths trustworthy.
 *
 * The interesting half is not the writing — it is that `/chat/send` takes a *path* from a client. That
 * is safe only because two things hold: a name from a browser cannot escape the directory, and a path
 * from anywhere but that directory is refused. Both are pinned here, because the failure is not a
 * visible bug — it is a dashboard account reading `/etc/shadow` through an agent, quietly.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileExistsSync, readFileBytes, removePath } from "@nouride/runtime";
import { parseAttachments } from "@/modules/web/control/payloads.ts";
import { refuseAttached, refuseUpload, safeFileName, UploadStore } from "@/modules/web/control/uploads.ts";
import { tempDir } from "../helpers.ts";

let dir: string;
let uploads: UploadStore;

beforeEach(() => {
  dir = tempDir("uploads");
  uploads = new UploadStore(join(dir, "uploads"), { onlyCopies: () => new Set() });
});

afterEach(() => removePath(dir));

describe("a filename from a browser", () => {
  test("cannot climb out of the directory", () => {
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    // Backslashes too: `basename` does not treat them as separators on Linux, and a multipart part
    // header is just a string — whatever the client felt like sending.
    expect(safeFileName("..\\..\\windows\\system32\\config")).toBe("config");
    expect(safeFileName("/absolute/path/report.pdf")).toBe("report.pdf");
  });

  test("keeps enough of the name to be recognisable", () => {
    expect(safeFileName("Screenshot 2026-09-01 at 19.10.44.png")).toBe(
      "Screenshot 2026-09-01 at 19.10.44.png",
    );
    expect(safeFileName("laporan (final).docx")).toBe("laporan (final).docx");
  });

  test("is the person's own name for it, in whatever language: in the chat, and on the disk", async () => {
    for (const name of ["Catatan ä (2).md", "日本語の 資料.pdf", "ملف ١ [نهائي].pdf", "Mum’s list – final.pdf"]) {
      const stored = await uploads.save({ name, mimeType: "text/plain", bytes: new Uint8Array([1]) });
      expect(stored.name).toBe(name);
      expect(stored.path).toEndWith(`-${name}`);
      expect(uploads.holds(stored.path)).toBe(true);
      expect([...readFileSync(stored.path)]).toEqual([1]);
    }
    expect(safeFileName(" a\u0308.md ")).toBe("ä.md");
    // A Mac puts a space of its own before the hour's half.
    expect(safeFileName("Screenshot 2026-12-28 at 3.04.11\u202FPM.png")).toBe("Screenshot 2026-12-28 at 3.04.11 PM.png");
    expect(safeFileName("photo\u202Egpj.exe")).toBe("photo_gpj.exe");
  });

  test("survives a name made entirely of things it strips", () => {
    // A name is not optional downstream — the prompt says what arrived — so this cannot return "".
    expect(safeFileName("../../")).toBe("file");
    expect(safeFileName("...")).toBe("file");
    expect(safeFileName("")).toBe("file");
  });

  test("has no shell metacharacters left in it", () => {
    // The path reaches the agent, which owns a shell. Nothing here should need quoting to be safe,
    // and a name that does is a name somebody will forget to quote.
    const name = safeFileName("a;rm -rf /`whoami`$(id)&&x|y'z\".png");
    expect(name).not.toMatch(/[;`$&|'"<>*?]/);
  });
});

describe("what is too big", () => {
  const oneMb = 1024 * 1024;

  test("is refused with both numbers in the sentence", () => {
    const refusal = refuseUpload({ name: "video.mp4", size: 30 * oneMb }, 20 * oneMb);
    expect(refusal).toContain("30MB");
    expect(refusal).toContain("20MB");
  });

  test("an empty file is refused too, by name", () => {
    expect(refuseUpload({ name: "notes.txt", size: 0 }, oneMb)).toContain("notes.txt");
  });

  test("and a file within the limit is accepted", () => {
    expect(refuseUpload({ name: "shot.png", size: oneMb }, 20 * oneMb)).toBeNull();
  });
});

describe("the directory boundary", () => {
  test("accepts a path this store wrote", async () => {
    const stored = await uploads.save({
      name: "shot.png",
      mimeType: "image/png",
      bytes: new Uint8Array([1, 2, 3]),
    });

    expect(uploads.holds(stored.path)).toBe(true);
    expect(await readFileBytes(stored.path)).toEqual(new Uint8Array([1, 2, 3]));
    // The stored name carries an id *and* the original name: an id alone makes a directory nobody
    // can reason about, and the agent is about to be handed this path.
    expect(stored.path).toContain("shot.png");
    expect(stored.name).toBe("shot.png");
  });

  test("refuses everything else", () => {
    // This is the check that stands between a dashboard account and every file this daemon can read.
    expect(uploads.holds("/etc/shadow")).toBe(false);
    expect(uploads.holds("")).toBe(false);
    expect(uploads.holds(uploads.dir)).toBe(false);
    expect(uploads.holds(`${uploads.dir}/`)).toBe(false);
    // A path that starts with the right prefix but reaches deeper, or sideways.
    expect(uploads.holds(`${uploads.dir}/sub/file.png`)).toBe(false);
    expect(uploads.holds(`${uploads.dir}/../../etc/passwd`)).toBe(false);
    expect(uploads.holds(`${uploads.dir}-elsewhere/file.png`)).toBe(false);
  });

  test("two files with the same name do not collide", async () => {
    const first = await uploads.save({ name: "a.png", mimeType: "image/png", bytes: new Uint8Array([1]) });
    const second = await uploads.save({ name: "a.png", mimeType: "image/png", bytes: new Uint8Array([2]) });

    expect(first.path).not.toBe(second.path);
    expect(await readFileBytes(first.path)).toEqual(new Uint8Array([1]));
  });
});

describe("an upload as an attachment", () => {
  test("is classified the way every other gateway classifies one", () => {
    // The dashboard sends the stored path back with its message, and `parseAttachments` makes it the
    // attachment the turn reads — with the helper the platform adapters use. A second mapping would be a
    // second answer to "is this an image", and only one of them is the one the vision path follows.
    const [image] = parseAttachments([{ path: "/u/1-a.png", mimeType: "image/png", filename: "a.png" }]);
    expect(image).toMatchObject({ type: "image", url: "/u/1-a.png", filename: "a.png" });

    expect(parseAttachments([{ path: "/u/2-r.pdf", mimeType: "application/pdf" }])[0]?.type).not.toBe("image");
  });
});

const DAY = 24 * 60 * 60_000;

describe("how long a file stays", () => {
  const attach = (name: string) => uploads.save({ name, mimeType: "image/png", bytes: new Uint8Array([1]) });
  const here = (path: string) => fileExistsSync(path);

  test("one not sent waits a week for its message, and is swept after it", async () => {
    const waiting = await attach("a.png");
    expect(uploads.sweep()).toBe(0);
    // Attached on Thursday, sent on Monday: still here.
    expect(uploads.sweep(undefined, Date.now() + 6.9 * DAY)).toBe(0);
    expect(here(waiting.path)).toBe(true);
    expect(uploads.sweep(undefined, Date.now() + 7.1 * DAY)).toBe(1);
    expect(here(waiting.path)).toBe(false);
  });

  test("one sent is a spare copy: it goes a day after the send, however long it waited before it", async () => {
    const [waiting, sent] = [await attach("a.png"), await attach("b.png")];
    // Sent on its fifth day here. The same sweep a moment later leaves it: the turn may not have read it yet.
    const at = Date.now() + 5 * DAY;
    uploads.markSent([{ url: sent.path }], at);
    expect(uploads.sweep(undefined, at + 60_000)).toBe(0);
    expect(uploads.sweep(undefined, at + 1.1 * DAY)).toBe(1);
    expect({ waiting: here(waiting.path), sent: here(sent.path) }).toEqual({ waiting: true, sent: false });
  });

  test("a zero window sweeps nothing, rather than everything", async () => {
    // The same off position every other retention knob uses. A knob whose zero means "delete it all"
    // is a knob that eventually deletes it all.
    await uploads.save({ name: "a.png", mimeType: "image/png", bytes: new Uint8Array([1]) });
    expect(uploads.sweep(0)).toBe(0);
  });
});

describe("files sent with a message", () => {
  const named = (stored: { path: string; name: string }) => ({ url: stored.path, filename: stored.name });

  test("go when each is an upload that is still here; a message without files has nothing to refuse", async () => {
    const stored = await uploads.save({ name: "a.png", mimeType: "image/png", bytes: new Uint8Array([1]) });
    expect(refuseAttached(uploads, [named(stored)])).toBeNull();
    expect(refuseAttached(uploads, [])).toBeNull();
    expect(refuseAttached(undefined, [])).toBeNull();
  });

  test("a path from anywhere else is refused, beside an upload too, and where there is no upload store at all", async () => {
    const stored = await uploads.save({ name: "a.png", mimeType: "image/png", bytes: new Uint8Array([1]) });
    const foreign = { url: "/etc/shadow", filename: "shadow" };
    const refused = { error: "attachments have to be uploaded through /chat/upload first: a path from anywhere else is not accepted here" };
    expect(refuseAttached(uploads, [named(stored), foreign])).toEqual(refused);
    expect(refuseAttached(undefined, [named(stored)])).toEqual(refused);
    expect(refuseAttached(uploads, [{ filename: "no path" }])).toEqual(refused);
  });

  test("one that is gone is refused by its name, with what to do about it", async () => {
    const [a, b, c] = await Promise.all(["a.png", "b.pdf", "c.txt"].map((name) => uploads.save({ name, mimeType: "text/plain", bytes: new Uint8Array([1]) })));
    removePath(b!.path);
    expect(refuseAttached(uploads, [named(a!), named(b!)])).toEqual({
      error: '"b.pdf" is no longer in the uploads: a file not sent is kept for 7 days',
      plain: '"b.pdf" is not here any more: a file waits 7 days for its message to be sent. Take it out of the message and attach it again.',
    });
    removePath(c!.path);
    expect(refuseAttached(uploads, [named(a!), named(b!), named(c!)])?.plain).toBe('"b.pdf", "c.txt" are not here any more: a file waits 7 days for its message to be sent. Take them out of the message and attach them again.');
  });
});
