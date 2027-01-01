/**
 * All of the bytes on an open file, or an error.
 *
 * On a disk with a little room left `writeSync` takes what fits, answers how much that was and throws nothing: it is the
 * next call that is refused. An answer nobody read left a file cut short in the place of the whole one, and "saved" said
 * of it.
 */

import { writeSync } from "node:fs";

export function writeWhole(fd: number, bytes: Uint8Array): void {
  for (let at = 0; at < bytes.byteLength; ) at += writeSync(fd, bytes, at);
}
