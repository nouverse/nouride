/**
 * Reading a file at once, while everything else waits: for a caller that decides something before it returns.
 *
 * What has no end is no file here: a pipe, which whoever opens it waits for until somebody writes in it, and a device that
 * goes on for ever. The whole daemon would, for good, at a name an agent made in its own folder. So a file is opened
 * without waiting, what it is is asked of what was opened, and one that does not say how long it is is read so far.
 */

import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";

/** The system's own lists say they are empty and are not, and so do devices. Past this one has no end. */
const MOST_UNSAID = 16 * 1024 * 1024;

function bytesOf(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    if (file.isFIFO()) throw new Error(`${path} is a pipe and no file, so it is not read`);
    if (file.size > 0) return readFileSync(fd);
    let bytes = Buffer.allocUnsafe(4_096);
    let read = 0;
    for (;;) {
      const got = readSync(fd, bytes, read, bytes.length - read, null);
      if (got === 0) return bytes.subarray(0, read);
      read += got;
      if (read < bytes.length) continue;
      if (read >= MOST_UNSAID) throw new Error(`${path} goes on without an end, so it is not read`);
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
export function readTextFileSync(path: string): string {
  return bytesOf(path).toString("utf-8");
}

/** Read a whole file as bytes, synchronously. */
export function readBytesSync(path: string): Uint8Array {
  return new Uint8Array(bytesOf(path));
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

/**
 * sha256 of a file's contents, or `null` when it cannot be read.
 *
 * Used to bind a durable exec grant to the *contents* of a script it will run: `bash deploy.sh`
 * approved once must not stay approved after `deploy.sh` is rewritten, or "allow always" becomes
 * a permanent grant for arbitrary code.
 *
 * `null` rather than a throw for an unreadable file, and the caller treats that as "no digest" —
 * which produces a *different* grant key than any digest would, so an unreadable file fails
 * toward asking again rather than toward matching an existing grant.
 */
export function sha256File(path: string): string | null {
  try {
    return createHash("sha256").update(bytesOf(path)).digest("hex");
  } catch {
    return null;
  }
}

/**
 * How long a file is, and what the system says of it, which is another after a write (but for two within a few
 * milliseconds) and which only the system sets: it stands for the contents of one that is too long to read. Null for
 * what is no file.
 */
export function fileStamp(path: string): { size: number; stamp: string } | null {
  try {
    const file = statSync(path, { bigint: true });
    if (!file.isFile()) return null;
    return { size: Number(file.size), stamp: [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(":") };
  } catch {
    return null;
  }
}
