/**
 * A file the file tools read, opened as it is at that moment and confirmed to be beneath a folder the agent may use,
 * then read through that very descriptor. The tools checked a path (`resolveWithin`, links followed) and then read it
 * by path again: an agent that swapped a link in between, in a folder it writes, had the daemon read through it, as
 * Nouride's own user, wherever the link pointed, another agent's folder or a person's folder given to someone else.
 * Opened without following a last link, what was opened is where the kernel says it is (`/proc/self/fd`, Linux); on a
 * Mac, which has no such file, the path is resolved again and must still be the very file opened (its device and
 * inode). Anything else is refused as moved while it was read.
 */

import { closeSync, constants, existsSync, fstatSync, openSync, read, readFileSync, readlinkSync, readSync, realpathSync, statSync } from "node:fs";
import { relative } from "node:path";
import { ToolError } from "@nouride/shared";
import { escapes } from "./path.ts";

/** Why no file is read on a Linux whose `/proc` this process cannot read. */
export const PROC_UNREADABLE = "Files are read only where /proc/self/fd says where each one is, and /proc is not mounted or not readable for Nouride here: mount /proc to read files.";

/** A file opened beneath a root: its descriptor, and what it was when opened. Closed with `closeBeneath`. */
export interface Beneath {
  fd: number;
  size: number;
  isDirectory: boolean;
  /** Where it is, as the kernel has it. */
  at: string;
}

/**
 * Where the file open on `fd` is now, or null where that cannot be said. `path` is the one it was opened by. On Linux
 * without a readable `/proc` nothing can be said of any file: that is thrown in its own words, never said as a link put
 * where a file was, which sent an agent looking for a link that was not there.
 */
function openedAt(fd: number, path: string, open: string): string | null {
  if (process.platform === "linux" && !existsSync(open)) {
    closeSync(fd);
    throw new Error(PROC_UNREADABLE);
  }
  try {
    if (process.platform === "linux") return readlinkSync(`${open}/${fd}`);
    const now = realpathSync.native(path);
    const opened = fstatSync(fd);
    const there = statSync(now);
    return opened.dev === there.dev && opened.ino === there.ino ? now : null;
  } catch {
    return null;
  }
}

function realRoot(root: string): string {
  try {
    return realpathSync.native(root);
  } catch {
    return root;
  }
}

/**
 * `path`, already resolved inside one of `roots`, opened to read and confirmed beneath one of them as it was opened:
 * `missing` where nothing is there, `moved` where a link stands where it was or what was opened is outside them all.
 * Any other failure (no right to read it, no `/proc` to say where it is) is thrown, one of rights in words for whoever
 * asked: an agent that keeps a file to itself (`chmod 600`) was told that something went wrong here. `open`: where the
 * kernel lists what this process has open (Linux).
 */
export function openBeneath(roots: readonly string[], path: string, open = "/proc/self/fd"): Beneath | "missing" | "moved" {
  let fd: number;
  try {
    // Never waiting on a pipe or a device that never answers: nothing there is a file to read.
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ENOENT" || code === "ENOTDIR") return "missing";
    if (code === "ELOOP") return "moved";
    if (code === "EACCES" || code === "EPERM") throw new ToolError("files", String(err), closedWords(path), { cause: err });
    throw err;
  }
  const at = openedAt(fd, path, open);
  if (!at || !roots.some((root) => !escapes(relative(realRoot(root), at)))) {
    closeSync(fd);
    return "moved";
  }
  const stat = fstatSync(fd);
  return { fd, size: stat.size, isDirectory: stat.isDirectory(), at };
}

/**
 * `path`, resolved when it was checked (links followed), opened again as exactly that file, and only where it is still
 * beneath one of `roots`: `moved` where what is opened now is anywhere else, a folder on the way made a link since, or
 * where it is no longer in the folders read. For a path kept and read later, a picture `read` opened.
 */
export function openExactly(roots: readonly string[], path: string): Beneath | "missing" | "moved" {
  const opened = openBeneath(roots, path);
  if (typeof opened === "string") return opened;
  if (opened.at !== path) {
    closeSync(opened.fd);
    return "moved";
  }
  return opened;
}

/** `length` bytes from `start` (the rest of the file by default), read through the descriptor. */
export function readBeneath(opened: Beneath, start = 0, length = Math.max(0, opened.size - start)): Uint8Array {
  const bytes = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const got = readSync(opened.fd, bytes, read, length - read, start + read);
    if (got === 0) break;
    read += got;
  }
  return new Uint8Array(bytes.buffer, bytes.byteOffset, read);
}

/** `length` bytes from `start`, read through the descriptor without holding the process while the disk answers. */
export function readBeneathLater(opened: Beneath, start: number, length: number): Promise<Uint8Array> {
  return new Promise((done, failed) => {
    const bytes = Buffer.alloc(length);
    read(opened.fd, bytes, 0, length, start, (err, got) => (err ? failed(err) : done(new Uint8Array(bytes.buffer, bytes.byteOffset, got))));
  });
}

export function closeBeneath(opened: Beneath): void {
  closeSync(opened.fd);
}

/** As much as a streamed file holds in memory at once: a choice. */
const PIECE_BYTES = 256 * 1024;

/**
 * The bytes from `start` to `end`, a piece at a time through the descriptor, which closes with the last of them or when
 * nobody reads on: what a file too large to hold is sent as, still the one that was opened.
 */
export function streamBeneath(opened: Beneath, start = 0, end = opened.size): ReadableStream<Uint8Array> {
  let at = start;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const piece = at < end ? await readBeneathLater(opened, at, Math.min(PIECE_BYTES, end - at)) : new Uint8Array();
      if (piece.length === 0) {
        closeBeneath(opened);
        controller.close();
        return;
      }
      at += piece.length;
      controller.enqueue(piece);
    },
    cancel: () => closeBeneath(opened),
  });
}

/** The words a tool says of a file only its owner may open. */
const closedWords = (path: string): string => `\`${path}\` is closed to Nouride: only its owner may open it, or the folder it is in. Where a command of yours made it, \`chmod g+r\` (\`g+rx\` for a folder) opens it to the file tools.`;

/** The words a tool says of a file that moved while it was read: the same everywhere. */
export function movedWhileRead(shown: string): string {
  return `\`${shown}\` changed while it was read (a link put where it was), so it was not read. Read it again once it stays put.`;
}

/**
 * Whether the kernel refuses a hard link to a file the linker cannot read (`fs.protected_hardlinks`): without it, a file
 * an agent links into its own folder is beneath its folders by every check `openBeneath` makes. Null off Linux, or where
 * it cannot be read.
 */
export function hardlinksProtected(): boolean | null {
  if (process.platform !== "linux") return null;
  try {
    return readFileSync("/proc/sys/fs/protected_hardlinks", "utf8").trim() !== "0";
  } catch {
    return null;
  }
}
