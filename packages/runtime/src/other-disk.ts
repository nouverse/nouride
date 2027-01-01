/**
 * Moving to another disk, which a rename cannot do: whether two folders are on one (`renamesInto`), whether there is
 * room (`lackingRoom`), and a copy that was read back (`copyChecked`).
 */

import { chmodSync, closeSync, constants, copyFileSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, statSync, utimesSync } from "node:fs";
import { randomHex } from "./crypto.ts";
import { freeDiskBytes } from "./fs.ts";
import { join } from "./path.ts";
import { removeEmptyDir } from "./remove.ts";

/**
 * Whether what stands in the folder `from` can be renamed into the folder `to`, tried with an empty folder made for it:
 * false where the two are not one file system, null where this process may not write in one of them.
 *
 * Tried, not read from the numbers of their disks: two folders of one disk refuse each other too where each is a mount
 * of its own, as the folders a service may write in are, and both then have the same number.
 */
export function renamesInto(from: string, to: string): boolean | null {
  const name = `.nouride-try-${randomHex(8)}`;
  const [here, there] = [join(from, name), join(to, name)];
  try {
    mkdirSync(here, { mode: 0o700 });
  } catch {
    return null;
  }
  try {
    renameSync(here, there);
  } catch (err) {
    removeEmptyDir(here);
    return (err as NodeJS.ErrnoException).code === "EXDEV" ? false : null;
  }
  removeEmptyDir(there);
  return true;
}

/** What a file system takes for one name beside what the file holds, and the piece it hands out a file's room in. */
const NAME = 512;
const PIECE = 4096;

/** What a copy of `path` takes of the disk it goes to: each file in whole pieces, and something for each name. */
export function roomTaken(path: string): number {
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return NAME + Math.ceil(stat.size / PIECE) * PIECE;
  return readdirSync(path).reduce((sum, name) => sum + roomTaken(join(path, name)), NAME + PIECE);
}

/**
 * The first of these folders whose disk has less room than is wanted there, everything that goes to one disk counted
 * together. Null where each has room, or its disk does not say how much it has. `freeAt`: what is free where a folder is.
 */
export function lackingRoom(wanted: readonly { at: string; bytes: number }[], freeAt: (folder: string) => number | null = freeDiskBytes): { at: string; wanted: number; free: number } | null {
  const disks = new Map<number, { at: string; wanted: number }>();
  for (const { at, bytes } of wanted) {
    const disk = statSync(at).dev;
    const so = disks.get(disk);
    disks.set(disk, { at: so?.at ?? at, wanted: (so?.wanted ?? 0) + bytes });
  }
  for (const disk of disks.values()) {
    const free = freeAt(disk.at);
    if (free !== null && free < disk.wanted) return { ...disk, free };
  }
  return null;
}

const WINDOW = 1024 * 1024;

/** Fills `into` from an open file; less only at its end. */
function readOn(file: number, into: Buffer): number {
  let have = 0;
  while (have < into.length) {
    const read = readSync(file, into, have, into.length - have, null);
    if (read === 0) break;
    have += read;
  }
  return have;
}

function sameBytes(one: string, other: string): boolean {
  const first = openSync(one, "r");
  try {
    const second = openSync(other, "r");
    try {
      const [left, right] = [Buffer.allocUnsafe(WINDOW), Buffer.allocUnsafe(WINDOW)];
      for (;;) {
        const [a, b] = [readOn(first, left), readOn(second, right)];
        if (a !== b || left.compare(right, 0, b, 0, a) !== 0) return false;
        if (a < WINDOW) return true;
      }
    } finally {
      closeSync(second);
    }
  } finally {
    closeSync(first);
  }
}

/** How many files are copied before whatever else this process has to do gets its turn. */
const BREATHE_EVERY = 50;

/**
 * `from` copied to `to`, where nothing may stand yet: a file, or a folder with everything in it, each with its mode and
 * its time, and each file read back and compared once it is written.
 *
 * Anything that is no file and no folder is an error: a copy that left it out is not whole, and nobody would know.
 * Throws at the first thing that fails. What was copied until then is the caller's to remove: `from` is only read.
 */
export async function copyChecked(from: string, to: string): Promise<void> {
  let files = 0;
  const copy = async (one: string, other: string): Promise<void> => {
    const stat = lstatSync(one);
    if (stat.isDirectory()) {
      // Made for its owner, and given the mode it had once everything is in it: that may be closed for writing.
      mkdirSync(other, { mode: 0o700 });
      for (const name of readdirSync(one)) await copy(join(one, name), join(other, name));
    } else if (stat.isFile()) {
      copyFileSync(one, other, constants.COPYFILE_EXCL);
      if (!sameBytes(one, other)) throw new Error(`the copy of ${one} is not what it was copied from`);
      if (++files % BREATHE_EVERY === 0) await new Promise((next) => setImmediate(next));
    } else {
      throw new Error(`${one} is neither a file nor a folder, and is not copied`);
    }
    chmodSync(other, stat.mode & 0o7777);
    utimesSync(other, stat.atimeMs / 1000, stat.mtimeMs / 1000);
  };
  await copy(from, to);
}
