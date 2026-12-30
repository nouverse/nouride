/**
 * A person's file streamed into a new file in the workspace (`writeUnder`): through the helper's `put --under`, as the
 * agent whose folder it lands in or as the daemon's own user, so the walk from the tree's root, the folder's owner and
 * "never replaced without asking" are the helper's to hold at the moment of the write (`put_under.rs`). Where agents'
 * commands run as the daemon's user there is no boundary to keep, and the daemon writes it itself the same way: a
 * temp beside it, then a link to a new name, which refuses one that is there, or a rename over a file to replace.
 *
 * A file of a folder a person uploads goes in folders below the one dropped on (`make`), each made where it is missing
 * by the same write: `put --under --make`, which follows no link at any of their names and writes into none that is
 * not a folder of the writer's own (`blocked`).
 *
 * The bytes are passed on as they arrive, never held whole: a workspace file may be far larger than a chat's. A body
 * that ends badly (the connection dropped, the size passed) kills `put` before its stdin closes: `put` reads the end of
 * its stdin as the end of the file, and would put half of it in place.
 */

import { createHash } from "node:crypto";
import { chmodSync, closeSync, fchmodSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { ownGroupSpawnOptions, signalTree } from "./process-group.ts";
import { putUnderAs } from "./process-agents.ts";
import { nameHead } from "./fs.ts";
import { writeWhole } from "./write-whole.ts";
import { contained, createLogger } from "@nouride/shared";

const log = createLogger("runtime.write-under");

/** What to write, and where: `under` the tree's root, `at` the folder in it, `name` the file's. */
export interface WriteUnder {
  under: string;
  /** The folder under `under`, by its parts joined with `/`; empty for `under` itself. */
  at: string;
  /** The folders below `at` the file goes in, joined with `/`, each made where it is missing; none for `at` itself. */
  make?: string;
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

export type WriteUnderResult = { written: true; bytes: number } | { exists: true } | { changed: true } | { blocked: true } | { refused: string };

/** The helper's exit code for a name that is there and was not to be replaced (`put_under.rs`, `EXISTS`). */
const EXISTS = 17;
/** Its exit code for a file at the name that is not the one `--if-sha256` names. */
const CHANGED = 18;
/** Its exit code for a name in `make` that is taken by what is no folder of the writer's own (`BLOCKED`). */
const BLOCKED = 19;
/** The most folders one write goes down below `at`, as `put` holds it (`MAKE_DEPTH`). */
export const MAKE_DEPTH = 32;
/** Long enough for a large file over a slow link; a write that takes longer is one that is stuck. */
const WRITE_TIMEOUT_MS = 30 * 60_000;

/** `body` into the file, as `writer` (an agent's id, or null for the daemon). */
export async function writeUnder(writer: string | null, ask: WriteUnder, body: ReadableStream<Uint8Array>): Promise<WriteUnderResult> {
  const args = ["--under", ask.under, "--at", ask.at, "--name", ask.name, "--mode", ask.mode.toString(8), ...(ask.group ? ["--group", ask.group] : []), ...(ask.replace ? ["--replace"] : []), "--max-bytes", String(ask.maxBytes), ...(ask.ifSha256 ? ["--if-sha256", ask.ifSha256] : []), ...(ask.make ? ["--make", ask.make] : [])];
  const line = putUnderAs(writer, args);
  return line ? await throughPut(line, body, ask.maxBytes) : await byTheDaemon(ask, body);
}

async function throughPut(line: string[], body: ReadableStream<Uint8Array>, maxBytes: number): Promise<WriteUnderResult> {
  const proc = Bun.spawn({ cmd: line, ...ownGroupSpawnOptions(), cwd: "/", env: { PATH: "/usr/bin:/bin" }, stdin: "pipe", stdout: "ignore", stderr: "pipe" });
  const timer = setTimeout(contained(log, "could not stop an upload's write that ran out of time", () => signalTree(proc, "SIGKILL")), WRITE_TIMEOUT_MS);
  let bytes = 0;
  let broken: string | null = null;
  let leftEarly = false;
  try {
    for await (const chunk of body) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        broken = "it is larger than an upload may be";
        break;
      }
      // One that ended before it read this far has decided already: its exit code and its words say what, not the pipe.
      if (!(await passedOn(proc.stdin, chunk))) {
        leftEarly = true;
        break;
      }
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
  if (code === BLOCKED) return { blocked: true };
  if (code !== 0) return { refused: said.replace(/^nouride-run: put --under: /, "") || `the write failed (${code})` };
  if (leftEarly) return { refused: "the write ended before the file did" };
  return { written: true, bytes };
}

/** `chunk` handed to the helper's stdin; false where the helper has closed it. */
async function passedOn(stdin: Bun.FileSink, chunk: Uint8Array): Promise<boolean> {
  try {
    // Both are waited for: a write that has to wait for room answers with a promise, which fails where the pipe closes.
    await stdin.write(chunk);
    await stdin.flush();
    return true;
  } catch {
    return false;
  }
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

/** One part of a path, as `put` reads one (`one_part`): no `/`, `\`, NUL or control character, not `.` or `..`. */
// eslint-disable-next-line no-control-regex
const onePart = (part: string): boolean => part !== "" && part !== "." && part !== ".." && Buffer.byteLength(part) <= 255 && !/[/\\\u0000-\u001f\u007f]/.test(part);

/** The folders this write made, taken away deepest first while they are empty. */
function unmake(made: readonly string[]): void {
  for (const folder of [...made].reverse()) {
    try {
      rmdirSync(folder);
    } catch {
      // Something is in it since: it stays.
    }
  }
}

/**
 * Down `make` from `folder`, as `put --make` goes: each part made where it is missing, and never through what is there
 * and is no folder (a link, a file). The last one, with what was made on the way.
 */
function makeDown(folder: string, make: string, mode: number): { folder: string; made: string[] } | { blocked: true } | { refused: string } {
  const parts = make.split("/");
  if (!parts.every(onePart)) return { refused: "a path to make with an empty part, . or .., or a character no name holds" };
  if (parts.length > MAKE_DEPTH) return { refused: "more folders deep than an upload goes" };
  const made: string[] = [];
  let at = folder;
  for (const part of parts) {
    at = join(at, part);
    try {
      mkdirSync(at);
      made.push(at);
      // The file's mode with search where read is, whatever the daemon's umask: `0775` beside a file of `0664`.
      chmodSync(at, (mode | ((mode & 0o444) >> 2)) & 0o777);
    } catch (err) {
      if ((err as { code?: string }).code !== "EEXIST") {
        unmake(made);
        return { refused: err instanceof Error ? err.message : String(err) };
      }
    }
    if (!lstatSync(at, { throwIfNoEntry: false })?.isDirectory()) {
      unmake(made);
      return { blocked: true };
    }
  }
  return { folder: at, made };
}

/** No helper: the daemon writes it, as `put` would, with no boundary to hold against its own commands. */
async function byTheDaemon(ask: WriteUnder, body: ReadableStream<Uint8Array>): Promise<WriteUnderResult> {
  const down = ask.make ? makeDown(ask.at ? join(ask.under, ask.at) : ask.under, ask.make, ask.mode) : { folder: ask.at ? join(ask.under, ask.at) : ask.under, made: [] };
  if (!("folder" in down)) return down;
  const written = await intoFolder(down.folder, ask, body);
  if (!("written" in written)) unmake(down.made);
  return written;
}

async function intoFolder(folder: string, ask: WriteUnder, body: ReadableStream<Uint8Array>): Promise<WriteUnderResult> {
  const target = join(folder, ask.name);
  let there: ReturnType<typeof lstatSync> | null = null;
  try {
    there = lstatSync(target);
  } catch {
    // Not there: a new name.
  }
  if (there && (!ask.replace || !there.isFile())) return { exists: true };
  const temp = join(folder, `.${nameHead(ask.name)}.put-${process.pid}-${Date.now()}`);
  const fd = openSync(temp, "wx", ask.mode & 0o777);
  let bytes = 0;
  try {
    for await (const chunk of body) {
      bytes += chunk.byteLength;
      if (bytes > ask.maxBytes) throw new Error("it is larger than an upload may be");
      writeWhole(fd, chunk);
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
