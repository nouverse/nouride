/**
 * Whether a path is one whose contents are another each time it is read, or that is no plain file: what a yes to run
 * it cannot be bound to (`exec-binding.ts`).
 */

import { lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** What the system makes up as it is read: the processes' own descriptors, the devices, the kernel's state. */
const SYSTEM = /^\/(?:proc|dev|sys)(?:\/|$)/;
/** So many links are followed before a path is taken for a loop. */
const MOST_LINKS = 40;

const realFolder = (folder: string): string => {
  try {
    return realpathSync(folder);
  } catch {
    return folder;
  }
};

/**
 * Whether a path is one that the system makes up (under `/proc`, `/dev` or `/sys`), as it is written and at each link on
 * the way (a link to the file, one to its folder, a `..` after one), or that is there and is a pipe, a socket or a device.
 * A path that is not there, and a folder, is none of these.
 */
export function readsAsStream(path: string): boolean {
  let at = resolve(path);
  for (let links = 0; links <= MOST_LINKS; links++) {
    if (SYSTEM.test(at)) return true;
    const own = join(realFolder(dirname(at)), basename(at));
    if (SYSTEM.test(own)) return true;
    try {
      if (!lstatSync(own).isSymbolicLink()) {
        const is = statSync(own);
        return is.isFIFO() || is.isSocket() || is.isCharacterDevice() || is.isBlockDevice();
      }
      at = resolve(dirname(own), readlinkSync(own));
    } catch {
      return false;
    }
  }
  return true;
}
