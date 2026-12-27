/** Taking things off the disk: a path with all that is in it, or a folder only where nothing is. */

import { rmdirSync, rmSync } from "node:fs";

/** Remove `path`, a folder with everything in it; one that is not there is no error. A link goes, never what it points at. */
export function removePath(path: string): void {
  rmSync(path, { recursive: true, force: true });
}

/** Remove `path` where it is a folder with nothing in it. Anything else is left as it is. */
export function removeEmptyDir(path: string): void {
  try {
    rmdirSync(path);
  } catch {
    // Not there, not empty, not a folder, or not this process's to remove.
  }
}
