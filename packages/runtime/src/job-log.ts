/**
 * A job's log on disk: all it prints, up to a most, and from there on only what it said last.
 *
 * A program that asks for an answer nobody is there to give prints its question again and again, as fast as the disk
 * takes it: three gigabytes in four seconds, until the machine was full and the daemon with it. So the log has the most
 * one command may keep. Its beginning stays, which says what was started and how. Under it stand the last lines,
 * written over one another every few seconds while the job goes on: a server's log is read for what it said just now,
 * and a build's for how it ended.
 *
 * Synchronous, as `append-file.ts` is and for its reason: the next piece is read off the pipe once this one is on disk.
 */

import { closeSync, constants, ftruncateSync, openSync, writeSync } from "node:fs";
import { contained, createLogger, formatBytes } from "@nouride/shared";

const log = createLogger("runtime.job-log");

/** What stands of the end, once the log is full. */
const LAST_BYTES = 64 * 1024;
/** How long after a line at most it stands there. */
const REWRITTEN_MS = 2_000;

export interface JobLog {
  write(piece: Uint8Array | string): void;
  /** Whether the beginning is all it takes, and only the last lines change. */
  full(): boolean;
  /** Its last lines written, and the file closed. */
  end(): void;
}

/** Create (or empty) `path` and keep a job's output in it, `most` bytes of its beginning. */
export function openJobLog(path: string, most: number): JobLog {
  const file = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_APPEND, 0o600);
  const encoder = new TextEncoder();
  let beginning = 0;
  let after = 0;
  /** The last pieces past the beginning, `LAST_BYTES` of them or a piece more. */
  const last: Uint8Array[] = [];
  let held = 0;
  let rewrite: ReturnType<typeof setTimeout> | undefined;
  let broken = false;

  const put = (bytes: Uint8Array): void => {
    for (let at = 0; at < bytes.byteLength; ) at += writeSync(file, bytes, at);
  };
  /** A disk that is full, or away: the job goes on without its log, which stays as far as it came. */
  const unlessBroken = (write: () => void): void => {
    if (broken) return;
    try {
      write();
    } catch (err) {
      broken = true;
      log.warn("could not write a job's log, so it ends here", { path, error: String(err) });
    }
  };
  const lastLines = (): void => {
    clearTimeout(rewrite);
    rewrite = undefined;
    const all = new Uint8Array(held);
    let at = 0;
    for (const piece of last) {
      all.set(piece, at);
      at += piece.byteLength;
    }
    ftruncateSync(file, beginning);
    if (after <= LAST_BYTES) return put(all);
    const cut = all.subarray(-LAST_BYTES);
    const lines = cut.subarray(cut.indexOf(10) + 1);
    put(encoder.encode(`\n[… ${formatBytes(after - lines.byteLength)} left out here: this log keeps the first ${formatBytes(most)} and the last lines]\n`));
    put(lines);
  };

  return {
    write(piece) {
      const bytes = typeof piece === "string" ? encoder.encode(piece) : piece;
      const now = bytes.subarray(0, most - beginning);
      const rest = bytes.subarray(now.byteLength);
      unlessBroken(() => put(now));
      beginning += now.byteLength;
      if (rest.byteLength === 0) return;
      after += rest.byteLength;
      last.push(rest);
      held += rest.byteLength;
      while (held - last[0]!.byteLength >= LAST_BYTES) held -= last.shift()!.byteLength;
      rewrite ??= setTimeout(contained(log, "could not write a job's last lines", () => unlessBroken(lastLines)), REWRITTEN_MS);
    },
    full: () => after > 0,
    end() {
      if (after > 0) unlessBroken(lastLines);
      clearTimeout(rewrite);
      closeSync(file);
    },
  };
}
