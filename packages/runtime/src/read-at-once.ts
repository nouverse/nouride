/**
 * Reading a file at once, while everything else waits: for a caller that decides something before it returns.
 *
 * What has no end is no file here: a pipe, which whoever opens it waits for until somebody writes in it, and a device that
 * goes on for ever. The whole daemon would, for good, at a name an agent made in its own folder. So a file is opened
 * without waiting, what it is is asked of what was opened, and one that does not say how long it is is read so far.
 *
 * Nor is a file that is very long read here: a text of 1.5 GB took everything two and a half seconds, and as much memory.
 * Past `MOST` it is not read, unless the caller says how much it may be: the store of secrets is read `WHOLE`, since a
 * limit would lock every secret away. What may be long and can be waited for is read in turns (`readFileBytes`,
 * `sha256InPieces`).
 */

import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, readSync, type Stats } from "node:fs";
import { formatBytes } from "@nouride/shared";

/** So much is read at once where the caller says nothing: a hundred times the longest note anybody writes by hand. */
const MOST = 16 * 1024 * 1024;
/** For a file of the daemon's own that is read however long it is. */
export const WHOLE = Number.POSITIVE_INFINITY;

/** Says, by throwing it, why a file is not read whole: it is a pipe, or longer than its reader takes. */
export function readableWhole(path: string, file: Stats, most: number): void {
  if (file.isFIFO()) throw new Error(`${path} is a pipe and no file, so it is not read`);
  if (file.size > most) throw new Error(`${path} is ${formatBytes(file.size)}, more than the ${formatBytes(most)} read at once, so it is not read`);
}

function bytesOf(path: string, most: number): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    readableWhole(path, file, most);
    if (file.size > 0) return readFileSync(fd);
    // The system's own lists say they are empty and are not, and so do devices. Past this one has no end.
    let bytes = Buffer.allocUnsafe(4_096);
    let read = 0;
    for (;;) {
      const got = readSync(fd, bytes, read, bytes.length - read, null);
      if (got === 0) return bytes.subarray(0, read);
      read += got;
      if (read < bytes.length) continue;
      if (read >= MOST) throw new Error(`${path} goes on without an end, so it is not read`);
      const longer = Buffer.allocUnsafe(read * 4);
      bytes.copy(longer);
      bytes = longer;
    }
  } finally {
    closeSync(fd);
  }
}

/**
 * Read a file as text, synchronously.
 *
 * The async form is the default everywhere else. This exists for the places already holding a synchronous
 * decision — building an approval summary inside the tool gate, where returning a promise would mean
 * making the gate async for a cosmetic field.
 */
export function readTextFileSync(path: string, most = MOST): string {
  return bytesOf(path, most).toString("utf-8");
}

/** Read a whole file as bytes, synchronously. */
export function readBytesSync(path: string, most = MOST): Uint8Array {
  return new Uint8Array(bytesOf(path, most));
}

/**
 * A text file read only where it is a regular file of at most `maxBytes` — never through a link, never a device or a
 * pipe — or null where there is none. For a file in a folder another user writes, read with the daemon's rights: one
 * read through a link there read whatever the link named, the daemon's own files too, and a link to an endless device
 * read without end. Opened without following a link and checked on what was opened, so nothing can be swapped
 * in between.
 */
export function readPlainTextFile(path: string, maxBytes: number): string | null {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ENOENT") return null;
    if (code === "ELOOP") throw new Error(`${path} is a link, not a file of its own, so it is not read`);
    throw err;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error(`${path} is not a plain file, so it is not read`);
    if (stat.size > maxBytes) throw new Error(`${path} is ${stat.size} bytes, more than the ${maxBytes} it may be`);
    const bytes = Buffer.alloc(stat.size);
    let read = 0;
    while (read < bytes.length) {
      const got = readSync(fd, bytes, read, bytes.length - read, read);
      if (got === 0) break;
      read += got;
    }
    return bytes.subarray(0, read).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** The first `n` bytes of a regular file, or null where there is none or it cannot be read. Never waits on a pipe. */
export function readHeadSync(path: string, n: number): Uint8Array | null {
  let fd: number | undefined;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) return null;
    const bytes = Buffer.alloc(n);
    return new Uint8Array(bytes.subarray(0, readSync(fd, bytes, 0, n, 0)));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * sha256 of a file's contents, or `null` when it cannot be read or is longer than `most`.
 *
 * Used to bind a durable exec grant to the *contents* of a script it will run: `bash deploy.sh`
 * approved once must not stay approved after `deploy.sh` is rewritten, or "allow always" becomes
 * a permanent grant for arbitrary code.
 *
 * `null` rather than a throw for an unreadable file, and the caller treats that as "no digest" —
 * which produces a *different* grant key than any digest would, so an unreadable file fails
 * toward asking again rather than toward matching an existing grant.
 */
export function sha256File(path: string, most: number): string | null {
  try {
    return createHash("sha256").update(bytesOf(path, most)).digest("hex");
  } catch {
    return null;
  }
}
