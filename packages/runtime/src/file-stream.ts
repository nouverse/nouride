/**
 * Large files, a piece at a time: writing a download as it arrives, hashing a file without holding
 * it, and a fresh directory to unpack into.
 *
 * Separate from `fs.ts` because these are the calls that must not read a whole file into memory — a
 * release tarball is 40 MB, and a 512 MB box does not have 40 MB to spare for it twice.
 */

import { createHash } from "node:crypto";
import { constants, createReadStream, createWriteStream, mkdtempSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";

export interface FileWriter {
  /** Resolves once the bytes are handed to the file, so a caller can count what is on disk. */
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

/**
 * A file opened for writing from the start, or for appending to what is there — created with `mode` if it is new.
 *
 * A failure (a full disk, a folder gone, a file it may not open) rejects the write that met it and every one after, and
 * nothing else: the stream's own `error` event is listened to here. Unheard, it was an uncaught exception, which the
 * daemon answers by shutting down, and the stream it broke never closed, so `close` waited for good.
 */
export function openFileWriter(path: string, options: { append?: boolean; mode?: number } = {}): FileWriter {
  const file = createWriteStream(path, { flags: options.append ? "a" : "w", ...(options.mode !== undefined ? { mode: options.mode } : {}) });
  let failed: Error | null = null;
  file.on("error", (err) => {
    failed = err;
  });
  return {
    write: (bytes) => (failed ? Promise.reject(failed) : new Promise<void>((resolve, reject) => file.write(bytes, (err) => (err ? reject(err) : failed ? reject(failed) : resolve())))),
    close: () =>
      new Promise<void>((resolve) => {
        if (file.closed) return resolve();
        file.once("close", () => resolve());
        file.end();
      }),
  };
}

/** SHA-256 and length of a file, read in pieces. */
export async function digestFile(path: string): Promise<{ bytes: number; sha256: string }> {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    const part = chunk as Uint8Array;
    hash.update(part);
    bytes += part.byteLength;
  }
  return { bytes, sha256: hash.digest("hex") };
}

/**
 * What the system says of a file without reading it: which one it is, how long, and when it was last written and changed.
 * The same twice, nobody opened it to write in between, as far as the system tells times apart (some milliseconds); a
 * program that holds it mapped may have written, and that is not seen. Null where there is none.
 */
export function fileStamp(path: string): string | null {
  try {
    const file = statSync(path, { bigint: true });
    return [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(":");
  } catch {
    return null;
  }
}

/** A piece is read and taken in a millisecond or two, with whatever else is waiting in between. */
const PIECE = 1024 * 1024;

/**
 * SHA-256 of a file of any length up to `most`, a piece at a time, so that nothing waits for it. Null for what cannot be
 * read, is no plain file or is longer, and once `signal` says nobody wants it. A pipe put in its place is not waited for.
 */
export async function sha256InPieces(path: string, most: number, signal?: AbortSignal): Promise<string | null> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => null);
  if (!file) return null;
  try {
    if (!(await file.stat()).isFile()) return null;
    const hash = createHash("sha256");
    const piece = Buffer.allocUnsafe(PIECE);
    for (let read = 0; read <= most && !signal?.aborted; ) {
      const { bytesRead } = await file.read(piece, 0, PIECE, null);
      if (bytesRead === 0) return hash.digest("hex");
      hash.update(piece.subarray(0, bytesRead));
      read += bytesRead;
    }
    return null;
  } catch {
    return null;
  } finally {
    await file.close();
  }
}

/** A new, empty directory inside `parent`, named `<prefix><random>`. */
export function makeTempDir(parent: string, prefix: string): string {
  return mkdtempSync(join(parent, prefix));
}
