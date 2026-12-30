/**
 * Writing a `.tar.gz`: an install's export, one file a person opens with their own `tar`.
 *
 * The other half of `tar.ts`, and held to what that one reads back: directories and regular files, in ustar, a pax
 * record before an entry whose name does not fit the header or whose size is past 8 GB. No links and no devices: the
 * caller leaves them out and says so. Streamed from disk through gzip, so a database of some gigabytes is never one
 * buffer, and each write waits for the one before it to drain.
 */

import { constants, createReadStream, createWriteStream, type Stats } from "node:fs";
import { open, readlink, realpath, stat, type FileHandle } from "node:fs/promises";
import { once } from "node:events";
import { createGzip } from "node:zlib";
import { contained, createLogger } from "@nouride/shared";

const log = createLogger("tar");

const BLOCK = 512;
/** The largest size a ustar header's eleven octal digits hold. */
const USTAR_MAX = 0o77777777777;

/**
 * One thing to put in the archive: a folder, a file read from disk, or bytes made here. `live`: a file others go on
 * writing after it was listed, taken as it is when its turn comes, and left out where it is gone by then. Its `from` has
 * its links resolved, and is held to that.
 */
export type TarEntry =
  | { name: string; directory: true; mode?: number; mtimeMs?: number }
  | { name: string; from: string; size: number; mode?: number; mtimeMs?: number; live?: true }
  | { name: string; bytes: Uint8Array; mode?: number; mtimeMs?: number };

/** What says that a listed file is there no more: it, or a folder above it, is gone, a file, a link, or a socket. */
const GONE = new Set(["ENOENT", "ENOTDIR", "ELOOP", "ENXIO"]);

/**
 * A `live` file as it is now, held open, so that one removed or replaced from here on is still read whole. Null: gone,
 * or a plain file no more. A link put in its place, or in that of a folder above it, is not followed: it can name any
 * file this process may read.
 */
async function asItIs(from: string) {
  const file = await open(from, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW).catch((err: unknown) => {
    if (GONE.has((err as NodeJS.ErrnoException).code ?? "")) return null;
    throw err;
  });
  const opened = await file?.stat();
  if (file && opened?.isFile() && (await isAt(from, file, opened))) return { file, size: opened.size };
  await file?.close();
  return null;
}

/**
 * Whether the file opened by this path is the one that stands there, no folder on the way a link by now. Linux names an
 * open file in one answer (one removed since keeps its name, marked): of a folder swapped for a link and back, two
 * questions about the path can each see the half that agrees.
 */
async function isAt(path: string, file: FileHandle, opened: Stats): Promise<boolean> {
  const named = await readlink(`/proc/self/fd/${file.fd}`).catch(() => null);
  if (named !== null) return named === path || named === `${path} (deleted)`;
  if ((await realpath(path).catch(() => null)) !== path) return false;
  const there = await stat(path).catch(() => null);
  return there?.ino === opened.ino && there.dev === opened.dev;
}

/**
 * `entries` written to `out` in order. A file shorter than its header says is an error, unless it is `live`: the archive
 * would hold a body that does not match its header, and every entry after it would be read wrong. A `live` one is cut
 * down by its writer as it is read (a log rotated in place), so what is missing is filled with zeros.
 */
export async function writeTarGz(out: string, entries: Iterable<TarEntry> | AsyncIterable<TarEntry>, onEntry?: (entry: TarEntry) => void): Promise<{ files: number; directories: number; bytes: number }> {
  const gzip = createGzip({ level: 6 });
  const file = createWriteStream(out, { mode: 0o600 });
  const closed = new Promise<void>((resolve) => file.once("close", () => resolve()));
  let failed: unknown = null;
  // A file that failed (a full disk) is unpiped, so gzip never drains: every wait ends with the failure too.
  const broken = new AbortController();
  const fail = contained(log, "could not end an archive that failed", (err: unknown): void => {
    failed = failed ?? err;
    broken.abort();
    file.destroy();
  });
  gzip.on("error", fail);
  file.on("error", fail);
  gzip.pipe(file);
  const write = async (chunk: Uint8Array): Promise<void> => {
    if (failed) throw failed;
    if (!gzip.write(chunk)) {
      await once(gzip, "drain", { signal: broken.signal }).catch((err: unknown) => {
        throw failed ?? err;
      });
    }
  };
  let files = 0;
  let directories = 0;
  let bytes = 0;
  try {
    for await (const entry of entries) {
      const mtime = Math.floor((entry.mtimeMs ?? Date.now()) / 1000);
      if ("directory" in entry) {
        await header(write, { name: `${entry.name.replace(/(?<!\/)\/+$/, "")}/`, size: 0, mode: entry.mode ?? 0o755, mtime, type: "5" });
        directories += 1;
      } else if ("bytes" in entry) {
        await header(write, { name: entry.name, size: entry.bytes.length, mode: entry.mode ?? 0o644, mtime, type: "0" });
        await write(entry.bytes);
        await write(padding(entry.bytes.length));
        files += 1;
        bytes += entry.bytes.length;
      } else {
        const now = entry.live ? await asItIs(entry.from) : null;
        if (entry.live && !now) continue;
        const size = now?.size ?? entry.size;
        try {
          await header(write, { name: entry.name, size, mode: entry.mode ?? 0o644, mtime, type: "0" });
          let read = 0;
          // `end` bounds a file that grew since it was measured; one that shrank is caught below.
          if (size > 0) {
            for await (const chunk of createReadStream(entry.from, { end: size - 1, start: 0, ...(now ? { fd: now.file.fd, autoClose: false } : {}) })) {
              read += (chunk as Buffer).length;
              await write(chunk as Buffer);
            }
          }
          if (read !== size) {
            if (!entry.live) throw new Error(`${entry.from} changed while it was being archived: ${read} of ${size} bytes were there`);
            log.warn("a file got shorter while it was archived, and its end is zeros there", { file: entry.from, read, size });
            const zeros = new Uint8Array(64 * 1024);
            for (let left = size - read; left > 0; left -= zeros.length) await write(zeros.subarray(0, Math.min(left, zeros.length)));
          }
        } finally {
          await now?.file.close();
        }
        await write(padding(size));
        files += 1;
        bytes += size;
      }
      onEntry?.(entry);
    }
    // Two empty blocks end an archive.
    await write(new Uint8Array(BLOCK * 2));
  } catch (err) {
    gzip.destroy();
    file.destroy();
    throw err;
  }
  gzip.end();
  await closed;
  if (failed) throw failed;
  return { files, directories, bytes };
}

const padding = (size: number): Uint8Array => new Uint8Array((BLOCK - (size % BLOCK)) % BLOCK);

interface Head {
  name: string;
  size: number;
  mode: number;
  mtime: number;
  type: string;
}

/** An entry's header block, with a pax record before it for a name or a size the block cannot hold. */
async function header(write: (chunk: Uint8Array) => Promise<void>, head: Head): Promise<void> {
  if (head.name.startsWith("/") || head.name.split("/").includes("..")) throw new Error(`"${head.name}" is not a path inside the archive`);
  const name = Buffer.from(head.name, "utf8");
  const records = [...(name.length > 100 ? [pax("path", head.name)] : []), ...(head.size > USTAR_MAX ? [pax("size", String(head.size))] : [])];
  if (records.length > 0) {
    const data = Buffer.concat(records);
    await write(block({ name: "PaxHeader", size: data.length, mode: 0o644, mtime: head.mtime, type: "x" }));
    await write(data);
    await write(padding(data.length));
  }
  // The header's own name is cut where it does not fit: a reader that knows pax takes the record's, as `tar.ts` does.
  await write(block({ ...head, size: Math.min(head.size, USTAR_MAX) }));
}

/** `<length> <key>=<value>\n`, where the length counts itself. */
function pax(key: string, value: string): Buffer {
  const body = ` ${key}=${value}\n`;
  let length = Buffer.byteLength(body) + 1;
  while (String(length).length + Buffer.byteLength(body) !== length) length = String(length).length + Buffer.byteLength(body);
  return Buffer.from(`${length}${body}`, "utf8");
}

function block(head: Head): Buffer {
  const out = Buffer.alloc(BLOCK);
  Buffer.from(head.name, "utf8").copy(out, 0, 0, 100);
  octal(out, 100, 8, head.mode & 0o7777);
  octal(out, 108, 8, 0);
  octal(out, 116, 8, 0);
  octal(out, 124, 12, head.size);
  octal(out, 136, 12, head.mtime);
  out.fill(0x20, 148, 156);
  out.write(head.type, 156, 1, "latin1");
  out.write("ustar\0", 257, 6, "latin1");
  out.write("00", 263, 2, "latin1");
  let sum = 0;
  for (const byte of out) sum += byte;
  out.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "latin1");
  return out;
}

function octal(out: Buffer, start: number, length: number, value: number): void {
  out.write(`${value.toString(8).padStart(length - 1, "0")}\0`, start, length, "latin1");
}
