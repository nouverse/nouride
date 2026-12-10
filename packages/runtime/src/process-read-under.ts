/**
 * Files in an agent's folder read as that agent (`readUnder`): through the helper's `get --under`, so a link the agent
 * flips at the right moment into another agent's folder or the daemon's data leads nowhere, and what the daemon shows
 * of an agent's files is never more than the agent could read itself (`get_under.rs`). Where agents' commands run as
 * the daemon's user there is no boundary to keep, and the daemon reads them itself the same way: each part of the path
 * looked at without following it, a regular file at the end.
 */

import { closeSync, fstatSync, lstatSync, openSync, readSync, constants } from "node:fs";
import { join } from "node:path";
import { ownGroupSpawnOptions, signalTree } from "./process-group.ts";
import { getUnderAs } from "./process-agents.ts";
import { contained, createLogger } from "@nouride/shared";

const log = createLogger("runtime.read-under");

export interface ReadUnder {
  /** The agent's folder, absolute. */
  under: string;
  /** Each file by its path under `under`, its parts joined with `/`. */
  paths: readonly string[];
  /** Every file read, together. */
  maxBytes: number;
}

export type ReadUnderWhy = "missing" | "not-a-file" | "too-large" | "refused";
export type ReadOne = { bytes: Uint8Array } | { why: ReadUnderWhy };

/** A read that takes longer than this is one that is stuck. */
const READ_TIMEOUT_MS = 60_000;

/** One part of a path as the helper takes it (`put_under.rs`, `one_part`). */
function onePart(part: string): boolean {
  return part !== "" && part !== "." && part !== ".." && Buffer.byteLength(part) <= 255 && !/[\\/\u0000-\u001f\u007f]/.test(part);
}

/** Each of `ask.paths`, in order, as `reader` (an agent's id) reads it. */
export async function readUnder(reader: string, ask: ReadUnder): Promise<ReadOne[]> {
  if (ask.paths.length === 0) return [];
  const line = getUnderAs(reader, ["--under", ask.under, "--max-bytes", String(ask.maxBytes), "--", ...ask.paths]);
  return line ? await throughGet(line, ask.paths.length) : byTheDaemon(ask);
}

async function throughGet(line: string[], count: number): Promise<ReadOne[]> {
  const proc = Bun.spawn({ cmd: line, ...ownGroupSpawnOptions(), cwd: "/", env: { PATH: "/usr/bin:/bin" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(contained(log, "could not stop a read that ran out of time", () => signalTree(proc, "SIGKILL")), READ_TIMEOUT_MS);
  const out = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  const code = await proc.exited;
  clearTimeout(timer);
  if (code !== 0) {
    const said = (await new Response(proc.stderr).text()).trim();
    log.warn("an agent's files could not be read through the helper", { code, said: said.slice(0, 300) });
    return Array.from({ length: count }, () => ({ why: "refused" as const }));
  }
  return frames(out, count);
}

/** `get`'s answer: `ok <length>\n` and the bytes, or `no <why>\n`, a frame per path. */
export function frames(out: Uint8Array, count: number): ReadOne[] {
  const read: ReadOne[] = [];
  let at = 0;
  const decoder = new TextDecoder();
  while (read.length < count) {
    const end = out.indexOf(10, at);
    if (end < 0) break;
    const head = decoder.decode(out.subarray(at, end));
    at = end + 1;
    const ok = /^ok (\d+)$/.exec(head);
    if (ok) {
      const length = Number(ok[1]);
      if (at + length > out.length) break;
      read.push({ bytes: out.slice(at, at + length) });
      at += length;
      continue;
    }
    const why = /^no (missing|not-a-file|too-large|refused)$/.exec(head)?.[1] as ReadUnderWhy | undefined;
    if (!why) break;
    read.push({ why });
  }
  while (read.length < count) read.push({ why: "refused" });
  return read;
}

/** No helper: the daemon reads it, as `get` would, with no boundary to hold against its own commands. */
function byTheDaemon(ask: ReadUnder): ReadOne[] {
  let left = ask.maxBytes;
  return ask.paths.map((path): ReadOne => {
    const parts = path.split("/");
    if (!parts.every(onePart)) return { why: "refused" };
    let place = ask.under;
    for (const [index, part] of parts.entries()) {
      place = join(place, part);
      let kind: ReturnType<typeof lstatSync>;
      try {
        kind = lstatSync(place);
      } catch {
        return { why: "missing" };
      }
      if (kind.isSymbolicLink()) return { why: "refused" };
      if (index < parts.length - 1 && !kind.isDirectory()) return { why: "missing" };
    }
    let fd: number;
    try {
      fd = openSync(place, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch {
      return { why: "refused" };
    }
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile()) return { why: "not-a-file" };
      if (stat.size > left) return { why: "too-large" };
      const bytes = new Uint8Array(stat.size);
      let got = 0;
      while (got < bytes.length) {
        const n = readSync(fd, bytes, got, bytes.length - got, got);
        if (n === 0) break;
        got += n;
      }
      left -= got;
      return { bytes: bytes.subarray(0, got) };
    } finally {
      closeSync(fd);
    }
  });
}
