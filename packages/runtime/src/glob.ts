/** Files found by a pattern of their names, beneath one folder. */

import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { statFile } from "./fs.ts";

export interface GlobFound {
  /** Relative to the folder. */
  paths: string[];
  truncated: boolean;
  /** Folders beneath it that may not be read, relative to it too (`.` is the folder itself): what is in them is not in `paths`. */
  unread?: string[];
}

/**
 * Files matching a glob, relative to `cwd`.
 *
 * `Bun.Glob` rather than a hand-rolled walk: it is the runtime's own matcher, so the pattern syntax an
 * agent writes is the one it read about, and this file is where a Bun API belongs (TD-001).
 *
 * `limit` is a hard stop, not a suggestion. A pattern like `**\/*` in a home directory returns
 * hundreds of thousands of paths, and the caller is putting the result into a prompt — an unbounded
 * result would blow the context window before anyone noticed the pattern was too broad.
 */
export async function globFiles(pattern: string, cwd: string, limit: number): Promise<GlobFound> {
  const paths: string[] = [];
  // Beneath the folder and nowhere else: the matcher itself follows a `..`, and a pattern from the disk's root, anywhere.
  if (leavesFolder(pattern)) return { paths, truncated: false };
  try {
    for await (const match of new Bun.Glob(pattern).scan({ cwd, onlyFiles: true, followSymlinks: false, dot: false })) {
      if (paths.length >= limit) return { paths, truncated: true };
      paths.push(match);
    }
    return { paths, truncated: false };
  } catch {
    // A directory that is not there has no matches — that is the answer, not a failure.
    //
    // Found live: the per-conversation attachment root is a workspace root from the first turn, but
    // nothing creates the directory until a file is actually stored. `Bun.Glob.scan` threw ENOENT on
    // it, both search tools died, and the agent told the user to run `grep` themselves. Also covers a
    // root deleted while a turn is running.
    if (!statFile(cwd)?.isDirectory) return { paths: [], truncated: false };
    return await folderByFolder(pattern, cwd, limit);
  }
}

/** Whether a pattern is not one of names beneath the folder it is matched in: from the disk's root, or climbing out. */
export function leavesFolder(pattern: string): boolean {
  return pattern.startsWith("/") || pattern.split("/").some((part) => part.replaceAll("\\", "") === "..");
}

const HAS_GLOB = /[*?[\]{}!\\]/;

/**
 * The same, walked here: `Bun.Glob`'s own walk ends at the first folder it cannot list, and what it had not yet handed
 * over is lost with it. One folder a container had made for its database, closed to everyone else, and every search of
 * the project it stood in came back empty, for the files beside it too. Each folder that cannot be listed is passed
 * over and named; one gone meanwhile has nothing in it.
 *
 * A name that begins with a dot is met as there: only by a part of the pattern that begins with one.
 */
async function folderByFolder(pattern: string, cwd: string, limit: number): Promise<GlobFound> {
  const parts = pattern.split("/").filter((part) => part !== "" && part !== ".");
  const from: string[] = [];
  while (parts.length > 1 && !HAS_GLOB.test(parts[0]!)) from.push(parts.shift()!);
  const files = new Bun.Glob(parts.join("/"));
  const hidden = parts.filter((part) => part.startsWith(".")).map((part) => new Bun.Glob(part));
  const deepest = parts.some((part) => part.includes("**")) ? Number.POSITIVE_INFINITY : parts.length - 1;
  const paths: string[] = [];
  const unread: string[] = [];
  let truncated = false;
  const walk = async (inside: readonly string[]): Promise<void> => {
    const folder = [...from, ...inside];
    let entries: Dirent[];
    try {
      entries = await readdir(join(cwd, ...folder), { withFileTypes: true });
    } catch (err) {
      if (!["ENOENT", "ENOTDIR"].includes((err as NodeJS.ErrnoException).code ?? "")) unread.push(folder.join("/") || ".");
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      if (entry.name.startsWith(".") && !hidden.some((part) => part.match(entry.name))) continue;
      const at = [...inside, entry.name];
      if (entry.isDirectory()) {
        if (inside.length < deepest) await walk(at);
      } else if (entry.isFile() && !pattern.endsWith("/") && files.match(at.join("/"))) {
        if (paths.length >= limit) truncated = true;
        else paths.push([...from, ...at].join("/"));
      }
    }
  };
  await walk([]);
  return { paths, truncated, ...(unread.length > 0 ? { unread } : {}) };
}
