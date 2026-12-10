/**
 * A person's file streamed into a new file in the workspace (`writeUnder`): through the helper's `put --under`, as the
 * agent whose folder it lands in or as the daemon's own user, so the walk from the tree's root, the folder's owner and
 * "never replaced without asking" are the helper's to hold at the moment of the write (`put_under.rs`). Where agents'
 * commands run as the daemon's user there is no boundary to keep, and the daemon writes it itself the same way: a
 * temp beside it, then a link to a new name, which refuses one that is there, or a rename over a file to replace.
 *
 * The bytes are passed on as they arrive, never held whole: a workspace file may be far larger than a chat's. A body
 * that ends badly (the connection dropped, the size passed) kills `put` before its stdin closes: `put` reads the end of
 * its stdin as the end of the file, and would put half of it in place.
 */

import { createHash } from "node:crypto";
import { closeSync, fchmodSync, linkSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { join } from "node:path";
import { ownGroupSpawnOptions, signalTree } from "./process-group.ts";
import { putUnderAs } from "./process-agents.ts";
import { contained, createLogger } from "@nouride/shared";

const log = createLogger("runtime.write-under");

/** What to write, and where: `under` the tree's root, `at` the folder in it, `name` the file's. */
export interface WriteUnder {
  under: string;
  /** The folder under `under`, by its parts joined with `/`; empty for `under` itself. */
  at: string;
  name: string;
  /** `0o664` in `shared/`, so every agent reads and edits it there. */
  mode: number;
  /** The group the new file is given: `nr-agents` in `shared/`. */
  group?: string;
  replace: boolean;
  maxBytes: number;
  /** With `replace`: the SHA-256, in hex, the file at the name must still have; another moves nothing (`changed`). */
  ifSha256?: string;
}

export type WriteUnderResult = { written: true; bytes: number } | { exists: true } | { changed: true } | { refused: string };

/** The helper's exit code for a name that is there and was not to be replaced (`put_under.rs`, `EXISTS`). */
const EXISTS = 17;
/** Its exit code for a file at the name that is not the one `--if-sha256` names. */
const CHANGED = 18;
/** Long enough for a large file over a slow link; a write that takes longer is one that is stuck. */
const WRITE_TIMEOUT_MS = 30 * 60_000;

/** `body` into the file, as `writer` (an agent's id, or null for the daemon). */
export async function writeUnder(writer: string | null, ask: WriteUnder, body: ReadableStream<Uint8Array>): Promise<WriteUnderResult> {
  const args = ["--under", ask.under, "--at", ask.at, "--name", ask.name, "--mode", ask.mode.toString(8), ...(ask.group ? ["--group", ask.group] : []), ...(ask.replace ? ["--replace"] : []), "--max-bytes", String(ask.maxBytes), ...(ask.ifSha256 ? ["--if-sha256", ask.ifSha256] : [])];
  const line = putUnderAs(writer, args);
  return line ? await throughPut(line, body, ask.maxBytes) : await byTheDaemon(ask, body);
}

async function throughPut(line: string[], body: ReadableStream<Uint8Array>, maxBytes: number): Promise<WriteUnderResult> {
  const proc = Bun.spawn({ cmd: line, ...ownGroupSpawnOptions(), cwd: "/", env: { PATH: "/usr/bin:/bin" }, stdin: "pipe", stdout: "ignore", stderr: "pipe" });
  const timer = setTimeout(contained(log, "could not stop an upload's write that ran out of time", () => signalTree(proc, "SIGKILL")), WRITE_TIMEOUT_MS);
  let bytes = 0;
  let broken: string | null = null;
  try {
    for await (const chunk of body) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        broken = "it is larger than an upload may be";
        break;
      }
      proc.stdin.write(chunk);
      await proc.stdin.flush();
    }
  } catch (err) {
    broken = `the upload ended before the file did (${err instanceof Error ? err.message : String(err)})`;
  }
  // Killed before its stdin closes: what it has read is never put in place.
  if (broken) signalTree(proc, "SIGKILL");
  try {
    await proc.stdin.end();
  } catch {
    // A `put` that refused before reading closed the pipe: its exit code says why.
  }
  const code = await proc.exited;
  clearTimeout(timer);
  const said = (await new Response(proc.stderr).text()).trim();
  if (broken) return { refused: broken };
  if (code === EXISTS) return { exists: true };
  if (code === CHANGED) return { changed: true };
  if (code !== 0) return { refused: said.replace(/^nouride-run: put --under: /, "") || `the write failed (${code})` };
  return { written: true, bytes };
}

/** The file at `path` is a regular file, not a link, with that SHA-256. */
function sameFile(path: string, sha256: string): boolean {
  try {
    if (!lstatSync(path).isFile()) return false;
    return createHash("sha256").update(readFileSync(path)).digest("hex") === sha256;
  } catch {
    return false;
  }
}

/** No helper: the daemon writes it, as `put` would, with no boundary to hold against its own commands. */
async function byTheDaemon(ask: WriteUnder, body: ReadableStream<Uint8Array>): Promise<WriteUnderResult> {
  const folder = ask.at ? join(ask.under, ask.at) : ask.under;
  const target = join(folder, ask.name);
  let there: ReturnType<typeof lstatSync> | null = null;
  try {
    there = lstatSync(target);
  } catch {
    // Not there: a new name.
  }
  if (there && (!ask.replace || !there.isFile())) return { exists: true };
  const temp = join(folder, `.${ask.name.slice(0, 200)}.put-${process.pid}-${Date.now()}`);
  const fd = openSync(temp, "wx", ask.mode & 0o777);
  let bytes = 0;
  try {
    for await (const chunk of body) {
      bytes += chunk.byteLength;
      if (bytes > ask.maxBytes) throw new Error("it is larger than an upload may be");
      writeSync(fd, chunk);
    }
    // The mode asked for whatever the daemon's umask: `0664` in `shared/` is what lets every agent edit it there.
    fchmodSync(fd, ask.mode & 0o777);
    closeSync(fd);
    if (ask.ifSha256 && !sameFile(target, ask.ifSha256)) return { changed: true };
    if (ask.replace) renameSync(temp, target);
    else linkSync(temp, target);
    return { written: true, bytes };
  } catch (err) {
    if ((err as { code?: string }).code === "EEXIST") return { exists: true };
    return { refused: err instanceof Error ? err.message : String(err) };
  } finally {
    try {
      closeSync(fd);
    } catch {
      // Closed already.
    }
    try {
      unlinkSync(temp);
    } catch {
      // Renamed into place.
    }
  }
}
