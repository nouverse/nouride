/**
 * Large files a piece at a time, and a release signature checked — what `packages/update` reaches the
 * host through.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { digestFile, makeTempDir, openFileWriter, sha256InPieces } from "../src/file-stream.ts";
import { sleep } from "./wait.ts";
import { verifyEd25519 } from "../src/crypto.ts";

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("files a piece at a time", () => {
  test("a writer writes, appends on request, and the digest matches the whole", async () => {
    dir = mkdtempSync(join(tmpdir(), "nr-stream-"));
    const path = join(dir, "part");
    const first = openFileWriter(path);
    await first.write(new TextEncoder().encode("hello "));
    await first.close();
    const second = openFileWriter(path, { append: true });
    await second.write(new TextEncoder().encode("world"));
    await second.close();

    expect(readFileSync(path, "utf8")).toBe("hello world");
    expect(await digestFile(path)).toEqual({ bytes: 11, sha256: createHash("sha256").update("hello world").digest("hex") });

    const fresh = openFileWriter(path);
    await fresh.close();
    expect(statSync(path).size).toBe(0);
  });

  test("a writer that cannot write rejects its writes and still closes: nothing escapes as an uncaught error", async () => {
    dir = mkdtempSync(join(tmpdir(), "nr-stream-"));
    const uncaught: unknown[] = [];
    const hear = (err: unknown) => void uncaught.push(err);
    process.on("uncaughtException", hear);
    try {
      // A folder that is not there: the open fails after the call returns, as a full disk's write does.
      const broken = openFileWriter(join(dir, "no-such-folder", "part"));
      const wrote = await broken.write(new TextEncoder().encode("bytes")).then(() => "written", (err: Error) => err.message);
      expect(wrote).toContain("ENOENT");
      expect(await broken.write(new TextEncoder().encode("more")).then(() => "written", () => "refused")).toBe("refused");
      // Closed, though it never opened: a caller waiting on it is not held for good.
      await broken.close();
      await sleep(20);
      expect(uncaught).toEqual([]);
    } finally {
      process.off("uncaughtException", hear);
    }
  });

  test("a long file's sha256 is that of the whole, and everything else goes on while it is read", async () => {
    dir = mkdtempSync(join(tmpdir(), "nr-stream-"));
    const [long, most] = [join(dir, "long"), 100 * 1024 * 1024];
    writeFileSync(long, "its first line\n");
    // Not a whole number of pieces, the longest there may be, and one byte over.
    for (const size of [5 * 1024 * 1024 + 7, most]) {
      truncateSync(long, size);
      expect(await sha256InPieces(long, most)).toBe(createHash("sha256").update(readFileSync(long)).digest("hex"));
    }
    let turns = 0;
    const beside = setInterval(() => (turns += 1), 1);
    try {
      expect(await sha256InPieces(long, most)).toEqual(expect.any(String));
      expect(turns).toBeGreaterThan(5);
    } finally {
      clearInterval(beside);
    }
    truncateSync(long, most + 1);
    expect(await sha256InPieces(long, most)).toBeNull();
    expect(await sha256InPieces(long, Number.POSITIVE_INFINITY)).toEqual(expect.any(String));
  });

  test("what is no file has no sha256, nor one nobody wants any more, and neither is waited for", async () => {
    dir = mkdtempSync(join(tmpdir(), "nr-stream-"));
    expect(spawnSync("mkfifo", [join(dir, "pipe")]).status).toBe(0);
    symlinkSync("/dev/zero", join(dir, "endless"));
    writeFileSync(join(dir, "short"), "");
    const none = ["pipe", "endless", "missing", "."].map((name) => sha256InPieces(join(dir, name), 1024));
    expect(await Promise.all(none)).toEqual([null, null, null, null]);
    expect(await sha256InPieces(join(dir, "short"), 1024)).toBe(createHash("sha256").digest("hex"));
    expect(await sha256InPieces(join(dir, "short"), 1024, AbortSignal.abort())).toBeNull();
  });

  test("a temporary directory is new, inside its parent, with the prefix", () => {
    dir = mkdtempSync(join(tmpdir(), "nr-stream-"));
    const made = makeTempDir(dir, ".unpack-");
    expect(existsSync(made)).toBe(true);
    expect(made.startsWith(dir)).toBe(true);
    expect(basename(made)).toStartWith(".unpack-");
    expect(makeTempDir(dir, ".unpack-")).not.toBe(made);
  });
});

describe("verifyEd25519", () => {
  test("true for the key that signed, false for another key, altered data, or junk", () => {
    const signer = generateKeyPairSync("ed25519");
    const other = generateKeyPairSync("ed25519");
    const pem = (key: typeof signer.publicKey) => key.export({ type: "spki", format: "pem" }).toString();
    const data = new TextEncoder().encode("sha256  nouride-linux-x64.tar.gz");
    const signature = sign(null, data, signer.privateKey);

    expect(verifyEd25519(data, signature, pem(signer.publicKey))).toBe(true);
    expect(verifyEd25519(data, signature, pem(other.publicKey))).toBe(false);
    expect(verifyEd25519(new TextEncoder().encode("altered"), signature, pem(signer.publicKey))).toBe(false);
    expect(verifyEd25519(data, signature, "not a key")).toBe(false);
  });
});
