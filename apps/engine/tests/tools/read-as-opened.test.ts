/**
 * The file tools decide on the file they opened, and read no more of it than they return. A picture `read` opened was kept by its path looked up again, outside the check that opened it, and
 * loaded by that path at every later request; the guards (a credential file, a picture, a document) were decided from
 * the path checked before the open; a windowed read read the whole file to cut its window; and a Linux with no
 * readable `/proc` said every file had a link put where it was.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, openSync, closeSync, realpathSync, rmSync, writeFileSync, ftruncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeBeneath, openBeneath, PROC_UNREADABLE, readBeneathLater, type Beneath } from "@nouride/runtime";
import type { ImageRefPart, ToolContext } from "@nouride/shared";
import { createReadTool, editTool } from "@/modules/tools/builtins/files.ts";
import { grepTool } from "@/modules/tools/builtins/search.ts";
import { lookAt, type ReadImages } from "@/modules/tools/builtins/read-image.ts";
import { BEFORE_WINDOW_BYTES, readWindow } from "@/modules/tools/builtins/read-window.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const folder = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "nouride-as-opened-")));
  dirs.push(dir);
  return dir;
};
const ctx = (dir: string): ToolContext =>
  ({ agentId: "nouva", sessionId: "s1", chatId: "c1", gateway: "web", gatewayId: "web:dashboard", senderId: "u1", chatType: "dm", workspaceDir: dir, agentDir: dir, workspaceRoots: [dir], signal: new AbortController().signal }) as ToolContext;
const native: ReadImages = { mode: () => "native", describe: async () => ({ description: "" }), maxBytes: () => 8 * 1024 * 1024 };

describe("a picture `read` opened", () => {
  test("is kept as the bytes read through what was opened, never as its path looked up again", async () => {
    // The path names a file that is not there: what is kept is what the open descriptor held.
    const kept: { bytes: Uint8Array; extension: string }[] = [];
    const keeping = { ...ctx("/w"), keepPicture: async (bytes: Uint8Array, extension: string) => (kept.push({ bytes, extension }), { path: "/kept/picture-abc.png", sha256: "abc" }) };
    const result = await lookAt(native, keeping, { path: "/w/p/IMG_0001.png", shown: "p/IMG_0001.png", size: 3, mimeType: "image/png", bytes: () => new Uint8Array([1, 2, 3]) });
    expect(kept).toEqual([{ bytes: new Uint8Array([1, 2, 3]), extension: "png" }]);
    expect((result.media as ImageRefPart[])[0]).toEqual({ type: "image_ref", ref: "file:/w/p/IMG_0001.png", localPath: "/kept/picture-abc.png", kept: "abc", mimeType: "image/png", filename: "IMG_0001.png" });
  });

  test("is not shown where its copy could not be kept, and says so", async () => {
    for (const keepPicture of [undefined, async () => null]) {
      const result = await lookAt(native, { ...ctx("/w"), ...(keepPicture ? { keepPicture } : {}) }, { path: "/w/a.png", shown: "a.png", size: 3, mimeType: "image/png", bytes: () => new Uint8Array([1, 2, 3]) });
      expect(result.isError).toBe(true);
      expect(result.media).toBeUndefined();
      expect(String(result.content)).toContain("its copy for this conversation could not be written, so it is not shown");
    }
  });
});

describe("a file only its owner may open", () => {
  // Root opens whatever it likes, so there is nothing to see as root.
  test.skipIf(process.getuid?.() === 0)("is said to be one, alone and among others, and is no fault of Nouride's", async () => {
    const dir = folder();
    writeFileSync(join(dir, "own.txt"), "for my eyes\n");
    writeFileSync(join(dir, "notes.txt"), "for all\n");
    chmodSync(join(dir, "own.txt"), 0);
    const words = `\`${dir}/own.txt\` is closed to Nouride: only its owner may open it, or the folder it is in. Where a command of yours made it, \`chmod g+r\` (\`g+rx\` for a folder) opens it to the file tools.`;
    const refused = { name: "ToolError", userMessage: words };
    await expect(Promise.resolve().then(() => createReadTool().execute({ path: "own.txt" }, ctx(dir)))).rejects.toMatchObject(refused);
    await expect(Promise.resolve().then(() => editTool.execute({ path: "own.txt", old_string: "my", new_string: "your" }, ctx(dir)))).rejects.toMatchObject(refused);
    const both = String((await createReadTool().execute({ paths: ["own.txt", "notes.txt"] }, ctx(dir))).content);
    expect([both.includes(`own.txt: ${words}`), both.includes("for all")]).toEqual([true, true]);
  });
});

describe("the guards", () => {
  test("decided on the file as opened: a credential file's values hidden however the path that reached it was named", async () => {
    const dir = folder();
    mkdirSync(join(dir, "conf"));
    writeFileSync(join(dir, "conf", ".env"), "API_KEY=sk-live-0123456789abcdef\nPORT=3000\n");
    // A name that says nothing, a link to the credential file inside the same folders.
    const { symlinkSync } = await import("node:fs");
    symlinkSync(join(dir, "conf", ".env"), join(dir, "settings.txt"));
    const read = await createReadTool().execute({ path: "settings.txt" }, ctx(dir));
    expect(String(read.content)).not.toContain("sk-live-0123456789abcdef");
    expect(String(read.content)).toContain("PORT=3000");
  });

  test.skipIf(process.platform !== "linux")("decided on the file as opened, when a folder on the way is swapped for a link between the check and the open", async () => {
    // `sub/config` names nothing secret; `.kube/config` is a credential file. With `sub` flipping between a folder of its
    // own and a link to `.kube`, a read checked at `sub/config` may open `.kube/config`: its values are hidden all the same.
    const dir = folder();
    mkdirSync(join(dir, "sub"));
    mkdirSync(join(dir, ".kube"));
    writeFileSync(join(dir, "sub", "config"), "plain: inside\n");
    writeFileSync(join(dir, ".kube", "config"), "users:\n- name: me\n  user:\n    token: kube-token-0123456789abcdef\n");
    const { spawn } = await import("node:child_process");
    const script = `
      const { renameSync, symlinkSync, unlinkSync } = require("node:fs");
      const at = (name) => ${JSON.stringify(dir)} + "/" + name;
      for (;;) { try { renameSync(at("sub"), at(".save")); symlinkSync(at(".kube"), at("sub")); unlinkSync(at("sub")); renameSync(at(".save"), at("sub")); } catch {} }`;
    const swapper = spawn(process.execPath, ["-e", script], { stdio: "ignore" });
    try {
      const read = createReadTool();
      let secretSide = 0;
      // On until the swapper is seen at work, as `send`'s twin: a count alone can end before its process starts.
      const until = Date.now() + 30_000;
      for (let i = 0; i < 400 || (secretSide === 0 && Date.now() < until); i += 1) {
        const answer = await read.execute({ path: "sub/config" }, ctx(dir)).then((r) => String(r.content), (err: unknown) => String(err));
        expect(answer).not.toContain("kube-token-0123456789abcdef");
        if (answer.includes("<hidden")) secretSide += 1;
        // And `grep`, which lists `sub/config` and opens it after.
        const found = await grepTool.execute({ pattern: "token|plain", path: "sub" }, ctx(dir)).then((r) => String(r.content), (err: unknown) => String(err));
        expect(found).not.toContain("kube-token-0123456789abcdef");
      }
      // Not a test that passes by never reaching the other file.
      expect(secretSide).toBeGreaterThan(0);
    } finally {
      const ended = new Promise((resolve) => swapper.once("exit", resolve));
      swapper.kill();
      await ended;
    }
  }, 60_000);

  test("a window of a credential file is cut from it masked whole: no line of a key inside it shows", async () => {
    const dir = folder();
    const key = ["-----BEGIN PRIVATE KEY-----", "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7", "VJTUt9Us8cKjMzEfYyjiWA4R4/M2bS1GB4t7NXp98C3SC6dVMvDu", "-----END PRIVATE KEY-----"].join("\n");
    writeFileSync(join(dir, "id_rsa"), `${key}\n`);
    const read = await createReadTool().execute({ path: "id_rsa", offset: 2, limit: 2 }, ctx(dir));
    expect(String(read.content)).not.toContain("MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7");
    expect(String(read.content)).not.toContain("VJTUt9Us8cKjMzEfYyjiWA4R4");
  });
});

describe("a windowed read", () => {
  /** A file of `head` with a sparse tail making it `size` bytes, opened as `read` opens it. */
  const sparse = (dir: string, head: string, size: number): Beneath => {
    const path = join(dir, "big.log");
    writeFileSync(path, head);
    const fd = openSync(path, "r+");
    ftruncateSync(fd, size);
    closeSync(fd);
    const opened = openBeneath([dir], path);
    if (typeof opened === "string") throw new Error(opened);
    return opened;
  };
  const counting = () => {
    let bytes = 0;
    return { read: (opened: Beneath, start: number, length: number) => readBeneathLater(opened, start, length).then((got) => ((bytes += got.length), got)), bytes: () => bytes };
  };

  test("reads a piece at a time, and no further than its window in a file past the size counted to its end", async () => {
    const dir = folder();
    const opened = sparse(dir, "one\ntwo\nthree\nfour\n", 64 * 1024 * 1024);
    const reader = counting();
    try {
      const window = await readWindow(opened, 2, 2, 256 * 1024, reader.read);
      expect(window).toEqual({ text: "two\nthree", lines: 2, cut: false, total: null });
      expect(reader.bytes()).toBeLessThanOrEqual(64 * 1024);
    } finally {
      closeBeneath(opened);
    }
  });

  test("a window not reached within its bound stops there, and says so: never the whole file read to look for it", async () => {
    // A short head and a sparse tail with no newline: line 1000 is never reached, and every piece was read and decoded.
    const dir = folder();
    const opened = sparse(dir, "one\ntwo\n", 256 * 1024 * 1024);
    const reader = counting();
    try {
      const window = await readWindow(opened, 1000, 10, 256 * 1024, reader.read);
      expect(window).toEqual({ text: "", lines: 0, cut: false, total: null, unreached: true });
      expect(reader.bytes()).toBeLessThanOrEqual(BEFORE_WINDOW_BYTES + 64 * 1024);
    } finally {
      closeBeneath(opened);
    }
    // As `read` says it, on text that is all one line past its head.
    const text = folder();
    writeFileSync(join(text, "one-line.log"), `one\ntwo\n${"x".repeat(BEFORE_WINDOW_BYTES + 2 * 1024 * 1024)}`);
    const read = await createReadTool().execute({ path: "one-line.log", offset: 1000, limit: 10 }, ctx(text));
    expect(read.isError).toBe(true);
    expect(String(read.content)).toContain("has fewer than 1000 lines in its first 64MB");
  }, 30_000);

  test("a line longer than its window is cut, not held whole; a small file is counted to its end", async () => {
    const dir = folder();
    const opened = sparse(dir, "first\n", 32 * 1024 * 1024);
    const reader = counting();
    try {
      const window = await readWindow(opened, 2, undefined, 1_000, reader.read);
      expect(window.cut).toBe(true);
      expect(window.text.length).toBe(1_000);
      expect(reader.bytes()).toBeLessThanOrEqual(2 * 64 * 1024);
    } finally {
      closeBeneath(opened);
    }
    const small = sparse(folder(), "a\nb\nc\nd", 7);
    try {
      expect(await readWindow(small, 2, 2, 1_000)).toEqual({ text: "b\nc", lines: 2, cut: false, total: 4 });
    } finally {
      closeBeneath(small);
    }
  });
});

describe("a Linux whose /proc cannot be read", () => {
  test.skipIf(process.platform !== "linux")("says so, never that a link was put where the file was", () => {
    const dir = folder();
    writeFileSync(join(dir, "x"), "x");
    expect(() => openBeneath([dir], join(dir, "x"), join(dir, "no-proc"))).toThrow(PROC_UNREADABLE);
  });
});
